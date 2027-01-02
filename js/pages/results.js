import { h } from "../lib/dom.js";
import { t, fmtNum } from "../i18n.js";
import { loadJSON } from "../lib/data.js";
import { loadResults } from "../lib/registry.js";
import { CONFIG } from "../../config.js";
import { stateBadge } from "../ui/badge.js";
import { icon } from "../ui/icons.js";
import { renderChunked } from "../ui/table.js";
import { barChart, rocChart } from "../ui/charts.js";
import { observeReveal } from "../ui/reveal.js";
import { mname, formatParams, meanStd } from "../lib/format.js";
import { s } from "../lib/dom.js";

/* Pasangan tiap kombinasi KD dan baseline dengan arsitektur yang sama. */
const COMBOS = [
  { id: "k1", teacher: "RETFound", student: "MobileNetV3", t: "teacher-retfound", b: "student-baseline" },
  { id: "k2", teacher: "RETFound", student: "ResNet18", t: "teacher-retfound", b: "student-baseline-r18" },
  { id: "k3", teacher: "ConvNeXt Small", student: "MobileNetV3", t: "teacher", b: "student-baseline" },
  { id: "k4", teacher: "ConvNeXt Small", student: "ResNet18", t: "teacher", b: "student-baseline-r18" },
];
const CLASSES = ["non_amd", "early_amd", "int_late_amd"];
const en = () => document.documentElement.lang === "en";
const kpiOwner = (id) => {
  const c = COMBOS.find((x) => x.id === id);
  return c ? `${id.toUpperCase()} (teacher ${c.teacher} → student ${c.student})` : id;
};

function comboSection(data, bestId) {
  const row = (id) => data.metrics.find((r) => r.model === id);
  const num = (v) => fmtNum(v, 3);
  const head = en()
    ? ["Code", "Teacher", "Student", "KD F1", "Baseline F1", "Difference"]
    : ["Kode", "Teacher", "Student", "F1 dengan KD", "F1 tanpa KD", "Selisih"];
  const body = COMBOS.filter((c) => row(c.id) && row(c.b)).map((c) => {
    const kd = row(c.id).f1.mean, base = row(c.b).f1.mean, d = kd - base;
    const name = c.id.toUpperCase() + (c.id === bestId ? " ★" : "");
    return h("tr", {}, [name, c.teacher, c.student, num(kd), num(base), (d >= 0 ? "naik " : "turun ") + num(Math.abs(d))]
      .map((v, i) => h("td", { "data-label": head[i] }, v)));
  });
  return h("section", {},
    h("h2", {}, en() ? "What K1 to K4 are" : "Arti K1 sampai K4"),
    h("div", { class: "table-wrap" }, h("table", { class: "dt" },
      h("thead", {}, h("tr", {}, head.map((v) => h("th", {}, v)))), h("tbody", {}, body))));
}

