/*
  Pengguna: siapa yang login dan kapan, ubah peran, blokir, hapus akun.
  Ditambah "Hapus data atas permintaan": cari pengguna, unduh salinan datanya, lalu hapus semuanya dengan alasan yang tercatat di log audit.
  Semua aksi lewat fungsi admin di server.
*/
import { h } from "../lib/dom.js";
import { t } from "../i18n.js";
import { icon } from "../ui/icons.js";
import { fmtDate, statusLine, toCSV, download, confirmButton, errText } from "./ui.js";

export default async function render(el, ctx) {
  const { client, profile } = ctx;
  const [msg, say] = statusLine();
  const body = h("tbody");
  const count = h("p", { class: "muted" });
  let all = [];

  async function act(promise) {
    const { error } = await promise;
    if (error) { console.error(error); say(errText(error), "err"); return false; }
    say(t("admin.saved"), "ok"); await load(); return true;
  }

  function row(p) {
    const self = p.id === profile.id;
    const roleSel = h("select", { disabled: self || !ctx.isSuper, "aria-label": t("profile.role"), onchange: (e) => act(client.rpc("admin_set_role", { target: p.id, new_role: e.target.value })) },
      ["guest", "admin", "super_admin"].map((r) => h("option", { value: r, selected: r === p.role }, t("profile.role." + r))));
    const actions = h("div", { class: "ctl" });
    if (self) actions.append(h("span", { class: "muted" }, t("admin.users.you")));
    else if (!ctx.isSuper && p.role !== "guest") actions.append(h("span", { class: "muted" }, t("admin.users.superonly")));
    else actions.append(
      h("button", { class: "btn btn--outline", type: "button", onclick: () => act(client.rpc("admin_set_blocked", { target: p.id, flag: !p.blocked })) }, t(p.blocked ? "admin.users.unblock" : "admin.users.block")),
      confirmButton({ label: t("admin.users.delete"), yes: t("admin.users.delete.yes"), cancel: t("profile.delete.cancel"), onConfirm: () => act(client.rpc("admin_delete_user", { target: p.id })) }));
    return h("tr", {},
      h("th", { scope: "row" }, p.nama || "-"),
      h("td", { "data-label": t("auth.email") }, p.email),
      h("td", { "data-label": t("profile.role") }, roleSel),
      h("td", { "data-label": t("profile.last") }, fmtDate(p.last_login)),
      h("td", { "data-label": t("admin.users.status") }, p.blocked ? h("span", { class: "chk-fail" }, icon("warn"), " " + t("admin.users.blocked")) : t("admin.users.active")),
      h("td", { "data-label": t("admin.users.actions") }, actions));
  }

  const search = h("input", { id: "u-q", type: "text", placeholder: t("admin.users.search"), oninput: paint });
  function paint() {
    const s = search.value.trim().toLowerCase();
    const rows = s ? all.filter((p) => `${p.nama} ${p.email}`.toLowerCase().includes(s)) : all;
    count.textContent = t("admin.users.count", { n: rows.length });
    body.replaceChildren(...rows.map(row));
  }

  async function load() {
    const { data, error } = await client.from("profiles").select("id,nama,email,role,last_login,blocked").order("last_login", { ascending: false, nullsFirst: false }).limit(500);
    if (error) { console.error(error); body.replaceChildren(); say(errText(error), "err"); return; }
    all = data; paint();
  }

  /* ----- Hapus data atas permintaan ----- */
  const [emsg, esay] = statusLine();
  const eq = h("input", { id: "e-q", type: "text", inputmode: "email", placeholder: "nama@email.com" });
  const result = h("div");

  async function find() {
    result.replaceChildren(); esay("");
    const q = eq.value.trim();
    if (!q) return esay(t("auth.err.email"), "err");
    const { data, error } = await client.from("profiles").select("id,nama,email,role,last_login,blocked").ilike("email", q).limit(1);
    if (error) return esay(errText(error), "err");
    const p = data && data[0];
    if (!p) return esay(t("admin.erase.none"), "err");
    if (p.id === profile.id) return esay(t("admin.erase.self"), "err");
    const { count: fb } = await client.from("feedback").select("id", { count: "exact", head: true }).eq("user_id", p.id);
    const note = h("textarea", { id: "e-note", rows: 2, maxlength: 300, placeholder: t("admin.erase.note.ph") });
    const confirmMail = h("input", { id: "e-confirm", type: "text", autocomplete: "off", placeholder: p.email });
    const go = h("button", { class: "btn btn--primary", type: "button", onclick: async () => {
      if (note.value.trim().length < 5) return esay(t("admin.erase.note.need"), "err");
      if (confirmMail.value.trim().toLowerCase() !== p.email.toLowerCase()) return esay(t("admin.erase.confirm.need"), "err");
      const { data: r, error: e } = await client.rpc("admin_erase_user", { target: p.id, note: note.value.trim() });
      if (e) return esay(errText(e), "err");
      result.replaceChildren(); esay(t("admin.erase.done", { fb: r.feedback }), "ok"); eq.value = ""; await load();
    } }, t("admin.erase.btn"));
    result.replaceChildren(h("div", { class: "card", style: "margin-top:14px" },
      h("dl", { class: "defs" },
        h("dt", {}, t("admin.users.name")), h("dd", {}, p.nama || "-"),
        h("dt", {}, t("auth.email")), h("dd", {}, p.email),
        h("dt", {}, t("profile.role")), h("dd", {}, t("profile.role." + p.role)),
        h("dt", {}, t("profile.last")), h("dd", {}, fmtDate(p.last_login)),
        h("dt", {}, t("admin.erase.stored")), h("dd", {}, t("admin.erase.stored.v", { fb: fb ?? 0 }))),
      h("div", { class: "row" }, h("button", { class: "btn btn--outline", type: "button", onclick: async () => {
        const { data: d, error: e } = await client.rpc("admin_user_data", { target: p.id });
        if (e) return esay(errText(e), "err");
        download(`data-pengguna.json`, JSON.stringify(d, null, 2), "application/json"); esay(t("admin.saved"), "ok");
      } }, t("admin.erase.export"))),
      h("div", { class: "field" }, h("label", { for: "e-note" }, t("admin.erase.note")), note),
      h("div", { class: "field" }, h("label", { for: "e-confirm" }, t("admin.erase.confirm", { email: p.email })), confirmMail),
      h("div", { class: "row" }, go)));
  }

  const heads = ["admin.users.name", "auth.email", "profile.role", "profile.last", "admin.users.status", "admin.users.actions"].map((k) => h("th", { scope: "col" }, t(k)));
  el.append(
    h("section", { class: "admin-section" }, h("h2", {}, t("admin.users.title")),
      h("div", { class: "form-grid", style: "max-width:520px" }, h("div", { class: "field" }, h("label", { for: "u-q" }, t("admin.users.search")), search)),
      h("div", { class: "row" }, h("button", { class: "btn btn--outline", type: "button", onclick: () => download("pengguna.csv", toCSV(["nama", "email", "peran", "login_terakhir", "diblokir"], all.map((p) => [p.nama, p.email, p.role, p.last_login, p.blocked])), "text/csv;charset=utf-8") }, t("results.export"))),
      count, msg, h("div", { class: "table-wrap" }, h("table", { class: "dt" }, h("thead", {}, h("tr", {}, heads)), body))),
    h("section", { class: "card admin-section" }, h("h2", {}, t("admin.erase.title")), h("p", { class: "muted" }, t("admin.erase.intro")),
      h("div", { class: "field", style: "max-width:420px" }, h("label", { for: "e-q" }, t("admin.erase.find")), eq),
      h("div", { class: "row" }, h("button", { class: "btn btn--outline", type: "button", onclick: find }, t("admin.erase.search"))),
      emsg, result));
  await load();
}
