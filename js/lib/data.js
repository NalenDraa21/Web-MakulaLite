/* Ambil JSON sekali saja, hasilnya disimpan di memori. */
const cache = new Map();

export function loadJSON(path) {
  if (!cache.has(path)) {
    const p = fetch(path, { cache: "no-cache" }).then((r) => {
      if (!r.ok) throw new Error(`${path} (${r.status})`);
      return r.json();
    });
    p.catch(() => cache.delete(path));
    cache.set(path, p);
  }
  return cache.get(path);
}
