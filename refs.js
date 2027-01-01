/* Editor daftar pustaka (tampil di halaman Tentang). Disimpan di site_config, kunci "references". */
import { h } from "../lib/dom.js";
import { t } from "../i18n.js";
import { loadJSON } from "../lib/data.js";
import { invalidateRemote } from "../lib/registry.js";
import { statusLine, confirmButton } from "./ui.js";

/* =====================================================
   PEMBACA PDF
   Menggunakan PDF.js dari CDN.
   Hanya dapat membaca PDF yang memiliki lapisan teks.
   ===================================================== */

let pdfJsPromise;

async function getPdfJs() {
  if (!pdfJsPromise) {
    pdfJsPromise = import(
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs"
    ).then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc =
        "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.mjs";
      return pdfjs;
    });
  }

  return pdfJsPromise;
}

function normalizeReference(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, "")
    .replace(/doi:\s*\S+/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function extractReference(text) {
  const lines = text
    .split(/\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 15);

  const fullText = lines.join(" ");

  const doi = fullText.match(
    /\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+/i
  )?.[0]?.replace(/[.,;]+$/, "") || "";

  const year = fullText.match(
    /\b(?:19|20)\d{2}\b/
  )?.[0] || "";

  const titleCandidate = lines
    .filter((line) =>
      !/^(abstract|introduction|references|keywords|doi|copyright)\b/i.test(line)
    )
    .filter((line) => line.length >= 25 && line.length <= 180)
    .sort((a, b) => {
      const score = (value) =>
        (/[A-Z]/.test(value) ? 1 : 0) +
        (value.split(" ").length >= 4 ? 2 : 0) -
        (value.split(" ").length > 25 ? 2 : 0);

      return score(b) - score(a);
    })[0] || "";

  const title = titleCandidate
    .replace(/^\d+[\s.)-]*/, "")
    .replace(/^[^A-Za-z0-9]+/, "")
    .trim();

  const authorCandidate = lines.find((line) =>
    line.length < 180 &&
    /\b[A-Z][a-z]+(?:,|\s+[A-Z]\.)/.test(line) &&
    !/abstract|introduction|university|department/i.test(line)
  ) || "";

  const parts = [];

  if (authorCandidate) parts.push(authorCandidate);
  if (year) parts.push(`(${year})`);
  if (title) parts.push(title);
  if (doi) parts.push(`https://doi.org/${doi}`);

  return {
    citation: parts.join(". ").replace(/\.\s*\./g, ".").trim(),
    title,
    doi,
    year,
  };
}

async function readPdfReferences(file) {
  if (
    file.type !== "application/pdf" &&
    !file.name.toLowerCase().endsWith(".pdf")
  ) {
    throw new Error("File yang dipilih harus berupa PDF.");
  }

  const pdfjs = await getPdfJs();
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: buffer }).promise;

  let fullText = "";

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();

    const pageLines = [];
    let currentLine = [];
    let previousY = null;

    for (const item of content.items) {
      if (!item.str) continue;

      const y = item.transform?.[5];

      if (
        previousY !== null &&
        y !== undefined &&
        Math.abs(y - previousY) > 3
      ) {
        pageLines.push(currentLine.join(" "));
        currentLine = [];
      }

      currentLine.push(item.str);
      previousY = y;
    }

    if (currentLine.length) {
      pageLines.push(currentLine.join(" "));
    }

    fullText += pageLines.join("\n") + "\n";
  }

  if (!fullText.trim()) {
    throw new Error(
      "Teks tidak ditemukan. PDF hasil scan memerlukan OCR."
    );
  }

  return extractReference(fullText);
}

