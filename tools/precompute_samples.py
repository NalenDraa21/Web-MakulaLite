"""
Menghitung prediksi prahitung untuk gambar contoh ASLI dari dataset (README, Versi A).

Hasilnya:
  samples/s1.jpg, s2.jpg, ...        gambar contoh (sisi terpanjang 512 px)
  samples/s1_cam.png, ...            overlay Grad-CAM transparan dari teacher
  samples/samples.json               prediksi teacher untuk tiap gambar

Cara pakai (Colab atau lokal, butuh torch, torchvision, pillow, numpy):
  1. Ubah build_teacher(), TARGET_LAYER, dan USE_VIT_RESHAPE di bagian PENGATURAN.
  2. python tools/precompute_samples.py --images folder_gambar --out samples

STATUS: skrip ini belum diuji dengan model teacher Anda. Periksa hasilnya dengan mata,
terutama arah label dan Grad-CAM, sebelum dipakai di seminar.
Setelah selesai, hapus s1.svg sampai s3.svg lama di samples/, dan perbarui daftar PRECACHE di sw.js
(atau andalkan tombol "Siapkan mode offline", yang membaca samples.json).
"""
import argparse
import json
import pathlib

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image

# ---------------------------- PENGATURAN ----------------------------
CLASS_ORDER = ["non_amd", "early_amd", "int_late_amd"]   # harus sama dengan urutan label di models/registry.json
INPUT_SIZE = 224
MEAN, STD = [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]  # harus sama dengan normalization di registry.json
USE_VIT_RESHAPE = True                                    # True untuk ViT, False untuk CNN


def build_teacher():
    """Kembalikan model teacher yang sudah dimuat bobotnya. Contoh ViT dari timm:
        import timm
        m = timm.create_model("vit_large_patch16_224", num_classes=3)
        m.load_state_dict(torch.load("teacher.pt", map_location="cpu"))
        return m
    """
    raise NotImplementedError("Isi build_teacher() dengan model teacher Anda.")


def target_layer(model):
    """Lapisan untuk Grad-CAM. ViT timm: model.blocks[-1].norm1. CNN: lapisan konvolusi terakhir."""
    return model.blocks[-1].norm1
# --------------------------------------------------------------------


def preprocess(img):
    x = np.asarray(img.convert("RGB").resize((INPUT_SIZE, INPUT_SIZE)), dtype=np.float32) / 255.0
    x = (x - np.array(MEAN, dtype=np.float32)) / np.array(STD, dtype=np.float32)
    return torch.from_numpy(x.transpose(2, 0, 1)).unsqueeze(0)


def vit_reshape(t):
    t = t[:, 1:, :]                       # buang token CLS
    side = int(t.shape[1] ** 0.5)
    return t.reshape(t.size(0), side, side, t.size(2)).permute(0, 3, 1, 2)


def grad_cam(model, layer, x, class_idx):
    feats, grads = {}, {}
    h1 = layer.register_forward_hook(lambda m, i, o: feats.__setitem__("v", o))
    h2 = layer.register_full_backward_hook(lambda m, gi, go: grads.__setitem__("v", go[0]))
    model.zero_grad()
    out = model(x)
    out[0, class_idx].backward()
    h1.remove(); h2.remove()
    f, g = feats["v"], grads["v"]
    if USE_VIT_RESHAPE:
        f, g = vit_reshape(f), vit_reshape(g)
    w = g.mean(dim=(2, 3), keepdim=True)
    cam = F.relu((w * f).sum(dim=1, keepdim=True))
    cam = F.interpolate(cam, size=(INPUT_SIZE, INPUT_SIZE), mode="bilinear", align_corners=False)[0, 0]
    cam = cam - cam.min()
    return (cam / (cam.max() + 1e-8)).detach().numpy()


def jet(p):
    c = lambda x: np.clip(x, 0, 1)
    return np.stack([c(1.5 - abs(4 * p - 3)), c(1.5 - abs(4 * p - 2)), c(1.5 - abs(4 * p - 1))], axis=-1)


def cam_to_png(cam, size, path):
    rgb = (jet(cam) * 255).astype(np.uint8)
    alpha = (np.power(cam, 0.8) * 255).astype(np.uint8)
    img = Image.fromarray(np.dstack([rgb, alpha]), "RGBA").resize(size, Image.BILINEAR)
    img.save(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--images", required=True, help="folder berisi gambar fundus (jpg atau png)")
    ap.add_argument("--out", default="samples")
    ap.add_argument("--truth", default="", help="label sebenarnya dipisah koma, urut nama berkas (opsional)")
    args = ap.parse_args()

    out = pathlib.Path(args.out); out.mkdir(parents=True, exist_ok=True)
    files = sorted(p for p in pathlib.Path(args.images).iterdir() if p.suffix.lower() in {".jpg", ".jpeg", ".png"})
    truth = [t.strip() for t in args.truth.split(",")] if args.truth else []
    model = build_teacher().eval()
    layer = target_layer(model)

    samples = []
    for i, path in enumerate(files, start=1):
        img = Image.open(path).convert("RGB")
        scale = 512 / max(img.size)
        small = img.resize((round(img.width * scale), round(img.height * scale)))
        small.save(out / f"s{i}.jpg", quality=88)

        x = preprocess(img).requires_grad_(False)
        with torch.no_grad():
            probs = F.softmax(model(x), dim=1)[0].tolist()
        cam = grad_cam(model, layer, x, int(np.argmax(probs)))
        cam_to_png(cam, small.size, out / f"s{i}_cam.png")

        entry = {"id": f"s{i}", "image": f"samples/s{i}.jpg", "cam": f"samples/s{i}_cam.png",
                 "teacher": {"probs": [round(p, 4) for p in probs], "ms": None}}
        if i - 1 < len(truth):
            entry["truth"] = truth[i - 1]
        samples.append(entry)
        print(path.name, "->", dict(zip(CLASS_ORDER, entry["teacher"]["probs"])))

    (out / "samples.json").write_text(json.dumps({"dummy": False, "samples": samples}, indent=2))
    print("Selesai:", len(samples), "gambar.")


if __name__ == "__main__":
    main()
