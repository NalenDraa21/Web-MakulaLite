/* Fungsi bantu bersama untuk semua tab admin. */
import { h } from "../lib/dom.js";
import { t, getLang } from "../i18n.js";

export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString(getLang() === "id" ? "id-ID" : "en-US") : "-");
export const skeleton = (px = 160) => h("div", { class: "skel", style: `height:${px}px` });
export const errText = (e) => `${t("admin.err")} (${(e && e.message) || e})`;

/* Baris status dengan fungsi say(teks, "ok" | "err"). */
export function statusLine() {
  const el = h("p", { class: "status", role: "status" });
  const say = (text, kind) => { el.textContent = text; el.className = "status " + (kind === "ok" ? "is-ok" : kind === "err" ? "is-error" : ""); };
  return [el, say];
}

const csvCell = (v) => {
  const s = v == null ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/* CSV dengan BOM supaya Excel membaca UTF-8 dengan benar. */
export const toCSV = (headers, rows) => "\uFEFF" + [headers, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");

export function download(name, content, mime = "text/plain;charset=utf-8") {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type: mime }));
  const a = h("a", { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const loaded = new Map();
export function loadScript(src) {
  if (!loaded.has(src)) {
    loaded.set(src, new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src; s.onload = resolve; s.onerror = () => { loaded.delete(src); reject(new Error(src)); };
      document.head.append(s);
    }));
  }
  return loaded.get(src);
}

/* Tombol dengan konfirmasi dua langkah. onConfirm dijalankan setelah "Ya". */
export function confirmButton({ label, yes, cancel, onConfirm, className = "btn btn--outline" }) {
  const box = h("span", { class: "ctl" });
  const first = () => box.replaceChildren(h("button", { class: className, type: "button", onclick: ask }, label));
  const ask = () => box.replaceChildren(
    h("button", { class: "btn btn--primary", type: "button", onclick: async () => { box.replaceChildren(); await onConfirm(); first(); } }, yes),
    h("button", { class: "btn btn--outline", type: "button", onclick: first }, cancel));
  first();
  return box;
}

export const ENTITIES = ["model", "sample", "config", "user", "feedback", "system"];
