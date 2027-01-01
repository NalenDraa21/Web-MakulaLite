/* Animasi masuk saat scroll dan angka yang menghitung naik. */
import { perf } from "../perf.js";
import { fmtNum } from "../i18n.js";

function countUp(el) {
  const to = Number(el.dataset.count), d = Number(el.dataset.dec || 0);
  if (perf.lite) { el.textContent = fmtNum(to, d); return; }
  const t0 = performance.now(), dur = 900;
  const step = (now) => {
    const p = Math.min(1, (now - t0) / dur);
    el.textContent = fmtNum(to * (1 - Math.pow(1 - p, 3)), d);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function show(el) {
  el.classList.add("in");
  if (el.dataset.count !== undefined) countUp(el);
}

export function observeReveal(root) {
  const els = [...root.querySelectorAll(".reveal, [data-count]")];
  if (!("IntersectionObserver" in window) || perf.reduced) {
    els.forEach((e) => { e.classList.add("in"); });
    return;
  }
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => { if (en.isIntersecting) { show(en.target); io.unobserve(en.target); } });
  }, { threshold: 0.12 });
  els.forEach((e, i) => { e.style.setProperty("--d", (i % 4) * 60 + "ms"); io.observe(e); });
}
