/*
  Service worker.
  - Kerangka inti kecil di-precache saat instal. File model TIDAK diunduh otomatis.
  - Model, ONNX Runtime, dan gambar contoh disimpan lewat tombol "Siapkan mode offline" di halaman Demo.
  - Naikkan VERSION setiap kali berkas inti berubah. Cache lama dihapus otomatis saat aktif.
  - Permintaan ke domain lain (Supabase) tidak disentuh sama sekali.
*/
const VERSION = "v15";
const SHELL = `ta-shell-${VERSION}`;
const SCOPE = self.registration.scope;

const PRECACHE = [
  "./", "index.html", "config.js", "manifest.webmanifest",
  "css/base.css", "css/components.css",
  "js/app.js", "js/router.js", "js/i18n.js", "js/theme.js", "js/perf.js", "js/auth.js", "js/admin/stats.js",, "js/offline.js",
  "js/lib/dom.js", "js/lib/store.js", "js/lib/data.js", "js/lib/format.js", "js/lib/registry.js", "js/present.js", "js/lib/image.js", "js/lib/inferClient.js",
  "js/ui/icons.js", "js/ui/badge.js", "js/ui/reveal.js", "js/ui/table.js", "js/ui/charts.js", "js/ui/netnotice.js", "js/ui/offlineCard.js",
  "js/pages/home.js", "js/pages/demo.js", "js/pages/results.js", "js/pages/about.js",
  "js/pages/login.js", "js/pages/register.js", "js/pages/profile.js", "js/pages/admin.js",
  "js/workers/infer.worker.js",
  "i18n/id.json", "i18n/en.json",
  "data/results.json", "data/dummy/results.json", "models/registry.json", "samples/samples.json",
  "samples/s1.svg", "samples/s2.svg", "samples/s3.svg", "samples/s1_cam.svg", "samples/s2_cam.svg", "samples/s3_cam.svg",
  "assets/logo-umc.png", "assets/logo-makulalite-light.png", "assets/logo-makulalite-dark.png", "assets/favicon-32.png", "assets/icon-192.png", "assets/photos/penulis.jpg", "assets/photos/dosen-placeholder.svg", "data/lecturers.json",
  "libs/ort/ort.wasm.min.js",
];

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    // Satu berkas gagal tidak boleh menggagalkan seluruh instalasi.
    await Promise.allSettled(PRECACHE.map((p) => cache.add(new Request(new URL(p, SCOPE), { cache: "reload" }))));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("ta-shell-") && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

const isHeavy = (p) => /\.onnx$/.test(p) || /\/libs\/ort\//.test(p);
const isData = (p) => /\/(data|i18n)\//.test(p) || /\/models\/registry\.json$/.test(p) || /\/samples\/samples\.json$/.test(p);

function timed(req, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  return fetch(req, { signal: ctl.signal }).finally(() => clearTimeout(timer));
}

async function navigate(req) {
  try {
    const res = await timed(req, 4000);
    if (res.ok) (await caches.open(SHELL)).put(new URL("./", SCOPE), res.clone());
    return res;
  } catch {
    return (await caches.match(new URL("./", SCOPE), { ignoreSearch: true })) ||
           (await caches.match(new URL("index.html", SCOPE), { ignoreSearch: true })) ||
           new Response("Offline", { status: 503 });
  }
}

async function cacheFirst(req) {
  return (await caches.match(req)) || fetch(req);
}

async function networkFirst(req) {
  try {
    const res = await timed(req, 3000);
    if (res.ok) (await caches.open(SHELL)).put(req, res.clone());
    return res;
  } catch {
    return (await caches.match(req)) || new Response("", { status: 504 });
  }
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(SHELL);
  const cached = await cache.match(req);
  const net = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
  return cached || (await net) || new Response("", { status: 504 });
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (req.mode === "navigate") return e.respondWith(navigate(req));
  if (isHeavy(url.pathname)) return e.respondWith(cacheFirst(req));
  if (isData(url.pathname)) return e.respondWith(networkFirst(req));
  e.respondWith(staleWhileRevalidate(req));
});
