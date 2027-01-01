/*
  Autentikasi lewat Supabase. Pustaka supabase-js (libs/supabase) baru dimuat saat benar-benar dibutuhkan.
  Hanya kunci anon yang dipakai di sini. Peran dicek di server lewat RLS, bukan hanya disembunyikan di layar.
*/
import { CONFIG } from "../config.js";

const SB = CONFIG.supabase;
export const isConfigured = () => !!(SB.url && SB.anonKey);

let clientP = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src; s.onload = resolve; s.onerror = () => reject(new Error("script"));
    document.head.append(s);
  });
}

export function getClient() {
  if (!isConfigured()) return Promise.reject(new Error("not-configured"));
  if (!clientP) {
    clientP = (async () => {
      if (!window.supabase) await loadScript("libs/supabase/supabase.js");
      // PKCE memakai ?code= di URL, jadi tidak bentrok dengan router berbasis hash.
      const c = window.supabase.createClient(SB.url, SB.anonKey, {
        auth: { flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      });
      c.auth.onAuthStateChange((event, session) => {
        window.dispatchEvent(new CustomEvent("authchange", { detail: { event, session } }));
      });
      return c;
    })();
    clientP.catch(() => { clientP = null; });
  }
  return clientP;
}

/* Cek cepat tanpa memuat pustaka: apakah ada sesi tersimpan di browser. */
export function hasStoredSession() {
  try { return Object.keys(localStorage).some((k) => k.startsWith("sb-")); } catch { return false; }
}

export async function getSession() {
  if (!isConfigured() || !hasStoredSession()) return null;
  try {
    const c = await getClient();
    const { data } = await c.auth.getSession();
    return data.session;
  } catch { return null; }
}

export async function getProfile() {
  const c = await getClient();
  const { data: { session } } = await c.auth.getSession();
  if (!session) return null;
  const { data, error } = await c.from("profiles").select("id,nama,email,role,last_login,blocked").eq("id", session.user.id).maybeSingle();
  if (error) throw error;
  return data;
}

export async function signUp({ nama, email, password }) {
  const c = await getClient();
  const { data, error } = await c.auth.signUp({
    email, password,
    options: { data: { nama, consent: "true" }, emailRedirectTo: location.origin + location.pathname },
  });
  if (error) throw error;
  return { needsConfirm: !data.session };
}

export async function signIn({ email, password }) {
  const c = await getClient();
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw error;
  const profile = await getProfile();
  if (profile && profile.blocked) {
    await c.auth.signOut();
    throw Object.assign(new Error("blocked"), { code: "blocked" });
  }
  await c.rpc("touch_login");
  return profile;
}

export async function signOut() {
  const c = await getClient();
  await c.auth.signOut();
}

export async function updateName(nama) {
  const c = await getClient();
  const { data: { session } } = await c.auth.getSession();
  const { error } = await c.from("profiles").update({ nama }).eq("id", session.user.id);
  if (error) throw error;
}

export async function deleteAccount() {
  const c = await getClient();
  const { error } = await c.rpc("delete_my_account");
  if (error) throw error;
  await c.auth.signOut({ scope: "local" }).catch(() => {});
}

/* Ubah error Supabase menjadi kunci terjemahan yang ramah. */
export function authErrorKey(err) {
  const code = err.code || "", msg = String(err.message || "").toLowerCase();
  if (code === "blocked") return "auth.err.blocked";
  if (code === "invalid_credentials" || msg.includes("invalid login")) return "auth.err.invalid";
  if (code === "email_not_confirmed" || msg.includes("not confirmed")) return "auth.err.confirm";
  if (code === "user_already_exists" || msg.includes("already registered")) return "auth.err.exists";
  if (code === "weak_password" || msg.includes("password")) return "auth.err.weak";
  if (msg.includes("rate_limited")) return "feedback.err.rate";
  if (err instanceof TypeError || msg.includes("fetch") || msg.includes("network") || !navigator.onLine) return "auth.err.network";
  return "auth.err.generic";
}

/* Kotak masukan: hanya untuk pengguna yang sudah login. Dibatasi 5 pesan per jam di server. */
export async function sendFeedback({ category, message }) {
  const c = await getClient();
  const { data: { session } } = await c.auth.getSession();
  const { error } = await c.from("feedback").insert({ user_id: session.user.id, category, message });
  if (error) throw error;
}
