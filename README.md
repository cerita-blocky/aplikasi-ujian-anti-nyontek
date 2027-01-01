# Aplikasi Ujian Anti Nyontek — Versi Web Mandiri

Aplikasi ujian online di luar Muse: guru membuat soal, siswa masuk pakai kode,
soal teracak, ada timer, layar penuh wajib, pelanggaran (pindah tab / keluar
layar penuh / kamera mati) tercatat dan melewati batas jawaban otomatis
dikumpulkan. Klik kanan dan salin-tempel dimatikan, jawaban tersimpan otomatis,
nilai pilihan ganda otomatis, esai dinilai manual, rekap bisa diunduh CSV.

Teknologi: Node.js (≥ 22.5) + SQLite bawaan Node. **Tanpa dependency** —
tidak perlu `npm install`.

## Coba di komputer sendiri

```bash
node server.js
```

Buka http://localhost:3000

- **Guru**: pilih "Saya Guru", PIN bawaan `123456` (ganti di Panel Guru,
  atau atur lewat environment variable `TEACHER_PIN`).
- **Siswa**: pilih "Saya Siswa", contoh soal Bahasa Indonesia kelas XI
  kodenya `2PF3E4`.

## Format membuat soal

Satu soal per blok, pisahkan dengan baris kosong:

```
Ibu kota Indonesia adalah...
A. Bandung
B. Jakarta
C. Surabaya
D. Medan
KUNCI: B

ESAI: Jelaskan pendapatmu tentang...
```

## Deploy gratis (pilih salah satu)

### Pilihan 1 — Render (disarankan, database awet di disk berbayar / gratis terbatas)

1. Upload folder ini ke GitHub.
2. Buka https://render.com → New → Web Service → hubungkan repo.
3. Build Command: *(kosongkan)* · Start Command: `node server.js`
4. Environment: `TEACHER_PIN` = PIN guru pilihanmu.
5. Deploy. Alamatmu jadi `https://nama-app.onrender.com` — kirim alamat itu
   + kode ujian ke siswa.

Catatan: paket gratis Render tidur saat tidak dipakai (buka pertama agak lama)
dan disk-nya sementara, jadi data bisa hilang saat redeploy. Untuk ujian
sungguhan pakai disk persisten Render atau VPS murah.

### Pilihan 2 — Railway

1. Upload ke GitHub, buka https://railway.app → New Project → Deploy from GitHub.
2. Railway otomatis menjalankan `npm start`.
3. Tambahkan Volume agar `data.db` awet, dan variable `TEACHER_PIN`.

### Pilihan 3 — Vercel

Sudah disiapkan `vercel.json` + `api/index.js`:

```bash
npm i -g vercel
vercel --prod
```

Peringatan: filesystem Vercel sementara, database SQLite disimpan di `/tmp`
dan **bisa hilang**. Cocok buat demo, bukan ujian sungguhan.

### Pilihan 4 — Cloudflare

Cloudflare Pages/Workers tidak menjalankan server Node biasa. Untuk Cloudflare
perlu versi Workers + D1 (database Cloudflare). Versi ini sengaja dibuat
Node + SQLite supaya bisa jalan di mana saja; kalau mau versi Cloudflare D1,
minta dibuatkan variannya.

### Pilihan 5 — VPS / komputer sekolah

```bash
TEACHER_PIN=pinrahasia PORT=3000 node server.js
```

Pasang di belakang Nginx/Caddy untuk HTTPS dan domain sendiri.

## Keamanan & catatan jujur

- Ganti PIN guru bawaan sebelum dipakai.
- Kamera hanya pratinjau di layar siswa, tidak direkam/dikirim ke server.
- Tidak ada aplikasi web yang bisa mencegah HP kedua; kombinasi acak soal,
  layar penuh, dan log pelanggaran membuat menyontek jauh lebih susah dan
  ketahuan.
- File database: `data.db` di folder aplikasi (bisa diubah lewat `DB_PATH`).
  Backup file itu untuk menyimpan hasil ujian.
