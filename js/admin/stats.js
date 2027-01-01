/* Statistik pemakaian. Angka dihitung di server lewat fungsi admin_usage_summary. */
import { h } from "../lib/dom.js";
import { t, fmtNum } from "../i18n.js";
import { countChart } from "../ui/charts.js";
import { mname } from "../lib/format.js";
import { statusLine, confirmButton, errText } from "./ui.js";

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export default async function render(el, ctx) {
  const names = Object.fromEntries(ctx.reg.models.map((m) => [m.id, mname(m)]));
  const out = h("div");
  const sel = h("select", { id: "range", onchange: load }, [7, 30, 90].map((d) => h("option", { value: d, selected: d === 30 }, t("admin.stats.days", { n: d }))));

  const bars = (title, items) => {
    const max = Math.max(1, ...items.map((i) => i.value));
    return h("section", { class: "card admin-section in" }, h("h2", {}, title),
      items.length ? items.map((i) => h("div", { class: "bar" },
        h("span", { class: "bar__name" }, i.label),
        h("div", { class: "bar__track" }, h("div", { class: "bar__fill", style: `--v:${(i.value / max).toFixed(3)}` })),
        h("span", { class: "bar__val" }, i.text))) : h("p", { class: "muted" }, t("admin.stats.empty")));
  };

  const [dmsg, dsay] = statusLine();
  const toolBox = h("div");

  /* Data contoh: super admin bisa mengisi 400 baris contoh dan menghapusnya lagi kapan saja. */
  function dummyTools(n) {
    const nodes = [];
    if (n > 0) nodes.push(h("p", { class: "notice" }, t("admin.stats.dummy.has", { n })));
    if (ctx.isSuper) {
      const clear = confirmButton({ label: t("admin.stats.dummy.clear"), yes: t("admin.stats.dummy.clear.yes"), cancel: t("profile.delete.cancel"), onConfirm: async () => {
        const { data: r, error } = await ctx.client.rpc("super_clear_dummy_stats");
        if (error) return dsay(errText(error), "err");
        dsay(t("admin.stats.dummy.cleared", { n: r }), "ok"); await load();
      } });
      nodes.push(h("div", { class: "row" },
        h("button", { class: "btn btn--outline", type: "button", onclick: async () => {
          const { data: r, error } = await ctx.client.rpc("super_seed_dummy_stats", { p_rows: 400 });
          if (error) return dsay(errText(error), "err");
          dsay(t("admin.stats.dummy.added", { n: r }), "ok"); await load();
        } }, t("admin.stats.dummy.add")),
        ...(n > 0 ? [clear] : [])));
    }
    return nodes;
  }

  /* Tabel per tanggal, baru tampil setelah tombolnya ditekan. */
  function recap(series, classes) {
    const table = h("div", { hidden: true, style: "max-height:320px;overflow:auto;margin-top:12px" }, h("table", { style: "width:100%;text-align:center" },
      h("thead", {}, h("tr", {}, ["Tanggal", "Total", ...classes.map((c) => t("class." + c))].map((x) => h("th", {}, x)))),
      h("tbody", {}, series.filter((x) => x.value).reverse().map((x) => h("tr", {}, [x.label, x.value, ...x.parts].map((v) => h("td", {}, String(v))))))));
    const btn = h("button", { class: "btn btn--outline", type: "button", "aria-expanded": "false", onclick: () => {
      table.hidden = !table.hidden;
      btn.textContent = table.hidden ? "Lihat Rekap Harian" : "Tutup Rekap Harian";
      btn.setAttribute("aria-expanded", String(!table.hidden));
    } }, "Lihat Rekap Harian");
    return h("div", { style: "margin-top:12px" }, btn, table);
  }

  async function load() {
    out.replaceChildren(h("div", { class: "skel", style: "height:160px" }));
    const days = Number(sel.value);
    const { data, error } = await ctx.client.rpc("admin_usage_summary", { days });
    if (error) { console.error(error); out.replaceChildren(h("p", { class: "status is-error" }, t("admin.stats.needsql")), h("small", { class: "muted" }, error.message)); return; }

    const perDay = Object.fromEntries((data.per_day || []).map((r) => [r.day, r]));
    const CLASSES = ["non_amd", "early_amd", "int_late_amd"];
    const hasDaily = (data.per_day || []).some((r) => r.non_amd !== undefined);
    const classTotal = Object.fromEntries((data.per_class || []).map((r) => [r.class, r.count]));
    const series = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const r = perDay[dayKey(d)] || {};
      const label = `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
      const parts = CLASSES.map((c) => r[c] || 0);
      const detail = hasDaily ? "\n" + CLASSES.map((c, k) => `${t("class." + c)}: ${parts[k]}`).join("\n") : "";
      series.push({ label, value: r.count || 0, parts, tip: `${label}: ${r.count || 0}${detail}` });
    }
    const total = data.total || 0;
    toolBox.replaceChildren(...dummyTools(data.dummy || 0));
    out.replaceChildren(
      ...(total === 0 ? [h("p", { class: "notice" }, t("admin.stats.none"))] : []),
      h("div", { class: "kpis admin-section" },
        h("div", { class: "card kpi" }, h("div", { class: "kpi__v" }, fmtNum(total, 0)), h("div", { class: "kpi__l" }, t("admin.stats.total"))),
        h("div", { class: "card kpi" }, h("div", { class: "kpi__v" }, data.avg_ms == null ? "-" : fmtNum(data.avg_ms, 0), data.avg_ms == null ? null : h("span", { class: "kpi__u" }, "ms")), h("div", { class: "kpi__l" }, t("admin.stats.avg"))),
        CLASSES.map((c) => h("div", { class: "card kpi" },
          h("div", { class: "kpi__v" }, fmtNum(classTotal[c] || 0, 0), h("span", { class: "kpi__u" }, ` ${fmtNum((100 * (classTotal[c] || 0)) / (total || 1), 0)}%`)),
          h("div", { class: "kpi__l" }, t("class." + c))))),
      h("section", { class: "card admin-section chart in" }, h("h2", {}, t("admin.stats.perday")), countChart(series, { label: t("admin.stats.perday") }),
        h("ul", { class: "legend" }, [["--ok", "Tertinggi"], ["--warn", "Terendah (selain 0)"], ["--accent", "Hari lain"]].map(([c, name]) =>
          h("li", {}, h("span", { style: `display:inline-block;width:14px;height:14px;border-radius:4px;margin-right:6px;background:var(${c})` }), name))),
        hasDaily ? recap(series, CLASSES) : h("p", { class: "muted" }, "Rekap harian muncul setelah supabase/update-grafik.sql dijalankan.")),
      bars(t("admin.stats.permodel"), (data.per_model || []).map((r) => ({ label: names[r.model] || r.model, value: r.count, text: t("admin.stats.modelrow", { n: r.count, ms: r.avg_ms == null ? "-" : fmtNum(r.avg_ms, 0) }) }))));
  }

  el.append(h("div", { class: "field", style: "max-width:260px" }, h("label", { for: "range" }, t("admin.stats.range")), sel), toolBox, dmsg, out);
  await load();
}
