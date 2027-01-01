/*
  Panel admin (/admin). Hanya kerangka: cek peran, tab, dan tombol mode presentasi.
  Isi tiap tab ada di js/admin/. Menambah tab baru cukup membuat berkas dan satu baris di js/admin/tabs.js.
  Catatan keamanan: kode panel ini publik. Yang melindungi data adalah RLS dan fungsi admin di Supabase.
*/
import { h } from "../lib/dom.js";
import { t, getLang } from "../i18n.js";
import { isConfigured, getSession, getProfile, getClient, authErrorKey } from "../auth.js";
import { needInternet, notConfigured } from "../ui/netnotice.js";
import { loadJSON } from "../lib/data.js";
import { TABS } from "../admin/tabs.js";
import * as present from "../present.js";

export default async function render(root) {
  if (!isConfigured()) { root.append(notConfigured()); return; }
  if (!navigator.onLine) { root.append(needInternet()); return; }
  if (!(await getSession())) { location.hash = "#/login"; return; }

  let profile;
  try { profile = await getProfile(); }
  catch (e) { console.error(e); root.append(h("div", { class: "wrap block" }, h("p", { class: "status is-error" }, t(authErrorKey(e))))); return; }

  if (!profile || !["admin", "super_admin"].includes(profile.role) || profile.blocked) {
    root.append(h("section", { class: "wrap block" }, h("div", { class: "card", style: "max-width:560px;margin:24px auto" },
      h("p", {}, t("admin.forbidden")), h("a", { class: "btn btn--primary", href: "#/" }, t("common.home")))));
    return;
  }

  const ctx = { client: await getClient(), profile, reg: await loadJSON("models/registry.json"), isSuper: profile.role === "super_admin" };
  const panel = h("div", { role: "tabpanel", id: "admin-panel", "aria-live": "polite" });
  const tablist = h("div", { class: "tablist", role: "tablist", "aria-label": t("admin.tabs") });
  let cleanup = null, token = 0;

  async function open(id) {
    const mine = ++token;
    const tab = TABS.find((x) => x.id === id) || TABS[0];
    tablist.querySelectorAll("[role=tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.id === tab.id)));
    tablist.querySelector("[aria-selected=true]")?.scrollIntoView({ inline: "nearest", block: "nearest" });
    if (cleanup) { try { cleanup(); } catch { /* abaikan */ } cleanup = null; }
    panel.replaceChildren(h("div", { class: "skel", style: "height:160px" }));
    history.replaceState(null, "", `#/admin?tab=${tab.id}`);
    try {
      const mod = await tab.load();
      const box = h("div");
      const fn = await mod.default(box, ctx);
      if (mine !== token) { if (typeof fn === "function") fn(); return; }
      cleanup = typeof fn === "function" ? fn : null;
      panel.replaceChildren(...box.childNodes);
    } catch (e) {
      console.error(e);
      if (mine === token) panel.replaceChildren(h("p", { class: "status is-error" }, t("common.error")), h("button", { class: "btn btn--outline", type: "button", onclick: () => open(tab.id) }, t("common.retry")));
    }
  }

  TABS.filter((tab) => !tab.hidden).forEach((tab) => tablist.append(h("button", { class: "btn btn--ghost", type: "button", role: "tab", "data-id": tab.id, "aria-controls": "admin-panel", onclick: () => open(tab.id) }, typeof tab.title === "string" ? t(tab.title) : tab.title[getLang()] || tab.title.id)));

  root.append(h("div", { class: "wrap" },
    h("div", { class: "page-head admin-head" },
      h("div", {}, h("h1", {}, t("admin.title")), h("p", { class: "muted", style: "margin:0" }, profile.email)),
      h("button", { class: "btn btn--primary", type: "button", onclick: async () => { await present.enable(); location.hash = "#/demo"; } }, t("admin.present"))),
    tablist, panel));

  const wanted = new URLSearchParams((location.hash.split("?")[1]) || "").get("tab");
  open(wanted);
  return () => { token++; if (cleanup) cleanup(); };
}
