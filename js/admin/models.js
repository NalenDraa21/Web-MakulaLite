/*
  Kelola model. Berkas ONNX tetap ditaruh di repo (GitHub Pages tidak menerima unggahan dari browser).
  Panel ini mengatur apa yang tampil di demo lewat tabel model_settings, mengecek berkas model ada atau tidak,
  menampilkan riwayat dari log audit, dan membuat entri registry untuk model baru.
  Setiap perubahan di model_settings dicatat otomatis oleh trigger di database.
*/
import { h } from "../lib/dom.js";
import { t, fmtNum } from "../i18n.js";
import { loadJSON } from "../lib/data.js";
import { mname } from "../lib/format.js";
import { invalidateRemote } from "../lib/registry.js";
import { fmtDate, errText } from "./ui.js";

async function checkFile(m) {
  if (!m.file) return { kind: "na" };
  try {
    const r = await fetch(`models/${m.file}`, { method: "HEAD", cache: "no-store" });
    if (!r.ok) return { kind: "missing" };
    return { kind: "ok", mb: (Number(r.headers.get("content-length")) || 0) / 1048576 };
  } catch { return { kind: "missing" }; }
}

export default async function render(el, ctx) {
  const { client, profile } = ctx;
  const base = await loadJSON("models/registry.json");
  const { data: ovs, error } = await client.from("model_settings").select("*");
  if (error) { el.append(h("p", { class: "status is-error" }, t("admin.needsql")), h("small", { class: "muted" }, error.message)); return; }
  const ovMap = Object.fromEntries(ovs.map((o) => [o.model_id, o]));
  const files = await Promise.all(base.models.map(checkFile));

  const histBody = h("tbody");
  async function loadHistory() {
    const { data } = await client.from("audit_log").select("*").eq("entity", "model").order("created_at", { ascending: false }).limit(30);
    histBody.replaceChildren(...(data || []).map((r) => h("tr", {},
      h("th", { scope: "row" }, fmtDate(r.created_at)),
      h("td", { "data-label": t("admin.hist.admin") }, r.admin_email || "-"),
      h("td", { "data-label": t("results.col.model") }, r.target || "-"),
      h("td", { "data-label": t("admin.hist.action") }, r.action),
      h("td", { "data-label": t("admin.hist.detail") }, r.detail || "-"))));
    if (!data || !data.length) histBody.replaceChildren(h("tr", {}, h("td", { colspan: 5 }, t("admin.hist.empty"))));
  }

  function row(m, ov, chk) {
    const cur = { enabled: ov ? ov.enabled !== false : true, status: (ov && ov.status) || m.status, version: (ov && ov.version) || m.version };
    const cb = h("input", { type: "checkbox", checked: cur.enabled, id: "en-" + m.id });
    const sel = h("select", { "aria-label": t("admin.models.status") }, ["dummy", "active"].map((s) => h("option", { value: s, selected: s === cur.status }, s)));
    const ver = h("input", { type: "text", value: cur.version, "aria-label": t("admin.models.version") });
    const msg = h("span", { class: "row-msg", role: "status" });
    const say = (text, bad) => { msg.textContent = text; msg.style.color = bad ? "var(--bad)" : "var(--ok)"; };

    async function save() {
      const next = { enabled: cb.checked, status: sel.value, version: ver.value.trim() || m.version };
      if (next.status === "active" && m.file && chk.kind !== "ok") return say(t("admin.models.needfile"), true);
      if (next.enabled === cur.enabled && next.status === cur.status && next.version === cur.version) return say(t("admin.models.nochange"));
      const { error: e } = await client.from("model_settings").upsert({ model_id: m.id, ...next, updated_at: new Date().toISOString(), updated_by: profile.id });
      if (e) { console.error(e); return say(t("admin.err"), true); }
      Object.assign(cur, next); invalidateRemote();
      say(t("admin.saved")); await loadHistory();
    }

    const fileText = chk.kind === "na" ? t("admin.models.nofile") : chk.kind === "ok" ? `${m.file} (${fmtNum(chk.mb, 1)} MB)` : `${m.file}: ${t("admin.models.missing")}`;
    return h("tr", {},
      h("th", { scope: "row" }, mname(m)),
      h("td", { "data-label": t("admin.models.role") }, m.role),
      h("td", { "data-label": t("admin.models.status") }, sel),
      h("td", { "data-label": t("admin.models.shown") }, h("label", { class: "switch", for: "en-" + m.id }, cb, t("admin.models.show"))),
      h("td", { "data-label": t("admin.models.version") }, ver),
      h("td", { "data-label": t("admin.models.file") }, fileText),
      h("td", { "data-label": t("admin.users.actions") }, h("div", { class: "ctl" }, h("button", { class: "btn btn--outline", type: "button", onclick: save }, t("admin.save")), msg)));
  }

  const heads = ["results.col.model", "admin.models.role", "admin.models.status", "admin.models.shown", "admin.models.version", "admin.models.file", "admin.users.actions"].map((k) => h("th", { scope: "col" }, t(k)));
  const table = h("table", { class: "dt" }, h("thead", {}, h("tr", {}, heads)), h("tbody", {}, base.models.map((m, i) => row(m, ovMap[m.id], files[i]))));

  /* ----- Tambah atau ganti model: membuat entri registry ----- */
  const f = {};
  const field = (key, label, input) => { f[key] = input; return h("div", { class: "field" }, h("label", { for: "g-" + key }, label), input); };
  const txt = (key, label, val = "") => field(key, label, h("input", { id: "g-" + key, type: "text", value: val }));
  const out = h("pre", { class: "pre", hidden: true });
  const steps = h("ol", { hidden: true }, ["1", "2", "3", "4", "5"].map((n) => h("li", {}, t("admin.gen.step." + n))));
  const gMsg = h("p", { class: "status", role: "status" });
  let entry = null;

  function build() {
    const id = f.id.value.trim();
    if (!/^[a-z0-9-]+$/.test(id)) { gMsg.textContent = t("admin.gen.badid"); gMsg.className = "status is-error"; return; }
    const role = f.role.value, variant = f.variant.value.trim() || "baseline";
    entry = {
      id, name: { id: f.nameId.value.trim() || id, en: f.nameEn.value.trim() || id }, role, variant,
      kd: role === "student" && variant !== "baseline", file: role === "teacher" ? null : f.file.value.trim() || `${id}.onnx`,
      precomputed: role === "teacher", inputSize: Number(f.size.value) || 224,
      normalization: base.models[0].normalization, labels: base.labels, status: "dummy", version: f.version.value.trim() || "0.0.1",
      params: Number(f.params.value) || 0, sizeMB: role === "teacher" ? null : Number(f.mb.value) || 0, quant: role === "teacher" ? null : f.quant.value || null, camSupported: false,
    };
    out.textContent = JSON.stringify(entry, null, 2);
    out.hidden = steps.hidden = false; gMsg.textContent = ""; gMsg.className = "status";
  }

  const gen = h("section", { class: "card admin-section" },
    h("h2", {}, t("admin.gen.title")), h("p", { class: "muted" }, t("admin.gen.intro")),
    h("div", { class: "form-grid" },
      txt("id", t("admin.gen.id"), "k5"), txt("nameId", t("admin.gen.nameid")), txt("nameEn", t("admin.gen.nameen")),
      field("role", t("admin.models.role"), h("select", { id: "g-role" }, ["student", "teacher"].map((r) => h("option", { value: r }, r)))),
      txt("variant", t("admin.gen.variant"), "k5"), txt("file", t("admin.models.file")), txt("size", t("admin.gen.size"), "224"), txt("version", t("admin.models.version"), "1.0.0"),
      txt("params", t("demo.params")), txt("mb", t("demo.size")),
      field("quant", t("admin.gen.quant"), h("select", { id: "g-quant" }, ["int8", "fp16", "fp32"].map((q) => h("option", { value: q }, q))))),
    h("div", { class: "row" },
      h("button", { class: "btn btn--primary", type: "button", onclick: build }, t("admin.gen.make")),
      h("button", { class: "btn btn--outline", type: "button", onclick: async () => { if (!entry) return; try { await navigator.clipboard.writeText(out.textContent); gMsg.textContent = t("admin.gen.copied"); gMsg.className = "status is-ok"; } catch { gMsg.textContent = t("admin.err"); gMsg.className = "status is-error"; } } }, t("admin.gen.copy")),
      h("button", { class: "btn btn--outline", type: "button", onclick: async () => {
        if (!entry) return;
        const { error: e } = await client.rpc("admin_log", { p_entity: "model", p_action: "add_or_replace", p_target: entry.id, p_detail: `versi ${entry.version}, berkas ${entry.file || "-"}` });
        if (e) { gMsg.textContent = errText(e); gMsg.className = "status is-error"; return; }
        gMsg.textContent = t("admin.saved"); gMsg.className = "status is-ok"; await loadHistory();
      } }, t("admin.gen.log"))),
    gMsg, out, steps);

  const hist = h("section", { class: "admin-section" }, h("h2", {}, t("admin.hist.title")),
    h("div", { class: "table-wrap" }, h("table", { class: "dt" },
      h("thead", {}, h("tr", {}, ["admin.hist.time", "admin.hist.admin", "results.col.model", "admin.hist.action", "admin.hist.detail"].map((k) => h("th", { scope: "col" }, t(k))))), histBody)));

  el.append(
    h("section", { class: "admin-section" }, h("h2", {}, t("admin.models.title")), h("p", { class: "muted" }, t("admin.models.note")), h("div", { class: "table-wrap" }, table)),
    gen, hist);
  await loadHistory();
}
