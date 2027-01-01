/* Router berbasis hash (#/demo). Tiap halaman dimuat terpisah lewat import(). */
import { h, $ } from "./lib/dom.js";
import { t, apply } from "./i18n.js";
import { observeReveal } from "./ui/reveal.js";

const ROUTES = { "": "home", demo: "demo", results: "results", about: "about", login: "login", register: "register", profile: "profile", admin: "admin" };
let cleanup = null, token = 0;

function skeleton() {
  return h("div", { class: "wrap block", "aria-busy": "true" },
    h("div", { class: "skel", style: "height:34px;width:60%;margin-bottom:16px" }),
    h("div", { class: "skel", style: "height:18px;width:90%;margin-bottom:10px" }),
    h("div", { class: "skel", style: "height:18px;width:75%;margin-bottom:24px" }),
    h("div", { class: "skel", style: "height:220px" }));
}

export async function render() {
  const id = ++token;
  const view = $("#view");
  const key = location.hash.replace(/^#\/?/, "").split("?")[0].replace(/\/$/, "");
  const name = ROUTES[key] ?? "home";

  if (cleanup) { try { cleanup(); } catch { /* abaikan */ } cleanup = null; }
  view.classList.remove("is-in");
  view.replaceChildren(skeleton());
  requestAnimationFrame(() => view.classList.add("is-in"));

  document.querySelectorAll("[data-route]").forEach((a) => {
    if (a.dataset.route === name) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });

  try {
    const mod = await import(`./pages/${name}.js`);
    if (id !== token) return;
    const holder = document.createDocumentFragment();
    const tmp = h("div");
    const fn = await mod.default(tmp);
    if (id !== token) { if (typeof fn === "function") fn(); return; }
    cleanup = typeof fn === "function" ? fn : null;
    holder.append(...tmp.childNodes);
    view.replaceChildren(holder);
    observeReveal(view);
  } catch (err) {
    console.error(err);
    if (id !== token) return;
    view.replaceChildren(h("div", { class: "wrap block" }, h("div", { class: "card" },
      h("p", {}, t("common.error")),
      h("button", { class: "btn btn--primary", type: "button", onclick: render }, t("common.retry")))));
  }
  window.scrollTo(0, 0);
  apply(view);
}
