# MakulaLite: website pendamping Tugas Akhir

Demo model dan hasil penelitian: "Penerapan Knowledge Distillation untuk Meningkatkan Performa Model Klasifikasi Ringan pada Deteksi Age-Related Macular Degeneration (AMD) Menggunakan Dataset HYAMD".

Situs statis (HTML, CSS, JavaScript tanpa build) untuk GitHub Pages, ditambah Supabase untuk login dan database. Inferensi berjalan di browser dengan ONNX Runtime Web.

> **Peringatan: repo GitHub Pages gratis harus publik.** Semua kode, data hasil, dan file model (bobot) di repo bisa dilihat dan diunduh siapa saja, termasuk sebelum seminar. Jangan taruh data yang belum boleh dibuka, gambar dataset yang lisensinya belum jelas, atau kunci rahasia di repo ini. Hanya kunci anon Supabase yang boleh ada di `config.js`. Kunci service_role tidak boleh.

**Mulai dari sini:** `PANDUAN.md` berisi langkah dari nol sampai online, termasuk push ke GitHub. Setup Supabase ada di `supabase/SETUP.md`.

## Isi

| Bagian | Keterangan |
| --- | --- |
| Beranda | Nama situs (`siteName` di `config.js`) dan judul TA, dua tombol. Logo MakulaLite punya versi terang dan gelap yang ikut berganti dengan tema, dan logo UMC berdampingan dengannya di navbar |
| Demo | Unggah, seret, kamera, atau gambar contoh. Pemilih model: **Auto** menampilkan satu hasil singkat untuk pengguna biasa. **K1 sampai K4** menampilkan tampilan lengkap untuk dosen: teacher, student tanpa KD, dan student dengan KD berdampingan beserta waktu dan parameter |
| Hasil, Tentang | Tabel mean ± std, grafik K1 sampai K4, confusion matrix, ROC. Tentang memuat alur metodologi, foto dan identitas penulis, dosen pembimbing dan penguji (tersembunyi sampai dinyalakan admin), konfigurasi, pustaka |
| Akun | Masuk (email dan kata sandi), Daftar (nama, email, kata sandi dan ulangannya, persetujuan privasi), Profil, kotak masukan, hapus akun sendiri |
| PWA | Dapat dipasang, mode offline lewat tombol di halaman Demo |
| Panel admin | Kesiapan seminar, Model, Gambar contoh, Dosen, Konfigurasi, Statistik, Pengguna (termasuk hapus data atas permintaan), Masukan, Ekspor (CSV dan PDF), Log audit, mode presentasi |

Semua angka dan model bawaan adalah data contoh. Badge "Data contoh, bukan hasil final" menandainya.

## 1. Menjalankan lokal

Modul ES, Web Worker, dan service worker tidak jalan jika `index.html` diklik dua kali (alamat `file://`). Jalankan server lokal:

- Windows: klik dua kali `jalankan-lokal.bat`
- Mac atau Linux: `./jalankan-lokal.sh`
- Atau di terminal: `python -m http.server 8000`, lalu buka http://localhost:8000

Jika halaman dibuka lewat `file://`, situs menampilkan petunjuk ini. Saat mengembangkan, set `enableServiceWorker: false` di `config.js` supaya cache tidak membingungkan.

## 2. Struktur proyek

    index.html, config.js         pengaturan utama (nama situs, model bawaan, mode Auto, badge, Dice, identitas, kunci Supabase anon)
    sw.js, manifest.webmanifest   PWA
    jalankan-lokal.bat, .sh       server lokal sekali klik
    PANDUAN.md                    langkah dari nol sampai online
    css/                          base.css (warna dan tema), components.css
    js/app.js, router.js          titik masuk dan router hash
    js/pages/                     satu berkas per halaman, dimuat saat dibuka
    js/admin/                     satu berkas per tab admin, daftar tab di tabs.js
    js/ui/, js/lib/               komponen kecil dan fungsi bantu
    js/workers/infer.worker.js    inferensi di Web Worker
    i18n/id.json, en.json         semua teks yang tampil
    data/results.json             metrik, confusion matrix, ROC, konfigurasi eksperimen, pustaka
    models/registry.json          daftar model, tempat file ONNX ditaruh
    samples/                      gambar contoh, prediksi teacher prahitung, Grad-CAM
    libs/                         ONNX Runtime Web, supabase-js, jsPDF (dihost sendiri)
    supabase/                     schema.sql (satu berkas), SETUP.md
    tools/precompute_samples.py   menghitung prediksi prahitung untuk gambar asli

