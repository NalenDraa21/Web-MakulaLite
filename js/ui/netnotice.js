import { h } from "../lib/dom.js";
import { t } from "../i18n.js";

/* Pesan ramah untuk fitur yang butuh internet (login, daftar, profil, admin, statistik). */
export function needInternet() {
  return h("section", { class: "wrap block" }, h("div", { class: "card", style: "max-width:560px;margin:24px auto" },
    h("p", {}, t("net.need")), h("a", { class: "btn btn--primary", href: "#/demo" }, t("net.toDemo"))));
}

export function notConfigured() {
  return h("section", { class: "wrap block" }, h("div", { class: "card", style: "max-width:560px;margin:24px auto" },
    h("p", {}, t("auth.notconfigured")), h("a", { class: "btn btn--primary", href: "#/demo" }, t("net.toDemo"))));
}
