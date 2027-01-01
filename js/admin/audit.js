/* Log audit: siapa mengubah apa dan kapan. Ditulis oleh trigger dan fungsi di database, jadi tidak bisa dipalsukan dari browser. */
import { h } from "../lib/dom.js";
import { t } from "../i18n.js";
import { fmtDate, toCSV, download, ENTITIES, skeleton, statusLine, confirmButton, errText } from "./ui.js";

const PAGE = 100;

export default async function render(el, ctx) {
  const { client } = ctx;
  let rows = [], more = false, offset = 0;
  const body = h("tbody");
  const info = h("p", { class: "muted" });
  const ent = h("select", { id: "a-ent", onchange: () => reload() }, [h("option", { value: "" }, t("admin.fb.all")), ...ENTITIES.map((e) => h("option", { value: e }, t("audit.ent." + e)))]);
  const q = h("input", { id: "a-q", type: "text", placeholder: t("audit.search"), oninput: paint });
  const moreBtn = h("button", { class: "btn btn--outline", type: "button", hidden: true, onclick: () => load(true) }, t("audit.more"));

  async function load(append) {
    if (!append) { rows = []; offset = 0; body.replaceChildren(h("tr", {}, h("td", { colspan: 5 }, skeleton(40)))); }
    let query = client.from("audit_log").select("*").order("created_at", { ascending: false }).range(offset, offset + PAGE - 1);
    if (ent.value) query = query.eq("entity", ent.value);
    const { data, error } = await query;
    if (error) { body.replaceChildren(h("tr", {}, h("td", { colspan: 5 }, t("admin.needsql")))); return; }
    rows = rows.concat(data); offset += data.length; more = data.length === PAGE;
    moreBtn.hidden = !more; paint();
  }
  const reload = () => load(false);

  const visible = () => {
    const s = q.value.trim().toLowerCase();
    return s ? rows.filter((r) => [r.admin_email, r.entity, r.action, r.target, r.detail].join(" ").toLowerCase().includes(s)) : rows;
  };

  function paint() {
    const v = visible();
    info.textContent = t("audit.count", { n: v.length });
    body.replaceChildren(...(v.length ? v.map((r) => h("tr", {},
      h("th", { scope: "row" }, fmtDate(r.created_at)),
      h("td", { "data-label": t("admin.hist.admin") }, r.admin_email || t("audit.system")),
      h("td", { "data-label": t("audit.entity") }, t("audit.ent." + r.entity)),
      h("td", { "data-label": t("admin.hist.action") }, r.action),
      h("td", { "data-label": t("admin.hist.detail") }, [r.target, r.detail].filter(Boolean).join(": ") || "-"))) : [h("tr", {}, h("td", { colspan: 5 }, t("admin.hist.empty")))]));
  }

  el.append(h("h2", {}, t("audit.title")), h("p", { class: "muted" }, t("audit.note")),
    h("div", { class: "form-grid", style: "max-width:560px" },
      h("div", { class: "field" }, h("label", { for: "a-ent" }, t("audit.entity")), ent),
      h("div", { class: "field" }, h("label", { for: "a-q" }, t("audit.search")), q)),
    h("div", { class: "row" }, h("button", { class: "btn btn--outline", type: "button", onclick: () => download("log-audit.csv", toCSV(["waktu", "admin", "entitas", "aksi", "target", "detail"], visible().map((r) => [r.created_at, r.admin_email, r.entity, r.action, r.target, r.detail])), "text/csv;charset=utf-8") }, t("results.export"))),
    info,
    h("div", { class: "table-wrap" }, h("table", { class: "dt" },
      h("thead", {}, h("tr", {}, ["admin.hist.time", "admin.hist.admin", "audit.entity", "admin.hist.action", "admin.hist.detail"].map((k) => h("th", { scope: "col" }, t(k))))), body)),
    h("div", { class: "row" }, moreBtn));
  if (ctx.isSuper) {
    const [dmsg, dsay] = statusLine();
    const days = h("select", { id: "a-days" }, [30, 90, 180, 0].map((d) => h("option", { value: d }, t(d ? "audit.clear.older" : "audit.clear.all", { n: d }))));
    el.append(h("section", { class: "card admin-section", style: "margin-top:24px" },
      h("h2", {}, t("audit.clear.title")), h("p", { class: "muted" }, t("audit.clear.note")),
      h("div", { class: "field", style: "max-width:320px" }, h("label", { for: "a-days" }, t("audit.clear.range")), days),
      h("div", { class: "row" }, confirmButton({ label: t("audit.clear.btn"), yes: t("audit.clear.yes"), cancel: t("profile.delete.cancel"), onConfirm: async () => {
        const { data, error } = await client.rpc("super_clear_audit", { p_days: Number(days.value) });
        if (error) return dsay(errText(error), "err");
        dsay(t("audit.clear.done", { n: data }), "ok"); await load(false);
      } })), dmsg));
  } else {
    el.append(h("p", { class: "muted", style: "margin-top:24px" }, t("audit.clear.only")));
  }
  await load(false);
}
