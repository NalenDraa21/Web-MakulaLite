r"""Taruh di folder utama repo, lalu:
    python isi_web.py "lokasi folder TA"   pasang fitur, konversi model, isi data asli
    python isi_web.py tampilan  perbarui tampilan saja, tanpa konversi model
    python isi_web.py reset    kembali ke data contoh (dummy)
    python isi_web.py kosong   kosongkan semua data
"""
import csv, io, json, re, subprocess, sys, zipfile
from pathlib import Path
import numpy as np
import onnx
import onnxruntime as ort
from onnx import numpy_helper
import torch
import torch.nn as nn
from torchvision import models

ROOT = Path(__file__).resolve().parent
FILES = {
    "teacher": ("teacher_convnext", "convnext"),
    "student-baseline": ("baseline_mobilenet", "mobilenet"),
    "student-baseline-r18": ("baseline_resnet18", "resnet18"),
    "k1": ("kd_retfound_to_mobilenet", "mobilenet"),
    "k2": ("kd_retfound_to_resnet18", "resnet18"),
    "k3": ("kd_convnext_to_mobilenet", "mobilenet"),
    "k4": ("kd_convnext_to_resnet18", "resnet18"),
}

def build(arch):
    if arch == "convnext":
        m = models.convnext_small()
        m.classifier[2] = nn.Sequential(nn.Dropout(0.3), nn.Linear(m.classifier[2].in_features, 3))
    elif arch == "resnet18":
        m = models.resnet18()
        m.fc = nn.Sequential(nn.Dropout(0.3), nn.Linear(m.fc.in_features, 3))
    else:
        m = models.mobilenet_v3_large()
        m.classifier[2] = nn.Dropout(0.3)
        m.classifier[3] = nn.Linear(m.classifier[3].in_features, 3)
    return m

class FlipTTA(nn.Module):
    """Sama seperti evaluasi di TA: rata-rata citra asli dan flip horizontal."""
    def __init__(self, m):
        super().__init__()
        self.m = m

    def forward(self, x):
        return (self.m(x) + self.m(torch.flip(x, dims=[3]))) / 2

def shrink(path):
    """Simpan bobot sebagai FP16, hitungan tetap float32."""
    m = onnx.load(str(path))
    g, casts = m.graph, []
    for init in g.initializer:
        if init.data_type == onnx.TensorProto.FLOAT:
            arr = numpy_helper.to_array(init)
            if arr.size < 1024:
                continue
            name = init.name
            init.CopyFrom(numpy_helper.from_array(arr.astype(np.float16), name + "_fp16"))
            casts.append(onnx.helper.make_node("Cast", [name + "_fp16"], [name], to=onnx.TensorProto.FLOAT))
    nodes = casts + list(g.node)
    del g.node[:]
    g.node.extend(nodes)
    onnx.save(m, str(path))

class Source:
    """Baca berkas dari folder (termasuk zip di dalamnya) atau dari sebuah zip."""
    def __init__(self, path):
        self.items = {}
        path = Path(path)
        if not path.exists():
            sys.exit(f"Lokasi tidak ada: {path}")
        if path.is_dir():
            files = [f for f in path.rglob("*") if f.is_file()]
            for f in files:
                self.items[f.as_posix()] = f.read_bytes
            for f in files:
                if f.suffix == ".zip" and "ckpts" in f.name:
                    self.add_zip(f)
        else:
            self.add_zip(path)

    def add_zip(self, f):
        z = zipfile.ZipFile(f)
        for n in z.namelist():
            self.items.setdefault(f"{f.as_posix()}/{n}", lambda z=z, n=n: z.read(n))

    def namelist(self):
        return sorted(self.items)

    def read(self, name):
        return self.items[name]()

def export(zf):
    done = []
    for mid, (name, arch) in FILES.items():
        target = f"final_{name}_seed42.pt"
        found = [n for n in zf.namelist() if n.endswith(target)]
        if not found:
            sys.exit(f"Tidak ketemu {target}")
        state = torch.load(io.BytesIO(zf.read(found[0])), map_location="cpu", weights_only=True)
        net = build(arch)
        net.load_state_dict(state)
        net = FlipTTA(net.float()).eval()
        out = ROOT / "models" / f"{mid}.onnx"
        x = torch.randn(1, 3, 384, 384)
        torch.onnx.export(net, x, str(out), input_names=["input"], output_names=["logits"],
                          opset_version=17, dynamo=False)
        sess = ort.InferenceSession(str(out), providers=["CPUExecutionProvider"])
        with torch.no_grad():
            diff = np.abs(sess.run(None, {"input": x.numpy()})[0] - net(x).numpy()).max()
        if diff > 1e-3:
            sys.exit(f"{mid}: hasil ONNX beda {diff}")
        if out.stat().st_size > 90e6:  # GitHub menolak berkas di atas 100 MB
            shrink(out)
            diff = np.abs(ort.InferenceSession(str(out), providers=["CPUExecutionProvider"]).run(None, {"input": x.numpy()})[0] - net(x).detach().numpy()).max()
            if diff > 2e-2:
                sys.exit(f"{mid}: hasil FP16 beda {diff}")
        print(f"OK {mid}  selisih {diff:.6f}")
        done.append(mid)


