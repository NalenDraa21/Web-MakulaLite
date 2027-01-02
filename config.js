/*
  Pengaturan utama situs. Semua yang sering Anda ubah ada di sini.
*/
export const CONFIG = {
  // Nama situs. Tampil di navbar, judul tab browser, Beranda, dan PWA.
  // Untuk PWA, ubah juga "name" dan "short_name" di manifest.webmanifest.
  siteName: "MakulaLite",

  // Model yang terpilih saat Demo dibuka: "auto" atau id model, misalnya "k4".
  defaultModel: "auto",

  // Cara mode Auto memilih hasil terbaik:
  //   "confidence" = jalankan semua varian KD, tampilkan yang keyakinannya tertinggi (lebih lama).
  //   "accuracy"   = jalankan hanya varian dengan akurasi tertinggi di data/results.json (cepat).
  autoStrategy: "confidence",

  // Tampilkan badge "Data contoh, bukan hasil final". Ubah ke false setelah data final masuk.
  showDummyBadge: true,

  // Jika true, demo hanya bisa dipakai setelah login (butuh Tahap 2).
  requireLoginForDemo: false,

  // Tampilkan kolom dan pilihan metrik Dice. Dice biasanya metrik segmentasi,
  // jadi matikan jika TA tidak menghitungnya.
  showDice: false,

  // Daftarkan service worker (PWA dan mode offline). Matikan saat mengembangkan supaya cache tidak membingungkan.
  enableServiceWorker: true,

  // Catat statistik pemakaian untuk model berstatus dummy juga. Biarkan false agar data uji tidak mengotori statistik.
  logDummyUsage: false,

  // Sisi terpanjang pratinjau gambar yang diunggah (dalam piksel).
  maxPreviewPx: 1024,

  // Identitas di halaman Tentang.
  identity: {
    name: "Yudhistira Nalendra Aryadhewa Az-zhafir",
    nim: "312310032",
  },

  // Hanya kunci publishable (anon) yang boleh ada di sini. Jangan pernah menaruh kunci secret atau service_role.
  supabase: {
    url: "https://rdxxydlwtnuqbhnbamlv.supabase.co",
    anonKey: "sb_publishable_iQJGvAppU22UGHGITghZ1w_3B61OyH0",
  },
};
