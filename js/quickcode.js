/* Masuk admin dengan kode spesial. Kode dicek di server (Edge Function "quick-login"). */
import { h } from "./lib/dom.js";
import { getClient } from "./auth.js";

/* Kembalikan pesan gagal, atau null bila berhasil masuk. */
export async function loginWithCode(value) {
  try {
    const c = await getClient();
    const { data, error } = await c.functions.invoke("quick-login", { body: { code: value } });
    if (error) throw error;
    if (data?.error) return data.error;
    if (!data?.token_hash) return "Fungsi quick-login belum berisi kode yang benar. Deploy ulang index.ts.";
    const { error: authError } = await c.auth.verifyOtp({ token_hash: data.token_hash, type: "email" });
    if (authError) throw authError;
    await c.rpc("touch_login");
    location.hash = "#/admin";
    return null;
  } catch (err) {
    console.error(err);
    return "Gagal masuk. Cek Console dan log Edge Function.";
  }
}

export function openQuickLogin() {
  localStorage.removeItem("quick-login"); // bersihkan data versi lama
  const msg = h("p", { class: "status", role: "alert" });
  const say = (text) => { msg.textContent = text; msg.className = "status is-error"; };
  const code = h("input", { id: "f-code", type: "password", autocomplete: "off" });
  const submit = h("button", { class: "btn btn--primary btn--lg", type: "submit", style: "width:100%" }, "Masuk");

  const form = h("form", { onsubmit: async (e) => {
    e.preventDefault();
    if (!code.value.trim()) return say("Isi kodenya.");
    submit.disabled = true;
    const problem = await loginWithCode(code.value);
    submit.disabled = false;
    if (problem) return say(problem);
    dialog.close();
  } }, h("h2", { style: "font-size:1.6rem" }, "Masuk dengan kode"),
    h("div", { class: "field" }, h("label", { for: "f-code" }, "Kode spesial"), code),
    h("div", { style: "margin-top:16px" }, submit),
    h("button", { class: "btn btn--outline", type: "button", style: "width:100%;margin-top:12px", onclick: () => dialog.close() }, "Batal"),
    msg);

  const dialog = h("dialog", { class: "card", style: "max-width:480px;width:92%;color:var(--text,inherit);background:var(--surface)", onclose: () => dialog.remove() }, form);
  document.body.append(dialog);
  dialog.showModal();
  code.focus();
}
