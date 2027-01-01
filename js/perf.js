/* Deteksi perangkat lemah dan preferensi gerak. Hasilnya dipakai CSS lewat atribut data-motion. */
export const perf = { lite: false, reduced: false, threads: 1 };

export function detectPerf() {
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 4;
  perf.reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  perf.lite = perf.reduced || cores <= 4 || mem <= 4;
  // Banyak thread WASM hanya jalan jika halaman cross-origin isolated. GitHub Pages tidak menyediakannya.
  perf.threads = self.crossOriginIsolated ? Math.max(1, Math.min(2, cores - 1)) : 1;
  document.documentElement.dataset.motion = perf.reduced ? "none" : perf.lite ? "lite" : "full";
}
