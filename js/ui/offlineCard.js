import { h } from "../lib/dom.js";
import { t, getLang, fmtNum } from "../i18n.js";
import { supported, plan, state, prepare, clear } from "../offline.js";

/* Kartu "Mode offline" di halaman Demo. */
export function offlineCard(reg, samples) {
  const box = h("section", { class: "card reveal", style: "margin-top:20px" }, h("h2", {}, t("offline.title")));
  if (!supported()) { box.append(h("p", { class: "muted" }, t("offline.unsupported"))); return box; }

  const p = plan(reg, samples);
  const info = h("p", { class: "muted" }, t("offline.body"));
  const size = h("p", { class: "muted" }, t("offline.size", { mb: fmtNum(p.mb, 1) }) + (p.activeCount ? "" : " " + t("offline.nomodel")));
  const status = h("p", { class: "status", role: "status", "aria-live": "polite" });
  const prog = h("progress", { class: "prog", max: 100, value: 0, hidden: true });
  const btn = h("button", { class: "btn btn--primary", type: "button", onclick: start }, t("offline.btn"));
  const clr = h("button", { class: "btn btn--outline", type: "button", hidden: true, onclick: wipe }, t("offline.clear"));
  box.append(info, size, h("div", { class: "row" }, btn, clr), status, prog);

  async function refresh() {
    const s = await state(p);
    clr.hidden = s.kind === "none";
    if (s.kind === "ready") status.textContent = t("offline.ready", { date: new Date(s.at).toLocaleDateString(getLang() === "id" ? "id-ID" : "en-US") });
    else if (s.kind === "stale") status.textContent = t("offline.stale");
    else status.textContent = "";
    status.classList.remove("is-error");
  }

  async function start() {
    if (!navigator.onLine) { status.textContent = t("net.need"); status.classList.add("is-error"); return; }
    btn.disabled = clr.disabled = true; prog.hidden = false; prog.value = 0;
    try {
      await prepare(p, ({ i, n, pct }) => { prog.value = pct; status.textContent = t("offline.progress", { i, n, pct }); });
      prog.value = 100;
      await refresh();
      status.textContent = t("offline.done");
    } catch (e) {
      console.error(e);
      status.textContent = t("offline.error"); status.classList.add("is-error");
    } finally { btn.disabled = clr.disabled = false; prog.hidden = true; }
  }

  async function wipe() { await clear(); await refresh(); }

  refresh();
  return box;
}
