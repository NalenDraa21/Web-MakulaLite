/* Grafik SVG ringan tanpa library. Animasi hanya memakai transform dan opacity. */
import { s, h } from "../lib/dom.js";
import { fmtNum } from "../i18n.js";

/* Diagram batang dengan garis std. items: [{label, value, std}], sumbu 0 sampai 1. */
export function barChart(items, { yLabel = "" } = {}) {
  const W = 320, H = 220, L = 38, R = 8, T = 22, B = 30;
  const pw = W - L - R, ph = H - T - B, slot = pw / items.length, bw = Math.min(46, slot * 0.6);
  const y = (v) => T + ph * (1 - v);
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": yLabel });
  [0, 0.25, 0.5, 0.75, 1].forEach((v) => {
    svg.append(s("line", { class: "grid", x1: L, x2: W - R, y1: y(v), y2: y(v) }));
    svg.append(s("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end" }, fmtNum(v, 2)));
  });
  svg.append(s("line", { class: "axis", x1: L, x2: W - R, y1: y(0), y2: y(0) }));
  items.forEach((it, i) => {
    const cx = L + slot * i + slot / 2, top = y(it.value);
    svg.append(s("rect", { class: "svg-bar", style: `--i:${i}`, x: cx - bw / 2, y: top, width: bw, height: y(0) - top, rx: 5 }));
    const lo = y(Math.max(0, it.value - it.std)), hi = y(Math.min(1, it.value + it.std));
    svg.append(s("g", { class: "svg-err" },
      s("line", { x1: cx, x2: cx, y1: lo, y2: hi }),
      s("line", { x1: cx - 5, x2: cx + 5, y1: lo, y2: lo }),
      s("line", { x1: cx - 5, x2: cx + 5, y1: hi, y2: hi })));
    svg.append(s("text", { x: cx, y: hi - 5, "text-anchor": "middle" }, fmtNum(it.value, 3)));
    svg.append(s("text", { x: cx, y: H - 10, "text-anchor": "middle" }, it.label));
  });
  return svg;
}

const STYLES = [
  { dash: "", color: "var(--accent)" },
  { dash: "7 4", color: "var(--text)" },
  { dash: "2 4", color: "var(--focus)" },
];

/* Kurva ROC. curves: [{label, points:[[fpr,tpr],...]}].
   Satu kelas per tampilan supaya titik dan angkanya tidak bertumpuk. "Semua" untuk membandingkan. */
