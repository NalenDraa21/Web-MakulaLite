# Panduan dari nol sampai online

Urutan kerja: uji di laptop, siapkan Supabase, push ke GitHub, aktifkan Pages, hubungkan keduanya, lalu jadikan akun Anda admin. Perkiraan waktu: 45 sampai 60 menit.

## A. Uji di laptop dulu

1. Ekstrak zip. Hasilnya folder `ta-amd-web`. Semua perintah di bawah dijalankan **dari dalam folder itu** (folder yang berisi `index.html`).
2. Klik dua kali `jalankan-lokal.bat` (Windows) atau jalankan `./jalankan-lokal.sh` (Mac atau Linux). Butuh Python. Jika belum ada, pasang dari https://python.org dan centang "Add Python to PATH".
3. Browser terbuka di http://localhost:8000. Periksa:
   - Beranda menampilkan nama **MakulaLite** dan judul TA.
   - Demo: tekan salah satu gambar contoh. Tiga kartu hasil muncul. Coba tombol **Auto**, **K1** sampai **K4**.
   - Halaman Masuk dan Daftar tampil sebagai pratinjau (tombol kirim nonaktif) karena Supabase belum diisi. Itu normal.
4. Jangan klik dua kali `index.html` langsung. Browser memblokirnya dan situs akan menampilkan petunjuk.

## B. Siapkan Supabase (login dan admin)

Ikuti `supabase/SETUP.md`. Ringkasnya:

1. Buat proyek di https://supabase.com (Free, region Singapore).
2. **SQL Editor**, **New query**, tempel seluruh isi `supabase/schema.sql`, tekan **Run**.
3. **Authentication**, **URL Configuration**: isi Site URL dan Redirect URLs (alamat Pages ditulis di langkah D, bisa diisi `http://localhost:8000/` dulu). Untuk uji cepat, matikan **Confirm email**.
4. **Project Settings**, **API**: salin Project URL dan kunci anon.
5. `config.js` di zip ini sudah berisi alamat dan kunci publishable proyek `rdxxydlwtnuqbhnbamlv`. Cukup pastikan isinya sama dengan yang ada di Project Settings, API. Jangan pernah memakai kunci secret atau service_role.
6. Muat ulang http://localhost:8000. Halaman Daftar sekarang aktif. Daftar dengan emailmu.
7. Di SQL Editor, jadikan akun itu super admin:

   ```sql
   update public.profiles set role = 'super_admin' where email = 'emailanda@contoh.com';
   ```

8. Keluar, masuk lagi, lalu buka `http://localhost:8000/#/admin?tab=seminar`. Pemeriksaan **Supabase hidup** dan **Skema database lengkap** harus hijau.

## C. Push ke GitHub

Cukup dilakukan sekali di awal. Setelah itu langkah pembaruan ada di bagian F.

1. Buat akun di https://github.com jika belum punya, dan pasang Git dari https://git-scm.com/downloads (terima pilihan bawaan).
2. Di GitHub: tombol **+** di kanan atas, **New repository**.
   - Repository name: `makulalite` (boleh nama lain, ingat persis penulisannya)
   - Pilih **Public**. GitHub Pages gratis hanya untuk repo publik.
   - **Jangan** centang Add a README, .gitignore, atau license (folder Anda sudah punya).
   - Tekan **Create repository**.
3. Buka terminal di folder `ta-amd-web`:
   - Windows: buka folder itu di File Explorer, klik kolom alamat, ketik `cmd`, tekan Enter. Atau klik kanan lalu **Open in Terminal** atau **Git Bash Here**.
   - Mac: klik kanan folder lalu **New Terminal at Folder**.
4. Perkenalkan diri ke Git (sekali saja per komputer):

   ```
   git config --global user.name "Nama Anda"
   git config --global user.email "emailgithub@contoh.com"
   ```

5. Jalankan berurutan (ganti `USERNAME` dan `makulalite`):

   ```
   git init
   git add .
   git commit -m "MakulaLite: versi pertama"
   git branch -M main
   git remote add origin https://github.com/USERNAME/makulalite.git
   git push -u origin main
   ```

6. Saat `git push`, jendela login GitHub muncul. Masuk lewat browser. Jika diminta kata sandi di terminal, GitHub tidak menerima kata sandi akun. Buat token di GitHub: **Settings**, **Developer settings**, **Personal access tokens**, **Tokens (classic)**, centang `repo`, lalu pakai token itu sebagai kata sandi.
7. Muat ulang halaman repo di GitHub. Semua folder harus tampak, dan `index.html` harus berada di baris paling atas repo (bukan di dalam folder lain). Jika semua isi ada di dalam sebuah folder `ta-amd-web/`, berarti `git init` dijalankan di folder yang salah. Hapus repo, ulangi dari dalam folder yang benar.

