// Service worker Jejak. Hanya bekerja di HTTPS atau localhost.
// Naikkan VERSI setiap rilis supaya cangkang lama dibuang.
//
// Cangkang satu versi itu ATOMIK: semua file diambil sekali saat install
// (melewati cache HTTP), lalu hanya disajikan dari cache versi ini. Tidak ada
// pembaruan per file di belakang layar dan navigasi tidak mengambil jaringan
// dulu -- cara lama itu bisa mencampur app.js baru dengan db.js lama bila
// sebagian pembaruan latar belum selesai, dan aplikasi gagal membuka
// penyimpanannya (terbukti di Safari, 20 Des 2026). Versi baru hanya masuk
// sebagai service worker baru yang utuh.
const VERSI = 'jejak-v14';
const CANGKANG = [
  './',
  'index.html',
  'style.css',
  'manifest.webmanifest',
  'js/app.js',
  'js/model.js',
  'js/db.js',
  'js/zip.js',
  'js/sync.js',
];
const IKON = ['icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

// Di GitHub Pages ikon hanya ada sebagai .png.b64 (connector push hanya teks).
// Ambil PNG asli bila ada; bila tidak, dekode base64 menjadi PNG sungguhan.
async function ambilIkon(jalur) {
  const asli = await fetch(jalur).catch(() => null);
  if (asli && asli.ok && (asli.headers.get('content-type') || '').includes('image')) return asli;
  const r = await fetch(jalur + '.b64');
  if (!r.ok) throw new Error('ikon tidak ada: ' + jalur);
  const b64 = (await r.text()).replace(/\s+/g, '');
  const biner = atob(b64);
  const byte = new Uint8Array(biner.length);
  for (let i = 0; i < biner.length; i++) byte[i] = biner.charCodeAt(i);
  return new Response(byte, { headers: { 'Content-Type': 'image/png' } });
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSI);
    // cache:'reload' melewati cache HTTP (GitHub Pages menyuruh simpan 10
    // menit), supaya tidak ada file basi menyusup ke cangkang baru. Satu file
    // gagal = instalasi gagal seluruhnya; versi lama tetap melayani utuh.
    try {
      await Promise.all(CANGKANG.map(async (j) => {
        const r = await fetch(new Request(j, { cache: 'reload' }));
        if (!r.ok) throw new Error('cangkang gagal: ' + j);
        await c.put(j, r);
      }));
    } catch (err) { await caches.delete(VERSI); throw err; }
    // Ikon tidak boleh menggagalkan instalasi/offline.
    await Promise.allSettled(IKON.map(async (j) => c.put(j, await ambilIkon(j))));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((nama) => Promise.all(nama.filter((n) => n !== VERSI).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;

  const ikon = IKON.find((j) => url.pathname.endsWith('/' + j));
  if (ikon) {
    e.respondWith((async () => {
      const c = await caches.open(VERSI);
      const tersimpan = await c.match(ikon);
      if (tersimpan) return tersimpan;
      const r = await ambilIkon(ikon);
      await c.put(ikon, r.clone());
      return r;
    })());
    return;
  }

  // Navigasi dan aset cangkang: hanya dari cache versi ini. Jaringan hanya
  // bila cache benar-benar tidak punya (mis. kunjungan pertama), dan hasilnya
  // TIDAK disimpan ke cache versi -- menyimpan per file adalah cara campuran
  // antarversi lahir.
  e.respondWith((async () => {
    const c = await caches.open(VERSI);
    if (e.request.mode === 'navigate') {
      return (await c.match('index.html')) || fetch(e.request);
    }
    return (await c.match(e.request, { ignoreSearch: true })) || fetch(e.request);
  })());
});
