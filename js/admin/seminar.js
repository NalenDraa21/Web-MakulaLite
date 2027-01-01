/* Cek kesiapan seminar. Setiap pemeriksaan memberi ok, warn, atau fail beserta penjelasan singkat. */
import { h } from "../lib/dom.js";
import { t } from "../i18n.js";
import { CONFIG } from "../../config.js";
import { perf } from "../perf.js";
import { icon } from "../ui/icons.js";
import { loadJSON } from "../lib/data.js";
import { loadRegistry, loadSamples } from "../lib/registry.js";
import { createClient } from "../lib/inferClient.js";
import { plan, state, supported } from "../offline.js";

const ok = (msg) => ({ s: "ok", msg });
const warn = (msg) => ({ s: "warn", msg });
const fail = (msg) => ({ s: "fail", msg });
const ICON = { ok: "check", warn: "alert", fail: "warn", run: "dots" };

const head = async (url) => { try { return (await fetch(url, { method: "HEAD", cache: "no-store" })).ok; } catch { return false; } };

async function checkModels() {
  const reg = await loadRegistry();
  const act = reg.models.filter((m) => m.status === "active" && m.file && m.enabled !== false);
  if (!act.length) return warn(t("seminar.models.none"));
  const client = createClient(), ortBase = new URL("libs/ort/", location.href).href, report = [];
  try {
    for (const m of act) {
      try {
        await client.load({ id: m.id, url: new URL(`models/${m.file}?v=${encodeURIComponent(m.version || 1)}`, location.href).href, ortBase, threads: perf.threads });
        const res = await client.run(new Float32Array(3 * m.inputSize * m.inputSize), m.inputSize);
        await client.release();
        if (res.probs.length !== m.labels.length) return fail(`${m.id}: ${t("seminar.models.labels")}`);
        report.push(`${m.id} ${Math.round(res.ms)} ms`);
      } catch (e) { return fail(`${m.id}: ${e.message}`); }
    }
    return ok(report.join(", "));
  } finally { client.terminate(); }
}

async function checkSamples() {
  const data = await loadJSON("samples/samples.json");
  const urls = data.samples.flatMap((s) => [s.image, s.cam]).filter(Boolean);
  const res = await Promise.all(urls.map(head));
  const missing = urls.filter((_, i) => !res[i]);
  return missing.length ? fail(`${t("seminar.samples.missing")}: ${missing.join(", ")}`) : ok(t("seminar.samples.ok", { n: data.samples.length }));
}

const TABLES = ["profiles", "usage_stats", "feedback", "site_config", "model_settings", "sample_settings", "audit_log"];
async function checkSchema(ctx) {
  const missing = [];
  await Promise.all(TABLES.map(async (tb) => {
    const { error } = await ctx.client.from(tb).select("*", { count: "exact", head: true });
    if (error) missing.push(tb);
  }));
  const { error: fe } = await ctx.client.rpc("admin_usage_summary", { days: 1 });
  if (fe) missing.push("admin_usage_summary()");
  return missing.length ? fail(`${t("seminar.schema.missing")}: ${missing.join(", ")}`) : ok(t("seminar.schema.ok", { n: TABLES.length }));
}

async function checkSupabase(ctx) {
  const t0 = performance.now();
  const { data, error } = await ctx.client.rpc("is_admin");
  if (error) return fail(error.message);
  return data ? ok(`${Math.round(performance.now() - t0)} ms`) : fail(t("admin.forbidden"));
}

async function checkData() {
  const [reg, results, samples] = await Promise.all([loadRegistry(), loadJSON("data/results.json"), loadJSON("samples/samples.json")]);
  const dummy = [];
  if (results.meta.dummy) dummy.push("data/results.json");
  if (samples.dummy) dummy.push("samples/samples.json");
  reg.models.filter((m) => m.enabled !== false && m.status === "dummy").forEach((m) => dummy.push(m.id));
  if (dummy.length) return warn(`${t("seminar.data.dummy")}: ${dummy.join(", ")}`);
  return CONFIG.showDummyBadge ? warn(t("seminar.data.badge")) : ok(t("seminar.data.final"));
}

async function checkOffline() {
  if (!supported()) return warn(t("offline.unsupported"));
  const [reg, samples] = await Promise.all([loadRegistry(), loadJSON("samples/samples.json")]);
  const st = await state(plan(reg, samples));
  const reg2 = await navigator.serviceWorker.getRegistration();
  if (!reg2 || !navigator.serviceWorker.controller) return warn(t("seminar.offline.nosw"));
  if (st.kind === "ready") return ok(t("seminar.offline.ready"));
  return warn(t(st.kind === "stale" ? "offline.stale" : "seminar.offline.none"));
}

const checkSecure = async () => (window.isSecureContext ? ok(location.origin) : warn(t("seminar.secure.no")));

const CHECKS = [
  { id: "models", label: "seminar.models", run: checkModels },
  { id: "samples", label: "seminar.samples", run: checkSamples },
  { id: "supabase", label: "seminar.supabase", run: checkSupabase },
  { id: "schema", label: "seminar.schema", run: checkSchema },
  { id: "data", label: "seminar.data", run: checkData },
  { id: "offline", label: "seminar.offline", run: checkOffline },
  { id: "secure", label: "seminar.secure", run: checkSecure },
];

export default async function render(el, ctx) {
  const summary = h("p", { class: "summary", role: "status" });
  const list = h("ul", { class: "checks" });
  const runBtn = h("button", { class: "btn btn--primary", type: "button", onclick: runAll }, t("seminar.rerun"));
  const items = Object.fromEntries(CHECKS.map((c) => [c.id, h("li", { class: "chk-run" })]));
  CHECKS.forEach((c) => list.append(items[c.id]));

  function paint(c, r) {
    const li = items[c.id];
    li.className = "chk-" + r.s;
    li.replaceChildren(icon(ICON[r.s]), h("div", {}, h("strong", {}, t(c.label)), h("small", {}, r.msg || "")));
  }

  async function runAll() {
    runBtn.disabled = true; summary.textContent = t("seminar.running");
    const results = {};
    await Promise.all(CHECKS.map(async (c) => {
      paint(c, { s: "run", msg: t("seminar.checking") });
      try { results[c.id] = await c.run(ctx); } catch (e) { console.error(e); results[c.id] = fail(String(e.message || e)); }
      paint(c, results[c.id]);
    }));
    const all = Object.values(results), f = all.filter((r) => r.s === "fail").length, w = all.filter((r) => r.s === "warn").length;
    summary.textContent = f ? t("seminar.summary.fail", { n: f }) : w ? t("seminar.summary.warn", { n: w }) : t("seminar.summary.ok");
    runBtn.disabled = false;
  }

  el.append(h("h2", {}, t("seminar.title")), h("p", { class: "muted" }, t("seminar.intro")), summary, list, h("div", { class: "row" }, runBtn));
  runAll();
}
