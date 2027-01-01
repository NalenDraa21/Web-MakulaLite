/* Terjemahan. Semua teks ada di i18n/id.json dan i18n/en.json. */
import { loadJSON } from "./lib/data.js";
import { store } from "./lib/store.js";
import { CONFIG } from "../config.js";

const SUPPORTED = ["id", "en"];
let dict = {}, lang = "id";

export const getLang = () => lang;

/* Urutan: pilihan tersimpan, lalu bahasa perangkat. Selain Indonesia memakai Inggris. */
function detectLang() {
  const saved = store.get("lang");
  if (SUPPORTED.includes(saved)) return saved;
  const nav = (navigator.language || "id").toLowerCase();
  return nav.startsWith("id") || nav.startsWith("in") ? "id" : "en";
}

async function load(l) {
  dict = await loadJSON(`i18n/${l}.json`);
  lang = l;
  document.documentElement.lang = l;
}

export async function initI18n() {
  await load(detectLang());
  apply();
}

export async function setLang(l) {
  store.set("lang", l);
  await load(l);
  apply();
  window.dispatchEvent(new Event("langchange"));
}

export function t(key, params) {
  let str = dict[key];
  if (str == null) return key;
  if (params) for (const [k, v] of Object.entries(params)) str = str.replaceAll(`{${k}}`, v);
  return str;
}

/* Isi elemen statis di index.html. */
export function apply(root = document) {
  root.querySelectorAll("[data-i18n]").forEach((e) => { e.textContent = t(e.dataset.i18n); });
  root.querySelectorAll("[data-i18n-label]").forEach((e) => { e.setAttribute("aria-label", t(e.dataset.i18nLabel)); });
  document.title = CONFIG.siteName;
  document.querySelectorAll("[data-brand]").forEach((e) => { e.textContent = CONFIG.siteName; });
}

export function fmtNum(n, digits = 1) {
  return new Intl.NumberFormat(lang === "id" ? "id-ID" : "en-US", {
    minimumFractionDigits: digits, maximumFractionDigits: digits,
  }).format(n);
}
