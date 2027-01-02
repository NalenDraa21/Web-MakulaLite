/*
  Data situs = berkas di repo (sumber utama) digabung dengan pengaturan admin dari Supabase:
    model_settings  -> aktif atau nonaktif, status, versi tiap model
    sample_settings -> tampil atau tidaknya tiap gambar contoh
    site_config     -> konfigurasi eksperimen dan pustaka yang diedit di panel admin
  Jika Supabase belum diisi, offline, atau lambat, pengaturan admin dilewati dan berkas repo dipakai apa adanya.
*/
import { loadJSON } from "./data.js";
import { CONFIG } from "../../config.js";

const TTL = 30000;
let memo = null, memoAt = 0;

export function invalidateRemote() { memo = null; }

export function fetchRemote(timeout = 1500) {
  if (memo && Date.now() - memoAt < TTL) return memo;
  memoAt = Date.now();
  memo = (async () => {
    const { url, anonKey } = CONFIG.supabase;
    const empty = { model: [], sample: [], config: [] };
    if (!url || !anonKey || !navigator.onLine) return empty;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    const get = async (path) => {
      try {
        const r = await fetch(`${url}/rest/v1/${path}`, { headers: { apikey: anonKey }, signal: ctl.signal });
        return r.ok ? await r.json() : [];
      } catch { return []; }
    };
    try {
      const [model, sample, config] = await Promise.all([
        get("model_settings?select=model_id,enabled,status,version"),
        get("sample_settings?select=sample_id,enabled"),
        get("site_config?select=key,value"),
      ]);
      return { model, sample, config };
    } finally { clearTimeout(timer); }
  })();
  return memo;
}

export async function loadRegistry({ overrides = true } = {}) {
  const base = await loadJSON("models/registry.json");
  const map = Object.fromEntries((overrides ? (await fetchRemote()).model : []).map((o) => [o.model_id, o]));
  const models = base.models.map((m) => {
    const o = map[m.id];
    return o ? { ...m, enabled: o.enabled !== false, status: o.status || m.status, version: o.version || m.version } : { ...m, enabled: true };
  });
  return { ...base, models };
}

export async function loadSamples({ overrides = true } = {}) {
  const base = await loadJSON("samples/samples.json");
  const off = new Set((overrides ? (await fetchRemote()).sample : []).filter((o) => o.enabled === false).map((o) => o.sample_id));
  return { ...base, samples: base.samples.filter((s) => !off.has(s.id)) };
}

/* Foto dosen hanya boleh berasal dari folder assets/photos di repo. */
export const LECTURER_PHOTO_RE = /^assets\/photos\/[\w.-]+\.(?:jpe?g|png|webp|svg)$/i;

/* Dosen: 5 slot. Data repo ditimpa pengaturan admin (kunci "lecturers" di site_config). */
export const MAX_LECTURERS = 5;
export const ROLES = {
  pembimbing: { id: "Dosen Pembimbing", en: "Supervisor" },
  penguji: { id: "Dosen Penguji", en: "Examiner" },
  ketua_penguji: { id: "Ketua Penguji", en: "Chief Examiner" },
};
export function slotIds(base) {
  const ids = base.lecturers.map((l) => l.id);
  while (ids.length < MAX_LECTURERS) ids.push(`dosen-${ids.length + 1}`);
  return ids.slice(0, MAX_LECTURERS);
}
/* Teks manual lama seperti "Dosen Pembimbing 2" dikenali sebagai peran otomatis. */
function normalizeRole(role, title) {
  const m = String(title || "").trim().toLowerCase().match(/^(ketua (?:dosen )?penguji|(?:dosen )?pembimbing|dospem|(?:dosen )?penguji)\s*\d*$/);
  if (m) return { role: m[1].startsWith("ketua") ? "ketua_penguji" : m[1].includes("penguji") ? "penguji" : "pembimbing", title: "" };
  return title && title.trim() ? { role: "", title: title.trim() } : { role: role || "", title: "" };
}
export function mergeLecturers(base, ov = {}) {
  return slotIds(base).map((id) => {
    const l = { id, name: "", title: "", role: "", photo: "", show: false, ...base.lecturers.find((x) => x.id === id), ...ov[id] };
    return { ...l, ...normalizeRole(l.role, l.title), show: l.show === true };
  }).filter((l) => (l.name || "").trim());
}
/* Label peran bernomor. Dihitung dari semua dosen (termasuk yang disembunyikan), sesuai urutan. */
export function roleLabels(list, lang = "id") {
  const count = {};
  return list.map((l) => {
    if (l.title) return l.title;
    if (!ROLES[l.role]) return "";
    if (l.role === "ketua_penguji") return ROLES[l.role][lang];
    count[l.role] = (count[l.role] || 0) + 1;
    return `${ROLES[l.role][lang]} ${count[l.role]}`;
  });
}
export async function loadLecturers({ overrides = true } = {}) {
  const base = await loadJSON("data/lecturers.json");
  const row = (overrides ? (await fetchRemote()).config : []).find((c) => c.key === "lecturers");
  const list = mergeLecturers(base, row?.value || {});
  const labels = roleLabels(list, document.documentElement.lang === "en" ? "en" : "id");
  return list.map((l, i) => ({ ...l, label: labels[i], photo: LECTURER_PHOTO_RE.test(l.photo || "") ? l.photo : null }));
}

/*
  Status data ditentukan dari isinya, jadi edit manual maupun otomatis langsung terbaca:
    "dummy" = masih sama dengan data contoh asli (data/dummy/results.json)
    "empty" = belum diisi
    "final" = sudah diganti
*/
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const blank = (v) => v == null || v === "" || (typeof v === "object" && !Object.keys(v).length);
export const modelState = (m) => (m.status === "dummy" ? "dummy" : m.file ? "final" : "empty");

function metricState(cur, dum) {
  if (blank(cur.metrics)) return "empty";
  const rowDummy = (cur.metrics || []).some((r) => (dum.metrics || []).some((d) => same(r, d)));
  const partDummy = ["confusion", "roc"].some((k) => Object.entries(cur[k] || {}).some(([id, v]) => same(v, dum[k]?.[id])));
  return rowDummy || partDummy ? "dummy" : "final";
}
const listState = (cur, dum) => (blank(cur) || cur.every((e) => blank(e.value ?? e)) ? "empty" : same(cur, dum) ? "dummy" : "final");

export async function loadResults({ overrides = true } = {}) {
  const [base, dum] = await Promise.all([loadJSON("data/results.json"), loadJSON("data/dummy/results.json").catch(() => ({}))]);
  const cfg = Object.fromEntries((overrides ? (await fetchRemote()).config : []).map((c) => [c.key, c.value]));
  const experiment = Array.isArray(cfg.experiment) ? cfg.experiment : base.experiment || [];
  const references = Array.isArray(cfg.references) ? cfg.references : base.references || [];
  const state = metricState(base, dum);
  return {
    ...base, experiment, references, state,
    expState: listState(experiment, dum.experiment),
    meta: { ...base.meta, dummy: state === "dummy" },
  };
}
