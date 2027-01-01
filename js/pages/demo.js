/*
  Halaman Demo.
  Alur: pilih gambar, perkecil di browser, jalankan model satu per satu di Web Worker,
  lalu tampilkan teacher (prahitung), student tanpa KD, dan student dengan KD berdampingan.
  Pemilih model: Auto atau salah satu varian KD (K1 sampai K4).
    Auto + autoStrategy "confidence": semua varian KD dijalankan, yang keyakinannya tertinggi ditampilkan.
    Auto + autoStrategy "accuracy": hanya varian dengan akurasi tertinggi di results.json yang dijalankan.
*/
import { h } from "../lib/dom.js";
import { t, fmtNum } from "../i18n.js";
import { CONFIG } from "../../config.js";
import { perf } from "../perf.js";
import { loadJSON } from "../lib/data.js";
import { loadRegistry, loadSamples } from "../lib/registry.js";
import { loadForPreview, toTensor } from "../lib/image.js";
import { createClient } from "../lib/inferClient.js";
import { icon } from "../ui/icons.js";
import { dummyBadge, precomputedBadge } from "../ui/badge.js";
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

  const [reg, sampleData] = await Promise.all([loadRegistry(), loadSamples()]);
  const byId = Object.fromEntries(reg.models.map((m) => [m.id, m]));
  const teacher = reg.models.find((m) => m.role === "teacher");
  const baseline = reg.models.find((m) => m.role === "student" && !m.kd);
  const kdModels = reg.models.filter((m) => m.role === "student" && m.kd && m.enabled !== false);
  const ortBase = new URL("libs/ort/", location.href).href;

  const wanted = CONFIG.defaultModel === "auto" ? "auto" : (kdModels.find((m) => m.id === CONFIG.defaultModel) || {}).id;
  let choice = kdModels.length ? wanted || "auto" : null;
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

  const thumbs = h("ul", { class: "thumbs" }, sampleData.samples.map((s, i) => h("li", {},
    h("button", { class: "thumb", type: "button", onclick: () => pickSample(s) },
      h("img", { src: s.image, alt: "", width: 96, height: 96, loading: "lazy" }), t("demo.sample.n", { n: i + 1 })))));

  /* Pemilih model: Auto atau K1 sampai K4 */
  const hint = h("p", { class: "seg__hint" });
  const updateHint = () => {
    if (!choice) { hint.textContent = t("demo.disabled"); return; }
    hint.textContent = choice === "auto"
      ? t(CONFIG.autoStrategy === "accuracy" ? "demo.model.auto.accuracy" : "demo.model.auto.confidence")
      : t("demo.model.pick", { name: mname(byId[choice]) });
  };
  const options = kdModels.length ? [{ id: "auto", label: t("demo.model.auto") }, ...kdModels.map((m) => ({ id: m.id, label: m.variant.toUpperCase(), title: mname(m) }))] : [];
  const picker = h("fieldset", { class: "seg" },
    h("legend", {}, t("demo.model.label")),
    h("div", { class: "seg__row" }, options.map((o) => h("label", { class: "seg__opt", title: o.title || null },
      h("input", { type: "radio", name: "mdl", value: o.id, checked: o.id === choice, onchange: () => { choice = o.id; updateHint(); resetResults(); } }),
      h("span", {}, o.label)))),
    hint);
  updateHint();

  const runBtn = h("button", { class: "btn btn--primary btn--lg", type: "button", style: "width:100%;margin-top:16px", disabled: true, onclick: run }, t("demo.run"));

  const stageImg = h("img", { alt: t("demo.preview.alt") });
  const camHolder = h("div", { class: "stage__cam" });
  const stage = h("div", { class: "stage show-cam", hidden: true }, stageImg, camHolder, h("div", { class: "scan" }));

  const input = h("section", { class: "card panel reveal" },
    h("h2", {}, t("demo.input.title")), drop, camBtn,
    h("p", { class: "muted", style: "margin:16px 0 0" }, t("demo.samples")), thumbs,
    picker, runBtn, status, prog, stage);

  /* ---------- Panel hasil ---------- */
  const slots = [
    { key: "teacher", model: teacher, role: t("demo.role.teacher"), el: h("article", { class: "card mcard" }) },
    { key: "base", model: baseline, role: t("demo.role.student0"), el: h("article", { class: "card mcard" }) },
    { key: "kd", model: null, role: t("demo.role.student1"), el: h("article", { class: "card mcard" }) },
  ];
  const modelsBox = h("div", { class: "models" }, slots.map((s) => s.el));
  const camToggle = h("button", { class: "btn btn--outline", type: "button", "aria-pressed": "true", onclick: () => {
    const on = stage.classList.toggle("show-cam");
    camToggle.setAttribute("aria-pressed", String(on));
  } }, t("demo.cam.toggle"));
  const camNote = h("p", {}, "");
  const camBar = h("div", { class: "cam-bar", hidden: true }, camToggle, camNote);
  const autoBox = h("details", { class: "autobox card", open: true, hidden: true });
  const userBox = h("article", { class: "card ucard", hidden: true });

  const results = h("section", { class: "panel reveal" },
    h("h2", {}, t("demo.result.title")), userBox, modelsBox, autoBox, camBar);

  function resetResults() {
    slots[1].model = (choice && choice !== "auto" && byId[byId[choice].baseline]) || baseline;
    slots[2].model = choice && choice !== "auto" ? byId[choice] : null;
    slots[2].role = t(choice === "auto" ? "demo.role.auto" : "demo.role.student1");
    slots.forEach((s) => s.el.replaceChildren(
      h("div", { class: "mcard__head" }, h("span", { class: "mcard__role" }, s.role)),
      h("p", { class: "empty" }, t("demo.result.empty"))));
    camHolder.replaceChildren();
    camBar.hidden = true;
    autoBox.hidden = true;
    const simple = choice === "auto";
    modelsBox.hidden = simple;
    userBox.hidden = !simple;
    userBox.replaceChildren(h("p", { class: "empty" }, t("demo.result.empty")));
  }

  /* Tampilan untuk pengguna biasa (mode Auto): hanya hasil dan artinya. */
  function fillUser(res, m) {
    const bi = argmax(res.probs), key = m.labels[bi], [ic, tone] = CLASS_STYLE[key];
    userBox.replaceChildren(
      h("div", { class: `pred pred--${tone} pred--big` }, icon(ic),
        h("div", {}, h("small", {}, t("demo.user.result")), h("strong", {}, t("class." + key)),
          h("small", {}, t("demo.conf") + " " + pct(res.probs[bi])))),
      h("p", { style: "margin:14px 0 0" }, t("class.desc." + key)),
      h("p", { class: "muted", style: "margin:8px 0 0" }, t("demo.user.advice")),
      ...(m.status === "dummy" && CONFIG.showDummyBadge ? [h("p", {}, dummyBadge())] : []));
  }

  function fillDisabled(slot) {
    slot.el.replaceChildren(
      h("div", { class: "mcard__head" }, h("span", { class: "mcard__role" }, slot.role)),
      h("p", { class: "muted" }, t("demo.disabled")));
  }

  function fillCard(slot, res, { precomputed = false, best = false } = {}) {
    const m = slot.model;
    const bi = argmax(res.probs);
    const key = m.labels[bi], [ic, tone] = CLASS_STYLE[key];
    const meta = [];
    if (res.ms != null) meta.push(h("dt", {}, t("demo.time")), h("dd", {}, t("demo.ms", { n: fmtNum(res.ms, 0) })));
    meta.push(h("dt", {}, t("demo.params")), h("dd", {}, formatParams(m.params)));
    if (m.sizeMB != null) meta.push(h("dt", {}, t("demo.size")), h("dd", {}, fmtNum(m.sizeMB, 1) + " MB"));

    slot.el.classList.remove("in");
    slot.el.replaceChildren(
      h("div", { class: "mcard__head" }, h("span", { class: "mcard__role" }, slot.role),
        best ? h("span", { class: "badge badge--solid" }, t("demo.best")) : null,
        precomputed ? precomputedBadge() : null, m.status === "dummy" ? dummyBadge() : null),
      ...(mname(m) !== slot.role ? [h("h3", {}, mname(m))] : []),
      h("div", { class: `pred pred--${tone}` }, icon(ic),
        h("div", {}, h("small", {}, t("demo.pred")), h("strong", {}, t("class." + key)),
          h("small", {}, t("demo.conf") + " " + pct(res.probs[bi])))),
      h("div", {}, m.labels.map((k, i) => h("div", { class: "bar" },
        h("span", { class: "bar__name" }, t("class." + k)),
        h("div", { class: "bar__track" }, h("div", { class: "bar__fill", style: `--v:${res.probs[i].toFixed(3)}` })),
        h("span", { class: "bar__val" }, pct(res.probs[i]))))),
      h("dl", { class: "meta" }, meta));
    requestAnimationFrame(() => requestAnimationFrame(() => slot.el.classList.add("in")));
  }

  /* Tabel semua varian KD yang dijalankan pada mode Auto. */
  function renderAuto(runs, best) {
    const rows = [...runs].sort((a, b) => Math.max(...b.res.probs) - Math.max(...a.res.probs));
    autoBox.replaceChildren(
      h("summary", {}, t("demo.auto.title")),
      h("div", { class: "table-wrap" }, h("table", { class: "dt" },
        h("thead", {}, h("tr", {}, [t("results.col.model"), t("demo.pred"), t("demo.conf"), t("demo.time")].map((x) => h("th", { scope: "col" }, x)))),
        h("tbody", {}, rows.map((r) => {
          const key = r.model.labels[argmax(r.res.probs)];
          return h("tr", { class: r === best ? "is-best" : null },
            h("th", { scope: "row" }, mname(r.model), r === best ? h("span", { class: "badge badge--solid", style: "margin-left:8px" }, t("demo.best")) : null),
            h("td", { "data-label": t("demo.pred") }, t("class." + key)),
            h("td", { "data-label": t("demo.conf") }, pct(Math.max(...r.res.probs))),
            h("td", { "data-label": t("demo.time") }, t("demo.ms", { n: fmtNum(r.res.ms, 0) })));
        })))));
    autoBox.hidden = false;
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

  /* Varian KD yang akan dijalankan menurut pilihan. */
  async function candidates() {
    if (!kdModels.length) return [];
    if (choice !== "auto") return [byId[choice]];
    if (CONFIG.autoStrategy !== "accuracy") return kdModels;
    const res = await loadJSON("data/results.json");
    const acc = Object.fromEntries(res.metrics.map((r) => [r.model, r.accuracy.mean]));
    return [[...kdModels].sort((a, b) => (acc[b.id] ?? 0) - (acc[a.id] ?? 0))[0]];
  }

  /* ---------- Menjalankan analisis ---------- */
  function setBusy(on) {
    busy = on; runBtn.disabled = on;
    picker.querySelectorAll("input").forEach((i) => { i.disabled = on; });
  }

  async function run() {
    if (!cur || busy) return;
    setBusy(true);
    stage.classList.add("is-scanning");
    resetResults();
    const t0 = performance.now();
    const runs = [];
    const simple = choice === "auto";
    let baseCam = null, best = null;
    try {
      // Teacher: hanya hasil prahitung untuk gambar contoh.
      const pre = cur.sample && cur.sample.teacher;
      if (simple) { /* mode Auto: teacher tidak ditampilkan */ }
      else if (teacher.enabled === false) fillDisabled(slots[0]);
      else if (pre) fillCard(slots[0], { probs: pre.probs, ms: pre.ms ?? null }, { precomputed: true });
      else slots[0].el.replaceChildren(
        h("div", { class: "mcard__head" }, h("span", { class: "mcard__role" }, slots[0].role)),
        h("p", { class: "muted" }, t("demo.teacher.na")));

      const jobs = [];
      if (simple) { /* mode Auto: student tanpa KD tidak dijalankan */ }
      else if (slots[1].model && slots[1].model.enabled !== false) jobs.push({ slot: slots[1], model: slots[1].model, kd: false }); else fillDisabled(slots[1]);
      const cands = await candidates();
      cands.forEach((m) => jobs.push({ slot: slots[2], model: m, kd: true }));
      if (!cands.length && simple) userBox.replaceChildren(h("p", { class: "muted" }, t("demo.disabled")));
      else if (!cands.length) fillDisabled(slots[2]);
      const auto = choice === "auto" && cands.length > 1;

      const eta = Math.max(1, Math.round(jobs.reduce((a, j) => a + 1 + (j.model.sizeMB || 5) / 15, 0)));
      prog.hidden = false; prog.max = Math.max(1, jobs.length); prog.value = 0;
      setStatus(t("demo.status.eta", { s: eta }));

      for (let i = 0; i < jobs.length; i++) {
        const { slot, model: m, kd } = jobs[i];
        const real = m.status === "active" && m.file;
        const step = t("demo.step", { i: i + 1, n: jobs.length });
        setStatus(simple ? t("demo.status.simple") : `${step} ${t("demo.status.loading", { name: mname(m) })}`);
        await client.load({ id: m.id, url: real ? new URL(`models/${m.file}?v=${encodeURIComponent(m.version || 1)}`, location.href).href : null, ortBase, threads: perf.threads });
        setStatus(simple ? t("demo.status.simple") : `${step} ${t("demo.status.running", { name: mname(m) })}`);
        const res = await client.run(toTensor(cur.canvas, m), m.inputSize);
        await client.release(); // satu model di memori pada satu waktu

        if (m.status === "active" || CONFIG.logDummyUsage) logUsage({ model: m.id, cls: m.labels[argmax(res.probs)], ms: res.ms });

        if (!kd) { fillCard(slot, res); baseCam = res.cam || baseCam; }
        else {
          runs.push({ model: m, res });
          best = runs.reduce((a, b) => (Math.max(...b.res.probs) > Math.max(...a.res.probs) ? b : a));
          slot.model = best.model;
          if (!simple) {
            fillCard(slot, best.res, { best: auto });
            if (auto) renderAuto(runs, best);
          }
        }
        prog.value = i + 1;
      }

      if (simple && best) fillUser(best.res, best.model);

      // Grad-CAM: prahitung untuk gambar contoh, dari model untuk gambar unggahan.
      const camRes = (best && best.res.cam) || baseCam;
      camHolder.replaceChildren();
      if (simple) { camBar.hidden = true; }
      else if (cur.sample && cur.sample.cam) {
        camHolder.append(h("img", { src: cur.sample.cam, alt: "" }));
        camNote.textContent = t("demo.cam.hint"); camToggle.hidden = false;
      } else if (camRes) {
        drawCam(camRes);
        camNote.textContent = t("demo.cam.hint"); camToggle.hidden = false;
      } else {
        camNote.textContent = t("demo.cam.na"); camToggle.hidden = true;
      }
      camBar.hidden = simple;
      setStatus(t("demo.status.done", { s: fmtNum((performance.now() - t0) / 1000, 1) }));
      // Di layar sempit hasil berada di bawah gambar, jadi geser ke sana.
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