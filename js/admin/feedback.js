/* Kotak masukan dari guest: filter, ubah status, hapus, ekspor CSV. Isi pesan tidak pernah masuk log audit. */
import { h } from "../lib/dom.js";
import { t } from "../i18n.js";
import { fmtDate, statusLine, toCSV, download, confirmButton, skeleton } from "./ui.js";

const STATUSES = ["baru", "dibaca", "selesai"], CATS = ["saran", "masalah", "lainnya"];

export default async function render(el, ctx) {
  const { client } = ctx;
  const [msg, say] = statusLine();
  const list = h("div", { class: "fblist" });
  const count = h("p", { class: "muted" });
  let all = [], users = {};

  const stSel = h("select", { id: "f-st", onchange: paint }, [h("option", { value: "" }, t("admin.fb.all")), ...STATUSES.map((s) => h("option", { value: s }, t("feedback.st." + s)))]);
  const catSel = h("select", { id: "f-cat", onchange: paint }, [h("option", { value: "" }, t("admin.fb.all")), ...CATS.map((c) => h("option", { value: c }, t("feedback.cat." + c)))]);

  async function load() {
    list.replaceChildren(skeleton(120));
    const { data, error } = await client.from("feedback").select("*").order("created_at", { ascending: false }).limit(300);
    if (error) { list.replaceChildren(h("p", { class: "status is-error" }, t("admin.needsql")), h("small", { class: "muted" }, error.message)); return; }
    all = data;
    const ids = [...new Set(data.map((r) => r.user_id))];
    users = {};
    if (ids.length) ((await client.from("profiles").select("id,nama,email").in("id", ids)).data || []).forEach((p) => { users[p.id] = p; });
    paint();
  }

  function paint() {
    const rows = all.filter((r) => (!stSel.value || r.status === stSel.value) && (!catSel.value || r.category === catSel.value));
    count.textContent = t("admin.fb.count", { n: rows.length, total: all.length });
    if (!rows.length) { list.replaceChildren(h("p", { class: "empty" }, t("admin.fb.empty"))); return; }
    list.replaceChildren(...rows.map((r) => {
      const u = users[r.user_id] || {};
      const sel = h("select", { "aria-label": t("admin.users.status"), onchange: async (e) => {
        const { error } = await client.from("feedback").update({ status: e.target.value }).eq("id", r.id);
        if (error) { say(t("admin.err"), "err"); e.target.value = r.status; return; }
        r.status = e.target.value; say(t("admin.saved"), "ok");
      } }, STATUSES.map((s) => h("option", { value: s, selected: s === r.status }, t("feedback.st." + s))));
      return h("article", { class: "card fb" },
        h("div", { class: "mcard__head" },
          h("strong", {}, u.nama || "-"), h("span", { class: "muted" }, u.email || "-"),
          h("span", { class: "badge badge--solid" }, t("feedback.cat." + r.category)), h("span", { class: "muted" }, fmtDate(r.created_at))),
        h("p", { class: "fb__msg" }, r.message),
        h("div", { class: "ctl" }, sel,
          confirmButton({ label: t("admin.users.delete"), yes: t("admin.fb.delete.yes"), cancel: t("profile.delete.cancel"), onConfirm: async () => {
            const { error } = await client.from("feedback").delete().eq("id", r.id);
            if (error) return say(t("admin.err"), "err");
            all = all.filter((x) => x.id !== r.id); say(t("admin.saved"), "ok"); paint();
          } })));
    }));
  }

  function exportCSV() {
    const rows = all.map((r) => [r.created_at, (users[r.user_id] || {}).email || "", (users[r.user_id] || {}).nama || "", r.category, r.status, r.message]);
    download("masukan.csv", toCSV(["waktu", "email", "nama", "kategori", "status", "pesan"], rows), "text/csv;charset=utf-8");
  }

  el.append(h("h2", {}, t("admin.fb.title")), h("p", { class: "muted" }, t("admin.fb.note")),
    h("div", { class: "form-grid", style: "max-width:520px" },
      h("div", { class: "field" }, h("label", { for: "f-st" }, t("admin.users.status")), stSel),
      h("div", { class: "field" }, h("label", { for: "f-cat" }, t("feedback.cat")), catSel)),
    h("div", { class: "row" }, h("button", { class: "btn btn--outline", type: "button", onclick: exportCSV }, t("results.export")),
      h("button", { class: "btn btn--outline", type: "button", onclick: load }, t("admin.refresh"))),
    count, msg, list);
  await load();
}
