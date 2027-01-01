# Panduan Supabase (dari nol)

Supabase menyimpan akun (login), profil, masukan, statistik, dan pengaturan admin. Tanpa Supabase, demo, hasil, dan halaman Tentang tetap jalan. Hanya login, daftar, profil, panel admin, dan statistik yang tidak aktif.

Antarmuka Supabase kadang berubah. Jika nama menu berbeda, cari menu dengan fungsi yang sama.

## 1. Buat proyek

1. Buka https://supabase.com, tekan **Start your project**, lalu masuk (paling mudah dengan akun GitHub).
2. Tekan **New project**. Isi:
   - **Name**: misalnya `makulalite`
   - **Database password**: buat kata sandi kuat, simpan di tempat aman. Situs ini tidak memakainya.
   - **Region**: pilih yang terdekat, misalnya *Southeast Asia (Singapore)*
   - **Plan**: Free
3. Tunggu sekitar dua menit sampai proyek siap.

## 2. Jalankan skema SQL (satu berkas untuk semuanya)

1. Menu kiri: **SQL Editor**, lalu **New query**.
2. Buka `supabase/schema.sql` di folder proyek, salin seluruh isinya, tempel di editor.
3. Tekan **Run**. Hasil yang benar: *Success. No rows returned*.
4. Cek di **Table Editor**. Tabel ini harus ada: `profiles`, `usage_stats`, `feedback`, `audit_log`, `site_config`, `model_settings`, `sample_settings`.

Skrip ini aman dijalankan ulang. Jika kamu sudah pernah menjalankan versi lama, tempel dan jalankan lagi seluruh isi `schema.sql` yang baru. Data yang sudah ada tidak hilang. Bagian baru di dasar berkas menambah peran `super_admin`, hapus log audit, dan data contoh statistik.

## 3. Atur autentikasi

Buka **Authentication**.

1. **Sign In / Providers**: pastikan **Email** aktif.
2. **Confirm email** (di pengaturan provider Email):
   - Aktif: pendaftar harus membuka tautan di email. Lebih aman, tetapi tautan membawa pengguna ke **Site URL**, jadi alamat itu harus benar. Email bawaan Supabase juga dibatasi jumlahnya per jam.
   - Mati: pendaftar langsung masuk. Pakai ini saat uji coba atau saat seminar agar tidak tertahan di email. Boleh diaktifkan lagi nanti.
3. Panjang minimal kata sandi: atur 8 (sesuai formulir daftar).
4. **URL Configuration**:
   - **Site URL**: alamat situs Anda, misalnya `https://USERNAME.github.io/makulalite/` (dengan garis miring di akhir). Untuk uji lokal sementara, isi `http://localhost:8000/`.
   - **Redirect URLs**: tambahkan `https://USERNAME.github.io/makulalite/` dan `http://localhost:8000/`.

## 4. Salin kunci ke config.js

Di zip ini `config.js` sudah berisi alamat dan kunci publishable proyekmu (`rdxxydlwtnuqbhnbamlv`), jadi bagian ini cukup dicek. Kalau suatu saat pindah proyek, buka **Project Settings**, lalu **API** (atau **API Keys**).

1. Salin **Project URL** ke `supabase.url` di `config.js`.
2. Salin kunci **publishable** (atau **anon**) ke `supabase.anonKey`.

```js
supabase: { url: "https://rdxxydlwtnuqbhnbamlv.supabase.co", anonKey: "sb_publishable_..." }
```

Jangan pernah menaruh kunci **service_role** (atau **secret**) di repo. Kunci itu melewati semua RLS. Kunci anon memang boleh tampil di repo publik, karena yang melindungi data adalah RLS di `schema.sql`.

## 5. Jadikan akunmu super admin

1. Jalankan situs (lokal atau online), buka halaman **Daftar**, lalu daftar dengan email Anda. Konfirmasi email jika diminta.
2. Di **SQL Editor**, jalankan (ganti emailnya):

```sql
update public.profiles set role = 'super_admin' where email = 'emailanda@contoh.com';
```

3. Keluar, masuk lagi, lalu buka `#/admin` (atau tombol panel admin di halaman Profil).

Ada tiga peran:

| Peran | Bisa apa |
| --- | --- |
| guest | Melihat dan mengubah profil sendiri, mengirim masukan |
| admin | Semua tab admin. Boleh memblokir dan menghapus guest. Tidak boleh mengubah peran, menyentuh admin lain, menghapus log audit, atau mengisi data contoh |
| super_admin | Semua yang bisa dilakukan admin, ditambah mengubah peran, menghapus log audit, dan mengisi atau menghapus data contoh statistik |

Admin lain dijadikan admin lewat tab **Pengguna** oleh super admin. Perubahan peran lewat SQL Editor diizinkan karena berjalan tanpa identitas pengguna. Lewat browser, hanya admin yang bisa mengubah peran orang lain, dan setiap perubahan tercatat di log audit. Buat akun admin lewat formulir Daftar. Membuat pengguna manual dari dasbor ditolak oleh trigger karena tidak membawa persetujuan privasi.

## 6. Uji

1. Buka `#/admin?tab=seminar`. Pemeriksaan **Supabase hidup** dan **Skema database lengkap** harus berstatus ok.
2. Daftar akun uji lain (boleh email kedua), lalu masuk. Profil harus tampil, dan kotak masukan harus bisa mengirim pesan.
3. Di tab **Pengguna**, akun uji harus muncul. Coba blokir lalu buka blokir.
4. Di tab **Log audit**, ketiga aksi itu harus tercatat.

## Yang disimpan

| Tabel | Isi |
| --- | --- |
| profiles | id, nama, email, peran, waktu login terakhir, status blokir |
| usage_stats | waktu, model, kelas prediksi, waktu inferensi. Tanpa identitas |
| feedback | pesan, kategori, status, dan id pengguna pengirim |
| audit_log | catatan perubahan admin. Email pengguna yang dihapus disamarkan, isi pesan masukan tidak pernah dicatat |
| site_config, model_settings, sample_settings | pengaturan yang diedit admin |

Gambar fundus tidak pernah dikirim atau disimpan.

## Masalah umum

| Gejala | Penyebab dan solusi |
| --- | --- |
| "Fitur akun belum diaktifkan" | `supabase.url` atau `anonKey` di `config.js` masih kosong |
| Daftar gagal dengan "Database error saving new user" | Skema belum dijalankan, atau pengguna dibuat manual dari dasbor. Jalankan `schema.sql` dan daftar lewat formulir |
| "Email belum dikonfirmasi" | Confirm email aktif. Buka tautan di email, atau matikan Confirm email |
| Tautan konfirmasi membuka halaman 404 | Site URL belum benar atau situs belum ter-deploy |
| "Email atau kata sandi belum cocok" | Salah ketik, atau akun belum dikonfirmasi |
| Email konfirmasi tidak datang | Cek folder spam. Batas kiriman email bawaan Supabase mungkin tercapai. Matikan Confirm email untuk uji |
| Tab admin menampilkan "Skema database belum lengkap" | Jalankan ulang seluruh `schema.sql` |
| Panel admin menolak akun Anda | Perintah SQL di langkah 5 belum dijalankan, atau emailnya berbeda |
| "Terlalu banyak pesan" saat kirim masukan | Batas 5 pesan per jam per pengguna |