export default async function render(el, ctx) {
  const { client, profile } = ctx;
  const base = await loadJSON("data/results.json");
  const { data: rows, error } = await client.from("site_config").select("key,value").eq("key", "references");
  if (error) { el.append(h("p", { class: "status is-error" }, t("admin.needsql"))); return; }

  const [msg, say] = statusLine();
  let refs = [...(Array.isArray(rows[0]?.value) ? rows[0].value : base.references)];
  const refBox = h("div");
  const pdfStatus = h("p", { class: "muted", "aria-live": "polite" });
  const pdfInput = h("input", { type: "file", accept: ".pdf,application/pdf", hidden: true, onchange: importPdf });

  function move(i, d) {
    const j = i + d;
    if (j < 0 || j >= refs.length) return;
    [refs[i], refs[j]] = [refs[j], refs[i]];
    paint();
  }
  const btn = (label, onclick, cls = "btn--outline", aria) =>
    h("button", { class: "btn " + cls, type: "button", "aria-label": aria, onclick }, label);

  function paint() {
    refBox.replaceChildren(...refs.map((r, i) =>
      h("div", { class: "cfgrow" },
        h("div", { class: "field", style: "grid-column:1/-1" },
          h("label", { for: "cr" + i }, `${t("admin.cfg.ref")} ${i + 1}`),
          h("textarea", { id: "cr" + i, rows: 2, maxlength: 1000, oninput: (e) => { refs[i] = e.target.value; } }, r)),
        h("div", { class: "ctl" },
          btn("\u2191", () => move(i, -1), "btn--outline", t("admin.cfg.up")),
          btn("\u2193", () => move(i, 1), "btn--outline", t("admin.cfg.down")),
          btn(t("admin.cfg.remove"), () => { refs.splice(i, 1); paint(); })))));
  }

  async function importPdf() {
    const file = pdfInput.files?.[0];
    if (!file) return;
    try {
      pdfStatus.textContent = `Membaca ${file.name}...`;
      const result = await readPdfReferences(file);
      if (!result.title || !result.citation) {
        pdfStatus.textContent = "Judul tidak berhasil dikenali. Masukkan secara manual.";
        return;
      }
      const key = normalizeReference(result.title);
      if (refs.some((r) => { const old = normalizeReference(r); return old && (old.includes(key) || key.includes(old)); })) {
        pdfStatus.textContent = `"${result.title}" kemungkinan sudah ada. Tidak ditambahkan.`;
        return;
      }
      refs.push(result.citation);
      paint();
      pdfStatus.textContent = `Ditambahkan: ${result.title}. Periksa hasilnya, lalu klik Simpan.`;
    } catch (e) {
      console.error(e);
      pdfStatus.textContent = e.message || "Gagal membaca PDF.";
    } finally {
      pdfInput.value = "";
    }
  }

  async function save() {
    const clean = refs.map((r) => String(r).trim()).filter(Boolean);
    if (new Set(clean.map(normalizeReference)).size !== clean.length) return say("Ada referensi duplikat.", "err");
    const { error: e } = await client.from("site_config").upsert({ key: "references", value: clean, updated_at: new Date().toISOString(), updated_by: profile.id });
    if (e) return say(t("admin.err"), "err");
    refs = clean;
    invalidateRemote();
    paint();
    say(t("admin.cfg.saved"), "ok");
  }

  async function reset() {
    const { error: e } = await client.from("site_config").delete().eq("key", "references");
    if (e) return say(t("admin.err"), "err");
    invalidateRemote();
    refs = [...base.references];
    paint();
    say(t("admin.cfg.reset.done"), "ok");
  }

  el.append(h("section", { class: "card admin-section" },
    h("h2", {}, t("about.refs.title")),
    h("p", { class: "muted" }, "Impor dari PDF (penulis, tahun, judul, DOI dikenali otomatis) atau tambah manual."),
    h("div", { class: "row" },
      btn("Impor PDF", () => pdfInput.click()),
      btn(t("admin.cfg.addref"), () => { refs.push(""); paint(); })),
    pdfInput, pdfStatus, refBox,
    h("div", { class: "row" },
      btn(t("admin.save"), save, "btn--primary"),
      confirmButton({ label: t("admin.cfg.reset"), yes: t("admin.cfg.reset.yes"), cancel: t("profile.delete.cancel"), onConfirm: reset })),
    msg));
  paint();
}