## 3. Mengganti data dan model dummy

1. Taruh file ONNX di `models/`. Tiap file harus di bawah 100 MB.
2. Ubah satu entri di `models/registry.json`. Tanpa mengubah kode.
3. Ganti isi `data/results.json` dengan angka final (mean dan std dari 3 seed, confusion matrix, ROC, konfigurasi eksperimen, pustaka). Konfigurasi dan pustaka juga bisa diedit di panel admin tanpa deploy ulang.
4. Setelah semua data final, set `showDummyBadge: false` di `config.js`.

Field penting di tiap entri registry:

| Field | Arti |
| --- | --- |
| `id`, `name` | id unik dan nama dalam dua bahasa |
| `role`, `variant`, `kd` | teacher atau student, varian (baseline, k1 sampai k4), dan apakah memakai KD |
| `file`, `version` | nama berkas di `models/`. Naikkan `version` setiap berkas diganti, karena versi masuk ke URL dan cache |
| `inputSize`, `normalization` | ukuran sisi gambar dan mean serta std per kanal, harus sama dengan saat training |
| `labels` | urutan kelas keluaran model. Harus sama dengan urutan saat training |
| `status` | `dummy` (disimulasikan, badge tampil) atau `active` (model dijalankan sungguhan) |
| `precomputed` | true untuk teacher yang tidak dijalankan di browser |

Model berstatus `dummy` hanya simulasi. Slot yang disediakan: `student-baseline`, `k1`, `k2`, `k3`, `k4`.

**Pemilih model dan mode Auto.** Di Demo, pengguna memilih Auto atau salah satu varian KD. Teacher (prahitung) dan student tanpa KD selalu tampil sebagai pembanding. `autoStrategy` di `config.js` menentukan cara Auto memilih:

- `"confidence"` (bawaan): semua varian KD dijalankan satu per satu, hasil dengan keyakinan tertinggi ditampilkan, dan semua hasil tercantum di tabel. Lebih lama di perangkat lemah. Keyakinan tinggi belum tentu berarti benar.
- `"accuracy"`: hanya varian dengan akurasi tertinggi di `data/results.json` yang dijalankan. Cepat.

Di mode Auto, pengguna hanya melihat hasil, keyakinan, arti singkat, dan saran menemui dokter. Teacher, student tanpa KD, tabel semua varian, waktu, parameter, dan Grad-CAM tidak ditampilkan. Semuanya ada di mode K1 sampai K4.

`defaultModel` mengatur pilihan awal (`"auto"` atau id seperti `"k4"`).

## 4. Mengekspor model dari PyTorch (Colab) ke ONNX

Teacher besar (misalnya ViT-L, sekitar 1,2 GB dalam fp32) tidak untuk browser. Tampilkan lewat prediksi prahitung. Ekspor hanya model student.

**Ekspor**

```python
import torch
model.eval().cpu()
dummy = torch.randn(1, 3, 224, 224)          # sesuaikan ukuran dengan inputSize di registry
torch.onnx.export(model, dummy, "k4.onnx",
                  input_names=["input"], output_names=["logits"],
                  opset_version=17, do_constant_folding=True)
```

Keluaran harus berupa logits berbentuk `[1, 3]` dengan urutan kelas sama seperti `labels` di registry. Softmax dihitung di worker.

**Cek hasil ekspor di Python**

```python
import numpy as np, onnxruntime as ort
sess = ort.InferenceSession("k4.onnx", providers=["CPUExecutionProvider"])
x = np.random.randn(1, 3, 224, 224).astype(np.float32)
onnx_out = sess.run(None, {"input": x})[0]
torch_out = model(torch.from_numpy(x)).detach().numpy()
print(np.abs(onnx_out - torch_out).max())    # harus sangat kecil
```

**Kuantisasi (supaya file kecil dan cepat di perangkat lemah)**

int8 dinamis, cocok untuk model yang didominasi MatMul atau Gemm (transformer kecil):

