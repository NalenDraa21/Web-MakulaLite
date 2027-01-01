import { h } from "../lib/dom.js";
import { t, fmtNum } from "../i18n.js";
import { loadJSON } from "../lib/data.js";
import { CONFIG } from "../../config.js";
import { dummyBadge } from "../ui/badge.js";
import { icon } from "../ui/icons.js";
import { renderChunked } from "../ui/table.js";
import { barChart, rocChart } from "../ui/charts.js";
import { observeReveal } from "../ui/reveal.js";
import { mname, formatParams, meanStd } from "../lib/format.js";

export default async function render(root) {
  const [data, reg] = await Promise.all([loadJSON("data/results.json"), loadJSON("models/registry.json")]);
  const byId = Object.fromEntries(reg.models.map((m) => [m.id, m]));
  const metrics = ["accuracy", "f1", "auc", ...(CONFIG.showDice ? ["dice"] : [])];
  const rows = data.metrics.filter((r) => byId[r.model]);
  const kdRows = rows.filter((r) => byId[r.model].kd);
  const best = kdRows.reduce((a, b) => (b.accuracy.mean > a.accuracy.mean ? b : a), kdRows[0]);
  const teacher = rows.find((r) => byId[r.model].role === "teacher");

  /* ----- Ringkasan angka ----- */
  const kpi = (label, value, dec, unit) => h("div", { class: "card kpi reveal" },
    h("div", {}, h("span", { class: "kpi__v", "data-count": value, "data-dec": dec }, fmtNum(value, dec)), unit ? h("span", { class: "kpi__u" }, unit) : null),
    h("div", { class: "kpi__l" }, label));
  const kpis = h("div", { class: "kpis" },
    kpi(t("metric.accuracy"), best.accuracy.mean * 100, 1, "%"),
    kpi(t("metric.f1"), best.f1.mean * 100, 1, "%"),
    kpi(t("metric.auc"), best.auc.mean * 100, 1, "%"),
    teacher ? kpi(t("results.kpi.size"), teacher.params / best.params, 0, t("results.kpi.times")) : null);

  /* ----- Tabel ----- */
  const tbody = h("tbody");
  const table = h("table", { class: "dt" },
    h("thead", {}, h("tr", {}, [t("results.col.model"), ...metrics.map((k) => t("metric." + k)), t("metric.params")].map((x) => h("th", { scope: "col" }, x)))),
    tbody);
  renderChunked(tbody, rows, (r) => h("tr", {},
    h("th", { scope: "row" }, mname(byId[r.model])),
    ...metrics.map((k) => h("td", { "data-label": t("metric." + k) }, meanStd(r[k]))),
    h("td", { "data-label": t("metric.params") }, formatParams(r.params))));

  function exportCSV() {
    const head = ["model_id", "model", ...metrics.flatMap((k) => [k + "_mean", k + "_std"]), "params"];
    const lines = [head.join(",")].concat(rows.map((r) => [
      r.model, `"${mname(byId[r.model])}"`,
      ...metrics.flatMap((k) => [r[k].mean, r[k].std]), r.params,
    ].join(",")));
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" }));
    const a = h("a", { href: url, download: "hasil-metrik.csv" });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ----- Grafik K1 sampai K4 ----- */
  const chartBox = h("div", { class: "chart" });
  const tabs = h("div", { class: "tabs", role: "group", "aria-label": t("results.chart.metric") });
  function drawChart(metric) {
    tabs.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.m === metric)));
    chartBox.classList.remove("in");
    chartBox.replaceChildren(barChart(kdRows.map((r) => ({ label: byId[r.model].variant.toUpperCase(), value: r[metric].mean, std: r[metric].std })), { yLabel: t("metric." + metric) }));
    requestAnimationFrame(() => requestAnimationFrame(() => chartBox.classList.add("in")));
  }
  metrics.forEach((k) => tabs.append(h("button", { class: "btn btn--outline", type: "button", "data-m": k, onclick: () => drawChart(k) }, t("metric." + k))));

  /* ----- Confusion matrix dan ROC ----- */
  const withDetail = reg.models.filter((m) => data.confusion[m.id]);
  const sel = h("select", { id: "detailSel" }, withDetail.map((m) => h("option", { value: m.id, selected: m.id === best.model }, mname(m))));
  const cmBox = h("div", { class: "cm" });
  const rocBox = h("div", { class: "chart" });
  function drawDetail() {
    const id = sel.value, m = byId[id], M = data.confusion[id];
    cmBox.replaceChildren(h("div", { class: "cm__h" }), ...m.labels.map((k) => h("div", { class: "cm__h" }, t("class." + k))));
    M.forEach((row, i) => {
      const sum = row.reduce((a, b) => a + b, 0) || 1;
      cmBox.append(h("div", { class: "cm__h" }, t("class." + m.labels[i])));
      row.forEach((v) => cmBox.append(h("div", { class: "cm__c", style: `--p:${(0.55 * v / sum).toFixed(2)}` },
        h("strong", {}, String(v)), h("span", {}, fmtNum(100 * v / sum, 0) + "%"))));
    });
    rocBox.classList.remove("in");
    rocBox.replaceChildren(rocChart(m.labels.map((k) => ({ label: t("class." + k), points: data.roc[id][k] })),
      { xLabel: t("results.roc.x"), yLabel: t("results.roc.y"), diagLabel: t("results.roc.diag") }));
    requestAnimationFrame(() => requestAnimationFrame(() => rocBox.classList.add("in")));
  }
  sel.addEventListener("change", drawDetail);

  root.append(h("div", { class: "wrap" },
    h("div", { class: "page-head reveal" },
      h("div", { class: "mcard__head" }, h("h1", {}, t("results.title")), data.meta.dummy ? dummyBadge() : null),
      h("p", {}, t("results.intro"))),
    h("section", { class: "block", style: "padding-top:8px" }, kpis),

    h("section", { class: "block" },
      h("div", { class: "mcard__head reveal" }, h("h2", {}, t("results.table.title")),
        h("button", { class: "btn btn--outline", type: "button", onclick: exportCSV }, icon("download"), t("results.export"))),
      h("div", { class: "table-wrap reveal" }, table)),

    h("section", { class: "block" },
      h("h2", { class: "reveal" }, t("results.chart.title")),
      h("p", { class: "muted reveal" }, t("results.chart.note")),
      tabs, h("div", { class: "card reveal" }, chartBox)),

    h("section", { class: "block" },
      h("h2", { class: "reveal" }, t("results.detail.title")),
      h("div", { class: "field", style: "max-width:420px" }, h("label", { for: "detailSel" }, t("results.detail.model")), sel),
      h("div", { class: "detail", style: "margin-top:16px" },
        h("div", { class: "card reveal" }, h("h3", {}, t("results.cm.title")), h("p", { class: "muted" }, t("results.cm.note")), h("div", { class: "table-wrap" }, cmBox)),
        h("div", { class: "card reveal" }, h("h3", {}, t("results.roc.title")), h("p", { class: "muted" }, t("results.roc.note")), rocBox)))));

  drawChart(metrics[0]);
  drawDetail();
}
