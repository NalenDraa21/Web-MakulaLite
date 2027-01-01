/*
  Pencatat pemakaian untuk halaman Demo.
  Menyimpan model, kelas prediksi, dan waktu inferensi ke tabel usage_stats.
  Tanpa identitas gambar atau pengguna. Kegagalan tidak boleh mengganggu demo.
*/
import { getClient, isConfigured } from "./auth.js";

export async function logUsage({ model, cls, ms }) {
  if (!isConfigured() || !navigator.onLine) return;
  try {
    const client = await getClient();
    const { error } = await client.from("usage_stats").insert({
      model,
      predicted_class: cls,
      inference_ms: Number.isFinite(ms) ? Math.min(600000, Math.max(0, Math.round(ms))) : null,
    });
    if (error) console.warn("[stats] gagal menyimpan:", error.message);
  } catch (err) {
    console.warn("[stats] gagal menyimpan:", err.message);
  }
}