```python
from onnxruntime.quantization import quantize_dynamic, QuantType
quantize_dynamic("k4.onnx", "k4-int8.onnx", weight_type=QuantType.QInt8)
```

int8 statis format QDQ, lebih aman untuk CNN. Butuh 50 sampai 200 gambar validasi yang sudah dinormalisasi:

```python
from onnxruntime.quantization import quantize_static, CalibrationDataReader, QuantFormat, QuantType
class Reader(CalibrationDataReader):
    def __init__(self, arrays): self.it = iter([{"input": a} for a in arrays])   # tiap a: float32 (1,3,224,224)
    def get_next(self): return next(self.it, None)
quantize_static("k4.onnx", "k4-int8.onnx", Reader(arrays),
                quant_format=QuantFormat.QDQ, weight_type=QuantType.QInt8, activation_type=QuantType.QUInt8)
```

fp16, mengecilkan file hingga setengahnya:

```python
import onnx
from onnxconverter_common import float16
m = float16.convert_float_to_float16(onnx.load("k4.onnx"), keep_io_types=True)
onnx.save(m, "k4-fp16.onnx")
```

Hal yang perlu diperiksa sebelum memakai file hasil kuantisasi:

- Hitung ulang akurasi dan F1 pada data uji dengan onnxruntime. Jika turun lebih dari sekitar satu poin, pertimbangkan metode lain.
- Backend WASM di browser tidak mendukung semua operator hasil kuantisasi, dan fp16 di WASM bisa lebih lambat dari fp32. Uji di browser, lewat tab Kesiapan seminar di panel admin, bukan hanya di Python.
- Tulis `quant` dan `sizeMB` yang benar di registry. Ukuran itu dipakai untuk perkiraan unduhan offline.

**Grad-CAM untuk gambar unggahan (opsional)**

ONNX biasa tidak mengeluarkan gradien. Untuk jaringan dengan lapisan global average pooling lalu linear, peta CAM klasik bisa diekspor sebagai keluaran kedua bernama `cam` (belum diuji dengan model Anda):

```python
class WithCam(torch.nn.Module):
    def __init__(self, backbone, fc): super().__init__(); self.backbone, self.fc = backbone, fc
    def forward(self, x):
        f = self.backbone(x)                          # (1, C, H, W), fitur terakhir
        logits = self.fc(f.mean(dim=(2, 3)))
        w = self.fc.weight[logits.argmax(1)]          # (1, C)
        cam = torch.relu((w[:, :, None, None] * f).sum(1, keepdim=True))
        return logits, cam
# ekspor dengan output_names=["logits", "cam"]
```

Worker membaca keluaran bernama `cam` atau `gradcam` dan menggambarnya di atas gambar. Untuk ViT, gunakan prahitung saja.

## 5. Gambar contoh: dua versi

Lisensi dataset HYAMD belum dicek, jadi ada dua cara. Pilih salah satu setelah lisensinya jelas.

**Versi A: lisensi mengizinkan redistribusi gambar**

1. Pilih 3 sampai 6 gambar yang mewakili tiga kelas, taruh di satu folder.
2. Buka `tools/precompute_samples.py`, isi `build_teacher()`, `target_layer()`, dan pengaturan lain di bagian atasnya.
3. Jalankan: `python tools/precompute_samples.py --images folder_gambar --out samples --truth non_amd,early_amd,int_late_amd`. Skrip ini belum diuji dengan model Anda, jadi periksa hasilnya dengan mata.
4. Hapus `s1.svg` sampai `s3.svg` placeholder lama. Perbarui daftar `PRECACHE` di `sw.js` atau biarkan tombol "Siapkan mode offline" yang menyimpannya.
5. Cantumkan atribusi dataset sesuai lisensi (misalnya di halaman Tentang lewat `data/results.json`, bagian pustaka).
6. Commit gambar dan hasilnya. Ingat repo publik.

**Versi B: lisensi belum jelas atau tidak mengizinkan**

