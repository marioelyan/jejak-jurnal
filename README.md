# Jejak — Tahap 1

Jurnal harian, cerita berseri, dan penulisan pribadi. Timeline berisi hidupmu
sendiri: tanpa akun, tanpa pengikut, tanpa algoritme, tanpa server.

Tahap 1 adalah aplikasi lokal yang benar-benar menyimpan data di perangkat
(IndexedDB). Sinkronisasi ke repo GitHub privat dan penerbitan lewat
GitHub Pages adalah Tahap 2 dan 3; belum ada di kode ini, dan tidak ada
token atau jaringan yang dipakai untuk data.

Nama "Jejak" masih nama kerja.

## Menjalankan lokal

Tidak ada build step dan tidak ada dependensi. Dari folder ini:

```sh
python3 -m http.server 8765
# lalu buka http://localhost:8765
```

Service worker (offline setelah kunjungan pertama, pasang ke Home Screen)
hanya bekerja di **HTTPS atau localhost**. Membuka `index.html` langsung
dari file tidak didukung: modul JavaScript dan service worker butuh origin.

## Yang sudah bekerja

- Onboarding identitas (nama, username, avatar opsional), bisa diubah di Profil.
- Beranda: Hari ini (tanggal, jumlah catatan/kata, satu pencarian kata kunci
  dan `#tag`, komposer inline), Timeline, Kenangan dari data nyata.
- Komposer penuh: teks, satu tombol **Tambah foto** (maks 10; di iOS lembar
  sistem yang menawarkan Photo Library / Take Photo / Choose Files), mood, tag.
- Utas, cerita berjudul dengan bab, edit dengan penanda `Diedit · waktu`
  (tanggal ikut bila beda hari; simpan tanpa perubahan tidak memberi penanda).
- Tandai penting, kalender arsip dengan pencarian dan saringan mood,
  tong sampah dengan pulihkan / hapus permanen.
- Ekspor: satu tulisan Markdown, utas/cerita Markdown, periode dari kalender
  (hari, minggu Senin–Minggu, bulan, rentang pilihan) sebagai ZIP, dan
  seluruh vault ZIP hanya dari Profil.
- Impor ZIP vault: tulisan yang id-nya sudah ada dilewati, tidak pernah
  ditimpa diam-diam; laporan hasilnya ditampilkan.
- PWA: manifest, ikon, service worker dengan cache cangkang berversi.
  Naikkan `VERSI` di `sw.js` setiap rilis.

## Struktur data

Satu postingan = satu file Markdown masa depan. Di IndexedDB ia satu rekaman;
di ZIP vault ia menjadi:

```
vault.json
profile.json
stories.json
entries/2026/12/2026-12-19-2145-<id>.md
media/<id>.jpg
```

Front matter setiap tulisan memuat `id`, `type`, `createdAt`, `editedAt`,
`updatedAt`, `version`, `threadId`, `parentId`, `storyId`, `chapter`,
`chapterTitle`, `mood`, `tags`, `media`, `important`, `deletedAt`.
Nilai ditulis sebagai JSON supaya parsing tidak ambigu. Jurnal harian, utas,
dan cerita disusun aplikasi dari metadata ini, bukan salinan data kedua.
Format yang sama akan dipakai repo privat pada Tahap 2 dan, bila jadi,
aplikasi native nanti.

Setiap perubahan juga dicatat ke antrean `queue` di IndexedDB. Tahap 1 hanya
mencatat; tidak ada yang dikirim ke mana pun.

ZIP ditulis dan dibaca sendiri (`js/zip.js`, metode store, pembaca juga
mendukung deflate) supaya tidak ada dependensi atau CDN.

## Backup

Sampai sinkronisasi ada, satu-satunya cadangan adalah ekspor manual:
**Profil → Ekspor seluruh vault**, lalu simpan ZIP-nya di Files atau tempat
lain yang aman. Penyimpanan browser di iOS bisa dibersihkan sistem bila ruang
sempit atau aplikasi lama tidak dibuka, jadi ekspor berkala itu penting,
bukan formalitas. Aplikasi meminta persistent storage bila browser mendukung,
tetapi iOS tidak menjanjikannya.

## Batas yang diketahui

- Belum ada sinkronisasi, akun, atau multi-perangkat (Tahap 2).
- Belum ada kunci Face ID; PWA di iOS tidak punya pengunci aplikasi sejati.
- Folder vault yang hidup di Files tidak mungkin di PWA; salinan kerja ada di
  IndexedDB, ZIP ekspor adalah salinan manual.
- Foto HEIC yang tidak bisa didekode canvas disimpan apa adanya dan mungkin
  tidak tampil di browser non-Safari. Foto besar diperkecil ke maks 2048px.
- Belum diuji di iPhone fisik. Pengujian dilakukan di Chrome headless
  (lihat `../app-tests/`): 13 uji unit dan 22 uji alur, termasuk reload
  offline sungguhan dari cache service worker.

## Berkas

```
index.html  style.css  manifest.webmanifest  sw.js
js/app.js    antarmuka dan alur
js/model.js  model murni: Markdown, tanggal, pencarian, kenangan
js/db.js     IndexedDB
js/zip.js    ZIP tanpa dependensi
icons/       ikon grafit buatan sendiri
```
