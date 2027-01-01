/*
  Ekspor hasil: CSV (metrik, confusion matrix, pengguna, statistik harian, konfigurasi) dan laporan PDF.
  PDF dibuat di browser dengan jsPDF (dimuat hanya di tab ini). Grafik tidak masuk PDF, hanya tabel.
*/
import { h } from "../lib/dom.js";
import { t, getLang } from "../i18n.js";
import { CONFIG } from "../../config.js";
import { loadResults, loadRegistry } from "../lib/registry.js";
import { mname, meanStd, formatParams } from "../lib/format.js";
import { toCSV, download, loadScript, statusLine } from "./ui.js";

export default async function render(el, ctx) {
  const { client } = ctx;
  const [res, reg] = await Promise.all([loadResults(), loadRegistry({ overrides: false })]);
  const byId = Object.fromEntries(reg.models.map((m) => [m.id, m]));
  const metrics = ["accuracy", "f1", "auc", ...(CONFIG.showDice ? ["dice"] : [])];
  const rows = res.metrics.filter((r) => byId[r.model]);
  const [msg, say] = statusLine();
  const expVal = (v) => (v && typeof v === "object" ? v[getLang()] || v.id : String(v));

  const csvMetrics = () => download("hasil-metrik.csv", toCSV(
    ["model_id", "model", ...metrics.flatMap((k) => [k + "_mean", k + "_std"]), "params"],
    rows.map((r) => [r.model, mname(byId[r.model]), ...metrics.flatMap((k) => [r[k].mean, r[k].std]), r.params])), "text/csv;charset=utf-8");

  const csvConfusion = () => download("confusion-matrix.csv", toCSV(
    ["model_id", "label_sebenarnya", ...reg.labels.map((k) => "prediksi_" + k)],
    Object.entries(res.confusion).flatMap(([id, M]) => M.map((row, i) => [id, reg.labels[i], ...row]))), "text/csv;charset=utf-8");

  const csvConfig = () => download("konfigurasi-eksperimen.csv", toCSV(["kunci", "nilai_id", "nilai_en"],
    res.experiment.map((e) => [e.key, typeof e.value === "object" ? e.value.id : e.value, typeof e.value === "object" ? e.value.en || "" : e.value])), "text/csv;charset=utf-8");

  async function csvUsers() {
    const { data, error } = await client.from("profiles").select("nama,email,role,last_login,blocked").order("last_login", { ascending: false, nullsFirst: false }).limit(1000);
    if (error) return say(t("admin.err"), "err");
    download("pengguna.csv", toCSV(["nama", "email", "peran", "login_terakhir", "diblokir"], data.map((p) => [p.nama, p.email, p.role, p.last_login, p.blocked])), "text/csv;charset=utf-8");
  }

  async function csvStats() {
    const { data, error } = await client.rpc("admin_usage_summary", { days: 365 });
    if (error) return say(t("admin.err"), "err");
    download("statistik-harian.csv", toCSV(["tanggal", "jumlah_analisis"], (data.per_day || []).map((r) => [r.day, r.count])), "text/csv;charset=utf-8");
  }

  async function pdf() {
    say(t("admin.exp.pdf.busy"));
    try {
      await loadScript("libs/jspdf/jspdf.umd.min.js");
      await loadScript("libs/jspdf/jspdf.plugin.autotable.min.js");
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ unit: "pt", format: "a4" });
      const W = doc.internal.pageSize.getWidth(), M = 40;
      let y = 48;
      const para = (text, size = 10, style = "normal", color = [60, 36, 24]) => {
        doc.setFont("helvetica", style); doc.setFontSize(size); doc.setTextColor(...color);
        const lines = doc.splitTextToSize(text, W - 2 * M);
        doc.text(lines, M, y); y += lines.length * (size + 3) + 4;
      };
      const table = (head, body) => {
        doc.autoTable({ startY: y, head: [head], body, margin: { left: M, right: M }, styles: { font: "helvetica", fontSize: 9, cellPadding: 4 }, headStyles: { fillColor: [37, 99, 235] } });
        y = doc.lastAutoTable.finalY + 18;
      };
      const room = (need) => { if (y + need > doc.internal.pageSize.getHeight() - 50) { doc.addPage(); y = 48; } };

      para(`${CONFIG.siteName}: ${t("admin.exp.pdf.title")}`, 16, "bold", [37, 99, 235]);
      para(t("home.title"), 10);
      para(`${CONFIG.identity.name} (${t("about.id.nim")} ${CONFIG.identity.nim})`, 10);
      para(`${t("admin.exp.pdf.date")}: ${new Date().toLocaleDateString(getLang() === "id" ? "id-ID" : "en-US")}`, 9);
      if (res.meta.dummy) para(t("badge.dummy"), 11, "bold", [160, 42, 34]);
      y += 6;
      para(t("results.table.title"), 12, "bold");
      para(t("results.intro"), 9);
      table([t("results.col.model"), ...metrics.map((k) => t("metric." + k)), t("metric.params")],
        rows.map((r) => [mname(byId[r.model]), ...metrics.map((k) => meanStd(r[k])), formatParams(r.params)]));
      room(120);
      para(t("about.cfg.title"), 12, "bold");
      table([t("admin.cfg.key"), t("admin.cfg.value")], res.experiment.map((e) => [t("cfg." + e.key) === "cfg." + e.key ? e.key : t("cfg." + e.key), expVal(e.value)]));
      para(t("results.cm.title"), 12, "bold");
      para(t("admin.exp.pdf.cmnote"), 9);
      for (const m of reg.models) {
        const M = res.confusion[m.id];
        if (!M) continue;
        room(110);
        para(mname(m), 10, "bold");
        table(["", ...m.labels.map((k) => t("class." + k))], M.map((row, i) => [t("class." + m.labels[i]), ...row.map(String)]));
      }
      room(80);
      para(t("about.refs.title"), 12, "bold");
      res.references.forEach((r) => { room(40); para(r, 9); });
      const pages = doc.getNumberOfPages();
      for (let p = 1; p <= pages; p++) { doc.setPage(p); doc.setFontSize(8); doc.setTextColor(120); doc.text(`${CONFIG.siteName}  ${p}/${pages}`, W - M, doc.internal.pageSize.getHeight() - 24, { align: "right" }); }
      doc.save("laporan-hasil.pdf");
      say(t("admin.exp.pdf.done"), "ok");
    } catch (e) { console.error(e); say(t("admin.err"), "err"); }
  }

  const card = (title, note, buttons) => h("section", { class: "card admin-section" }, h("h2", {}, title), h("p", { class: "muted" }, note), h("div", { class: "row" }, buttons));
  const btn = (label, fn) => h("button", { class: "btn btn--outline", type: "button", onclick: fn }, label);

  el.append(
    ...(res.meta.dummy ? [h("p", { class: "notice" }, t("admin.exp.dummy"))] : []),
    card(t("admin.exp.results"), t("admin.exp.results.note"), [
      h("button", { class: "btn btn--primary", type: "button", onclick: pdf }, t("admin.exp.pdf")),
      btn(t("admin.exp.csv.metrics"), csvMetrics), btn(t("admin.exp.csv.cm"), csvConfusion), btn(t("admin.exp.csv.cfg"), csvConfig)]),
    card(t("admin.exp.data"), t("admin.exp.data.note"), [btn(t("admin.exp.csv.users"), csvUsers), btn(t("admin.exp.csv.stats"), csvStats)]),
    msg);
}
