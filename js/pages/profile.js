/* Profil guest: lihat dan ubah nama, keluar, atau hapus akun sendiri. */
import { h } from "../lib/dom.js";
import { t, getLang } from "../i18n.js";
import { isConfigured, getSession, getProfile, updateName, signOut, deleteAccount, sendFeedback, authErrorKey } from "../auth.js";
import { needInternet, notConfigured } from "../ui/netnotice.js";

export default async function render(root) {
  if (!isConfigured()) { root.append(notConfigured()); return; }
  if (!navigator.onLine) { root.append(needInternet()); return; }
  if (!(await getSession())) { location.hash = "#/login"; return; }

  let p;
  try { p = await getProfile(); } catch (e) { console.error(e); root.append(h("div", { class: "wrap block" }, h("p", { class: "status is-error" }, t(authErrorKey(e))))); return; }
  if (!p) { location.hash = "#/login"; return; }

  const say = (el, text, kind) => { el.textContent = text; el.className = "status " + (kind === "ok" ? "is-ok" : kind === "err" ? "is-error" : ""); };
  const nama = h("input", { id: "p-nama", type: "text", value: p.nama || "", maxlength: 80, autocomplete: "name" });
  const saveMsg = h("p", { class: "status", role: "status" });
  const delMsg = h("p", { class: "status", role: "alert" });
  const when = p.last_login ? new Date(p.last_login).toLocaleString(getLang() === "id" ? "id-ID" : "en-US") : "-";

  async function save() {
    try { await updateName(nama.value.trim()); say(saveMsg, t("profile.saved"), "ok"); }
    catch (e) { console.error(e); say(saveMsg, t(authErrorKey(e)), "err"); }
  }
  async function logout() { try { await signOut(); } finally { location.hash = "#/"; } }

  const fbCat = h("select", { id: "fb-cat" }, ["saran", "masalah", "lainnya"].map((c) => h("option", { value: c }, t("feedback.cat." + c))));
  const fbMsg = h("textarea", { id: "fb-msg", rows: 4, maxlength: 1000 });
  const fbStatus = h("p", { class: "status", role: "status" });
  async function sendFb() {
    const message = fbMsg.value.trim();
    if (message.length < 5) return say(fbStatus, t("feedback.err.short"), "err");
    try { await sendFeedback({ category: fbCat.value, message }); fbMsg.value = ""; say(fbStatus, t("feedback.sent"), "ok"); }
    catch (e) { console.error(e); say(fbStatus, t(authErrorKey(e)), "err"); }
  }

  const confirmBox = h("div", { hidden: true, class: "row" },
    h("button", { class: "btn btn--primary", type: "button", onclick: async () => {
      try { await deleteAccount(); location.hash = "#/"; }
      catch (e) { console.error(e); say(delMsg, t(authErrorKey(e)), "err"); }
    } }, t("profile.delete.confirm")),
    h("button", { class: "btn btn--outline", type: "button", onclick: () => { confirmBox.hidden = true; delBtn.hidden = false; } }, t("profile.delete.cancel")));
  const delBtn = h("button", { class: "btn btn--outline", type: "button", onclick: () => { confirmBox.hidden = false; delBtn.hidden = true; } }, t("profile.delete.btn"));

  root.append(h("div", { class: "wrap" },
    h("div", { class: "page-head reveal" }, h("h1", {}, t("profile.title"))),
    h("div", { class: "about-grid" },
      h("section", { class: "card reveal" },
        h("dl", { class: "defs" },
          h("dt", {}, t("auth.email")), h("dd", {}, p.email),
          h("dt", {}, t("profile.role")), h("dd", {}, t("profile.role." + p.role)),
          h("dt", {}, t("profile.last")), h("dd", {}, when)),
        h("div", { class: "field" }, h("label", { for: "p-nama" }, t("auth.name")), nama),
        h("div", { class: "row" },
          h("button", { class: "btn btn--primary", type: "button", onclick: save }, t("profile.save")),
          p.role !== "guest" ? h("a", { class: "btn btn--outline", href: "#/admin" }, t("profile.admin")) : null,
          h("button", { class: "btn btn--outline", type: "button", onclick: logout }, t("profile.logout"))),
        saveMsg),
      h("section", { class: "card reveal" },
        h("h2", {}, t("feedback.title")), h("p", { class: "muted" }, t("feedback.note")),
        h("div", { class: "field" }, h("label", { for: "fb-cat" }, t("feedback.cat")), fbCat),
        h("div", { class: "field" }, h("label", { for: "fb-msg" }, t("feedback.msg")), fbMsg),
        h("div", { class: "row" }, h("button", { class: "btn btn--primary", type: "button", onclick: sendFb }, t("feedback.send"))), fbStatus),
      p.role !== "guest" ? null : h("section", { class: "card reveal" },
        h("h2", {}, t("profile.delete.title")), h("p", { class: "muted" }, t("profile.delete.body")),
        delBtn, confirmBox, delMsg))));
}