export function rocChart(curves, { xLabel, yLabel, diagLabel }) {
  const W = 500, H = 450, L = 52, R = 18, T = 14, B = 52;
  const pw = W - L - R, ph = H - T - B;
  const X = (v) => L + pw * v, Y = (v) => T + ph * (1 - v);
  const MARKS = [0.1, 0.3, 0.5, 0.7, 0.9];
  const HALO = "paint-order:stroke;stroke:var(--surface);stroke-width:4px;stroke-linejoin:round";
  const all = document.documentElement.lang === "en" ? "All" : "Semua";
  const chartBox = h("div");
  const buttons = h("div", { class: "tabs", role: "group", "aria-label": "ROC" });

  function draw(sel) {
    [...buttons.children].forEach((btn, i) => btn.setAttribute("aria-pressed", String(i === sel)));
    const single = sel < curves.length;
    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "ROC" });
    const grid = single ? [0, ...MARKS, 1] : [0, 0.2, 0.4, 0.6, 0.8, 1];
    grid.forEach((v) => {
      svg.append(s("line", { class: "grid", x1: X(v), x2: X(v), y1: T, y2: T + ph }));
      svg.append(s("text", { x: X(v), y: T + ph + 18, "text-anchor": "middle" }, fmtNum(v, 1)));
    });
    [0, 0.2, 0.4, 0.6, 0.8, 1].forEach((v) => {
      svg.append(s("line", { class: "grid", x1: L, x2: W - R, y1: Y(v), y2: Y(v) }));
      svg.append(s("text", { x: L - 8, y: Y(v) + 4, "text-anchor": "end" }, fmtNum(v, 1)));
    });
    svg.append(s("line", { x1: X(0), y1: Y(0), x2: X(1), y2: Y(1), stroke: "var(--muted)", "stroke-width": 1, "stroke-dasharray": "3 4" }));
    svg.append(s("text", { x: L + pw / 2, y: H - 8, "text-anchor": "middle" }, xLabel));
    svg.append(s("text", { x: 13, y: T + ph / 2, "text-anchor": "middle", transform: `rotate(-90 13 ${T + ph / 2})` }, yLabel));

    curves.forEach((c, i) => {
      if (single && i !== sel) return;
      const st = STYLES[i % STYLES.length];
      const d = c.points.map((p, k) => `${k ? "L" : "M"}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join(" ");
      svg.append(s("path", { d, fill: "none", stroke: st.color, "stroke-width": 2.5, "stroke-dasharray": single ? "" : st.dash, "stroke-linecap": "round" }));
      if (!single) return;
      MARKS.forEach((x) => {
        const y = c.points.filter((p) => p[0] <= x + 1e-9).pop()[1];
        const above = y < 0.15; // dekat sumbu X, label dipindah ke atas
        const tx = X(x) + (above ? -7 : 7), ty = Y(y) + (above ? -22 : 17);
        const anchor = above ? "end" : "start";
        svg.append(s("circle", { cx: X(x), cy: Y(y), r: 5, fill: st.color }, s("title", {}, `x ${fmtNum(x, 2)}, y ${fmtNum(y, 2)}`)));
        svg.append(s("text", { x: tx, y: ty, "text-anchor": anchor, style: HALO }, `x ${fmtNum(x, 1)}`));
        svg.append(s("text", { x: tx, y: ty + 14, "text-anchor": anchor, style: HALO + ";font-weight:700" }, `y ${fmtNum(y, 2)}`));
      });
    });

    const shown = curves.map((c, i) => ({ c, st: STYLES[i % STYLES.length], i })).filter((o) => !single || o.i === sel);
    const line = (color, width, dash) => s("svg", { viewBox: "0 0 34 10", "aria-hidden": "true" },
      s("line", { x1: 2, x2: 32, y1: 5, y2: 5, stroke: color, "stroke-width": width, "stroke-dasharray": dash, "stroke-linecap": "round" }));
    const legend = h("ul", { class: "legend" },
      shown.map((o) => h("li", {}, line(o.st.color, 2.5, single ? "" : o.st.dash), o.c.label)));
    legend.append(h("li", {}, line("var(--muted)", 1, "3 3"), diagLabel));
    chartBox.replaceChildren(svg, legend);
  }

  [...curves.map((c) => c.label), all].forEach((label, i) =>
    buttons.append(h("button", { class: "btn btn--outline", type: "button", onclick: () => draw(i) }, label)));
  draw(0);
  return h("div", {}, buttons, chartBox);
}

function niceMax(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v))), f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

/* Diagram kolom untuk hitungan (misalnya demo per hari). items: [{label, value}]. */
export function countChart(items, { label = "" } = {}) {
  const box = h("div", { class: "count", style: "overflow-x:auto;min-width:0" });

  const draw = (boxW) => {
    // Minimal 24px per batang; bila tidak muat, grafik bisa digeser.
    const W = Math.max(boxW, 70 + items.length * 24);
    const H = 300;

    // Ruang khusus untuk label sumbu dan area grafik.
    const L = 52;
    const R = 18;
    const T = 28;
    const B = 58;

    const pw = Math.max(1, W - L - R);
    const ph = H - T - B;

    const slot = pw / Math.max(1, items.length);
    const bw = Math.min(48, slot * 0.62);

    const top = Math.max(1, ...items.map((i) => Number(i.value) || 0));
    const tick = Math.max(1, niceMax(top / 5));
    const max = Math.ceil(top / tick) * tick;

    const y = (v) => T + ph * (1 - v / max);

    const used = items.map((i) => Number(i.value) || 0).filter((v) => v > 0);
    const hi = used.length ? Math.max(...used) : null;
    const lo = used.length ? Math.min(...used) : null;
    const colorOf = (v) => (v > 0 && v === hi ? "var(--ok)" : v > 0 && v === lo ? "var(--warn)" : "var(--accent)");

    const svg = s("svg", {
      viewBox: `0 0 ${W} ${H}`,
      role: "img",
      "aria-label": label,
      style: `width:${W}px;max-width:none;margin:0`
    });

    // Garis bantu dan angka pada sumbu Y.
    for (let v = 0; v <= max; v += tick) {
      svg.append(s("line", {
        class: "grid",
        x1: L,
        x2: W - R,
        y1: y(v),
        y2: y(v)
      }));

      svg.append(s("text", {
        x: L - 10,
        y: y(v) + 4,
        "text-anchor": "end"
      }, String(v)));
    }

    // Garis dasar grafik.
    svg.append(s("line", {
      class: "axis",
      x1: L,
      x2: W - R,
      y1: y(0),
      y2: y(0)
    }));

    // Batang dan label sumbu X.
    items.forEach((it, i) => {
      const cx = L + slot * i + slot / 2;
      const value = Number(it.value) || 0;

      svg.append(s("rect", {
        class: "svg-bar",
        style: `--i:${Math.min(i, 10)};fill:${colorOf(value)}`,
        x: cx - bw / 2,
        y: y(value),
        width: bw,
        height: Math.max(0, y(0) - y(value)),
        rx: 4
      }, s("title", {}, it.tip || `${it.label}: ${value}`)));

      // Angka nilai di atas batang.
      if (value > 0) {
        svg.append(s("text", {
          x: cx,
          y: y(value) - 8,
          "text-anchor": "middle"
        }, String(value)));
      }

      // Tanggal di setiap batang.
      svg.append(s("text", {
        x: cx,
        y: H - B + 14,
        "text-anchor": "end",
        transform: `rotate(-60 ${cx} ${H - B + 14})`
      }, it.label));
    });

    box.replaceChildren(svg);
  };

  // Grafik menyesuaikan lebar wadah secara otomatis.
  const observer = new ResizeObserver(([entry]) => {
    const width = Math.round(entry.contentRect.width);

    if (width > 0) {
      draw(width);
    }
  });

  observer.observe(box);

  return box;
}
