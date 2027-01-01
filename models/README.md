Taruh file ONNX di folder ini, lalu ubah entri yang sesuai di registry.json:
isi "file" dengan nama berkas, ubah "status" dari "dummy" menjadi "active", dan sesuaikan
"params", "sizeMB", "inputSize", "normalization", serta urutan "labels".
Naikkan "version" setiap kali berkas model diganti. Versi ini masuk ke URL dan nama cache,
jadi pengguna tidak tersangkut model lama.
Setiap file harus di bawah 100 MB. Slot yang tersedia: student-baseline, k1, k2, k3, k4.
