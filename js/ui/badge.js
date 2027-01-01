import { h } from "../lib/dom.js";
import { t } from "../i18n.js";
import { CONFIG } from "../../config.js";

/* Badge data contoh. Hilang semua jika CONFIG.showDummyBadge bernilai false. */
export const dummyBadge = () => (CONFIG.showDummyBadge ? h("span", { class: "badge" }, t("badge.dummy")) : null);

/* Penanda hasil yang dihitung lebih dulu, bukan dijalankan di browser. */
export const precomputedBadge = () => h("span", { class: "badge badge--solid" }, t("badge.precomputed"));
