
/*
  Editor konfigurasi eksperimen (halaman Tentang).
  Data disimpan di tabel site_config.
  Daftar pustaka diatur di refs.js.
*/
import { h } from "../lib/dom.js";
import { t } from "../i18n.js";
import { loadJSON } from "../lib/data.js";
import { invalidateRemote } from "../lib/registry.js";
import { statusLine, confirmButton } from "./ui.js";

const KNOWN = [
  "seeds", "epochs", "split", "optimizer", "lr",
  "batch", "temperature", "alpha", "augment", "libs"
];

/* =====================================================
   HALAMAN EDITOR
   ===================================================== */

export default async function render(el, ctx) {
  const { client, profile } = ctx;
  const base = await loadJSON("data/results.json");

  const { data: rows, error } = await client
    .from("site_config")
    .select("*");

  if (error) {
    el.append(
      h("p", { class: "status is-error" }, t("admin.needsql")),
      h("small", { class: "muted" }, error.message)
    );
    return;
  }

  const ov = Object.fromEntries(
    rows.map((r) => [r.key, r.value])
  );

  const [msg, say] = statusLine();

  let exp = (
    Array.isArray(ov.experiment)
      ? ov.experiment
      : base.experiment
  ).map((e) => ({
    key: e.key,
    id: typeof e.value === "object"
      ? e.value.id
      : String(e.value),
    en: typeof e.value === "object"
      ? e.value.en || ""
      : "",
  }));

  const expBox = h("div");
  const datalist = h(
    "datalist",
    { id: "cfg-keys" },
    KNOWN.map((k) =>
      h("option", { value: k }, t("cfg." + k))
    )
  );

  function move(arr, i, d) {
    const j = i + d;

    if (j < 0 || j >= arr.length) return;

    [arr[i], arr[j]] = [arr[j], arr[i]];
    paint();
  }

  function paint() {
    expBox.replaceChildren(
      ...exp.map((r, i) =>
        h("div", { class: "cfgrow" },
          h("div", { class: "field" },
            h("label", { for: "ck" + i }, t("admin.cfg.key")),
            h("input", {
              id: "ck" + i,
              type: "text",
              list: "cfg-keys",
              value: r.key,
              maxlength: 40,
              oninput: (e) => {
                r.key = e.target.value.trim();
              },
            })
          ),

          h("div", { class: "field" },
            h("label", { for: "cv" + i }, t("admin.cfg.value")),
            h("input", {
              id: "cv" + i,
              type: "text",
              value: r.id,
              maxlength: 200,
              oninput: (e) => {
                r.id = e.target.value;
              },
            })
          ),

          h("div", { class: "field" },
            h("label", { for: "ce" + i }, t("admin.cfg.valueEn")),
            h("input", {
              id: "ce" + i,
              type: "text",
              value: r.en,
              maxlength: 200,
              oninput: (e) => {
                r.en = e.target.value;
              },
            })
          ),

          h("div", { class: "ctl" },
            h("button", {
              class: "btn btn--outline",
              type: "button",
              "aria-label": t("admin.cfg.up"),
              onclick: () => move(exp, i, -1),
            }, "\u2191"),

            h("button", {
              class: "btn btn--outline",
              type: "button",
              "aria-label": t("admin.cfg.down"),
              onclick: () => move(exp, i, 1),
            }, "\u2193"),

            h("button", {
              class: "btn btn--outline",
              type: "button",
              onclick: () => {
                exp.splice(i, 1);
                paint();
              },
            }, t("admin.cfg.remove"))
          )
        )
      )
    );

  }

  async function save() {
    const cleanExp = exp.filter(
      (r) => r.key || r.id.trim()
    );

    if (
      cleanExp.some(
        (r) => !/^[A-Za-z0-9_]+$/.test(r.key) || !r.id.trim()
      )
    ) {
      return say(t("admin.cfg.invalid"), "err");
    }

    const value = cleanExp.map((r) => ({
      key: r.key,
      value: r.en.trim()
        ? { id: r.id.trim(), en: r.en.trim() }
        : r.id.trim(),
    }));

    const stamp = {
      updated_at: new Date().toISOString(),
      updated_by: profile.id,
    };

    const { error: e } = await client
      .from("site_config")
      .upsert([
        { key: "experiment", value, ...stamp },
      ]);

    if (e) {
      console.error(e);
      return say(t("admin.err"), "err");
    }

    exp = cleanExp.map((r) => ({ ...r }));

    invalidateRemote();
    paint();

    say(t("admin.cfg.saved"), "ok");
  }

  async function reset() {
    const { error: e } = await client
      .from("site_config")
      .delete()
      .in("key", ["experiment"]);

    if (e) {
      return say(t("admin.err"), "err");
    }

    invalidateRemote();

    exp = base.experiment.map((x) => ({
      key: x.key,
      id: typeof x.value === "object"
        ? x.value.id
        : String(x.value),
      en: typeof x.value === "object"
        ? x.value.en || ""
        : "",
    }));

    paint();
    say(t("admin.cfg.reset.done"), "ok");
  }

  el.append(
    datalist,

    h("section", { class: "card admin-section" },
      h("h2", {}, t("admin.cfg.title")),
      h("p", { class: "muted" }, t("admin.cfg.note")),

      h("p", { class: "notice" },
        Object.keys(ov).length
          ? t("admin.cfg.modified")
          : t("admin.cfg.default")
      ),

      expBox,

      h("div", { class: "row" },
        h("button", {
          class: "btn btn--outline",
          type: "button",
          onclick: () => {
            exp.push({ key: "", id: "", en: "" });
            paint();
          },
        }, t("admin.cfg.add"))
      ),

      h("div", {
        class: "row",
        style: "margin-top:20px",
      },
        h("button", {
          class: "btn btn--primary",
          type: "button",
          onclick: save,
        }, t("admin.save")),

        h("a", {
          class: "btn btn--outline",
          href: "#/about",
        }, t("admin.cfg.preview")),

        confirmButton({
          label: t("admin.cfg.reset"),
          yes: t("admin.cfg.reset.yes"),
          cancel: t("profile.delete.cancel"),
          onConfirm: reset,
        })
      ),

      msg
    )
  );

  paint();
}
