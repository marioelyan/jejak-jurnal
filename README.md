# Jejak

Jurnal harian, cerita berseri, dan penulisan pribadi. Timeline berisi hidupmu
sendiri: tanpa akun, tanpa pengikut, tanpa algoritme, tanpa server.

Offline-first: setiap tulisan berhasil di IndexedDB perangkat ini dulu.
Bila disambung, salinannya tersinkron ke satu repo GitHub **privat** milik
pengguna sebagai file Markdown dan foto sungguhan. Tanpa sinkronisasi,
aplikasi tetap utuh dipakai lokal.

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

Setiap perubahan juga dicatat ke antrean `queue` di IndexedDB.

## Sinkronisasi GitHub

**Profil → Sinkronisasi GitHub.** Tokennya fine-grained, hanya repo vault
itu, izin Contents baca-tulis; token hanya tinggal di perangkat dan tidak
pernah masuk repo, ekspor, atau log. Repo publik ditolak sebelum menulis.

Repo vault berbentuk file yang terbaca tanpa aplikasi: satu Markdown per
postingan di `entries/`, foto biner asli di `media/`, `stories/<id>.json`,
`profile.json`, `vault.json`, dan `tombstones.json` untuk hapus permanen.
README pemilik repo tidak disentuh. Satu sinkronisasi menjadi satu commit
lewat Git Data API. Tong sampah ikut tersinkron; tulisan yang diubah di dua
perangkat tidak hilang — versi repo menjadi utama dan versi perangkat ini
disimpan sebagai tulisan `#konflik`. Aplikasi kosong dapat memulihkan
semuanya dari repo, termasuk lewat tombol hubungkan di layar awal.

Repo privat bukan enkripsi ujung-ke-ujung: GitHub menyimpan Markdown yang
bisa dibaca, tulisan yang dihapus permanen tetap ada di riwayat Git, dan
foto yang banyak membuat repo membengkak.

ZIP ditulis dan dibaca sendiri (`js/zip.js`, metode store, pembaca juga
mendukung deflate) supaya tidak ada dependensi atau CDN.

## Backup

Tanpa sinkronisasi, satu-satunya cadangan adalah ekspor manual:
**Profil → Ekspor seluruh vault**. Penyimpanan PWA di iOS bisa dibersihkan
sistem, dan menghapus ikon Layar Utama juga dapat menghapus datanya — itu
terbukti di iPhone sungguhan. Dengan sinkronisasi, kejadian seperti itu
cukup berarti menghubungkan lagi dan data ditarik kembali. Ekspor vault
tetap berguna sebagai cadangan yang dipegang sendiri, dan tidak pernah
memuat token.

## Batas yang diketahui

- Belum ada kunci Face ID; PWA di iOS tidak punya pengunci aplikasi sejati.
- Folder vault yang hidup di Files tidak mungkin di PWA; salinan kerja ada di
  IndexedDB, ZIP ekspor adalah salinan manual.
- Foto HEIC yang tidak bisa didekode canvas disimpan apa adanya dan mungkin
  tidak tampil di browser non-Safari. Foto besar diperkecil ke maks 2048px.
- Sinkronisasi diuji melawan mock Git Data API lokal dan alur Chrome
  headless (lihat `../app-tests/`); sambungan pertama ke GitHub sungguhan
  dan perilaku Safari tetap perlu dibuktikan di iPhone.

## Berkas

```
index.html  style.css  manifest.webmanifest  sw.js
js/app.js    antarmuka dan alur
js/model.js  model murni: Markdown, tanggal, pencarian, kenangan
js/db.js     IndexedDB
js/zip.js    ZIP tanpa dependensi
js/sync.js   sinkronisasi repo GitHub privat (Git Data API)
icons/       ikon grafit buatan sendiri
```
