// Service worker Jejak. Hanya bekerja di HTTPS atau localhost.
// Naikkan VERSI setiap rilis supaya cangkang lama dibuang.
const VERSI = 'jejak-v12';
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
    await c.addAll(CANGKANG);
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

  // Navigasi: jaringan dulu supaya versi baru cepat sampai, cache bila offline.
  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request)
        .then((r) => { const salinan = r.clone(); caches.open(VERSI).then((c) => c.put('index.html', salinan)); return r; })
        .catch(() => caches.match('index.html')),
    );
    return;
  }

  // Aset cangkang: tampilkan cache, perbarui di belakang layar.
  e.respondWith(
    caches.match(e.request).then((tersimpan) => {
      const jaringan = fetch(e.request).then((r) => {
        if (r.ok) { const salinan = r.clone(); caches.open(VERSI).then((c) => c.put(e.request, salinan)); }
        return r;
      }).catch(() => tersimpan);
      return tersimpan || jaringan;
    }),
  );
});