def fill(ta):
    zf = ta
    def find(end):
        name = next((n for n in zf.namelist() if n.endswith(end)), None)
        if not name:
            sys.exit(f"Tidak ketemu {end}")
        return zf.read(name)
    def text(name):
        return find("phaseC_finetuned_v1/logs/" + name).decode("utf-8-sig")
    def npy(name):
        return np.load(io.BytesIO(find(f"phaseC_finetuned_v1/logs/test_logits/{name}.npy")))
    def load(p): return json.loads((ROOT/p).read_text(encoding='utf-8'))
    def save(p,d): (ROOT/p).write_text(json.dumps(d,ensure_ascii=False,indent=1),encoding='utf-8')
    ids={'teacher':('teacher|convnext','teacher_convnext','convnext'),
     'student-baseline':('baseline|mobilenet','baseline_mobilenet','mobilenet'),
     'student-baseline-r18':('baseline|resnet18','baseline_resnet18','resnet18'),
     'k1':('kd|retfound>mobilenet','kd_retfound_to_mobilenet','mobilenet'),
     'k2':('kd|retfound>resnet18','kd_retfound_to_resnet18','resnet18'),
     'k3':('kd|convnext>mobilenet','kd_convnext_to_mobilenet','mobilenet'),
     'k4':('kd|convnext>resnet18','kd_convnext_to_resnet18','resnet18')}
    bench={r['key']:r for r in csv.DictReader(text('benchmark_test_per_kelompok.csv').splitlines())}
    params={r['model']:round(float(r['params_juta'])*1e6) for r in csv.DictReader(text('efisiensi_model.csv').splitlines())}
    runs={(x['key'],x['seed']):x for x in json.loads(text('final_test_runs.json'))}
    y=npy('test_y'); names=['non_amd','early_amd','int_late_amd']
    res=load('data/results.json'); res['meta']={'dummy':False,'seeds':[42,43,44]}
    res['metrics']=[];res['confusion']={};res['roc']={}
    for i,(key,f,arch) in ids.items():
        b=bench[key]; m={'model':i}
        for out,src in [('accuracy','accuracy'),('f1','macro_f1'),('auc','auc_macro_ovr'),('dice','macro_f1')]:
            m[out]={'mean':round(float(b[src+'_mean']),4),'std':round(float(b[src+'_std']),4)}
        m['params']=params[arch]; res['metrics'].append(m)
        cm=runs[(key,42)]['test_metrics']['confusion_matrix']; res['confusion'][i]=cm
        z=npy(f'{f}_seed42').astype(float)
        p=np.exp(z-z.max(1,keepdims=True));p/=p.sum(1,keepdims=True)
        am=np.zeros((3,3),int)
        for a,c in zip(y,p.argmax(1)): am[a,c]+=1
        assert am.tolist()==cm, 'confusion matrix tidak cocok: '+i
        res['roc'][i]={}
        for c,n in enumerate(names):
            o=np.argsort(-p[:,c]); pos=(y[o]==c)
            tpr=np.r_[0,np.cumsum(pos)/pos.sum()]; fpr=np.r_[0,np.cumsum(~pos)/(~pos).sum()]
            pts=[[0.0,0.0]]+[[round(g,2),round(float(tpr[fpr<=g+1e-9].max()),3)] for g in np.linspace(0,1,51)]
            res['roc'][i][n]=pts
    E=lambda k,v:{'key':k,'value':v}; B=lambda i,e:{'id':i,'en':e}
    res['experiment']=[E('seeds','42, 43, 44'),
     E('epochs',B('maksimum 18 (patience 5). Model final: teacher ConvNeXt 9, teacher RETFound 12, baseline MobileNet 11, baseline ResNet18 9, K1 dan K3 6, K2 dan K4 11','max 18 (patience 5). Final models: ConvNeXt teacher 9, RETFound teacher 12, MobileNet baseline 11, ResNet18 baseline 9, K1 and K3 6, K2 and K4 11')),
     E('split',B('Development 1.326 citra (5 fold CV), test 234 citra, dipisah per pasien','Development 1,326 images (5 fold CV), test 234 images, split by patient')),
     E('optimizer','AdamW (weight decay 0.05)'),
     E('lr','RETFound 0.00015; ConvNeXt 0.00002; MobileNetV3 0.0001; ResNet18 0.0001'),
     E('batch','16'),E('temperature','4.0'),E('alpha','0.7'),
     E('augment',B('flip horizontal dan vertikal, rotasi 25 derajat, translasi, skala, jitter warna, random erasing','horizontal and vertical flip, 25 degree rotation, translation, scaling, color jitter, random erasing')),
     E('libs','PyTorch, torchvision, timm, ONNX Runtime Web')]
    refs=[]
    for s in find('naskah/DAFTAR_PUSTAKA.md').decode('utf-8').replace('\r','').split('\n\n'):
        s=s.strip()
        if not s or s.startswith('#') or s.startswith('---'): continue
        s=re.sub(r'\s*\[(Accessed|diakses)[^\]]*\]','',s).replace('*','').replace('<','').replace('>','')
        refs.append(s)
    res['references']=refs; save('data/results.json',res)
    s=load('samples/samples.json')
    s['dummy']=False; s['samples']=[]
    save('samples/samples.json',s)
    r=load('models/registry.json')
    for m in r['models']:
        if m['id'] not in ids:
            continue
        f=ROOT/'models'/f"{m['id']}.onnx"
        m.update(inputSize=384,params=params[ids[m['id']][2]],quant=None,file=f.name,status='active',version='1.0.0',sizeMB=round(f.stat().st_size/1e6,1))
        if m['role']=='teacher': m['name']={'id':'Teacher ConvNeXt Small','en':'Teacher ConvNeXt Small'}
    save('models/registry.json',r)


