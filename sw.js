// Service worker Jejak. Hanya bekerja di HTTPS atau localhost.
// Naikkan VERSI setiap rilis supaya cangkang lama dibuang.
const VERSI = 'jejak-v1';
const CANGKANG = [
  './',
  'index.html',
  'style.css',
  'manifest.webmanifest',
  'js/app.js',
  'js/model.js',
  'js/db.js',
  'js/zip.js',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSI).then((c) => c.addAll(CANGKANG)).then(() => self.skipWaiting()));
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
