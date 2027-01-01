/*
  Daftar tab panel admin. Tiap tab dimuat saat dibuka (code splitting).
  Kontrak sebuah tab: berkas yang mengekspor `default async function (el, ctx)`.
    el  = elemen kosong untuk diisi
    ctx = { client (Supabase), profile (admin yang login), reg (registry.json) }
  Boleh mengembalikan fungsi pembersih. Jangan memakai kelas .reveal di dalam tab.

  Menambah tab baru: buat berkasnya di folder ini, tambah satu baris di bawah,
  lalu tambahkan teks judulnya (admin.tab.xxx) di i18n/id.json dan i18n/en.json.
  Fungsi bantu bersama (tanggal, CSV, unduh, konfirmasi) ada di ui.js.
*/
/* Gabungkan beberapa modul dalam satu tab. */
const group = (...loaders) => async () => {
  const mods = await Promise.all(loaders.map((l) => l()));
  return { default: async (el, ctx) => {
    const cleanups = [];
    for (const m of mods) {
      const box = document.createElement("div");
      el.append(box);
      const fn = await m.default(box, ctx);
      if (typeof fn === "function") cleanups.push(fn);
    }
    return () => cleanups.forEach((fn) => fn());
  } };
};

export const TABS = [
  { id: "models", title: { id: "Model & Contoh", en: "Models & Samples" }, load: group(() => import("./models.js"), () => import("./samples.js")) },
  { id: "lecturers", title: { id: "Dosen & Pustaka", en: "Lecturers & References" }, load: group(() => import("./lecturers.js"), () => import("./refs.js")) },
  { id: "config", title: "admin.tab.config", load: () => import("./config.js") },
  { id: "stats", title: "admin.tab.stats", load: () => import("./stats.js") },
  { id: "users", title: "admin.tab.users", load: () => import("./users.js") },
  { id: "feedback", title: "admin.tab.feedback", load: () => import("./feedback.js") },
  { id: "export", title: { id: "Ekspor & Log", en: "Export & Logs" }, load: group(() => import("./export.js"), () => import("./audit.js")) },
  /* Disembunyikan. Buka lewat #/admin?tab=seminar */
  { id: "seminar", hidden: true, title: "admin.tab.seminar", load: () => import("./seminar.js") },
];
