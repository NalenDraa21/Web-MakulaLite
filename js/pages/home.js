import { h } from "../lib/dom.js";
import { t } from "../i18n.js";
import { CONFIG } from "../../config.js";

export default function render(root) {
  const brand = /^(.*?)(Lite)$/.exec(CONFIG.siteName); // "Lite" diberi warna gradasi seperti di logo
  root.append(h("section", { class: "hero" },
    h("p", { class: "eyebrow reveal" }, t("home.eyebrow")),
    h("div", { class: "brandrow reveal" },
      h("img", { class: "brand__logo logo-light", src: "assets/logo-makulalite-light.png", alt: "", width: 64, height: 64 }),
      h("img", { class: "brand__logo logo-dark", src: "assets/logo-makulalite-dark.png", alt: "", width: 64, height: 64 }),
      h("h1", { class: "brand-title" }, ...(brand ? [brand[1], h("b", {}, brand[2])] : [CONFIG.siteName]))),
    h("p", { class: "lead reveal" }, t("home.lead")),
    h("div", { class: "ta reveal" },
      h("small", {}, t("home.ta.label")),
      h("h2", {}, t("home.title"))),
    h("div", { class: "hero__cta reveal" },
      h("a", { class: "btn btn--primary btn--lg", href: "#/demo" }, t("home.cta.demo")),
      h("a", { class: "btn btn--outline btn--lg", href: "#/results" }, t("home.cta.results"))),
    h("p", { class: "muted reveal" }, t("home.note"))));
}