1. Biarkan `samples/` berisi placeholder bawaan. Itu sudah aman untuk repo publik.
2. Simpan gambar asli di `local-samples/` pada komputer Anda. Folder ini sudah masuk `.gitignore` dan tidak akan ikut ke GitHub.
3. Saat demo, unggah gambar dari folder itu lewat tombol "Pilih berkas" atau seret ke kotak unggah. Gambar hanya dibaca browser dan tidak dikirim ke mana pun.
4. Konsekuensinya, teacher dan Grad-CAM prahitung tidak tersedia untuk gambar unggahan. Jika ingin keduanya tampil untuk gambar asli saat seminar tanpa menerbitkannya, jalankan `precompute_samples.py` ke folder `samples-local/` (juga masuk `.gitignore`). Lalu di laptop seminar, salin proyek, ganti isi `samples/` dengan isi `samples-local/`, dan jalankan `python -m http.server`. Cara ini berjalan lokal saja, bukan lewat GitHub Pages.

## 6. Setup Supabase

Ikuti `supabase/SETUP.md`: buat proyek, tempel `supabase/schema.sql` di SQL Editor, atur autentikasi, isi `supabase.url` dan `supabase.anonKey` di `config.js`, lalu jadikan akun Anda admin lewat satu perintah SQL.

Selama `config.js` kosong, halaman Masuk dan Daftar tetap tampil sebagai pratinjau tetapi belum bisa dikirim, dan demo tetap jalan. Data guest yang disimpan: nama, email, peran, waktu login, dan status blokir. Masukan menyimpan pesan beserta id pengirim. Statistik hanya menyimpan waktu, model, kelas prediksi, dan waktu inferensi. Gambar fundus tidak pernah dikirim atau disimpan.

## 7. Deploy ke GitHub Pages

Langkah lengkap dengan perintah ada di `PANDUAN.md`. Ringkasnya: repo publik, `git push`, lalu **Settings**, **Pages**, Deploy from a branch, `main`, `/ (root)`. Setelah alamat situs jadi, isi Site URL dan Redirect URLs di Supabase.

- Satu file tidak boleh lebih dari 100 MB. Git LFS tidak dipakai Pages untuk menyajikan berkas, jadi model harus berupa berkas biasa di bawah batas itu.
- Setiap kali berkas inti berubah, naikkan `VERSION` di `sw.js` supaya pengguna mendapat versi baru. Berkas baru juga perlu ditambah ke `PRECACHE`.
- Ganti model: naikkan `version` di `registry.json`, push, lalu siapkan ulang mode offline.

## 8. Mode offline

- Saat pertama dibuka, `sw.js` hanya menyimpan kerangka kecil. File model tidak diunduh otomatis.
- Di halaman Demo, tombol **Siapkan mode offline** mengunduh model aktif, ONNX Runtime (sekitar 11 MB), dan gambar contoh, dengan progres dan perkiraan ukuran.
- Cache memuat versi model. Mengubah `version` membuat URL model baru, dan cache lama dihapus saat mode offline disiapkan ulang.
- Login, daftar, profil, admin, dan statistik menampilkan pesan ramah bahwa fitur itu butuh internet.
- Siapkan di laptop seminar, dengan koneksi baik, sehari sebelumnya. Lalu uji dengan mematikan Wi-Fi.

## 9. Panel admin

Buka `#/admin` setelah masuk sebagai admin atau super admin. Peran dicek di server lewat RLS. Admin biasa tidak bisa mengubah peran, menyentuh admin lain, menghapus log audit, atau mengisi data contoh. Itu khusus super admin. Menyembunyikan tombol saja tidak cukup, dan kode panel ini publik. Setiap perubahan admin ditulis ke log audit oleh database sendiri, sehingga tidak bisa dipalsukan atau dihapus dari browser.