WEB = {
    'js/pages/results.js': r'''import { h } from "../lib/dom.js";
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
''',
    'js/ui/charts.js': r'''/* Grafik SVG ringan tanpa library. Animasi hanya memakai transform dan opacity. */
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
''',
    'data/compare.json': r'''{"teacher-retfound": {"non_amd": [[0.0, 0.0], [0.0, 0.24], [0.02, 0.37], [0.04, 0.409], [0.06, 0.429], [0.08, 0.545], [0.1, 0.643], [0.12, 0.656], [0.14, 0.662], [0.16, 0.662], [0.18, 0.701], [0.2, 0.708], [0.22, 0.74], [0.24, 0.747], [0.26, 0.747], [0.28, 0.844], [0.3, 0.851], [0.32, 0.857], [0.34, 0.89], [0.36, 0.896], [0.38, 0.909], [0.4, 0.916], [0.42, 0.922], [0.44, 0.929], [0.46, 0.929], [0.48, 0.948], [0.5, 0.948], [0.52, 0.961], [0.54, 0.968], [0.56, 0.968], [0.58, 0.981], [0.6, 0.981], [0.62, 0.981], [0.64, 0.987], [0.66, 0.987], [0.68, 0.994], [0.7, 1.0], [0.72, 1.0], [0.74, 1.0], [0.76, 1.0], [0.78, 1.0], [0.8, 1.0], [0.82, 1.0], [0.84, 1.0], [0.86, 1.0], [0.88, 1.0], [0.9, 1.0], [0.92, 1.0], [0.94, 1.0], [0.96, 1.0], [0.98, 1.0], [1.0, 1.0]], "early_amd": [[0.0, 0.0], [0.0, 0.0], [0.02, 0.0], [0.04, 0.0], [0.06, 0.062], [0.08, 0.062], [0.1, 0.188], [0.12, 0.25], [0.14, 0.312], [0.16, 0.312], [0.18, 0.312], [0.2, 0.312], [0.22, 0.312], [0.24, 0.375], [0.26, 0.438], [0.28, 0.438], [0.3, 0.438], [0.32, 0.5], [0.34, 0.625], [0.36, 0.625], [0.38, 0.688], [0.4, 0.75], [0.42, 0.812], [0.44, 0.938], [0.46, 0.938], [0.48, 0.938], [0.5, 0.938], [0.52, 0.938], [0.54, 0.938], [0.56, 0.938], [0.58, 0.938], [0.6, 0.938], [0.62, 0.938], [0.64, 0.938], [0.66, 1.0], [0.68, 1.0], [0.7, 1.0], [0.72, 1.0], [0.74, 1.0], [0.76, 1.0], [0.78, 1.0], [0.8, 1.0], [0.82, 1.0], [0.84, 1.0], [0.86, 1.0], [0.88, 1.0], [0.9, 1.0], [0.92, 1.0], [0.94, 1.0], [0.96, 1.0], [0.98, 1.0], [1.0, 1.0]], "int_late_amd": [[0.0, 0.0], [0.0, 0.062], [0.02, 0.297], [0.04, 0.438], [0.06, 0.578], [0.08, 0.641], [0.1, 0.703], [0.12, 0.734], [0.14, 0.75], [0.16, 0.75], [0.18, 0.766], [0.2, 0.812], [0.22, 0.812], [0.24, 0.812], [0.26, 0.844], [0.28, 0.859], [0.3, 0.859], [0.32, 0.859], [0.34, 0.859], [0.36, 0.891], [0.38, 0.891], [0.4, 0.891], [0.42, 0.906], [0.44, 0.906], [0.46, 0.906], [0.48, 0.906], [0.5, 0.906], [0.52, 0.922], [0.54, 0.922], [0.56, 0.922], [0.58, 0.922], [0.6, 0.922], [0.62, 0.922], [0.64, 0.922], [0.66, 0.922], [0.68, 0.922], [0.7, 0.922], [0.72, 0.922], [0.74, 0.922], [0.76, 0.938], [0.78, 0.953], [0.8, 0.953], [0.82, 0.969], [0.84, 0.984], [0.86, 0.984], [0.88, 1.0], [0.9, 1.0], [0.92, 1.0], [0.94, 1.0], [0.96, 1.0], [0.98, 1.0], [1.0, 1.0]]}}''',
    'js/ui/badge.js': r'''import { h } from "../lib/dom.js";
import { t } from "../i18n.js";
import { CONFIG } from "../../config.js";

/* Badge data contoh. Hilang semua jika CONFIG.showDummyBadge bernilai false. */
export const dummyBadge = () => (CONFIG.showDummyBadge ? h("span", { class: "badge" }, t("badge.dummy")) : null);

/* Penanda hasil yang dihitung lebih dulu, bukan dijalankan di browser. */
export const precomputedBadge = () => h("span", { class: "badge badge--solid" }, t("badge.precomputed"));

/* Data belum diisi, baik contoh maupun final. */
export const emptyBadge = () => h("span", { class: "badge" }, t("badge.empty"));
export const stateBadge = (state) => (state === "dummy" ? dummyBadge() : state === "empty" ? emptyBadge() : null);
''',
    'js/lib/registry.js': r'''/*
  Data situs = berkas di repo (sumber utama) digabung dengan pengaturan admin dari Supabase:
    model_settings  -> aktif atau nonaktif, status, versi tiap model
    sample_settings -> tampil atau tidaknya tiap gambar contoh
    site_config     -> konfigurasi eksperimen dan pustaka yang diedit di panel admin
  Jika Supabase belum diisi, offline, atau lambat, pengaturan admin dilewati dan berkas repo dipakai apa adanya.
*/
import { loadJSON } from "./data.js";
import { CONFIG } from "../../config.js";

const TTL = 30000;
let memo = null, memoAt = 0;

export function invalidateRemote() { memo = null; }

export function fetchRemote(timeout = 1500) {
  if (memo && Date.now() - memoAt < TTL) return memo;
  memoAt = Date.now();
  memo = (async () => {
    const { url, anonKey } = CONFIG.supabase;
    const empty = { model: [], sample: [], config: [] };
    if (!url || !anonKey || !navigator.onLine) return empty;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    const get = async (path) => {
      try {
        const r = await fetch(`${url}/rest/v1/${path}`, { headers: { apikey: anonKey }, signal: ctl.signal });
        return r.ok ? await r.json() : [];
      } catch { return []; }
    };
    try {
      const [model, sample, config] = await Promise.all([
        get("model_settings?select=model_id,enabled,status,version"),
        get("sample_settings?select=sample_id,enabled"),
        get("site_config?select=key,value"),
      ]);
      return { model, sample, config };
    } finally { clearTimeout(timer); }
  })();
  return memo;
}

export async function loadRegistry({ overrides = true } = {}) {
  const base = await loadJSON("models/registry.json");
  const map = Object.fromEntries((overrides ? (await fetchRemote()).model : []).map((o) => [o.model_id, o]));
  const models = base.models.map((m) => {
    const o = map[m.id];
    return o ? { ...m, enabled: o.enabled !== false, status: o.status || m.status, version: o.version || m.version } : { ...m, enabled: true };
  });
  return { ...base, models };
}

export async function loadSamples({ overrides = true } = {}) {
  const base = await loadJSON("samples/samples.json");
  const off = new Set((overrides ? (await fetchRemote()).sample : []).filter((o) => o.enabled === false).map((o) => o.sample_id));
  return { ...base, samples: base.samples.filter((s) => !off.has(s.id)) };
}

/* Foto dosen hanya boleh berasal dari folder assets/photos di repo. */
export const LECTURER_PHOTO_RE = /^assets\/photos\/[\w.-]+\.(?:jpe?g|png|webp|svg)$/i;

/* Dosen: 5 slot. Data repo ditimpa pengaturan admin (kunci "lecturers" di site_config). */
export const MAX_LECTURERS = 5;
export const ROLES = {
  pembimbing: { id: "Dosen Pembimbing", en: "Supervisor" },
  penguji: { id: "Dosen Penguji", en: "Examiner" },
  ketua_penguji: { id: "Ketua Penguji", en: "Chief Examiner" },
};
export function slotIds(base) {
  const ids = base.lecturers.map((l) => l.id);
  while (ids.length < MAX_LECTURERS) ids.push(`dosen-${ids.length + 1}`);
  return ids.slice(0, MAX_LECTURERS);
}
/* Teks manual lama seperti "Dosen Pembimbing 2" dikenali sebagai peran otomatis. */
function normalizeRole(role, title) {
  const m = String(title || "").trim().toLowerCase().match(/^(ketua (?:dosen )?penguji|(?:dosen )?pembimbing|dospem|(?:dosen )?penguji)\s*\d*$/);
  if (m) return { role: m[1].startsWith("ketua") ? "ketua_penguji" : m[1].includes("penguji") ? "penguji" : "pembimbing", title: "" };
  return title && title.trim() ? { role: "", title: title.trim() } : { role: role || "", title: "" };
}
export function mergeLecturers(base, ov = {}) {
  return slotIds(base).map((id) => {
    const l = { id, name: "", title: "", role: "", photo: "", show: false, ...base.lecturers.find((x) => x.id === id), ...ov[id] };
    return { ...l, ...normalizeRole(l.role, l.title), show: l.show === true };
  }).filter((l) => (l.name || "").trim());
}
/* Label peran bernomor. Dihitung dari semua dosen (termasuk yang disembunyikan), sesuai urutan. */
export function roleLabels(list, lang = "id") {
  const count = {};
  return list.map((l) => {
    if (l.title) return l.title;
    if (!ROLES[l.role]) return "";
    if (l.role === "ketua_penguji") return ROLES[l.role][lang];
    count[l.role] = (count[l.role] || 0) + 1;
    return `${ROLES[l.role][lang]} ${count[l.role]}`;
  });
}
export async function loadLecturers({ overrides = true } = {}) {
  const base = await loadJSON("data/lecturers.json");
  const row = (overrides ? (await fetchRemote()).config : []).find((c) => c.key === "lecturers");
  const list = mergeLecturers(base, row?.value || {});
  const labels = roleLabels(list, document.documentElement.lang === "en" ? "en" : "id");
  return list.map((l, i) => ({ ...l, label: labels[i], photo: LECTURER_PHOTO_RE.test(l.photo || "") ? l.photo : null }));
}

/*
  Status data ditentukan dari isinya, jadi edit manual maupun otomatis langsung terbaca:
    "dummy" = masih sama dengan data contoh asli (data/dummy/results.json)
    "empty" = belum diisi
    "final" = sudah diganti
*/
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const blank = (v) => v == null || v === "" || (typeof v === "object" && !Object.keys(v).length);
export const modelState = (m) => (m.status === "dummy" ? "dummy" : m.file ? "final" : "empty");

function metricState(cur, dum) {
  if (blank(cur.metrics)) return "empty";
  const rowDummy = (cur.metrics || []).some((r) => (dum.metrics || []).some((d) => same(r, d)));
  const partDummy = ["confusion", "roc"].some((k) => Object.entries(cur[k] || {}).some(([id, v]) => same(v, dum[k]?.[id])));
  return rowDummy || partDummy ? "dummy" : "final";
}
const listState = (cur, dum) => (blank(cur) || cur.every((e) => blank(e.value ?? e)) ? "empty" : same(cur, dum) ? "dummy" : "final");

export async function loadResults({ overrides = true } = {}) {
  const [base, dum] = await Promise.all([loadJSON("data/results.json"), loadJSON("data/dummy/results.json").catch(() => ({}))]);
  const cfg = Object.fromEntries((overrides ? (await fetchRemote()).config : []).map((c) => [c.key, c.value]));
  const experiment = Array.isArray(cfg.experiment) ? cfg.experiment : base.experiment || [];
  const references = Array.isArray(cfg.references) ? cfg.references : base.references || [];
  const state = metricState(base, dum);
  return {
    ...base, experiment, references, state,
    expState: listState(experiment, dum.experiment),
    meta: { ...base.meta, dummy: state === "dummy" },
  };
}
''',
    'js/pages/demo.js': r'''/*
  Halaman Demo. Pilihan model:
    auto     = student KD terbaik (F1 tertinggi), hanya menampilkan kelas
    compare  = teacher terbaik, student KD terbaik, dan baseline terbaik beserta angkanya
    id model = satu model beserta angkanya
*/
import { h } from "../lib/dom.js";
import { t, fmtNum } from "../i18n.js";
import { CONFIG } from "../../config.js";
import { perf } from "../perf.js";
import { loadRegistry, loadSamples, loadResults, modelState } from "../lib/registry.js";
import { loadForPreview, toTensor } from "../lib/image.js";
import { createClient } from "../lib/inferClient.js";
import { icon } from "../ui/icons.js";
import { dummyBadge, emptyBadge, stateBadge } from "../ui/badge.js";
import { getSession } from "../auth.js";
import { logUsage } from "../stats.js";
import { offlineCard } from "../ui/offlineCard.js";
import { mname, formatParams, pct } from "../lib/format.js";

const CLASS_STYLE = { non_amd: ["check", "ok"], early_amd: ["alert", "warn"], int_late_amd: ["warn", "bad"] };
const MAX_FILE_MB = 25;
const argmax = (a) => a.indexOf(Math.max(...a));

export default async function render(root) {
  if (CONFIG.requireLoginForDemo && !(await getSession())) {
    root.append(h("section", { class: "wrap block" }, h("div", { class: "card", style: "max-width:520px;margin:24px auto" },
      h("p", {}, t("demo.gate")), h("a", { class: "btn btn--primary", href: "#/login" }, t("demo.gate.btn")))));
    return;
  }

  const [reg, sampleData, resData] = await Promise.all([loadRegistry(), loadSamples(), loadResults()]);
  const byId = Object.fromEntries(reg.models.map((m) => [m.id, m]));
  const models = reg.models.filter((m) => m.enabled !== false);
  const metricOf = Object.fromEntries((resData.metrics || []).map((r) => [r.model, r]));
  const score = (m) => (modelState(m) === "empty" ? -2 : metricOf[m.id]?.f1?.mean ?? -1);
  const top = (list) => [...list].sort((a, b) => score(b) - score(a))[0];
  const best = {
    teacher: top(models.filter((m) => m.role === "teacher")),
    kd: top(models.filter((m) => m.role === "student" && m.kd)),
    base: top(models.filter((m) => m.role === "student" && !m.kd)),
  };
  const ortBase = new URL("libs/ort/", location.href).href;

  let choice = byId[CONFIG.defaultModel] ? CONFIG.defaultModel : "auto";
  let cur = null;          // gambar aktif: {canvas, url, width, height, sample}
  let busy = false;
  const client = createClient();

  /* ---------- Panel input ---------- */
  const status = h("p", { class: "status", role: "status", "aria-live": "polite" }, t("demo.status.idle"));
  const prog = h("progress", { class: "prog", max: 1, value: 0, hidden: true });
  const setStatus = (msg, err = false) => { status.textContent = msg; status.classList.toggle("is-error", err); };

  const fileInput = h("input", { type: "file", accept: "image/*", class: "sr-only", onchange: (e) => pickFile(e.target.files[0]) });
  const camInput = h("input", { type: "file", accept: "image/*", capture: "environment", class: "sr-only", onchange: (e) => pickFile(e.target.files[0]) });
  const drop = h("label", { class: "dropzone" },
    icon("upload"), h("span", {}, t("demo.input.drop")), h("span", { class: "btn btn--outline" }, t("demo.btn.file")), fileInput);
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("is-over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("is-over"); pickFile(e.dataTransfer.files[0]); });

  const camBtn = matchMedia("(pointer: coarse)").matches
    ? h("label", { class: "btn btn--outline", style: "margin-top:12px;width:100%" }, icon("camera"), t("demo.btn.camera"), camInput) : null;

  const samplesDummy = sampleData.samples.some((x) => /samples\/s[123]\.svg$/.test(x.image));
  const thumbs = sampleData.samples.length ? h("ul", { class: "thumbs" }, sampleData.samples.map((s, i) => h("li", {},
    h("button", { class: "thumb", type: "button", onclick: () => pickSample(s) },
      h("img", { src: s.image, alt: "", width: 96, height: 96, loading: "lazy" }), t("demo.sample.n", { n: i + 1 })))))
    : h("p", {}, emptyBadge());

  /* Pemilih model */
  const select = h("select", { id: "mdl", onchange: () => { choice = select.value; resetResults(); } },
    [["auto", t("demo.mode.auto")], ["compare", t("demo.mode.compare")], ...models.map((m) => [m.id, mname(m)])]
      .map(([value, label]) => h("option", { value, selected: value === choice }, label)));
  const picker = h("div", { class: "field" }, h("label", { for: "mdl" }, t("demo.model.label")), select);

  const runBtn = h("button", { class: "btn btn--primary btn--lg", type: "button", style: "width:100%;margin-top:16px", disabled: true, onclick: run }, t("demo.run"));

  const stageImg = h("img", { alt: t("demo.preview.alt") });
  const camHolder = h("div", { class: "stage__cam" });
  const stage = h("div", { class: "stage show-cam", hidden: true }, stageImg, camHolder, h("div", { class: "scan" }));

  const input = h("section", { class: "card panel reveal" },
    h("h2", {}, t("demo.input.title")), drop, camBtn,
    h("p", { class: "muted", style: "margin:16px 0 0" }, t("demo.samples"), " ", samplesDummy ? dummyBadge() : null), thumbs,
    picker, runBtn, status, prog, stage);

  /* ---------- Panel hasil ---------- */
  const modelsBox = h("div", { class: "models" });
  const camToggle = h("button", { class: "btn btn--outline", type: "button", "aria-pressed": "true", onclick: () => {
    const on = stage.classList.toggle("show-cam");
    camToggle.setAttribute("aria-pressed", String(on));
  } }, t("demo.cam.toggle"));
  const camNote = h("p", {}, "");
  const camBar = h("div", { class: "cam-bar", hidden: true }, camToggle, camNote);
  const userBox = h("article", { class: "card ucard", hidden: true });

  const results = h("section", { class: "panel reveal" },
    h("h2", {}, t("demo.result.title")), userBox, modelsBox, camBar);

  /* Kartu yang ditampilkan menurut pilihan. */
  function plan() {
    if (choice === "auto") return [{ model: best.kd }];
    if (choice === "compare") return [["teacher", best.teacher], ["kd", best.kd], ["base", best.base]]
      .filter(([, m]) => m).map(([k, model]) => ({ model, role: t("demo.best." + k) }));
    return [{ model: byId[choice], role: mname(byId[choice]) }];
  }
  const newCard = (slot) => { slot.el = h("article", { class: "card mcard" }); return slot; };
  const headOf = (slot, ...extra) => h("div", { class: "mcard__head" }, h("span", { class: "mcard__role" }, slot.role), ...extra);

  function resetResults() {
    const simple = choice === "auto";
    modelsBox.hidden = simple;
    userBox.hidden = !simple;
    camBar.hidden = true;
    camHolder.replaceChildren();
    userBox.replaceChildren(h("p", { class: "empty" }, t("demo.result.empty")));
    modelsBox.replaceChildren(...(simple ? [] : plan().map(newCard).map((slot) => {
      slot.el.append(headOf(slot), h("p", { class: "empty" }, t("demo.result.empty")));
      return slot.el;
    })));
  }

  /* Mode default: hanya kelas hasil. */
  function fillUser(res, m) {
    const key = m.labels[argmax(res.probs)], [ic, tone] = CLASS_STYLE[key];
    userBox.replaceChildren(
      h("div", { class: `pred pred--${tone} pred--big` }, icon(ic),
        h("div", {}, h("small", {}, t("demo.user.result")), h("strong", {}, t("class." + key)))),
      h("p", { class: "muted", style: "margin:12px 0 0" }, t("demo.user.advice")),
      ...(modelState(m) === "dummy" && CONFIG.showDummyBadge ? [h("p", {}, dummyBadge())] : []));
  }

  function fillCard(slot, res) {
    const m = slot.model, r = metricOf[m.id];
    const bi = argmax(res.probs), key = m.labels[bi], [ic, tone] = CLASS_STYLE[key];
    const rows = [[t("demo.time"), t("demo.ms", { n: fmtNum(res.ms, 0) })], [t("demo.params"), formatParams(m.params)]];
    if (m.sizeMB != null) rows.push([t("demo.size"), fmtNum(m.sizeMB, 1) + " MB"]);
    ["accuracy", "f1", "auc"].forEach((k) => { if (r?.[k]) rows.push([t("metric." + k), pct(r[k].mean)]); });

    slot.el.classList.remove("in");
    slot.el.replaceChildren(
      headOf(slot, stateBadge(modelState(m))),
      ...(mname(m) !== slot.role ? [h("h3", {}, mname(m))] : []),
      h("div", { class: `pred pred--${tone}` }, icon(ic),
        h("div", {}, h("small", {}, t("demo.pred")), h("strong", {}, t("class." + key)),
          h("small", {}, t("demo.conf") + " " + pct(res.probs[bi])))),
      h("div", {}, m.labels.map((k, i) => h("div", { class: "bar" },
        h("span", { class: "bar__name" }, t("class." + k)),
        h("div", { class: "bar__track" }, h("div", { class: "bar__fill", style: `--v:${res.probs[i].toFixed(3)}` })),
        h("span", { class: "bar__val" }, pct(res.probs[i]))))),
      h("dl", { class: "meta" }, rows.flatMap(([a, b]) => [h("dt", {}, a), h("dd", {}, b)])));
    requestAnimationFrame(() => requestAnimationFrame(() => slot.el.classList.add("in")));
  }

  /* ---------- Memilih gambar ---------- */
  function setImage(img) {
    if (cur) URL.revokeObjectURL(cur.url);
    cur = img;
    stageImg.src = img.url;
    stage.style.setProperty("--ar", (img.width / img.height).toFixed(4));
    stage.hidden = false;
    runBtn.disabled = false;
    resetResults();
    setStatus(t("demo.status.ready"));
  }

  async function pickFile(file) {
    if (!file || busy) return;
    if (!file.type.startsWith("image/")) return setStatus(t("demo.status.badfile"), true);
    if (file.size > MAX_FILE_MB * 1024 * 1024) return setStatus(t("demo.status.toobig"), true);
    setStatus(t("demo.status.resizing"));
    try { setImage({ ...(await loadForPreview(file, CONFIG.maxPreviewPx)), sample: null }); }
    catch { setStatus(t("demo.status.error"), true); }
  }

  async function pickSample(sample) {
    if (busy) return;
    setStatus(t("demo.status.resizing"));
    try { setImage({ ...(await loadForPreview(sample.image, CONFIG.maxPreviewPx)), sample }); run(); }
    catch { setStatus(t("demo.status.error"), true); }
  }

  /* ---------- Grad-CAM dari model (jika model mengeluarkan "cam") ---------- */
  function drawCam(cam) {
    const dims = cam.dims, H = dims[dims.length - 2], W = dims[dims.length - 1];
    const vals = cam.data.slice(-H * W);
    const lo = Math.min(...vals), hi = Math.max(...vals) || 1;
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const ctx = c.getContext("2d"), img = ctx.createImageData(W, H);
    const clamp = (x) => Math.max(0, Math.min(1, x));
    vals.forEach((v, i) => {
      const p = (v - lo) / (hi - lo || 1); // skala jet sederhana: biru, hijau, kuning, merah
      img.data.set([255 * clamp(1.5 - Math.abs(4 * p - 3)), 255 * clamp(1.5 - Math.abs(4 * p - 2)), 255 * clamp(1.5 - Math.abs(4 * p - 1)), 255 * Math.pow(p, 0.8)], i * 4);
    });
    ctx.putImageData(img, 0, 0);
    camHolder.replaceChildren(c);
  }

  /* ---------- Menjalankan analisis ---------- */
  function setBusy(on) {
    busy = on; runBtn.disabled = on; select.disabled = on;
  }

  async function run() {
    if (!cur || busy) return;
    setBusy(true);
    stage.classList.add("is-scanning");
    resetResults();
    const t0 = performance.now();
    const simple = choice === "auto";
    const slots = plan();
    if (!simple) {
      slots.forEach(newCard);
      modelsBox.replaceChildren(...slots.map((x) => x.el));
    }
    let cam = null;
    try {
      prog.hidden = false; prog.max = Math.max(1, slots.length); prog.value = 0;
      for (let i = 0; i < slots.length; i++) {
        const slot = slots[i], m = slot.model;
        if (!m || modelState(m) === "empty") {
          if (simple) userBox.replaceChildren(h("p", {}, emptyBadge()));
          else slot.el.replaceChildren(headOf(slot), h("p", {}, emptyBadge()));
          continue;
        }
        const real = modelState(m) === "final";
        const step = t("demo.step", { i: i + 1, n: slots.length });
        setStatus(simple ? t("demo.status.simple") : `${step} ${t("demo.status.loading", { name: mname(m) })}`);
        await client.load({ id: m.id, url: real ? new URL(`models/${m.file}?v=${encodeURIComponent(m.version || 1)}`, location.href).href : null, ortBase, threads: perf.threads });
        setStatus(simple ? t("demo.status.simple") : `${step} ${t("demo.status.running", { name: mname(m) })}`);
        const res = await client.run(toTensor(cur.canvas, m), m.inputSize);
        await client.release(); // satu model di memori pada satu waktu
        if (real || CONFIG.logDummyUsage) logUsage({ model: m.id, cls: m.labels[argmax(res.probs)], ms: res.ms });
        if (simple) fillUser(res, m);
        else fillCard(slot, res);
        cam = res.cam || cam;
        prog.value = i + 1;
      }

      camHolder.replaceChildren();
      camBar.hidden = simple;
      if (!simple && cur.sample && cur.sample.cam) {
        camHolder.append(h("img", { src: cur.sample.cam, alt: "" }));
        camNote.textContent = t("demo.cam.hint"); camToggle.hidden = false;
      } else if (!simple && cam) {
        drawCam(cam);
        camNote.textContent = t("demo.cam.hint"); camToggle.hidden = false;
      } else {
        camNote.textContent = t("demo.cam.na"); camToggle.hidden = true;
      }
      setStatus(t("demo.status.done", { s: fmtNum((performance.now() - t0) / 1000, 1) }));
      if (results.getBoundingClientRect().top > window.innerHeight * 0.6) {
        results.scrollIntoView({ behavior: perf.reduced ? "auto" : "smooth", block: "start" });
      }
    } catch (err) {
      console.error(err);
      client.terminate();
      setStatus(t("demo.status.error"), true);
    } finally {
      setBusy(false); prog.hidden = true;
      stage.classList.remove("is-scanning");
    }
  }

  /* ---------- Panduan, FAQ, disclaimer ---------- */
  const how = h("section", { class: "block reveal" }, h("h2", {}, t("demo.how.title")),
    h("ol", { class: "steps" }, ["1", "2", "3"].map((n) => h("li", {}, h("div", {}, h("strong", {}, t(`demo.how.${n}.t`)), h("span", { class: "muted" }, t(`demo.how.${n}.d`)))))));
  const faq = h("section", { class: "block reveal" }, h("h2", {}, t("demo.faq.title")),
    ["1", "2", "3", "4", "5"].map((n) => h("details", {}, h("summary", {}, t(`demo.faq.${n}.q`)), h("p", {}, t(`demo.faq.${n}.a`)))));

  resetResults();
  root.append(h("div", { class: "wrap" },
    h("div", { class: "page-head reveal" }, h("h1", {}, t("demo.title")), h("p", {}, t("demo.intro"))),
    h("div", { class: "demo" }, input, results),
    h("div", { class: "notice reveal", style: "margin-top:20px" }, h("strong", {}, t("demo.disclaimer"))),
    offlineCard(reg, sampleData), how, faq));

  return () => { client.terminate(); if (cur) URL.revokeObjectURL(cur.url); };
}''',
}
ORIGINAL = "9665574"  # commit berisi data contoh asli
DATA = ["data/results.json", "models/registry.json", "samples/samples.json"]
TEXT = {
    "badge.empty": ("Data belum diisi", "No data yet"),
    "demo.mode.auto": ("Default (hasil saja)", "Default (result only)"),
    "demo.mode.compare": ("Pembanding (terbaik vs terbaik)", "Compare the best"),
    "demo.best.teacher": ("Teacher terbaik", "Best teacher"),
    "demo.best.kd": ("Student KD terbaik", "Best KD student"),
    "demo.best.base": ("Baseline terbaik", "Best baseline"),
    "demo.model.label": ("Pilih model", "Choose a model"),
    "cfg.split": ("Pembagian data", "Data split"),
}