Berkas yang dilewati otomatis (lihat `.gitignore`): folder `local-samples/` dan `samples-local/`. Berkas terbesar di repo adalah `libs/ort/ort-wasm-simd-threaded.wasm` (sekitar 11 MB), jauh di bawah batas 100 MB.

## D. Aktifkan GitHub Pages

1. Di repo: **Settings**, menu kiri **Pages**.
2. **Source**: Deploy from a branch. **Branch**: `main`, folder `/ (root)`. Tekan **Save**.
3. Tunggu satu sampai tiga menit, muat ulang halaman Pages. Alamat situs muncul di bagian atas:
   `https://USERNAME.github.io/makulalite/`
4. Buka alamat itu dan pastikan situs tampil.

## E. Hubungkan Supabase ke alamat online

1. Supabase, **Authentication**, **URL Configuration**:
   - Site URL: `https://USERNAME.github.io/makulalite/`
   - Redirect URLs: tambahkan alamat yang sama, tetap simpan `http://localhost:8000/`.
   Garis miring di akhir harus ada.
2. Pastikan `config.js` yang ada di GitHub sudah berisi URL dan kunci anon Supabase. Jika Anda mengisinya sebelum langkah C, sudah ikut. Jika belum, isi lalu lakukan bagian F.
3. Buka situs online, daftar atau masuk, lalu buka `#/admin?tab=seminar` di alamat online.

## F. Memperbarui situs setelah ada perubahan

Dari folder `ta-amd-web`:

```
git add .
git commit -m "Jelaskan perubahannya singkat"
git push
```

GitHub Pages men-deploy ulang sendiri dalam satu sampai tiga menit. Dua hal yang perlu diingat:

- Jika berkas inti berubah (JS, CSS, HTML, terjemahan), naikkan `VERSION` di `sw.js` (misalnya `"v3"` menjadi `"v4"`) supaya pengunjung yang sudah pernah membuka situs mendapat versi baru.
- Jika file model diganti, naikkan `version` model itu di `models/registry.json`.

## G. Mengisi model dan data final

1. Ekspor model student ke ONNX dan kuantisasi (README bagian 4). Beri nama sesuai slot, misalnya `k4.onnx`, lalu taruh di `models/`.
2. Di `models/registry.json`, isi entri model itu: `status: "active"`, `version`, `params`, `sizeMB`, `inputSize`, `normalization`, `labels`.
3. Ganti isi `data/results.json` dengan angka final. Konfigurasi eksperimen dan pustaka juga bisa diedit di panel admin tab **Konfigurasi**.
4. Untuk gambar contoh asli, ikuti README bagian 5 (Versi A atau Versi B), setelah lisensi HYAMD jelas.
5. Di `config.js`, set `showDummyBadge: false`.
6. Push (bagian F). Setelah deploy selesai, buka tab **Kesiapan seminar** dan pastikan tidak ada merah.

## H. Sehari sebelum seminar

1. Buka situs online di laptop yang akan dipakai, lewat HTTPS.
2. Halaman Demo, tekan **Siapkan mode offline**, tunggu sampai selesai.
3. Matikan Wi-Fi, muat ulang, dan coba demo dengan beberapa gambar.
4. Admin, **Mulai mode presentasi**, dan coba di proyektor.
5. Cadangan: simpan salinan folder proyek, dan siapkan `jalankan-lokal.bat`.

## Jika ada yang tidak jalan

| Gejala | Yang dicek |
| --- | --- |
| Halaman putih atau muncul petunjuk "dibuka lewat file" | Buka lewat `jalankan-lokal.bat`, bukan klik dua kali `index.html` |
| Situs online 404 | Pages belum aktif, atau `index.html` tidak di root repo (langkah C7 dan D) |
| Situs online tidak berubah setelah push | Tunggu deploy selesai (tab **Actions** di repo), lalu muat ulang keras (Ctrl+Shift+R). Naikkan `VERSION` di `sw.js` |
| Model tidak jalan | Kesiapan seminar, baris Model. Cek nama berkas, `status`, dan `labels` di registry |
| Login gagal atau tombol Masuk nonaktif | `config.js` belum berisi kunci Supabase. Lihat tabel masalah di `supabase/SETUP.md` |
| Panel admin menolak akun | Perintah SQL admin (bagian B7) belum dijalankan atau emailnya berbeda |
