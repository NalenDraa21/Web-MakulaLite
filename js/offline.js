/*
  Mode offline. Mengunduh model aktif, ONNX Runtime, dan gambar contoh ke Cache API.
  Nama cache memuat versi model, jadi model baru tidak tertimpa cache lama. Cache lama dihapus otomatis.
  Service worker (sw.js) melayani berkas ini lewat caches.match.
*/
import { store } from "./lib/store.js";

const KEY = "offline";
const ORT_FILES = [
  { url: "libs/ort/ort.wasm.min.js", mb: 0.05 },
  { url: "libs/ort/ort-wasm-simd-threaded.mjs", mb: 0.03 },
  { url: "libs/ort/ort-wasm-simd-threaded.wasm", mb: 11.3 },
];

export const supported = () => "caches" in window && "serviceWorker" in navigator && location.protocol !== "file:";

function hash(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
  return h.toString(16);
}

/* Daftar berkas yang akan diunduh beserta perkiraan ukurannya. */
export function plan(reg, samples) {
  const active = reg.models.filter((m) => m.status === "active" && m.file && m.enabled !== false);
  const files = samples.samples.flatMap((s) => [s.image, s.cam]).filter(Boolean).map((url) => ({ url, mb: 0.01 }));
  if (active.length) {
    files.push(...ORT_FILES);
    active.forEach((m) => files.push({ url: `models/${m.file}?v=${encodeURIComponent(m.version || 1)}`, mb: m.sizeMB || 5 }));
  }
  const tag = hash(active.map((m) => `${m.id}@${m.version}`).join("|") + "|" + samples.samples.map((s) => s.id).join(","));
  return { files, tag, mb: files.reduce((a, f) => a + f.mb, 0), activeCount: active.length };
}

export async function state(p) {
  let saved = null;
  try { saved = JSON.parse(store.get(KEY) || "null"); } catch { /* abaikan */ }
  if (!saved) return { kind: "none" };
  if (saved.tag !== p.tag) return { kind: "stale", at: saved.at };
  if (!(await caches.has("ta-offline-" + p.tag))) return { kind: "none" };
  return { kind: "ready", at: saved.at };
}

export async function prepare(p, onProgress) {
  const cache = await caches.open("ta-offline-" + p.tag);
  const totalBytes = p.mb * 1048576;
  let loaded = 0;
  for (let i = 0; i < p.files.length; i++) {
    const res = await fetch(p.files[i].url, { cache: "reload" });
    if (!res.ok) throw new Error(p.files[i].url);
    const reader = res.clone().body.getReader();
    const putting = cache.put(p.files[i].url, res);
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      loaded += value.length;
      onProgress({ i: i + 1, n: p.files.length, pct: Math.min(99, Math.round((loaded / totalBytes) * 100)) });
    }
    await putting;
  }
  for (const k of await caches.keys()) if (k.startsWith("ta-offline-") && k !== "ta-offline-" + p.tag) await caches.delete(k);
  store.set(KEY, JSON.stringify({ tag: p.tag, at: Date.now() }));
}

export async function clear() {
  for (const k of await caches.keys()) if (k.startsWith("ta-offline-")) await caches.delete(k);
  store.set(KEY, "");
}
