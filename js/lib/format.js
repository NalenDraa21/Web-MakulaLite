import { fmtNum, getLang } from "../i18n.js";

export const pct = (p) => fmtNum(p * 100, 1) + "%";
export const mname = (m) => (m.name && (m.name[getLang()] || m.name.id)) || m.id;

export function formatParams(n) {
  if (n == null) return "-";
  if (n >= 1e6) return fmtNum(n / 1e6, 1) + " M";
  if (n >= 1e3) return fmtNum(n / 1e3, 1) + " K";
  return String(n);
}

/* Metrik {mean, std} menjadi "0,912 ± 0,006" */
export const meanStd = (v) => (v ? `${fmtNum(v.mean, 3)} ± ${fmtNum(v.std, 3)}` : "-");