function compareSection(data, extra, bestId) {
  const W = 500, H = 420, L = 52, R = 18, T = 14, B = 52, pw = W - L - R, ph = H - T - B;
  const X = (v) => L + pw * v, Y = (v) => T + ph * (1 - v);
  /* urutan: teacher (oranye), tanpa KD (hijau), KD (biru) */
  const LOOK = [["#ea580c", "8 4"], ["#16a34a", "2 4"], ["var(--accent)", ""]];
  const MARKS = [0.1, 0.3, 0.5, 0.7, 0.9];
  const roc = { ...data.roc, ...extra };
  let combo = COMBOS.find((c) => c.id === bestId) || COMBOS[3], cls = "int_late_amd";
  const box = h("div");
  const group = (items, isOn, pick) => {
    const el = h("div", { class: "tabs", role: "group" });
    items.forEach(([value, label]) => el.append(h("button", {
      class: "btn btn--outline", type: "button", "aria-pressed": String(isOn(value)),
      onclick: () => { pick(value); [...el.children].forEach((b, i) => b.setAttribute("aria-pressed", String(isOn(items[i][0])))); draw(); },
    }, label)));
    return el;
  };
  function draw() {
    const lines = [
      ["Teacher " + combo.teacher, roc[combo.t]],
      [(en() ? "Baseline " : "Tanpa KD ") + combo.student, roc[combo.b]],
      [combo.id.toUpperCase() + " (" + combo.teacher + " → " + combo.student + ")", roc[combo.id]],
    ].map(([label, r], i) => ({ label, pts: r?.[cls], color: LOOK[i][0], dash: LOOK[i][1] })).filter((l) => l.pts);
    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "ROC" });
    [0, ...MARKS, 1].forEach((v) => {
      svg.append(s("line", { class: "grid", x1: X(v), x2: X(v), y1: T, y2: T + ph }));
      svg.append(s("text", { x: X(v), y: T + ph + 18, "text-anchor": "middle" }, fmtNum(v, 1)));
    });
    [0, 0.2, 0.4, 0.6, 0.8, 1].forEach((v) => {
      svg.append(s("line", { class: "grid", x1: L, x2: W - R, y1: Y(v), y2: Y(v) }));
      svg.append(s("text", { x: L - 8, y: Y(v) + 4, "text-anchor": "end" }, fmtNum(v, 1)));
    });
    svg.append(s("line", { x1: X(0), y1: Y(0), x2: X(1), y2: Y(1), stroke: "var(--border)", "stroke-width": 1.5, "stroke-dasharray": "3 4" }));
    lines.forEach((l) => svg.append(s("path", {
      d: l.pts.map((p, k) => `${k ? "L" : "M"}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join(" "),
      fill: "none", stroke: l.color, "stroke-width": l.dash ? 2.5 : 3.5, "stroke-dasharray": l.dash, "stroke-linecap": "round",
    })));
    svg.append(s("text", { x: L + pw / 2, y: H - 8, "text-anchor": "middle" }, "False positive rate (x)"));
    svg.append(s("text", { x: 13, y: T + ph / 2, "text-anchor": "middle", transform: `rotate(-90 13 ${T + ph / 2})` }, "True positive rate (y)"));
    const key = (l) => s("svg", { viewBox: "0 0 34 10", "aria-hidden": "true" },
      s("line", { x1: 2, x2: 32, y1: 5, y2: 5, stroke: l.color, "stroke-width": l.dash ? 2.5 : 3.5, "stroke-dasharray": l.dash }));
    const at = (pts, x) => pts.filter((p) => p[0] <= x + 1e-9).pop()[1];
    box.replaceChildren(svg,
      h("ul", { class: "legend" }, lines.map((l) => h("li", {}, key(l), l.label))),
      h("div", { style: "overflow-x:auto" }, h("table", { style: "width:100%;min-width:480px;text-align:left" },
        h("thead", {}, h("tr", {}, h("th", {}, en() ? "y at x =" : "Nilai y pada x ="), MARKS.map((x) => h("th", {}, fmtNum(x, 1))))),
        h("tbody", {}, lines.map((l) => h("tr", {}, h("td", { style: `color:${l.color};font-weight:700` }, l.label), MARKS.map((x) => h("td", {}, fmtNum(at(l.pts, x), 2)))))))));
  }
  const picks = [
    group(COMBOS.map((c) => [c.id, c.id.toUpperCase()]), (v) => v === combo.id, (v) => { combo = COMBOS.find((c) => c.id === v); }),
    group(CLASSES.map((k) => [k, t("class." + k)]), (v) => v === cls, (v) => { cls = v; }),
  ];
  draw();
  return h("section", {},
    h("h2", {}, en() ? "ROC comparison: teacher, baseline, KD" : "Perbandingan ROC: teacher, tanpa KD, dengan KD"),
    h("p", { class: "muted" }, en() ? "Seed 42 on test data. Higher curve toward the top left is better." : "Seed 42 pada data test. Kurva yang makin ke kiri atas makin baik."),
    ...picks, h("div", { class: "card chart" }, box));
}

export default async function render(root) {
  const [data, reg, extraRoc] = await Promise.all([loadResults(), loadJSON("models/registry.json"), loadJSON("data/compare.json").catch(() => ({}))]);
  const byId = Object.fromEntries(reg.models.map((m) => [m.id, m]));
  const metrics = ["accuracy", "f1", "auc", ...(CONFIG.showDice ? ["dice"] : [])];
  const rows = data.metrics.filter((r) => byId[r.model]);
  const kdRows = rows.filter((r) => byId[r.model].kd);
  if (!kdRows.length) {
    root.append(h("div", { class: "wrap" }, h("div", { class: "page-head" },
      h("div", { class: "mcard__head" }, h("h1", {}, t("results.title")), stateBadge("empty")))));
    return;
  }
  const best = kdRows.reduce((a, b) => (b.f1.mean > a.f1.mean ? b : a), kdRows[0]);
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
  const withDetail = reg.models.filter((m) => data.confusion?.[m.id] && data.roc?.[m.id]);
  const sel = h("select", { id: "detailSel" }, withDetail.map((m) => h("option", { value: m.id, selected: m.id === best.model }, mname(m))));
  const cmBox = h("div", { class: "cm" });
  const rocBox = h("div", { class: "chart" });
  function drawDetail() {
    if (!sel.value) { cmBox.replaceChildren(stateBadge("empty")); return; }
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
      h("div", { class: "mcard__head" }, h("h1", {}, t("results.title")), stateBadge(data.state)),
      h("p", {}, t("results.intro"))),
    h("section", { class: "block", style: "padding-top:8px" }, kpis,
      h("p", {}, h("strong", {}, (en() ? "Figures above belong to model " : "Angka di atas adalah milik model ") + kpiOwner(best.model)),
        en() ? ". Chosen for the highest F1 among KD models on test data." : ". Dipilih karena F1 tertinggi di antara model KD pada data test.")),

    h("section", { class: "block" },
      h("div", { class: "mcard__head reveal" }, h("h2", {}, t("results.table.title")),
        h("button", { class: "btn btn--outline", type: "button", onclick: exportCSV }, icon("download"), t("results.export"))),
      h("div", { class: "table-wrap reveal" }, table)),

    h("div", { class: "block" }, comboSection(data, best.model)),

    h("section", { class: "block" },
      h("h2", { class: "reveal" }, t("results.chart.title")),
      h("p", { class: "muted reveal" }, t("results.chart.note")),
      tabs, h("div", { class: "card reveal" }, chartBox)),

    data.state === "final" ? h("div", { class: "block" }, compareSection(data, extraRoc, best.model)) : null,

    h("section", { class: "block" },
      h("h2", { class: "reveal" }, t("results.detail.title")),
      h("div", { class: "field", style: "max-width:420px" }, h("label", { for: "detailSel" }, t("results.detail.model")), sel),
      h("div", { class: "detail", style: "margin-top:16px" },
        h("div", { class: "card reveal" }, h("h3", {}, t("results.cm.title")), h("p", { class: "muted" }, t("results.cm.note")), h("div", { class: "table-wrap" }, cmBox)),
        h("div", { class: "card reveal" }, h("h3", {}, t("results.roc.title")), h("p", { class: "muted" }, t("results.roc.note")), rocBox)))));

  drawChart(metrics[0]);
  drawDetail();
}
