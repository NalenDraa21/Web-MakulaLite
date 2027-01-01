/* Pengolahan gambar di browser. Gambar tidak pernah dikirim ke server. */

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.decoding = "async";
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error("image"));
    im.src = src;
  });
}

/* Perkecil gambar (sisi terpanjang maksimal maxPx) dan buat URL pratinjau. */
export async function loadForPreview(src, maxPx) {
  const isFile = src instanceof Blob;
  const url = isFile ? URL.createObjectURL(src) : src;
  try {
    const im = await loadImage(url);
    const sw = im.naturalWidth || 512, sh = im.naturalHeight || 512;
    const k = Math.min(1, maxPx / Math.max(sw, sh));
    const width = Math.round(sw * k), height = Math.round(sh * k);
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    canvas.getContext("2d").drawImage(im, 0, 0, width, height);
    const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.88));
    return { canvas, width, height, url: URL.createObjectURL(blob) };
  } finally {
    if (isFile) URL.revokeObjectURL(url);
  }
}
function cropFundus(src) {
  const { width: w, height: h } = src;
  const d = src.getContext("2d").getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1, n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (Math.max(d[i], d[i + 1], d[i + 2]) > 10) {
      n++;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
  }
  if (n / (w * h) < 0.05) return src;
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1, side = Math.max(cw, ch);
  const out = document.createElement("canvas");
  out.width = out.height = side;
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, side, side);
  ctx.drawImage(src, x0, y0, cw, ch,
    Math.floor((side - cw) / 2), Math.floor((side - ch) / 2), cw, ch);
  return out;
}

/* Ubah ke tensor float32 berformat CHW sesuai ukuran dan normalisasi di registry. */
export function toTensor(src, model) {
  const n = model.inputSize;
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
  ctx.drawImage(model.fovCrop ? cropFundus(src) : src, 0, 0, n, n);
  const d = ctx.getImageData(0, 0, n, n).data;
  const { mean, std } = model.normalization;
  const px = n * n;
  const out = new Float32Array(3 * px);
  for (let i = 0; i < px; i++) {
    for (let ch = 0; ch < 3; ch++) out[ch * px + i] = (d[i * 4 + ch] / 255 - mean[ch]) / std[ch];
  }
  return out;
}
