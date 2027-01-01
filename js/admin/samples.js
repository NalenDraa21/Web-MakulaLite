/*
  Kelola gambar contoh. Berkas gambar dan samples.json tetap ada di repo.
  Di sini admin bisa menyembunyikan atau menampilkan tiap gambar di demo (tabel sample_settings),
  dan membuat berkas serta entri samples.json untuk gambar baru lengkap dengan prediksi teacher prahitungnya.
*/
import { h } from "../lib/dom.js";
import { t, fmtNum } from "../i18n.js";
import { loadJSON } from "../lib/data.js";
import { loadForPreview } from "../lib/image.js";
import { invalidateRemote } from "../lib/registry.js";
import { download, statusLine } from "./ui.js";
import { pct } from "../lib/format.js";

export default async function render(el, ctx) {
  const { client, profile, reg } = ctx;
  const data = await loadJSON("samples/samples.json");
  const { data: ovs, error } = await client.from("sample_settings").select("*");
  if (error) { el.append(h("p", { class: "status is-error" }, t("admin.needsql")), h("small", { class: "muted" }, error.message)); return; }
  const off = new Set(ovs.filter((o) => o.enabled === false).map((o) => o.sample_id));
  const labels = reg.labels;
  const [msg, say] = statusLine();

  /* ----- Daftar gambar yang ada ----- */
  const body = h("tbody", {}, data.samples.map((s) => {
    const probs = (s.teacher && s.teacher.probs) || [];
    const best = probs.length ? probs.indexOf(Math.max(...probs)) : -1;
    const cb = h("input", { type: "checkbox", id: "sm-" + s.id, checked: !off.has(s.id), onchange: async () => {
      const { error: e } = await client.from("sample_settings").upsert({ sample_id: s.id, enabled: cb.checked, updated_at: new Date().toISOString(), updated_by: profile.id });
      if (e) { cb.checked = !cb.checked; return say(t("admin.err"), "err"); }
      invalidateRemote(); say(t("admin.saved"), "ok");
    } });
    return h("tr", {},
      h("th", { scope: "row" }, h("img", { src: s.image, alt: "", width: 56, height: 56, style: "border-radius:8px;object-fit:cover;vertical-align:middle;margin-right:10px" }), s.id),
      h("td", { "data-label": t("admin.samples.truth") }, s.truth ? t("class." + s.truth) : "-"),
      h("td", { "data-label": t("admin.samples.teacher") }, best >= 0 ? `${t("class." + labels[best])} (${pct(probs[best])})` : "-"),
      h("td", { "data-label": t("demo.cam.title") }, s.cam ? t("admin.samples.yes") : t("admin.samples.no")),
      h("td", { "data-label": t("admin.models.shown") }, h("label", { class: "switch", for: "sm-" + s.id }, cb, t("admin.models.show"))));
  }));
  const list = h("section", { class: "admin-section" }, h("h2", {}, t("admin.samples.title")), h("p", { class: "muted" }, t("admin.samples.note")),
    h("div", { class: "table-wrap" }, h("table", { class: "dt" },
      h("thead", {}, h("tr", {}, ["admin.samples.id", "admin.samples.truth", "admin.samples.teacher", "demo.cam.title", "admin.models.shown"].map((k) => h("th", { scope: "col" }, t(k))))), body)), msg);

  /* ----- Tambah gambar baru ----- */
  let img = null, entry = null;
  const nextId = "s" + (data.samples.length + 1);
  const idIn = h("input", { id: "ns-id", type: "text", value: nextId });
  const truthSel = h("select", { id: "ns-truth" }, [h("option", { value: "" }, "-"), ...labels.map((k) => h("option", { value: k }, t("class." + k)))]);
  const probIns = labels.map((k, i) => h("input", { id: "ns-p" + i, type: "text", inputmode: "decimal", placeholder: i === 0 ? "0.90" : "0.05" }));
  const fileIn = h("input", { id: "ns-file", type: "file", accept: "image/*" });
  const preview = h("img", { alt: "", style: "max-width:200px;border-radius:12px;display:none" });
  const out = h("pre", { class: "pre", hidden: true });
  const [gmsg, gsay] = statusLine();
  const dl = h("div", { class: "row", hidden: true });

  fileIn.addEventListener("change", async () => {
    if (!fileIn.files[0]) return;
    try { img = await loadForPreview(fileIn.files[0], 512); preview.src = img.url; preview.style.display = "block"; gsay(""); }
    catch { gsay(t("demo.status.error"), "err"); }
  });

  async function make() {
    const id = idIn.value.trim();
    if (!/^[a-z0-9-]+$/.test(id)) return gsay(t("admin.gen.badid"), "err");
    if (data.samples.some((s) => s.id === id)) return gsay(t("admin.samples.dupe"), "err");
    if (!img) return gsay(t("admin.samples.nofile"), "err");
    const raw = probIns.map((i) => Number(String(i.value).replace(",", ".")));
    if (raw.some((v) => !Number.isFinite(v) || v < 0) || raw.reduce((a, b) => a + b, 0) <= 0) return gsay(t("admin.samples.badprob"), "err");
    const sum = raw.reduce((a, b) => a + b, 0), probs = raw.map((v) => Math.round((v / sum) * 10000) / 10000);
    entry = { id, image: `samples/${id}.jpg`, cam: null, ...(truthSel.value ? { truth: truthSel.value } : {}), teacher: { probs, ms: null } };
    out.textContent = JSON.stringify(entry, null, 2); out.hidden = false;
    const blob = await new Promise((r) => img.canvas.toBlob(r, "image/jpeg", 0.88));
    const next = { ...data, samples: [...data.samples, entry] };
    dl.replaceChildren(
      h("button", { class: "btn btn--outline", type: "button", onclick: () => download(`${id}.jpg`, blob) }, t("admin.samples.dl.img", { name: `${id}.jpg` })),
      h("button", { class: "btn btn--outline", type: "button", onclick: () => download("samples.json", JSON.stringify(next, null, 2), "application/json") }, t("admin.samples.dl.json")),
      h("button", { class: "btn btn--outline", type: "button", onclick: async () => {
        const { error: e } = await client.rpc("admin_log", { p_entity: "sample", p_action: "add", p_target: id, p_detail: `probabilitas teacher ${probs.join(", ")}` });
        gsay(e ? t("admin.err") : t("admin.saved"), e ? "err" : "ok");
      } }, t("admin.gen.log")));
    dl.hidden = false; gsay(`${t("admin.samples.ready")} (${fmtNum(sum, 2)})`, "ok");
  }

  const add = h("section", { class: "card admin-section" },
    h("h2", {}, t("admin.samples.add")), h("p", { class: "muted" }, t("admin.samples.add.intro")),
    h("p", { class: "notice" }, t("admin.samples.warn")),
    h("div", { class: "form-grid" },
      h("div", { class: "field" }, h("label", { for: "ns-file" }, t("admin.samples.file")), fileIn),
      h("div", { class: "field" }, h("label", { for: "ns-id" }, t("admin.samples.id")), idIn),
      h("div", { class: "field" }, h("label", { for: "ns-truth" }, t("admin.samples.truth")), truthSel),
      ...labels.map((k, i) => h("div", { class: "field" }, h("label", { for: "ns-p" + i }, `${t("admin.samples.prob")} ${t("class." + k)}`), probIns[i]))),
    preview,
    h("div", { class: "row" }, h("button", { class: "btn btn--primary", type: "button", onclick: make }, t("admin.samples.make"))),
    gmsg, out, dl,
    h("ol", {}, ["1", "2", "3", "4"].map((n) => h("li", {}, t("admin.samples.step." + n)))));

  el.append(list, add);
}
