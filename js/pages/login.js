/*
  Halaman Masuk dan Daftar. Satu fungsi dipakai dua rute: #/login dan #/register.
  Masuk: email dan kata sandi. Daftar: nama, email, kata sandi, ulangi kata sandi, persetujuan privasi.
  Jika Supabase belum diisi, formulir tetap tampil sebagai pratinjau tetapi belum bisa dikirim.
*/
import { h } from "../lib/dom.js";
import { t } from "../i18n.js";
import { isConfigured, getSession, signIn, signUp, authErrorKey } from "../auth.js";
import { openQuickLogin, loginWithCode } from "../quickcode.js";
import { needInternet } from "../ui/netnotice.js";

/* Riwayat login: email disimpan di sini, kata sandi di pengelola sandi browser. Berlaku 7 hari. */
const RECENT = "recent-login";
const WEEK = 7 * 24 * 60 * 60 * 1000;
function recentLogin() {
  try {
    const r = JSON.parse(localStorage.getItem(RECENT));
    if (r && Date.now() - r.at < WEEK) return r;
    localStorage.removeItem(RECENT);
  } catch { /* penyimpanan tidak tersedia */ }
  return null;
}
async function remember(email, password) {
  try {
    localStorage.setItem(RECENT, JSON.stringify({ email, at: Date.now() }));
    if (window.PasswordCredential) await navigator.credentials.store(new window.PasswordCredential({ id: email, password }));
  } catch (e) { console.warn(e); }
}

export async function renderAuth(root, mode) {
  const reg = mode === "register";
  const live = isConfigured();
  if (live && !navigator.onLine) { root.append(needInternet()); return; }
  if (live && (await getSession())) { location.hash = "#/profile"; return; }

  const msg = h("p", { class: "status", role: "alert" });
  const say = (text, kind) => { msg.textContent = text; msg.className = "status " + (kind === "ok" ? "is-ok" : kind === "err" ? "is-error" : ""); };

  const nama = h("input", { id: "f-nama", type: "text", autocomplete: "name", maxlength: 80, required: true });
  const email = h("input", { id: "f-email", type: "email", autocomplete: "email", inputmode: "email", required: true });
  const pass = h("input", { id: "f-pass", type: "password", autocomplete: reg ? "new-password" : "current-password", minlength: 8, required: true });
  const pass2 = h("input", { id: "f-pass2", type: "password", autocomplete: "new-password", minlength: 8, required: true });
  const consent = h("input", { id: "f-consent", type: "checkbox" });
  const submit = h("button", { class: "btn btn--primary btn--lg", type: "submit", style: "width:100%", disabled: !live }, t(reg ? "auth.submit.register" : "auth.submit.login"));

  const toggle = h("button", { class: "btn btn--outline", type: "button", "aria-pressed": "false", onclick: () => {
    const show = toggle.getAttribute("aria-pressed") !== "true";
    toggle.setAttribute("aria-pressed", String(show));
    toggle.textContent = t(show ? "auth.hide" : "auth.show");
    [pass, pass2].forEach((i) => { i.type = show ? "text" : "password"; });
  } }, t("auth.show"));

  const field = (id, label, input, hint) => h("div", { class: "field" }, h("label", { for: id }, label), input, hint ? h("small", { class: "muted" }, hint) : null);

  const form = h("form", { novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    if (!live) return say(t("auth.preview"), "err");
    /* Email dikosongkan: isi kolom kata sandi dianggap kode spesial. */
    if (!reg && !email.value.trim() && pass.value) {
      submit.disabled = true; say(t("auth.busy"));
      const problem = await loginWithCode(pass.value);
      submit.disabled = false;
      return problem ? say(problem, "err") : undefined;
    }
    if (reg && !nama.value.trim()) return say(t("auth.err.name"), "err");
    if (!email.value || !email.validity.valid) return say(t("auth.err.email"), "err");
    if (pass.value.length < 8) return say(t("auth.err.weak"), "err");
    if (reg && pass.value !== pass2.value) return say(t("auth.err.mismatch"), "err");
    if (reg && !consent.checked) return say(t("auth.consent.required"), "err");
    submit.disabled = true; say(t("auth.busy"));
    try {
      if (reg) {
        const r = await signUp({ nama: nama.value.trim(), email: email.value.trim(), password: pass.value });
        if (r.needsConfirm) { say(t("auth.ok.registered"), "ok"); form.reset(); }
        else location.hash = "#/profile";
      } else {
        await signIn({ email: email.value.trim(), password: pass.value });
        await remember(email.value.trim(), pass.value);
        location.hash = "#/profile";
      }
    } catch (err) {
      console.error(err);
      say(t(authErrorKey(err)), "err");
    } finally { submit.disabled = !live; }
  } },
    reg ? field("f-nama", t("auth.name"), nama) : null,
    field("f-email", t("auth.email"), email),
    field("f-pass", t("auth.password"), h("div", { class: "pw" }, pass, toggle), reg ? t("auth.password.hint") : null),
    reg ? field("f-pass2", t("auth.confirm"), pass2) : null,
    reg ? h("div", { class: "field check" }, consent, h("label", { for: "f-consent" }, t("auth.consent"))) : null,
    h("div", { style: "margin-top:16px" }, submit), msg);

  /* Tombol kode spesial tersembunyi. Ketuk judul "Masuk" 5 kali untuk memunculkan/menyembunyikan. */
  const quick = live && !reg ? h("button", { class: "btn btn--outline", type: "button", hidden: true, style: "width:100%;margin-top:12px", onclick: openQuickLogin }, "Masuk dengan kode spesial") : null;
  let taps = 0;

  const recent = live && !reg ? recentLogin() : null;
  if (recent) email.value = recent.email;
  const again = recent && window.PasswordCredential ? h("button", { class: "btn btn--outline", type: "button", style: "width:100%;margin-top:12px", onclick: async () => {
    try {
      const cred = await navigator.credentials.get({ password: true, mediation: "optional" });
      if (!cred?.password) return say("Sandi tidak tersimpan di browser. Masukkan manual.", "err");
      await signIn({ email: cred.id, password: cred.password });
      location.hash = "#/profile";
    } catch (err) {
      console.error(err);
      say(t(authErrorKey(err)), "err");
    }
  } }, `Masuk lagi sebagai ${recent.email}`) : null;

  root.append(h("section", { class: "wrap block" }, h("div", { class: "card reveal", style: "max-width:480px;margin:16px auto" },
    h("h1", { style: "font-size:1.6rem", onclick: () => { if (quick && ++taps % 5 === 0) quick.hidden = !quick.hidden; } }, t(reg ? "auth.register.title" : "auth.login.title")),
    h("p", { class: "muted" }, t(reg ? "auth.register.sub" : "auth.login.sub")),
    live ? null : h("p", { class: "notice" }, t("auth.preview")),
    form,
    again,
    quick,
    h("p", { style: "margin:18px 0 0" }, h("a", { href: reg ? "#/login" : "#/register" }, t(reg ? "auth.switch.toLogin" : "auth.switch.toRegister"))))));
}

export default (root) => renderAuth(root, "login");