def read(path):
    return (ROOT / path).read_text(encoding="utf-8")

def write(path, text):
    p = ROOT / path
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text, encoding="utf-8")

def original(path):
    r = subprocess.run(["git", "show", f"{ORIGINAL}:{path}"], cwd=ROOT, capture_output=True)
    if r.returncode:
        sys.exit("Gagal mengambil data contoh dari Git: " + r.stderr.decode(errors="ignore"))
    return r.stdout.decode("utf-8")

def bump():
    write("sw.js", re.sub(r'VERSION = "v(\d+)"', lambda g: f'VERSION = "v{int(g[1]) + 1}"', read("sw.js"), count=1))

def install():
    write("data/dummy/results.json", original("data/results.json"))
    for path, text in WEB.items():
        write(path, text)
    about = read("js/pages/about.js")
    about = about.replace("import { dummyBadge }", "import { stateBadge }").replace("data.meta.dummy ? dummyBadge() : null", "stateBadge(data.expState)")
    write("js/pages/about.js", about)
    for i, lang in enumerate(["id", "en"]):
        d = json.loads(read(f"i18n/{lang}.json"))
        d.update({k: v[i] for k, v in TEXT.items()})
        write(f"i18n/{lang}.json", json.dumps(d, ensure_ascii=False, indent=2))
    sw = read("sw.js")
    if "data/dummy/results.json" not in sw:
        write("sw.js", sw.replace('"data/results.json",', '"data/results.json", "data/dummy/results.json",'))
    cfg = read("config.js").replace("showDummyBadge: false", "showDummyBadge: true").replace("showDice: true", "showDice: false")
    write("config.js", cfg)

