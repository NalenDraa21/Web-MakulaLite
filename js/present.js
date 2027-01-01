/*
  Mode presentasi: layar penuh, font lebih besar, navbar tersembunyi.
  Hanya dinyalakan dari panel admin. Pilihannya disimpan di sessionStorage, jadi muat ulang halaman tidak mematikannya.
  Layar penuh tidak bisa dipulihkan otomatis setelah muat ulang karena browser meminta klik pengguna.
*/
const KEY = "present";
const root = document.documentElement;
let usedFullscreen = false;

export const isOn = () => root.dataset.present === "on";

export async function enable() {
  root.dataset.present = "on";
  try { sessionStorage.setItem(KEY, "on"); } catch { /* abaikan */ }
  try {
    if (root.requestFullscreen && !document.fullscreenElement) { await root.requestFullscreen(); usedFullscreen = true; }
  } catch { /* layar penuh ditolak, mode tetap jalan */ }
}

export function disable() {
  delete root.dataset.present;
  try { sessionStorage.removeItem(KEY); } catch { /* abaikan */ }
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  usedFullscreen = false;
}

export function initPresent() {
  try { if (sessionStorage.getItem(KEY) === "on") root.dataset.present = "on"; } catch { /* abaikan */ }
  document.getElementById("pExit")?.addEventListener("click", disable);
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && usedFullscreen && isOn()) disable(); });
  window.addEventListener("keydown", (e) => { if (e.key === "Escape" && isOn() && !document.fullscreenElement) disable(); });
}
