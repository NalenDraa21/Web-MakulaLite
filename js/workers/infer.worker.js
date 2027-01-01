/*
  Worker inferensi. Berjalan terpisah dari antarmuka supaya layar tidak membeku.
  Model berstatus "active" dijalankan dengan ONNX Runtime Web (WASM).
  Model berstatus "dummy" disimulasikan, jadi demo tetap bisa dicoba sebelum model final ada.
*/
let ortLib = null, session = null, loadedId = null, simulated = false;

const post = (m) => self.postMessage(m);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function softmax(a) {
  const arr = Array.from(a);
  const mx = Math.max(...arr);
  const e = arr.map((v) => Math.exp(v - mx));
  const sum = e.reduce((x, y) => x + y, 0);
  return e.map((v) => v / sum);
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 1000;
}

/* Probabilitas palsu yang stabil: sama untuk gambar dan model yang sama. */
function fakeProbs(tensor, id) {
  let sum = 0, n = 0;
  for (let i = 0; i < tensor.length; i += 97) { sum += tensor[i]; n++; }
  const mu = sum / n, seed = hash(id);
  return softmax([0, 1, 2].map((i) => Math.sin(mu * 7 + seed * 0.013 * (i + 1) + i * 2.1) * 2.2));
}

async function release() {
  if (session) { try { await session.release(); } catch { /* abaikan */ } }
  session = null; loadedId = null; simulated = false;
}

self.onmessage = async ({ data: m }) => {
  try {
    if (m.type === "load") {
      await release();
      if (!m.url) {
        simulated = true;
      } else {
        if (!ortLib) {
          importScripts(m.ortBase + "ort.wasm.min.js");
          ortLib = self.ort; // nama berbeda agar tidak bentrok dengan global ort dari pustaka
          ortLib.env.wasm.wasmPaths = m.ortBase;
          ortLib.env.wasm.numThreads = m.threads || 1; // tanpa cross-origin isolation otomatis satu thread
        }
        session = await ortLib.InferenceSession.create(m.url, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
      }
      loadedId = m.id;
      post({ rid: m.rid, type: "loaded" });
    } else if (m.type === "run") {
      const t0 = performance.now();
      let probs, cam = null;
      if (simulated) {
        await sleep(150 + Math.random() * 200);
        probs = fakeProbs(m.tensor, loadedId);
      } else {
        const input = new ortLib.Tensor("float32", m.tensor, [1, 3, m.size, m.size]);
        const out = await session.run({ [session.inputNames[0]]: input });
        probs = softmax(out[session.outputNames[0]].data);
        // Model yang diekspor khusus boleh punya keluaran kedua bernama "cam" (peta aktivasi).
        const camName = session.outputNames.find((n) => n === "cam" || n === "gradcam");
        if (camName) cam = { data: Array.from(out[camName].data), dims: out[camName].dims };
      }
      post({ rid: m.rid, type: "result", probs, ms: performance.now() - t0, cam, simulated });
    } else if (m.type === "release") {
      await release();
      post({ rid: m.rid, type: "released" });
    }
  } catch (err) {
    post({ rid: m.rid, type: "error", message: String((err && err.message) || err) });
  }
};