| Tab | Fungsi |
| --- | --- |
| Kesiapan seminar | Pemeriksaan otomatis: model termuat dan bisa jalan, gambar contoh ada, Supabase hidup, skema database lengkap, data dummy atau final, cache offline siap, koneksi aman |
| Model | Aktifkan atau nonaktifkan model di demo, ubah status dan versi, cek berkas ada, riwayat, pembuat entri registry |
| Gambar contoh | Tampilkan atau sembunyikan tiap gambar, buat berkas dan entri `samples.json` untuk gambar baru beserta probabilitas teacher |
| Dosen | Nyalakan atau sembunyikan tiap slot dosen di halaman Tentang, ubah nama, gelar, dan berkas foto. Semua slot tersembunyi sampai dinyalakan |
| Konfigurasi | Edit konfigurasi eksperimen dan pustaka. Tampil di halaman Tentang tanpa deploy ulang. Bisa dikembalikan ke bawaan |
| Statistik | Demo per hari, per model, distribusi kelas prediksi, rata-rata waktu inferensi. Super admin bisa mengisi 400 baris data contoh dan menghapusnya lagi dengan satu tombol |
| Pengguna | Siapa yang masuk dan kapan, cari, ubah peran, blokir, hapus akun. Ditambah **hapus data atas permintaan**: unduh salinan data pengguna, lalu hapus semuanya dengan alasan tercatat |
| Masukan | Pesan dari guest: filter, ubah status, hapus, ekspor CSV |
| Ekspor | Laporan PDF, CSV metrik, confusion matrix, konfigurasi, pengguna, statistik harian |
| Log audit | Siapa mengubah apa dan kapan. Filter, pencarian, ekspor CSV. Hanya super admin yang bisa menghapus log, dan penghapusan itu sendiri tercatat sebagai entri baru |

Batasan yang perlu diingat:

- GitHub Pages tidak menerima unggahan dari browser. File ONNX dan gambar contoh tetap lewat commit dan push. Panel admin mengatur apa yang tampil dan membuat berkas serta entri yang tinggal Anda taruh di repo.
- Log audit tidak menyimpan isi pesan masukan, dan email pengguna yang dihapus disamarkan di log.
- PDF hanya berisi tabel, tanpa grafik.

**Mode presentasi**: tombol "Mulai mode presentasi" di panel admin menyalakan layar penuh, font lebih besar, dan menyembunyikan navbar. Bar kecil di bawah layar dipakai untuk pindah halaman dan keluar. Tombol Escape juga keluar. Pilihannya bertahan saat halaman dimuat ulang, tetapi layar penuh perlu dinyalakan lagi.

**Menambah tab**: buat berkas di `js/admin/`, tambah satu baris di `js/admin/tabs.js`, dan tambah judulnya di dua berkas i18n. Fungsi bantu bersama ada di `js/admin/ui.js`.

## 10. Mengganti nama situs

Ubah `siteName` di `config.js`, lalu `name` dan `short_name` di `manifest.webmanifest`, dan `<title>` di `index.html`. Logo navbar memakai `assets/logo-makulalite-light.png` dan `assets/logo-makulalite-dark.png`. Ikon PWA dan favicon ada di `assets/` (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `favicon-32.png`). Ganti berkas dengan nama yang sama untuk memperbarui logo.

Warna ada di `css/base.css` (blok `:root` untuk tema terang dan `[data-theme="dark"]` untuk tema gelap). Palet mengikuti logo: navy, royal blue, dan violet. Logo UMC di navbar masih placeholder. Ganti `assets/logo-umc.svg` dengan logo resmi.

Foto penulis ada di `assets/photos/penulis.jpg`. Foto dosen ada di `assets/photos/` dan nama berkasnya diatur di `data/lecturers.json` atau di tab Dosen pada panel admin.

## 11. Daftar periksa sehari sebelum seminar

1. Model final sudah di `models/`, status `active`, `version` dinaikkan.
2. `data/results.json` dan `samples/` berisi data final. `showDummyBadge: false`.
3. Situs sudah ter-deploy dan tab Kesiapan seminar tidak menampilkan masalah.
4. Mode offline sudah disiapkan di laptop yang akan dipakai, lalu diuji tanpa internet.
5. Mode presentasi dicoba di proyektor yang sama.
6. Cadangan: jalankan `jalankan-lokal.bat` dari salinan lokal proyek.

## Keterbatasan yang diketahui

- Statistik menerima data tanpa login, jadi bisa dipalsukan oleh siapa pun yang tahu kunci anon. Untuk seminar ini angkanya tetap wajar dibaca.
- Lupa kata sandi belum ada di aplikasi. Reset sementara lewat dasbor Supabase.
- Grad-CAM untuk gambar unggahan hanya jika model mengeluarkan peta aktivasi.
- Dice biasanya metrik segmentasi. Matikan lewat `showDice: false` jika TA tidak memakainya.
