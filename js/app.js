/* Titik masuk. Menyiapkan bahasa, tema, navbar, lalu menjalankan router. */
import { detectPerf } from "./perf.js";
import { initI18n, setLang, getLang, t, apply } from "./i18n.js";
import { initTheme, updateThemeButton } from "./theme.js";
import { render } from "./router.js";
import { initPresent } from "./present.js";
import { $ } from "./lib/dom.js";
import { CONFIG } from "../config.js";
import { hasStoredSession, isConfigured } from "./auth.js";

detectPerf();

try {
  await initI18n();
} catch (e) {
  console.error(e);
  document.getElementById("view").textContent = "Gagal memuat terjemahan / Failed to load translations.";
  throw e;
}

const nav = $("#nav"), menuBtn = $("#menuBtn"), langBtn = $("#langBtn"), themeBtn = $("#themeBtn");

function refreshChrome() {
  langBtn.textContent = getLang() === "id" ? "EN" : "ID"; // kode bahasa tujuan, label lengkap ada di aria-label
  langBtn.setAttribute("aria-label", t("lang.toggle"));
  langBtn.lang = getLang() === "id" ? "en" : "id";
  updateThemeButton(themeBtn);
  apply();
  updateNet();
}

/* Tombol Masuk berubah menjadi Profil jika ada sesi tersimpan. */
function setLoginLinks(logged) {
  document.querySelectorAll(".login-desktop, .login-mobile").forEach((a) => {
    a.setAttribute("href", logged ? "#/profile" : "#/login");
    a.dataset.i18n = logged ? "nav.profile" : "nav.login";
    if (a.dataset.route) a.dataset.route = logged ? "profile" : "login";
  });
  apply();
}

const netBar = $("#netBar");
function updateNet() {
  netBar.textContent = t("net.offline");
  netBar.hidden = navigator.onLine;
}

function closeMenu() {
  nav.classList.remove("is-open");
  menuBtn.setAttribute("aria-expanded", "false");
}

initTheme(themeBtn);
initPresent();
refreshChrome();
setLoginLinks(isConfigured() && hasStoredSession());

langBtn.addEventListener("click", () => setLang(getLang() === "id" ? "en" : "id"));
menuBtn.addEventListener("click", () => {
  const open = nav.classList.toggle("is-open");
  menuBtn.setAttribute("aria-expanded", String(open));
});
window.addEventListener("hashchange", () => { closeMenu(); render(); });
window.addEventListener("langchange", () => { refreshChrome(); render(); });

window.addEventListener("authchange", (e) => setLoginLinks(!!(e.detail && e.detail.session)));
const NEEDS_NET = /^#\/(login|register|profile|admin)/;
window.addEventListener("online", () => { updateNet(); if (NEEDS_NET.test(location.hash)) render(); });
window.addEventListener("offline", () => { updateNet(); if (NEEDS_NET.test(location.hash)) render(); });

// Kembali dari email konfirmasi (PKCE): tukar kode, bersihkan URL, lalu buka profil.
async function finishEmailLink() {
  try {
    const { getClient } = await import("./auth.js");
    const c = await getClient();
    await c.auth.getSession();
    history.replaceState(null, "", location.pathname + "#/profile");
  } catch (e) {
    console.error(e);
    history.replaceState(null, "", location.pathname + "#/login");
  }
  render();
}
if (isConfigured() && /[?&]code=/.test(location.search)) finishEmailLink(); else render();
window.__appReady = true;

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  if (CONFIG.enableServiceWorker) navigator.serviceWorker.register("sw.js").catch(console.error);
  else navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister()));
}
