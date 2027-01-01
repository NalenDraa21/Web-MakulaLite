import { h } from "./lib/dom.js";
import { icon } from "./ui/icons.js";
import { t } from "./i18n.js";
import { store } from "./lib/store.js";

export function updateThemeButton(btn) {
  const dark = document.documentElement.dataset.theme === "dark";
  btn.replaceChildren(icon(dark ? "sun" : "moon"), h("span", {}, t(dark ? "theme.toLight" : "theme.toDark")));
  btn.setAttribute("aria-label", t("theme.toggle"));
}

export function initTheme(btn) {
  updateThemeButton(btn);
  btn.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    store.set("theme", next);
    updateThemeButton(btn);
  });
}