def find_zip(pattern):
    home = Path.home()
    for folder in [ROOT, ROOT.parent, home / "Downloads", home / "Desktop", home / "Documents"]:
        if folder.is_dir():
            hits = sorted(folder.glob(pattern)) or sorted(folder.glob("*/" + pattern))
            if hits:
                return hits[0]
    sys.exit(f"File {pattern} tidak ketemu. Taruh di folder Downloads.")

if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "isi"
    if mode == "reset":
        install()
        for path in DATA:
            write(path, original(path))
        bump()
        print("SELESAI. Kembali ke data contoh.")
    elif mode == "tampilan":
        install()
        bump()
        print("SELESAI. Tampilan diperbarui, model dan data tidak diubah.")
    elif mode == "kosong":
        install()
        res = json.loads(read("data/results.json"))
        res.update(meta={"dummy": False, "seeds": []}, metrics=[], confusion={}, roc={}, experiment=[], references=[])
        write("data/results.json", json.dumps(res, ensure_ascii=False, indent=1))
        reg = json.loads(read("models/registry.json"))
        for m in reg["models"]:
            m.update(status="active", file=None, sizeMB=None)
        write("models/registry.json", json.dumps(reg, ensure_ascii=False, indent=1))
        write("samples/samples.json", json.dumps({"dummy": False, "samples": []}, indent=1))
        bump()
        print("SELESAI. Semua data dikosongkan.")
    else:
        if mode == "isi":
            ckpt = Source(find_zip("phaseC_final_s42_ckpts*.zip"))
            ta = Source(find_zip("TA_Yudhistira*.zip"))
        else:
            ckpt = ta = Source(mode)  # lokasi folder TA
        install()
        export(ckpt)
        fill(ta)
        bump()
        print("SELESAI. Fitur terpasang, model dikonversi, data terisi.")