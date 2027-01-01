/* Pembungkus Web Worker. Satu model aktif pada satu waktu, dilepas setelah dipakai. */
export function createClient() {
  let worker = null, rid = 0;
  const pending = new Map();

  function ensure() {
    if (worker) return worker;
    worker = new Worker("js/workers/infer.worker.js");
    worker.onmessage = ({ data }) => {
      const p = pending.get(data.rid);
      if (!p) return;
      pending.delete(data.rid);
      if (data.type === "error") p.reject(new Error(data.message));
      else p.resolve(data);
    };
    worker.onerror = (e) => {
      for (const p of pending.values()) p.reject(new Error(e.message || "worker"));
      pending.clear();
    };
    return worker;
  }

  const call = (msg, transfer = []) =>
    new Promise((resolve, reject) => {
      const id = ++rid;
      pending.set(id, { resolve, reject });
      ensure().postMessage({ ...msg, rid: id }, transfer);
    });

  return {
    load: (opts) => call({ type: "load", ...opts }),
    run: (tensor, size) => call({ type: "run", tensor, size }, [tensor.buffer]),
    release: () => call({ type: "release" }),
    terminate() { if (worker) worker.terminate(); worker = null; pending.clear(); },
  };
}
