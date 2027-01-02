/*
  Halaman Demo. Pilihan model:
    auto     = student KD terbaik (F1 tertinggi), hanya menampilkan kelas
    compare  = teacher terbaik, student KD terbaik, dan baseline terbaik beserta angkanya
    id model = satu model beserta angkanya
*/
import { h } from "../lib/dom.js";
import { t, fmtNum } from "../i18n.js";
import { CONFIG } from "../../config.js";
import { perf } from "../perf.js";
import { loadRegistry, loadSamples, loadResults, modelState } from "../lib/registry.js";
import { loadForPreview, toTensor } from "../lib/image.js";
import { createClient } from "../lib/inferClient.js";
import { icon } from "../ui/icons.js";
import { dummyBadge, emptyBadge, stateBadge } from "../ui/badge.js";
import { getSession } from "../auth.js";
import { logUsage } from "../stats.js";
import { offlineCard } from "../ui/offlineCard.js";
import { mname, formatParams, pct } from "../lib/format.js";

const CLASS_STYLE = { non_amd: ["check", "ok"], early_amd: ["alert", "warn"], int_late_amd: ["warn", "bad"] };
const MAX_FILE_MB = 25;
const argmax = (a) => a.indexOf(Math.max(...a));

export default async function render(root) {
  if (CONFIG.requireLoginForDemo && !(await getSession())) {
    root.append(h("section", { class: "wrap block" }, h("div", { class: "card", style: "max-width:520px;margin:24px auto" },
      h("p", {}, t("demo.gate")), h("a", { class: "btn btn--primary", href: "#/login" }, t("demo.gate.btn")))));
    return;
  }

  const [reg, sampleData, resData] = await Promise.all([loadRegistry(), loadSamples(), loadResults()]);
  const byId = Object.fromEntries(reg.models.map((m) => [m.id, m]));
  const models = reg.models.filter((m) => m.enabled !== false);
  const metricOf = Object.fromEntries((resData.metrics || []).map((r) => [r.model, r]));
  const score = (m) => (modelState(m) === "empty" ? -2 : metricOf[m.id]?.f1?.mean ?? -1);
  const top = (list) => [...list].sort((a, b) => score(b) - score(a))[0];
  const best = {
    teacher: top(models.filter((m) => m.role === "teacher")),
    kd: top(models.filter((m) => m.role === "student" && m.kd)),
    base: top(models.filter((m) => m.role === "student" && !m.kd)),
  };
  const ortBase = new URL("libs/ort/", location.href).href;

  let choice = byId[CONFIG.defaultModel] ? CONFIG.defaultModel : "auto";
  let cur = null;          // gambar aktif: {canvas, url, width, height, sample}
  let busy = false;
  const client = createClient();

  /* ---------- Panel input ---------- */
  const status = h("p", { class: "status", role: "status", "aria-live": "polite" }, t("demo.status.idle"));
  const prog = h("progress", { class: "prog", max: 1, value: 0, hidden: true });
  const setStatus = (msg, err = false) => { status.textContent = msg; status.classList.toggle("is-error", err); };

  const fileInput = h("input", { type: "file", accept: "image/*", class: "sr-only", onchange: (e) => pickFile(e.target.files[0]) });
  const camInput = h("input", { type: "file", accept: "image/*", capture: "environment", class: "sr-only", onchange: (e) => pickFile(e.target.files[0]) });
  const drop = h("label", { class: "dropzone" },
    icon("upload"), h("span", {}, t("demo.input.drop")), h("span", { class: "btn btn--outline" }, t("demo.btn.file")), fileInput);
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("is-over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("is-over"); pickFile(e.dataTransfer.files[0]); });

  const camBtn = matchMedia("(pointer: coarse)").matches
    ? h("label", { class: "btn btn--outline", style: "margin-top:12px;width:100%" }, icon("camera"), t("demo.btn.camera"), camInput) : null;

  const samplesDummy = sampleData.samples.some((x) => /samples\/s[123]\.svg$/.test(x.image));
  const thumbs = sampleData.samples.length ? h("ul", { class: "thumbs" }, sampleData.samples.map((s, i) => h("li", {},
    h("button", { class: "thumb", type: "button", onclick: () => pickSample(s) },
      h("img", { src: s.image, alt: "", width: 96, height: 96, loading: "lazy" }), t("demo.sample.n", { n: i + 1 })))))
    : h("p", {}, emptyBadge());

  /* Pemilih model */
  const select = h("select", { id: "mdl", onchange: () => { choice = select.value; resetResults(); } },
    [["auto", t("demo.mode.auto")], ["compare", t("demo.mode.compare")], ...models.map((m) => [m.id, mname(m)])]
      .map(([value, label]) => h("option", { value, selected: value === choice }, label)));
  const picker = h("div", { class: "field" }, h("label", { for: "mdl" }, t("demo.model.label")), select);

  const runBtn = h("button", { class: "btn btn--primary btn--lg", type: "button", style: "width:100%;margin-top:16px", disabled: true, onclick: run }, t("demo.run"));

  const stageImg = h("img", { alt: t("demo.preview.alt") });
  const camHolder = h("div", { class: "stage__cam" });
  const stage = h("div", { class: "stage show-cam", hidden: true }, stageImg, camHolder, h("div", { class: "scan" }));

  const input = h("section", { class: "card panel reveal" },
    h("h2", {}, t("demo.input.title")), drop, camBtn,
    h("p", { class: "muted", style: "margin:16px 0 0" }, t("demo.samples"), " ", samplesDummy ? dummyBadge() : null), thumbs,
    picker, runBtn, status, prog, stage);

  /* ---------- Panel hasil ---------- */
  const modelsBox = h("div", { class: "models" });
  const camToggle = h("button", { class: "btn btn--outline", type: "button", "aria-pressed": "true", onclick: () => {
    const on = stage.classList.toggle("show-cam");
    camToggle.setAttribute("aria-pressed", String(on));
  } }, t("demo.cam.toggle"));
  const camNote = h("p", {}, "");
  const camBar = h("div", { class: "cam-bar", hidden: true }, camToggle, camNote);
  const userBox = h("article", { class: "card ucard", hidden: true });

  const results = h("section", { class: "panel reveal" },
    h("h2", {}, t("demo.result.title")), userBox, modelsBox, camBar);

  /* Kartu yang ditampilkan menurut pilihan. */
  function plan() {
    if (choice === "auto") return [{ model: best.kd }];
    if (choice === "compare") return [["teacher", best.teacher], ["kd", best.kd], ["base", best.base]]
      .filter(([, m]) => m).map(([k, model]) => ({ model, role: t("demo.best." + k) }));
    return [{ model: byId[choice], role: mname(byId[choice]) }];
  }
  const newCard = (slot) => { slot.el = h("article", { class: "card mcard" }); return slot; };
  const headOf = (slot, ...extra) => h("div", { class: "mcard__head" }, h("span", { class: "mcard__role" }, slot.role), ...extra);

  function resetResults() {
    const simple = choice === "auto";
    modelsBox.hidden = simple;
    userBox.hidden = !simple;
    camBar.hidden = true;
    camHolder.replaceChildren();
    userBox.replaceChildren(h("p", { class: "empty" }, t("demo.result.empty")));
    modelsBox.replaceChildren(...(simple ? [] : plan().map(newCard).map((slot) => {
      slot.el.append(headOf(slot), h("p", { class: "empty" }, t("demo.result.empty")));
      return slot.el;
    })));
  }

  /* Mode default: hanya kelas hasil. */
  function fillUser(res, m) {
    const key = m.labels[argmax(res.probs)], [ic, tone] = CLASS_STYLE[key];
    userBox.replaceChildren(
      h("div", { class: `pred pred--${tone} pred--big` }, icon(ic),
        h("div", {}, h("small", {}, t("demo.user.result")), h("strong", {}, t("class." + key)))),
      h("p", { class: "muted", style: "margin:12px 0 0" }, t("demo.user.advice")),
      ...(modelState(m) === "dummy" && CONFIG.showDummyBadge ? [h("p", {}, dummyBadge())] : []));
  }

  function fillCard(slot, res) {
    const m = slot.model, r = metricOf[m.id];
    const bi = argmax(res.probs), key = m.labels[bi], [ic, tone] = CLASS_STYLE[key];
    const rows = [[t("demo.time"), t("demo.ms", { n: fmtNum(res.ms, 0) })], [t("demo.params"), formatParams(m.params)]];
    if (m.sizeMB != null) rows.push([t("demo.size"), fmtNum(m.sizeMB, 1) + " MB"]);
    ["accuracy", "f1", "auc"].forEach((k) => { if (r?.[k]) rows.push([t("metric." + k), pct(r[k].mean)]); });

    slot.el.classList.remove("in");
    slot.el.replaceChildren(
      headOf(slot, stateBadge(modelState(m))),
      ...(mname(m) !== slot.role ? [h("h3", {}, mname(m))] : []),
      h("div", { class: `pred pred--${tone}` }, icon(ic),
        h("div", {}, h("small", {}, t("demo.pred")), h("strong", {}, t("class." + key)),
          h("small", {}, t("demo.conf") + " " + pct(res.probs[bi])))),
      h("div", {}, m.labels.map((k, i) => h("div", { class: "bar" },
        h("span", { class: "bar__name" }, t("class." + k)),
        h("div", { class: "bar__track" }, h("div", { class: "bar__fill", style: `--v:${res.probs[i].toFixed(3)}` })),
        h("span", { class: "bar__val" }, pct(res.probs[i]))))),
      h("dl", { class: "meta" }, rows.flatMap(([a, b]) => [h("dt", {}, a), h("dd", {}, b)])));
    requestAnimationFrame(() => requestAnimationFrame(() => slot.el.classList.add("in")));
  }

  /* ---------- Memilih gambar ---------- */
  function setImage(img) {
    if (cur) URL.revokeObjectURL(cur.url);
    cur = img;
    stageImg.src = img.url;
    stage.style.setProperty("--ar", (img.width / img.height).toFixed(4));
    stage.hidden = false;
    runBtn.disabled = false;
    resetResults();
    setStatus(t("demo.status.ready"));
  }

  async function pickFile(file) {
    if (!file || busy) return;
    if (!file.type.startsWith("image/")) return setStatus(t("demo.status.badfile"), true);
    if (file.size > MAX_FILE_MB * 1024 * 1024) return setStatus(t("demo.status.toobig"), true);
    setStatus(t("demo.status.resizing"));
    try { setImage({ ...(await loadForPreview(file, CONFIG.maxPreviewPx)), sample: null }); }
    catch { setStatus(t("demo.status.error"), true); }
  }

  async function pickSample(sample) {
    if (busy) return;
    setStatus(t("demo.status.resizing"));
    try { setImage({ ...(await loadForPreview(sample.image, CONFIG.maxPreviewPx)), sample }); run(); }
    catch { setStatus(t("demo.status.error"), true); }
  }

  /* ---------- Grad-CAM dari model (jika model mengeluarkan "cam") ---------- */
  function drawCam(cam) {
    const dims = cam.dims, H = dims[dims.length - 2], W = dims[dims.length - 1];
    const vals = cam.data.slice(-H * W);
    const lo = Math.min(...vals), hi = Math.max(...vals) || 1;
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const ctx = c.getContext("2d"), img = ctx.createImageData(W, H);
    const clamp = (x) => Math.max(0, Math.min(1, x));
    vals.forEach((v, i) => {
      const p = (v - lo) / (hi - lo || 1); // skala jet sederhana: biru, hijau, kuning, merah
      img.data.set([255 * clamp(1.5 - Math.abs(4 * p - 3)), 255 * clamp(1.5 - Math.abs(4 * p - 2)), 255 * clamp(1.5 - Math.abs(4 * p - 1)), 255 * Math.pow(p, 0.8)], i * 4);
    });
    ctx.putImageData(img, 0, 0);
    camHolder.replaceChildren(c);
  }

  /* ---------- Menjalankan analisis ---------- */
  function setBusy(on) {
    busy = on; runBtn.disabled = on; select.disabled = on;
  }

  async function run() {
    if (!cur || busy) return;
    setBusy(true);
    stage.classList.add("is-scanning");
    resetResults();
    const t0 = performance.now();
    const simple = choice === "auto";
    const slots = plan();
    if (!simple) {
      slots.forEach(newCard);
      modelsBox.replaceChildren(...slots.map((x) => x.el));
    }
    let cam = null;
    try {
      prog.hidden = false; prog.max = Math.max(1, slots.length); prog.value = 0;
      for (let i = 0; i < slots.length; i++) {
        const slot = slots[i], m = slot.model;
        if (!m || modelState(m) === "empty") {
          if (simple) userBox.replaceChildren(h("p", {}, emptyBadge()));
          else slot.el.replaceChildren(headOf(slot), h("p", {}, emptyBadge()));
          continue;
        }
        const real = modelState(m) === "final";
        const step = t("demo.step", { i: i + 1, n: slots.length });
        setStatus(simple ? t("demo.status.simple") : `${step} ${t("demo.status.loading", { name: mname(m) })}`);
        await client.load({ id: m.id, url: real ? new URL(`models/${m.file}?v=${encodeURIComponent(m.version || 1)}`, location.href).href : null, ortBase, threads: perf.threads });
        setStatus(simple ? t("demo.status.simple") : `${step} ${t("demo.status.running", { name: mname(m) })}`);
        const res = await client.run(toTensor(cur.canvas, m), m.inputSize);
        await client.release(); // satu model di memori pada satu waktu
        if (real || CONFIG.logDummyUsage) logUsage({ model: m.id, cls: m.labels[argmax(res.probs)], ms: res.ms });
        if (simple) fillUser(res, m);
        else fillCard(slot, res);
        cam = res.cam || cam;
        prog.value = i + 1;
      }

      camHolder.replaceChildren();
      camBar.hidden = simple;
      if (!simple && cur.sample && cur.sample.cam) {
        camHolder.append(h("img", { src: cur.sample.cam, alt: "" }));
        camNote.textContent = t("demo.cam.hint"); camToggle.hidden = false;
      } else if (!simple && cam) {
        drawCam(cam);
        camNote.textContent = t("demo.cam.hint"); camToggle.hidden = false;
      } else {
        camNote.textContent = t("demo.cam.na"); camToggle.hidden = true;
      }
      setStatus(t("demo.status.done", { s: fmtNum((performance.now() - t0) / 1000, 1) }));
      if (results.getBoundingClientRect().top > window.innerHeight * 0.6) {
        results.scrollIntoView({ behavior: perf.reduced ? "auto" : "smooth", block: "start" });
      }
    } catch (err) {
      console.error(err);
      client.terminate();
      setStatus(t("demo.status.error"), true);
    } finally {
      setBusy(false); prog.hidden = true;
      stage.classList.remove("is-scanning");
    }
  }

  /* ---------- Panduan, FAQ, disclaimer ---------- */
  const how = h("section", { class: "block reveal" }, h("h2", {}, t("demo.how.title")),
    h("ol", { class: "steps" }, ["1", "2", "3"].map((n) => h("li", {}, h("div", {}, h("strong", {}, t(`demo.how.${n}.t`)), h("span", { class: "muted" }, t(`demo.how.${n}.d`)))))));
  const faq = h("section", { class: "block reveal" }, h("h2", {}, t("demo.faq.title")),
    ["1", "2", "3", "4", "5"].map((n) => h("details", {}, h("summary", {}, t(`demo.faq.${n}.q`)), h("p", {}, t(`demo.faq.${n}.a`)))));

  resetResults();
  root.append(h("div", { class: "wrap" },
    h("div", { class: "page-head reveal" }, h("h1", {}, t("demo.title")), h("p", {}, t("demo.intro"))),
    h("div", { class: "demo" }, input, results),
    h("div", { class: "notice reveal", style: "margin-top:20px" }, h("strong", {}, t("demo.disclaimer"))),
    offlineCard(reg, sampleData), how, faq));

  return () => { client.terminate(); if (cur) URL.revokeObjectURL(cur.url); };
}