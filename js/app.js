// Jejak — jurnal offline-first. Semua tulisan berhasil di IndexedDB
// perangkat ini dulu; sinkronisasi ke repo GitHub privat (bila disambung)
// berjalan di belakangnya dan tidak pernah memblokir menulis.
import * as M from './model.js';
import * as DB from './db.js';
import * as SYNC from './sync.js';
import { buatZip, bacaZip } from './zip.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const svg = (isi) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${isi}</svg>`;
const IKON = {
  beranda: svg('<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/>'),
  arsip: svg('<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  tulis: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>'),
  cerita: svg('<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4a2 2 0 0 0-2-2H6.5A2.5 2.5 0 0 0 4 4.5Z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>'),
  profil: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5"/>'),
  cari: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  balas: svg('<path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5Z"/>'),
  tandai: svg('<path d="M6 3h12v18l-6-4.5L6 21Z"/>'),
  foto: svg('<rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="8.5" cy="10" r="1.6"/><path d="m5 19 5-5 3 3 3-3 3 3"/>'),
  unduh: svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>'),
  jejak: svg('<path d="M5 19c4 0 4-6 8-6s4-6 7-6"/><circle cx="5" cy="19" r="1.8" fill="currentColor"/><circle cx="20" cy="7" r="1.8" fill="currentColor"/>'),
};

const S = {
  profil: null,
  posts: [],
  stories: [],
  media: new Map(),      // id -> {id, blob, name, type}
  urlMedia: new Map(),   // id -> object URL
  layar: 'beranda',      // beranda | arsip | cerita | profil | utas | detail-cerita | tong-sampah
  tab: 'hari-ini',
  cariArsip: '',
  moodArsip: '',
  bulanArsip: null,      // {y, m}
  hariDipilih: M.dayKey(new Date()),
  utasId: null,
  ceritaId: null,
  sorotId: null,
  drafInline: '',
  drafts: [],           // draf otomatis, hanya di perangkat ini
  kembaliDraf: 'beranda',
  teksTerbuka: new Set(), // id tulisan yang sedang dibuka penuh; hanya sesi ini
  komposer: null,
  sync: null,            // {owner, repo, token, lastSyncAt} — token hanya di perangkat ini
  statusSync: 'lokal',   // lokal | menunggu | menyinkronkan | tersinkron | gagal
  galatSync: '',
  isianSync: { owner: '', repo: '' }, // ketikan formulir hubungkan; sesi ini saja, bukan isian awal
  antrean: 0,
  tombstones: { posts: {}, media: {} },
};

const aktif = () => S.posts.filter((p) => !p.deletedAt);
const catatan = () => aktif().filter((p) => !p.storyId);
const postById = (id) => S.posts.find((p) => p.id === id);
const ceritaById = (id) => S.stories.find((s) => s.id === id);
const babCerita = (id) => aktif().filter((p) => p.storyId === id)
  .sort((a, b) => (a.chapter ?? 0) - (b.chapter ?? 0) || M.urutLama(a, b));
const isiUtas = (threadId) => aktif().filter((p) => p.threadId === threadId).sort(M.urutLama);

function urlUntuk(id) {
  if (!S.urlMedia.has(id)) {
    const m = S.media.get(id);
    if (!m) return '';
    S.urlMedia.set(id, URL.createObjectURL(m.blob));
  }
  return S.urlMedia.get(id);
}

function avatarHtml(besar = false) {
  const kelas = besar ? 'avatar besar' : 'avatar';
  if (S.profil?.avatarId && S.media.has(S.profil.avatarId)) {
    return `<img class="${kelas}" src="${urlUntuk(S.profil.avatarId)}" alt="">`;
  }
  const inisial = (S.profil?.nama || 'J').trim().charAt(0).toUpperCase();
  return `<div class="${kelas}" aria-hidden="true">${esc(inisial)}</div>`;
}

let toastTimer = null;
function toast(pesan) {
  const el = $('#toast');
  el.textContent = pesan;
  el.classList.add('tampil');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('tampil'), 2600);
}

async function muat() {
  S.profil = await DB.ambilKv('profil');
  S.posts = await DB.ambilSemua('posts');
  S.stories = await DB.ambilSemua('stories');
  S.media = new Map((await DB.ambilSemua('media')).map((m) => [m.id, m]));
  S.sync = await DB.ambilKv('sync');
  S.tombstones = (await DB.ambilKv('tombstones')) || { posts: {}, media: {} };
  S.drafts = await DB.ambilSemua('drafts');
  S.drafInline = S.drafts.find((d) => d.id === 'inline')?.body || '';
  S.antrean = (await DB.ambilSemua('queue')).length;
  S.statusSync = S.sync ? (S.antrean ? 'menunggu' : 'tersinkron') : 'lokal';
  const kini = new Date();
  S.bulanArsip = { y: kini.getFullYear(), m: kini.getMonth() };
}

async function simpanPost(post, jenis = 'ubah') {
  post.updatedAt = new Date().toISOString();
  await DB.simpan('posts', post);
  await DB.catatPerubahan(jenis, 'post', post.id);
  const i = S.posts.findIndex((p) => p.id === post.id);
  if (i >= 0) S.posts[i] = post; else S.posts.push(post);
  tandaiBerubah();
}

async function simpanCerita(cerita) {
  cerita.updatedAt = new Date().toISOString();
  await DB.simpan('stories', cerita);
  await DB.catatPerubahan('ubah', 'story', cerita.id);
  const i = S.stories.findIndex((s) => s.id === cerita.id);
  if (i >= 0) S.stories[i] = cerita; else S.stories.push(cerita);
  tandaiBerubah();
}

// ---------- Draf otomatis (lokal saja) ----------
// Draf tinggal di store 'drafts' perangkat ini: tidak masuk posts, tidak
// diantrekan, tidak tersinkron ke GitHub, dan tidak ikut ekspor vault —
// vault hanya berisi tulisan yang sudah diputuskan. Foto draf yang belum
// disimpan ikut sebagai Blob di dalam rekaman draf, bukan di store media,
// jadi sinkronisasi dan ekspor tidak pernah melihatnya.

const drafById = (id) => S.drafts.find((d) => d.id === id);

function drafBerisi(k) {
  return !!(k.body.trim() || k.media.length || k.chapterTitle.trim() || k.tagsText.trim() || k.mood);
}

// Draf edit hanya ada bila isinya benar-benar beda dari tulisan aslinya.
function drafEditBerbeda(k) {
  const p = postById(k.postId);
  if (!p) return true;
  const mediaK = k.media.map((m) => m.id || 'baru');
  return p.body !== k.body.trim() || (!p.storyId && p.type !== k.type) || p.mood !== k.mood
    || p.chapterTitle !== k.chapterTitle.trim()
    || (p.tags || []).map((t) => '#' + t).join(' ') !== k.tagsText.trim()
    || JSON.stringify(p.media) !== JSON.stringify(mediaK);
}

async function tulisDraf(d) {
  d.diubahPada = new Date().toISOString();
  await DB.simpan('drafts', d);
  const i = S.drafts.findIndex((x) => x.id === d.id);
  if (i >= 0) S.drafts[i] = d; else S.drafts.push(d);
}

async function hapusDrafId(id) {
  if (!id) return;
  await DB.hapus('drafts', id);
  S.drafts = S.drafts.filter((d) => d.id !== id);
}

let timerDraf = null, timerDrafInline = null;

async function simpanDrafKomposerSekarang() {
  const k = S.komposer;
  if (!k || k.selesai || !k.drafId) return;
  if (!drafBerisi(k) || (k.postId && !drafEditBerbeda(k))) { await hapusDrafId(k.drafId); return; }
  await tulisDraf({
    id: k.drafId, konteks: k.konteks, postId: k.postId, threadId: k.threadId,
    parentId: k.parentId, storyId: k.storyId, type: k.type, body: k.body,
    mood: k.mood, tagsText: k.tagsText, chapterTitle: k.chapterTitle,
    media: k.media.map((m) => (m.id ? { id: m.id } : { id: null, blob: m.blob, namaAsli: m.namaAsli || '' })),
    dibuatPada: drafById(k.drafId)?.dibuatPada || new Date().toISOString(),
  });
}

function jadwalSimpanDraf() {
  clearTimeout(timerDraf);
  timerDraf = setTimeout(() => simpanDrafKomposerSekarang().catch(() => {}), 350);
}

async function simpanDrafInlineSekarang() {
  if (!S.drafInline.trim()) { await hapusDrafId('inline'); return; }
  await tulisDraf({ id: 'inline', konteks: 'inline', postId: null, threadId: null, parentId: null,
    storyId: null, type: 'jurnal', body: S.drafInline, mood: '', tagsText: '', chapterTitle: '',
    media: [], dibuatPada: drafById('inline')?.dibuatPada || new Date().toISOString() });
}

function jadwalSimpanDrafInline() {
  clearTimeout(timerDrafInline);
  timerDrafInline = setTimeout(() => simpanDrafInlineSekarang().catch(() => {}), 350);
}

// Konteks yatim tidak pernah membuang tulisan: drafnya diubah jadi tulisan
// biasa dan alasannya dikatakan terus terang di komposer.
function siapkanDraf(d) {
  let catatan = '';
  const jadiBiasa = (pesan) => {
    if (d.chapterTitle?.trim()) d.body = `${d.chapterTitle.trim()}\n\n${d.body}`;
    d.konteks = 'baru'; d.postId = null; d.threadId = null; d.parentId = null;
    d.storyId = null; d.chapterTitle = '';
    if (!['catatan', 'jurnal'].includes(d.type)) d.type = 'catatan';
    catatan = pesan;
  };
  if (d.postId) {
    const p = postById(d.postId);
    if (!p || p.deletedAt) jadiBiasa('Tulisan aslinya sudah dihapus, jadi draf edit ini sekarang tulisan biasa. Isinya tidak hilang.');
  } else if (d.storyId) {
    const c = ceritaById(d.storyId);
    if (!c || c.deletedAt) jadiBiasa('Ceritanya sudah dihapus, jadi draf bab ini sekarang catatan biasa. Isinya tidak hilang.');
  } else if (d.parentId) {
    const p = postById(d.parentId);
    if (!p || p.deletedAt) jadiBiasa('Tulisan induk utasnya sudah dihapus, jadi draf ini sekarang tulisan biasa. Isinya tidak hilang.');
  }
  return catatan;
}

function labelDraf(d) {
  if (d.konteks === 'inline') return 'Jurnal · komposer Beranda';
  if (d.postId) return 'Edit tulisan';
  if (d.storyId) { const c = ceritaById(d.storyId); return c && !c.deletedAt ? `Cerita · ${c.title}` : 'Cerita sudah dihapus'; }
  if (d.parentId) { const p = postById(d.parentId); return p && !p.deletedAt ? 'Lanjutan utas' : 'Utas sudah dihapus'; }
  return d.type === 'jurnal' ? 'Jurnal' : 'Catatan';
}

// ---------- Sinkronisasi GitHub (Tahap 2) ----------

let fetchSync = (...a) => fetch(...a);
let timerSync = null;
let syncBerjalan = false;

function tandaiBerubah() {
  DB.ambilSemua('queue').then((q) => { S.antrean = q.length; }).catch(() => {});
  if (!S.sync) return;
  if (S.statusSync !== 'menyinkronkan') S.statusSync = 'menunggu';
  clearTimeout(timerSync);
  timerSync = setTimeout(() => jalankanSinkron(), 4000);
}

function labelStatusSync() {
  if (!S.sync) return 'Offline · di perangkat ini';
  if (S.statusSync === 'menyinkronkan') return 'Menyinkronkan…';
  if (S.statusSync === 'gagal') return 'Sinkron gagal · data aman';
  if (S.statusSync === 'menunggu') return navigator.onLine ? 'Menunggu sinkron' : 'Offline · menunggu sinkron';
  return 'Tersinkron · GitHub';
}

// Lampu status di pojok kanan atas: hijau tersinkron, oranye menyinkronkan,
// merah belum tersinkron (menunggu, offline, gagal, atau belum terhubung).
function warnaStatusSync() {
  if (!S.sync) return 'merah';
  if (S.statusSync === 'menyinkronkan') return 'oranye';
  if (S.statusSync === 'tersinkron') return 'hijau';
  return 'merah';
}

async function jalankanSinkron({ manual = false } = {}) {
  if (!S.sync || syncBerjalan) return;
  if (!navigator.onLine) { S.statusSync = 'menunggu'; if (manual) { render(); toast('Sedang offline. Perubahanmu menunggu dengan aman.'); } return; }
  syncBerjalan = true;
  S.statusSync = 'menyinkronkan'; S.galatSync = '';
  render();
  const antreanAwal = await DB.ambilSemua('queue');
  // Hapus permanen dari sebelum sinkronisasi ada tetap tercatat di antrean.
  for (const q of antreanAwal) {
    if (q.jenis === 'hapus-permanen' && q.entitas === 'post' && !S.tombstones.posts[q.entitasId]) {
      S.tombstones.posts[q.entitasId] = q.pada;
    }
  }
  const fotoLokal = structuredClone({
    profil: S.profil, posts: S.posts, stories: S.stories, tombstones: S.tombstones,
  });
  try {
    const h = await SYNC.sinkronkan({
      owner: S.sync.owner, repo: S.sync.repo, token: S.sync.token, fetchFn: fetchSync,
      lokal: {
        ...fotoLokal,
        media: [...S.media.values()].map(({ id, name, type }) => ({ id, name, type })),
        base: await DB.ambilKv('syncBase'),
      },
      ambilMediaBytes: async (id) => {
        const m = S.media.get(id);
        return m ? new Uint8Array(await m.blob.arrayBuffer()) : null;
      },
    });

    // Tulisan yang diubah pengguna selagi sinkronisasi berjalan tidak ditimpa;
    // antreannya tetap ada dan putaran berikutnya yang mengirimnya.
    const antreanKini = new Map((await DB.ambilSemua('queue')).map((q) => [q.id, q.pada]));
    const berubahDiTengah = new Set(antreanKini.size
      ? [...antreanKini].filter(([id, pada]) => antreanAwal.find((q) => q.id === id)?.pada !== pada)
          .map(([id]) => id.split(':').slice(1).join(':'))
      : []);
    const idAwal = new Set(fotoLokal.posts.map((p) => p.id));
    const idHasil = new Set(h.posts.map((p) => p.id));
    for (const p of h.posts) {
      if (berubahDiTengah.has(p.id)) continue;
      await DB.simpan('posts', p);
      const i = S.posts.findIndex((x) => x.id === p.id);
      if (i >= 0) S.posts[i] = p; else S.posts.push(p);
    }
    for (const id of idAwal) {
      if (!idHasil.has(id) && !berubahDiTengah.has(id)) {
        await DB.hapus('posts', id);
        S.posts = S.posts.filter((x) => x.id !== id);
      }
    }
    for (const c of h.stories) {
      if (berubahDiTengah.has(c.id)) continue;
      await DB.simpan('stories', c);
      const i = S.stories.findIndex((x) => x.id === c.id);
      if (i >= 0) S.stories[i] = c; else S.stories.push(c);
    }
    for (const m of h.mediaBaru) {
      const rekaman = { id: m.id, blob: new Blob([m.bytes], { type: m.type }), name: m.name, type: m.type, createdAt: new Date().toISOString() };
      await DB.simpan('media', rekaman);
      S.media.set(m.id, rekaman); S.urlMedia.delete(m.id);
    }
    for (const id of h.mediaHapus) {
      await DB.hapus('media', id); S.media.delete(id); S.urlMedia.delete(id);
    }
    if (h.profil && !berubahDiTengah.has('profil')) {
      S.profil = h.profil;
      await DB.simpanKv('profil', S.profil);
    }
    S.tombstones = h.tombstones;
    await DB.simpanKv('tombstones', S.tombstones);
    await DB.simpanKv('syncBase', h.base);
    for (const q of antreanAwal) {
      if (antreanKini.get(q.id) === q.pada) await DB.hapus('queue', q.id);
    }
    S.antrean = (await DB.ambilSemua('queue')).length;
    S.sync.lastSyncAt = new Date().toISOString();
    await DB.simpanKv('sync', S.sync);
    S.statusSync = S.antrean ? 'menunggu' : 'tersinkron';
    render();
    if (h.konflik) toast(`${h.konflik} tulisan berubah di dua perangkat. Versimu disimpan sebagai #konflik.`);
    else if (manual) toast('Tersinkron');
    if (S.antrean) tandaiBerubah();
    return h;
  } catch (e) {
    S.statusSync = navigator.onLine ? 'gagal' : 'menunggu';
    S.galatSync = e.message;
    render();
    if (manual) toast(e.message);
  } finally {
    syncBerjalan = false;
  }
}

// ---------- Foto ----------

async function prosesFoto(file) {
  if (!file.type.startsWith('image/')) throw new Error(`${file.name} bukan gambar`);
  let blob = file;
  try {
    const bmp = await createImageBitmap(file);
    const maks = 2048;
    if (Math.max(bmp.width, bmp.height) > maks) {
      const skala = maks / Math.max(bmp.width, bmp.height);
      const kanvas = document.createElement('canvas');
      kanvas.width = Math.round(bmp.width * skala);
      kanvas.height = Math.round(bmp.height * skala);
      kanvas.getContext('2d').drawImage(bmp, 0, 0, kanvas.width, kanvas.height);
      blob = await new Promise((r) => kanvas.toBlob(r, 'image/jpeg', 0.86)) || file;
    }
    bmp.close?.();
  } catch { /* format yang tidak bisa didekode canvas disimpan apa adanya */ }
  return blob;
}

async function simpanMediaBaru(blob, namaAsli = '') {
  const id = M.uid();
  const ext = (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg').replace(/[^a-z0-9]/gi, '');
  const rekaman = { id, blob, name: `${id}.${ext}`, type: blob.type, namaAsli, createdAt: new Date().toISOString() };
  await DB.simpan('media', rekaman);
  await DB.catatPerubahan('buat', 'media', id);
  S.media.set(id, rekaman);
  tandaiBerubah();
  return id;
}

// ---------- Kartu tulisan ----------

function fotoHtml(post) {
  const ids = post.media.filter((id) => S.media.has(id));
  if (!ids.length) return '';
  const kelas = ids.length === 1 ? 'satu' : ids.length === 2 ? 'dua' : 'banyak';
  return `<div class="foto-grid ${kelas}">${ids.map((id, i) => `<button type="button" class="foto-tombol" data-aksi="buka-foto" data-id="${post.id}" data-indeks="${i}" aria-label="Lihat foto ${i + 1} dari ${ids.length} layar penuh"><img src="${urlUntuk(id)}" alt="Foto pada tulisan" loading="lazy"></button>`).join('')}</div>`;
}

// ---------- Pratinjau foto layar penuh ----------
// Lapisan tersendiri di atas lembar, supaya komposer di bawahnya tetap utuh.
// Hanya menampilkan object URL yang sudah ada; data tidak disentuh.

let lightbox = null; // { urls, indeks, el, pemicu }

function gambarLightbox() {
  if (!lightbox) return;
  const { urls, indeks, el } = lightbox;
  const img = el.querySelector('.lightbox-foto');
  img.src = urls[indeks];
  img.alt = `Foto ${indeks + 1} dari ${urls.length}`;
  const penunjuk = el.querySelector('.lightbox-penunjuk');
  if (penunjuk) penunjuk.textContent = `${indeks + 1}/${urls.length}`;
  const sebelum = el.querySelector('.lightbox-sebelum');
  const sesudah = el.querySelector('.lightbox-sesudah');
  if (sebelum) sebelum.disabled = indeks === 0;
  if (sesudah) sesudah.disabled = indeks === urls.length - 1;
}

function geserLightbox(arah) {
  if (!lightbox) return;
  const baru = Math.min(lightbox.urls.length - 1, Math.max(0, lightbox.indeks + arah));
  if (baru !== lightbox.indeks) { lightbox.indeks = baru; gambarLightbox(); }
}

function tutupLightbox() {
  if (!lightbox) return;
  const { el, pemicu } = lightbox;
  lightbox = null;
  el.remove();
  // Kembalikan kunci scroll sesuai keadaan di bawahnya (lembar masih terbuka?).
  document.body.style.overflow = $('#lapisan').innerHTML ? 'hidden' : '';
  pemicu?.focus?.({ preventScroll: true });
}

function bukaLightbox(urls, indeks = 0, pemicu = null) {
  const daftar = urls.filter(Boolean);
  if (!daftar.length) return;
  tutupLightbox();
  const el = document.createElement('div');
  el.className = 'lightbox';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Pratinjau foto');
  el.innerHTML = `
    <button type="button" class="lightbox-tutup" aria-label="Tutup pratinjau foto">×</button>
    ${daftar.length > 1 ? '<div class="lightbox-penunjuk" aria-live="polite"></div>' : ''}
    <img class="lightbox-foto" alt="">
    ${daftar.length > 1 ? `
      <button type="button" class="lightbox-nav lightbox-sebelum" aria-label="Foto sebelumnya">‹</button>
      <button type="button" class="lightbox-nav lightbox-sesudah" aria-label="Foto berikutnya">›</button>` : ''}`;
  document.body.appendChild(el);
  lightbox = { urls: daftar, indeks: Math.min(daftar.length - 1, Math.max(0, indeks)), el, pemicu };
  document.body.style.overflow = 'hidden';
  gambarLightbox();

  el.querySelector('.lightbox-tutup').addEventListener('click', (e) => { e.stopPropagation(); tutupLightbox(); });
  el.querySelector('.lightbox-sebelum')?.addEventListener('click', (e) => { e.stopPropagation(); geserLightbox(-1); });
  el.querySelector('.lightbox-sesudah')?.addEventListener('click', (e) => { e.stopPropagation(); geserLightbox(1); });

  let awal = null, baruGeser = 0;
  el.addEventListener('pointerdown', (e) => {
    if (e.isPrimary) awal = { x: e.clientX, y: e.clientY };
  });
  el.addEventListener('pointerup', (e) => {
    if (!awal || !e.isPrimary) return;
    const dx = e.clientX - awal.x, dy = e.clientY - awal.y;
    awal = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      baruGeser = Date.now();
      geserLightbox(dx < 0 ? 1 : -1);
    }
  });
  el.addEventListener('pointercancel', () => { awal = null; });
  // Ketuk latar (bukan foto atau tombol) menutup; ketukan sisa geseran diabaikan.
  el.addEventListener('click', (e) => {
    if (e.target === el && Date.now() - baruGeser > 350) tutupLightbox();
  });
  el.querySelector('.lightbox-tutup').focus({ preventScroll: true });
}

// Batas tampilan lembut: sampai 140 kata tampil utuh (toleransi supaya
// tulisan yang hanya sedikit lewat tidak dapat tombol konyol); di atas itu
// cuplikan 120 kata pertama + "Baca selengkapnya". Bukan batas menulis.
const KATA_CUPLIKAN = 120, KATA_UTUH = 140;
function teksPostHtml(post, utuh) {
  const kata = [...String(post.body || '').matchAll(/\S+/g)];
  if (utuh || kata.length <= KATA_UTUH) return `<p class="teks">${esc(post.body)}</p>`;
  if (S.teksTerbuka.has(post.id)) {
    return `<p class="teks">${esc(post.body)}</p>
      <button type="button" class="baca-lengkap" data-aksi="tutup-teks" data-id="${post.id}" aria-expanded="true">Tutup</button>`;
  }
  const akhir = kata[KATA_CUPLIKAN - 1];
  const cuplikan = post.body.slice(0, akhir.index + akhir[0].length);
  return `<p class="teks">${esc(cuplikan)}…</p>
      <button type="button" class="baca-lengkap" data-aksi="buka-teks" data-id="${post.id}" aria-expanded="false">Baca selengkapnya</button>`;
}

function postHtml(post, { garis = false, konteks = true, utuh = false } = {}) {
  const edit = M.labelEdit(post);
  const cerita = post.storyId ? ceritaById(post.storyId) : null;
  const jumlahBalasan = post.threadId ? isiUtas(post.threadId).length - 1 : 0;
  const meta = [
    post.mood ? `<span>${esc(post.mood)}</span>` : '',
    ...post.tags.map((t) => `<span class="tag">#${esc(t)}</span>`),
  ].filter(Boolean).join('');
  return `<article class="post ${S.sorotId === post.id ? 'disorot' : ''}" id="post-${post.id}" data-post="${post.id}">
    <div class="rel">${avatarHtml()}${garis ? '<div class="garis"></div>' : ''}</div>
    <div class="isi">
      <div class="kepala-post">
        <span class="nama">${esc(S.profil.nama)}</span>
        <span class="waktu">${esc(M.labelWaktuPost(post))}${edit ? ` · ${esc(edit)}` : ''}</span>
        <button class="menu" data-aksi="menu-post" data-id="${post.id}" aria-label="Menu tulisan">···</button>
      </div>
      <div class="label-jenis">${esc(M.labelJenis(post))}</div>
      ${konteks && cerita ? `<div class="label-konteks">${esc(cerita.title)}</div>` : ''}
      ${post.chapterTitle ? `<div class="label-bab">${esc(post.chapterTitle)}</div>` : ''}
      ${teksPostHtml(post, utuh)}
      ${fotoHtml(post)}
      ${meta ? `<div class="meta">${meta}</div>` : ''}
      <div class="aksi-post">
        ${post.storyId
          ? `<button data-aksi="lanjut-cerita" data-id="${post.storyId}">${IKON.balas}Lanjutkan</button>`
          : `<button data-aksi="lanjut-utas" data-id="${post.id}">${IKON.balas}${jumlahBalasan > 0 ? jumlahBalasan : ''}<span>Lanjutkan</span></button>`}
        <button data-aksi="penting" data-id="${post.id}" class="${post.important ? 'aktif' : ''}" aria-pressed="${post.important}" aria-label="Tandai penting">${IKON.tandai}${post.important ? 'Penting' : ''}</button>
        ${!post.storyId && jumlahBalasan > 0 && S.layar !== 'utas' ? `<button data-aksi="buka-utas" data-id="${post.threadId}">Lihat utas</button>` : ''}
      </div>
    </div>
  </article>`;
}

const kosongHtml = (judul, teks, tombol = '') =>
  `<div class="kosong"><div class="judul">${esc(judul)}</div><p>${esc(teks)}</p>${tombol}</div>`;

function cariHtml(id, nilai, placeholder) {
  return `<div class="cari"><span class="ikon-cari">${IKON.cari}</span>
    <input id="${id}" type="search" value="${esc(nilai)}" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" autocomplete="off">
    ${nilai ? `<button class="hapus-cari" data-aksi="bersihkan-cari" data-id="${id}" aria-label="Hapus pencarian">×</button>` : ''}
  </div>`;
}

// ---------- Layar ----------

function layarBeranda() {
  const tab = [['hari-ini', 'Hari ini'], ['timeline', 'Timeline'], ['kenangan', 'Kenangan']]
    .map(([id, nama]) => `<button role="tab" aria-selected="${S.tab === id}" data-aksi="tab" data-id="${id}">${nama}</button>`).join('');
  let isi = '';

  if (S.tab === 'hari-ini') {
    const hariIni = M.dayKey(new Date());
    const hari = catatan().filter((p) => M.dayKey(p.createdAt) === hariIni).sort(M.urutLama);
    const kata = hari.reduce((n, p) => n + M.jumlahKata(p.body), 0);
    isi = `<h1 class="tanggal-besar">${esc(M.tanggalPanjang(new Date()))}</h1>
      <p class="ringkas">${hari.length} catatan · ${kata} kata</p>`;
    const drafLain = S.drafts.filter((d) => d.id !== 'inline').length;
    if (drafLain) isi += `<button class="tautan-draf" data-aksi="buka-draf">Draf · ${drafLain} tulisan belum selesai <span aria-hidden="true">›</span></button>`;
    {
      isi += `<div class="komposer-inline">${avatarHtml()}
        <div class="isi">
          <textarea id="inline" rows="2" placeholder="Apa yang terjadi hari ini?" aria-label="Tulis catatan cepat">${esc(S.drafInline)}</textarea>
          <div class="aksi-komposer">
            <button class="tautan" data-aksi="komposer-penuh">${IKON.foto}Foto, mood &amp; tag</button>
            <button class="btn" data-aksi="simpan-inline" id="tombol-inline" ${S.drafInline.trim() ? '' : 'disabled'}>Simpan</button>
          </div>
        </div></div>`;
      isi += hari.length
        ? hari.map((p, i) => postHtml(p, { garis: p.threadId && hari[i + 1]?.threadId === p.threadId })).join('')
        : kosongHtml('Hari ini masih kosong', 'Tidak perlu panjang. Satu kalimat tentang hari ini sudah cukup untuk memulai jejaknya.');
    }
  } else if (S.tab === 'timeline') {
    const semua = aktif().sort(M.urutBaru);
    isi = semua.length
      ? semua.map((p) => postHtml(p)).join('')
      : kosongHtml('Belum ada tulisan', 'Timeline ini akan terisi hidupmu sendiri, satu catatan setiap kali kamu menulis.');
  } else {
    const grup = M.kenangan(aktif());
    isi = grup.length
      ? grup.map((g) => `<h2 class="bagian">${esc(g.label)} · ${esc(M.tanggalSedang(M.parseDayKey(g.key)))}</h2>` + g.posts.sort(M.urutLama).map((p) => postHtml(p)).join('')).join('')
      : kosongHtml('Belum ada kenangan', 'Setelah kamu menulis beberapa waktu, tulisan dari seminggu, sebulan, dan setahun lalu akan muncul di sini.');
  }
  return `<div class="tab" role="tablist">${tab}</div>${isi}`;
}

function layarArsip() {
  const { y, m } = S.bulanArsip;
  const awal = new Date(y, m, 1);
  const geser = (awal.getDay() + 6) % 7;
  const mulaiGrid = M.addDays(M.dayKey(awal), -geser);
  const adaTulisan = new Set(aktif().map((p) => M.dayKey(p.createdAt)));
  const hariIni = M.dayKey(new Date());
  let sel = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((h) => `<div class="hari-nama">${h}</div>`).join('');
  for (let i = 0; i < 42; i++) {
    const key = M.addDays(mulaiGrid, i);
    const d = M.parseDayKey(key);
    if (i >= 35 && d.getMonth() !== m) break;
    sel += `<button class="sel ${d.getMonth() !== m ? 'luar' : ''} ${key === hariIni ? 'hari-ini' : ''} ${key === S.hariDipilih ? 'dipilih' : ''}"
      data-aksi="kal-hari" data-id="${key}" aria-label="${esc(M.tanggalPanjang(d))}" aria-pressed="${key === S.hariDipilih}">
      ${d.getDate()}<span class="titik ${adaTulisan.has(key) ? '' : 'kosong-titik'}"></span></button>`;
  }
  let bawah = '';
  if (S.cariArsip.trim() || S.moodArsip) {
    let hasil = M.cariPost(aktif(), S.cariArsip);
    if (S.moodArsip) hasil = hasil.filter((p) => p.mood === S.moodArsip);
    hasil = hasil.sort(M.urutBaru);
    bawah = `<p class="ringkas" style="margin-top:20px">${hasil.length} hasil</p>` +
      (hasil.length ? hasil.map((p) => postHtml(p)).join('') : kosongHtml('Tidak ada yang cocok', 'Coba longgarkan kata kunci atau mood-nya.'));
  } else {
    const hari = aktif().filter((p) => M.dayKey(p.createdAt) === S.hariDipilih).sort(M.urutLama);
    bawah = `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:26px">
        <h2 style="font-size:18px;margin:0;flex:1;min-width:0">${esc(M.tanggalPanjang(M.parseDayKey(S.hariDipilih)))}</h2>
        <button class="btn sekunder ikon-saja" data-aksi="ekspor-periode" aria-label="Ekspor periode" title="Ekspor periode">${IKON.unduh}</button>
      </div>` + (hari.length ? hari.map((p) => postHtml(p)).join('')
        : kosongHtml('Tidak ada tulisan', 'Hari ini lewat tanpa catatan. Tidak apa-apa.'));
  }
  return `<h1 class="judul-layar">Arsip</h1>
    ${cariHtml('cari-arsip', S.cariArsip, 'Cari kata kunci atau #tag')}
    <label class="lapangan" style="margin-top:0"><span class="nama">Mood</span>
      <select id="mood-arsip" class="isian">
        <option value="">Semua mood</option>
        ${M.MOODS.map((x) => `<option ${S.moodArsip === x ? 'selected' : ''}>${x}</option>`).join('')}
      </select></label>
    <div class="kal-kepala">
      <button data-aksi="kal-geser" data-id="-1" aria-label="Bulan sebelumnya">‹</button>
      <span class="bulan">${esc(M.namaBulan(y, m))}</span>
      <button data-aksi="kal-geser" data-id="1" aria-label="Bulan berikutnya">›</button>
    </div>
    <div class="kal">${sel}</div>${bawah}`;
}

function layarCerita() {
  const daftar = S.stories.filter((s) => !s.deletedAt)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return `<h1 class="judul-layar">Cerita</h1>
    <p class="ringkas">Tulisan berseri yang bisa kamu lanjutkan kapan pun.</p>
    <button class="btn penuh" data-aksi="cerita-baru">Cerita baru</button>
    ${daftar.length ? daftar.map((s) => {
      const bab = babCerita(s.id);
      const kata = bab.reduce((n, p) => n + M.jumlahKata(p.body), 0);
      const terakhir = bab[bab.length - 1];
      return `<button class="kartu kartu-cerita" data-aksi="buka-cerita" data-id="${s.id}">
        <div class="judul">${esc(s.title)}</div>
        ${s.description ? `<div class="cuplikan">${esc(s.description)}</div>` : terakhir ? `<div class="cuplikan">${esc(terakhir.body)}</div>` : ''}
        <div class="meta">${bab.length} bab · ${kata} kata${terakhir ? ` · terakhir ${esc(M.tanggalSedang(terakhir.createdAt))}` : ''}</div>
      </button>`;
    }).join('') : kosongHtml('Belum ada cerita', 'Cerita adalah utas berjudul. Mulai dari satu bab pendek; sisanya bisa menyusul berminggu-minggu kemudian.')}`;
}

function layarDetailCerita() {
  const s = ceritaById(S.ceritaId);
  if (!s || s.deletedAt) { S.layar = 'cerita'; return layarCerita(); }
  const bab = babCerita(s.id);
  return `<div class="kepala-cerita"><button class="kembali" data-aksi="nav" data-id="cerita">‹ Cerita</button>
    <button class="menu-cerita" data-aksi="menu-cerita" data-id="${s.id}" aria-label="Menu cerita">···</button></div>
    <h1 class="judul-layar">${esc(s.title)}</h1>
    ${s.description ? `<p class="ringkas" style="line-height:1.52">${esc(s.description)}</p>` : ''}
    <p class="ringkas">${bab.length} bab · ${bab.reduce((n, p) => n + M.jumlahKata(p.body), 0)} kata</p>
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px">
      <button class="btn" data-aksi="lanjut-cerita" data-id="${s.id}">${bab.length ? 'Lanjutkan cerita' : 'Tulis bab pertama'}</button>
      ${bab.length ? `<button class="btn sekunder" data-aksi="ekspor-cerita" data-id="${s.id}">Ekspor Markdown</button>` : ''}
    </div>
    ${bab.length ? bab.map((p, i) => postHtml(p, { garis: i < bab.length - 1, konteks: false, utuh: true })).join('')
      : kosongHtml('Belum ada bab', 'Bab pertama tidak harus bagus. Ia hanya harus ada.')}`;
}

function layarUtas() {
  const posts = isiUtas(S.utasId);
  if (!posts.length) { S.layar = 'beranda'; return layarBeranda(); }
  return `<button class="kembali" data-aksi="nav" data-id="beranda">‹ Kembali</button>
    <h1 class="judul-layar">Utas</h1>
    <p class="ringkas">${posts.length} tulisan</p>
    ${posts.map((p, i) => postHtml(p, { garis: i < posts.length - 1, utuh: true })).join('')}
    <div style="display:flex;gap:10px;margin-top:20px;flex-wrap:wrap">
      <button class="btn" data-aksi="lanjut-utas" data-id="${posts[posts.length - 1].id}">Lanjutkan utas</button>
      <button class="btn sekunder" data-aksi="ekspor-utas" data-id="${S.utasId}">Ekspor Markdown</button>
    </div>`;
}

function layarProfil() {
  const semua = aktif();
  const kata = semua.reduce((n, p) => n + M.jumlahKata(p.body), 0);
  const hari = new Set(semua.map((p) => M.dayKey(p.createdAt))).size;
  const sampah = S.posts.filter((p) => p.deletedAt).length;
  return `<h1 class="judul-layar">Profil</h1>
    <div style="display:flex;gap:18px;align-items:center;margin:22px 0 6px">
      ${avatarHtml(true)}
      <div><div style="font-size:22px;font-weight:750;letter-spacing:-.02em">${esc(S.profil.nama)}</div>
      <div style="color:var(--muted)">@${esc(S.profil.username)}</div></div>
    </div>
    <div class="statistik">
      <div class="kotak"><div class="angka">${semua.length}</div><div class="nama">Tulisan</div></div>
      <div class="kotak"><div class="angka">${kata.toLocaleString('id-ID')}</div><div class="nama">Kata</div></div>
      <div class="kotak"><div class="angka">${hari}</div><div class="nama">Hari menulis</div></div>
    </div>
    <h2 class="bagian">Data kamu</h2>
    <div class="daftar">
      <button data-aksi="ekspor-vault"><span>Ekspor seluruh vault</span><span class="keterangan">ZIP · Markdown + foto</span></button>
      <button data-aksi="impor-vault"><span>Impor vault</span><span class="keterangan">Dari ZIP Jejak</span></button>
      <button data-aksi="buka-draf"><span>Draf</span><span class="keterangan">${S.drafts.length}</span></button>
      <button data-aksi="nav" data-id="tong-sampah"><span>Tong sampah</span><span class="keterangan">${sampah} tulisan</span></button>
    </div>
    <h2 class="bagian">Pengaturan</h2>
    <div class="daftar">
      <button data-aksi="ubah-identitas"><span>Ubah nama, username &amp; avatar</span><span class="keterangan">›</span></button>
      <div class="baris"><span>Tema</span><span class="keterangan">Mengikuti sistem</span></div>
      <div class="baris"><span>Penyimpanan</span><span class="keterangan" id="info-simpan">Di perangkat ini</span></div>
      <button data-aksi="nav" data-id="sinkronisasi"><span>Sinkronisasi GitHub</span><span class="keterangan">${S.sync ? esc(labelStatusSync()) : 'Belum disambung'} ›</span></button>
    </div>
    <p class="ringkas" style="line-height:1.52;margin-top:22px">${S.sync
      ? 'Tulisanmu tersimpan di perangkat ini dulu, lalu tersinkron ke repo privatmu. Ekspor vault tetap ada sebagai cadangan yang bisa kamu pegang sendiri.'
      : 'Saat ini semuanya hanya ada di perangkat ini. Sambungkan repo GitHub privat, atau ekspor vault secara berkala dan simpan ZIP-nya di Files.'}</p>
    <input type="file" id="file-impor" accept=".zip,application/zip" class="sembunyi" aria-label="Pilih ZIP vault">`;
}

function layarTongSampah() {
  const sampah = S.posts.filter((p) => p.deletedAt).sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  return `<button class="kembali" data-aksi="nav" data-id="profil">‹ Profil</button>
    <h1 class="judul-layar">Tong sampah</h1>
    <p class="ringkas">Tulisan di sini belum hilang sampai kamu menghapusnya permanen.</p>
    ${sampah.length ? sampah.map((p) => `<div class="kartu">
        <p class="teks" style="line-height:1.52;margin:0;white-space:pre-wrap">${esc(p.body.slice(0, 400))}</p>
        <p class="ringkas" style="margin:12px 0">${esc(M.tanggalSedang(p.createdAt))} · dihapus ${esc(M.tanggalSedang(p.deletedAt))}</p>
        <div style="display:flex;gap:10px">
          <button class="btn sekunder" data-aksi="pulihkan" data-id="${p.id}">Pulihkan</button>
          <button class="btn bahaya" data-aksi="hapus-permanen" data-id="${p.id}">Hapus permanen</button>
        </div></div>`).join('')
      : kosongHtml('Tong sampah kosong', 'Tidak ada tulisan yang menunggu keputusan.')}`;
}

function layarDraf() {
  const daftar = [...S.drafts].sort((a, b) => (b.diubahPada || '').localeCompare(a.diubahPada || ''));
  return `<button class="kembali" data-aksi="nav" data-id="${S.kembaliDraf}">‹ Kembali</button>
    <h1 class="judul-layar">Draf</h1>
    <p class="ringkas" style="line-height:1.52">Tulisan yang belum selesai, tersimpan sendiri selagi kamu menulis. Draf hanya ada di perangkat ini — tidak tersinkron ke GitHub dan tidak ikut ekspor vault sampai kamu menyimpannya.</p>
    ${daftar.length ? daftar.map((d) => `<div class="kartu kartu-draf">
        <div class="label-jenis">${esc(labelDraf(d))}</div>
        <p class="teks" style="line-height:1.52;margin:6px 0 0;white-space:pre-wrap">${esc((d.body || '').trim().slice(0, 300) || '(belum ada teks)')}</p>
        <p class="ringkas" style="margin:12px 0">Terakhir ditulis ${esc(M.labelWaktuPost({ createdAt: d.diubahPada }))}${d.media?.length ? ` · ${d.media.length} foto` : ''}${d.chapterTitle?.trim() ? ` · ${esc(d.chapterTitle.trim())}` : ''}</p>
        <div style="display:flex;gap:10px">
          <button class="btn" data-aksi="lanjut-draf" data-id="${d.id}">Lanjutkan</button>
          <button class="btn sekunder" data-aksi="hapus-draf" data-id="${d.id}" style="color:var(--danger)">Hapus draf</button>
        </div></div>`).join('')
      : kosongHtml('Tidak ada draf', 'Begitu kamu mulai menulis dan berhenti di tengah, tulisannya menunggu di sini.')}`;
}

function layarSinkronisasi() {
  const kembali = S.profil
    ? '<button class="kembali" data-aksi="nav" data-id="profil">‹ Profil</button>'
    : '<button class="kembali" data-aksi="ke-onboarding">‹ Kembali</button>';
  if (!S.sync) {
    return `${kembali}
    <h1 class="judul-layar">Sinkronisasi GitHub</h1>
    <p class="ringkas" style="line-height:1.52">Jurnalmu tetap ditulis offline di perangkat ini. Saat ada internet, Jejak menyinkronkannya sebagai file Markdown dan foto ke satu repo <strong>privat</strong> milikmu, supaya bisa pulih di perangkat baru. Repo publik akan ditolak.</p>
    <label class="lapangan"><span class="nama">Pemilik repo</span>
      <input class="isian" id="s-owner" value="${esc(S.isianSync.owner)}" placeholder="nama-pengguna" autocapitalize="none" autocomplete="off"></label>
    <label class="lapangan"><span class="nama">Nama repo privat</span>
      <input class="isian" id="s-repo" value="${esc(S.isianSync.repo)}" placeholder="jejak-vault" autocapitalize="none" autocomplete="off"></label>
    <label class="lapangan"><span class="nama">Token GitHub</span>
      <input class="isian" id="s-token" type="password" autocomplete="off" placeholder="github_pat_…"></label>
    <p class="ringkas" style="line-height:1.52">Pakai fine-grained token yang hanya boleh mengakses repo vault ini, dengan izin Contents baca-tulis. Token hanya tinggal di perangkat ini — tidak masuk repo, ekspor, atau catatan mana pun.</p>
    <p class="ringkas" id="s-galat" role="alert" style="color:var(--danger)">${esc(S.galatSync)}</p>
    <button class="btn penuh" data-aksi="hubungkan-sync" id="s-hubungkan">Hubungkan dan sinkronkan</button>`;
  }
  const terakhir = S.sync.lastSyncAt
    ? `${M.tanggalSedang(S.sync.lastSyncAt)} · ${M.jam(S.sync.lastSyncAt)}` : 'Belum pernah';
  return `${kembali}
    <h1 class="judul-layar">Sinkronisasi GitHub</h1>
    <p class="ringkas" style="line-height:1.52">Terhubung ke repo privat <strong>${esc(S.sync.owner)}/${esc(S.sync.repo)}</strong>. Menulis selalu berhasil di perangkat ini dulu; sinkronisasi menyusul saat online.</p>
    <div class="daftar">
      <div class="baris"><span>Status</span><span class="keterangan">${esc(labelStatusSync())}</span></div>
      <div class="baris"><span>Terakhir tersinkron</span><span class="keterangan">${esc(terakhir)}</span></div>
      <div class="baris"><span>Perubahan menunggu</span><span class="keterangan">${S.antrean}</span></div>
    </div>
    ${S.galatSync ? `<p class="ringkas" role="alert" style="color:var(--danger);line-height:1.52">${esc(S.galatSync)}</p>` : ''}
    <button class="btn penuh" data-aksi="sinkron-sekarang" ${S.statusSync === 'menyinkronkan' ? 'disabled' : ''}>Sinkronkan sekarang</button>
    <button class="btn penuh sekunder" data-aksi="putuskan-sync" style="margin-top:10px;color:var(--danger)">Putuskan dan hapus token dari perangkat ini</button>
    <p class="ringkas" style="line-height:1.52;margin-top:18px">Memutuskan tidak menghapus jurnal di perangkat ini maupun di repo. Tokennya saja yang dibuang dari perangkat ini; token di GitHub bisa kamu cabut kapan pun dari pengaturan GitHub.</p>`;
}

// ---------- Kerangka & onboarding ----------

function render({ fokus = null } = {}) {
  const app = $('#app');
  if (!S.profil && S.layar === 'sinkronisasi') {
    app.innerHTML = `<div class="kolom"><main>${layarSinkronisasi()}</main></div>`;
    return;
  }
  if (!S.profil) { app.innerHTML = onboardingHtml(); pasangOnboarding(); return; }
  const layar = {
    beranda: layarBeranda, arsip: layarArsip, cerita: layarCerita, profil: layarProfil,
    utas: layarUtas, 'detail-cerita': layarDetailCerita, 'tong-sampah': layarTongSampah, sinkronisasi: layarSinkronisasi, draf: layarDraf,
  }[S.layar]();
  const navAktif = { utas: 'beranda', 'detail-cerita': 'cerita', 'tong-sampah': 'profil', sinkronisasi: 'profil', draf: S.kembaliDraf }[S.layar] || S.layar;
  const item = (id, nama, ikon) => `<button data-aksi="nav" data-id="${id}" ${navAktif === id ? 'aria-current="page"' : ''}>${ikon}${nama}</button>`;
  app.innerHTML = `<div class="kolom">
      <header class="kepala"><div class="baris-judul">
        <span class="merek">Jejak</span><button class="lampu-sync ${warnaStatusSync()}" data-aksi="nav" data-id="sinkronisasi" aria-label="Status sinkronisasi: ${esc(labelStatusSync())}. Buka sinkronisasi" title="${esc(labelStatusSync())}"><span class="titik" aria-hidden="true"></span></button>
      </div></header>
      <main>${layar}</main>
    </div>
    <nav class="nav" aria-label="Navigasi utama"><div class="dalam">
      ${item('beranda', 'Beranda', IKON.beranda)}
      ${item('arsip', 'Arsip', IKON.arsip)}
      <button data-aksi="tulis-baru" aria-label="Tulis tulisan baru"><span class="tulis-ikon">${IKON.tulis}</span>Tulis</button>
      ${item('cerita', 'Cerita', IKON.cerita)}
      ${item('profil', 'Profil', IKON.profil)}
    </div></nav>`;
  pasangInputLayar();
  if (fokus) {
    const el = document.getElementById(fokus);
    if (el) { el.focus(); const n = el.value.length; try { el.setSelectionRange(n, n); } catch { /* abaikan */ } }
  }
  if (S.sorotId) {
    document.getElementById(`post-${S.sorotId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const id = S.sorotId;
    setTimeout(() => { if (S.sorotId === id) { S.sorotId = null; document.getElementById(`post-${id}`)?.classList.remove('disorot'); } }, 2400);
  }
  if (S.layar === 'profil') {
    DB.perkiraanPenyimpanan().then((e) => {
      const el = $('#info-simpan');
      if (el && e?.usage != null) el.textContent = `${(e.usage / 1048576).toFixed(1).replace('.', ',')} MB di perangkat ini`;
    });
  }
}

function pasangInputLayar() {
  $('#cari-arsip')?.addEventListener('input', (e) => { S.cariArsip = e.target.value; render({ fokus: 'cari-arsip' }); });
  $('#mood-arsip')?.addEventListener('change', (e) => { S.moodArsip = e.target.value; render(); });
  const inline = $('#inline');
  inline?.addEventListener('input', () => {
    S.drafInline = inline.value;
    jadwalSimpanDrafInline();
    $('#tombol-inline').disabled = !inline.value.trim();
    inline.style.height = 'auto';
    inline.style.height = Math.min(inline.scrollHeight, 220) + 'px';
  });
  $('#file-impor')?.addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (f) await imporVault(f);
    e.target.value = '';
  });
}

let avatarOnboarding = null;
function onboardingHtml() {
  return `<main class="onboarding">
    <div class="tanda">${IKON.jejak}</div>
    <h1>Jurnalmu,<br>tanpa penonton.</h1>
    <p class="pengantar">Jejak adalah timeline pribadi untuk catatan harian dan cerita berseri. Tanpa akun, tanpa pengikut, tanpa server. Semuanya tinggal di perangkat ini.</p>
    <div class="pilih-avatar">
      <div id="pratinjau-avatar"><div class="avatar besar" aria-hidden="true">J</div></div>
      <button class="btn sekunder" id="tombol-avatar" type="button">Pilih foto</button>
      <input type="file" id="file-avatar" accept="image/*" class="sembunyi" aria-label="Pilih foto profil">
    </div>
    <label class="lapangan"><span class="nama">Nama</span>
      <input class="isian" id="ob-nama" autocomplete="name" placeholder="Nama yang tampil di tulisanmu"></label>
    <label class="lapangan"><span class="nama">Username</span>
      <input class="isian" id="ob-username" autocomplete="username" autocapitalize="none" placeholder="mis. mario"></label>
    <p class="ringkas" id="ob-galat" role="alert"></p>
    <button class="btn penuh" id="ob-mulai" type="button">Mulai menulis</button>
    <button class="btn penuh sekunder" data-aksi="nav" data-id="sinkronisasi" style="margin-top:10px">Sudah punya vault? Hubungkan GitHub</button>
    <p class="ringkas" style="margin-top:18px;line-height:1.52">Nama dan foto ini hanya label di perangkatmu sendiri, bukan akun. Bisa diubah kapan pun di Profil.</p>
  </main>`;
}

function pasangOnboarding() {
  $('#tombol-avatar').addEventListener('click', () => $('#file-avatar').click());
  $('#file-avatar').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    avatarOnboarding = await prosesFoto(f);
    $('#pratinjau-avatar').innerHTML = `<img class="avatar besar" src="${URL.createObjectURL(avatarOnboarding)}" alt="">`;
  });
  $('#ob-mulai').addEventListener('click', async () => {
    const nama = $('#ob-nama').value.trim();
    const username = $('#ob-username').value.trim().replace(/^@/, '').toLowerCase();
    const galat = $('#ob-galat');
    if (!nama) { galat.textContent = 'Isi nama dulu, ya.'; return; }
    if (!/^[a-z0-9._-]{2,30}$/.test(username)) { galat.textContent = 'Username 2–30 karakter: huruf kecil, angka, titik, garis bawah, atau strip.'; return; }
    const avatarId = avatarOnboarding ? await simpanMediaBaru(avatarOnboarding, 'avatar') : null;
    S.profil = { nama, username, avatarId, dibuatPada: new Date().toISOString(), updatedAt: new Date().toISOString() };
    await DB.simpanKv('profil', S.profil);
    await DB.mintaPenyimpananPersisten();
    render();
    toast('Selamat datang di Jejak');
  });
}

// ---------- Lembar ----------

function bukaLembar(html) {
  $('#lapisan').innerHTML = `<div class="tirai" data-aksi="tutup-lembar-luar">
    <div class="lembar" role="dialog" aria-modal="true"><div class="pegangan"></div>${html}</div></div>`;
  document.body.style.overflow = 'hidden';
}
function tutupLembar() {
  $('#lapisan').innerHTML = '';
  document.body.style.overflow = '';
  S.komposer = null;
}

// Menutup komposer bukan membuang tulisan: drafnya ditulis dulu, lalu
// dikatakan terus terang di mana ia menunggu.
async function tutupLembarAman() {
  const k = S.komposer;
  if (!k) { tutupLembar(); return; }
  const ada = drafBerisi(k) && !(k.postId && !drafEditBerbeda(k));
  await simpanDrafKomposerSekarang().catch(() => {});
  const y = window.scrollY;
  tutupLembar();
  render(); window.scrollTo(0, y);
  if (ada) toast('Draf tersimpan di perangkat ini');
}

function mediaKomposerDariDraf(d) {
  return (d.media || []).flatMap((m) => {
    if (m.id) return S.media.has(m.id) ? [{ id: m.id, url: urlUntuk(m.id) }] : [];
    return m.blob ? [{ id: null, blob: m.blob, namaAsli: m.namaAsli || '', url: URL.createObjectURL(m.blob) }] : [];
  });
}

function bukaKomposer(pilihan = {}) {
  // Draf yang sudah ada untuk konteks ini dilanjutkan, bukan ditimpa kosong:
  // draf tertentu dari daftar, edit tulisan itu, bab cerita itu, utas itu.
  let d = pilihan.drafId ? drafById(pilihan.drafId) : null;
  if (!d && pilihan.postId) d = S.drafts.find((x) => x.postId === pilihan.postId);
  if (!d && pilihan.storyId) d = S.drafts.find((x) => !x.postId && x.storyId === pilihan.storyId);
  if (!d && pilihan.parentId) d = S.drafts.find((x) => !x.postId && x.parentId === pilihan.parentId);
  if (d) {
    const catatan = siapkanDraf(d);
    S.komposer = {
      drafId: d.id, konteks: d.konteks, postId: d.postId, threadId: d.threadId,
      parentId: d.parentId, storyId: d.storyId, type: d.type, body: d.body || '',
      mood: d.mood || '', tagsText: d.tagsText || '', chapterTitle: d.chapterTitle || '',
      media: mediaKomposerDariDraf(d),
      catatanDraf: catatan || (d.postId
        ? 'Draf edit dipulihkan. Tulisan aslinya belum berubah sampai kamu menekan Simpan.'
        : ''),
      drafEdit: !!d.postId && !catatan,
    };
    if (catatan) simpanDrafKomposerSekarang().catch(() => {});
    gambarKomposer();
    setTimeout(() => $('#k-body')?.focus(), 60);
    return;
  }
  const p = pilihan.postId ? postById(pilihan.postId) : null;
  S.komposer = {
    drafId: M.uid(),
    konteks: p ? 'edit' : pilihan.storyId ? 'cerita' : pilihan.parentId ? 'utas' : 'baru',
    catatanDraf: '', drafEdit: false,
    postId: p?.id || null,
    threadId: pilihan.threadId ?? p?.threadId ?? null,
    parentId: pilihan.parentId ?? p?.parentId ?? null,
    storyId: pilihan.storyId ?? p?.storyId ?? null,
    type: p?.type ?? pilihan.type ?? 'catatan',
    body: p?.body ?? pilihan.body ?? '',
    mood: p?.mood || '',
    tagsText: (p?.tags || []).map((t) => '#' + t).join(' '),
    chapterTitle: p?.chapterTitle || '',
    media: (p?.media || []).filter((id) => S.media.has(id)).map((id) => ({ id, url: urlUntuk(id) })),
  };
  gambarKomposer();
  setTimeout(() => $('#k-body')?.focus(), 60);
}

function judulKomposer() {
  const k = S.komposer;
  if (k.postId) return 'Edit tulisan';
  if (k.storyId) return ceritaById(k.storyId)?.title || 'Cerita';
  if (k.parentId) return 'Lanjutkan utas';
  return 'Tulisan baru';
}

function gambarKomposer() {
  const k = S.komposer;
  const babBerikut = k.storyId && !k.postId ? babCerita(k.storyId).length + 1 : null;
  bukaLembar(`
    <div class="lembar-kepala">
      <button class="batal" data-aksi="tutup-lembar">Batal</button>
      <span class="judul">${esc(judulKomposer())}</span>
      <button class="btn" data-aksi="simpan-komposer" id="k-simpan" ${k.body.trim() || k.media.length ? '' : 'disabled'}>Simpan</button>
    </div>
    ${k.catatanDraf ? `<div class="catatan-draf" role="note"><span>${esc(k.catatanDraf)}</span>${k.drafEdit ? '<button type="button" class="tautan" data-aksi="buang-draf-edit">Buang draf edit</button>' : ''}</div>` : ''}
    ${!k.storyId && !k.parentId ? `<div class="lapangan" style="margin-top:4px"><span class="nama">Jenis tulisan</span>
      <span class="chip-baris">${[['catatan', 'Catatan'], ['jurnal', 'Jurnal']].map(([id, nama]) => `<button type="button" class="chip" data-aksi="pilih-jenis" data-id="${id}" aria-pressed="${k.type === id}">${nama}</button>`).join('')}</span>
    </div>` : ''}
    ${k.storyId ? `<label class="lapangan" style="margin-top:4px"><span class="nama">${babBerikut ? `Judul bab ${babBerikut} (boleh kosong)` : 'Judul bab'}</span>
      <input class="isian" id="k-bab" value="${esc(k.chapterTitle)}" placeholder="Judul bab"></label>` : ''}
    <div style="display:flex;gap:12px">${avatarHtml()}
      <div style="flex:1;min-width:0">
        <div style="font-weight:700;font-size:15px">${esc(S.profil.nama)}</div>
        <textarea class="isian-besar" id="k-body" placeholder="${k.storyId ? 'Tulis bab ini…' : 'Apa yang terjadi?'}" aria-label="Isi tulisan">${esc(k.body)}</textarea>
      </div>
    </div>
    <div id="k-pratinjau">${pratinjauHtml()}</div>
    <div style="margin:16px 0 4px">
      <button class="btn sekunder" data-aksi="tambah-foto" ${k.media.length >= 10 ? 'disabled' : ''}>${IKON.foto} Tambah foto</button>
      <span class="keterangan" style="color:var(--muted);font-size:13px;margin-left:10px">${k.media.length}/10</span>
      <input type="file" id="k-file" accept="image/*" multiple class="sembunyi" aria-label="Tambah foto">
    </div>
    <label class="lapangan"><span class="nama">Mood</span>
      <span class="chip-baris" id="k-mood">${M.MOODS.map((x) => `<button type="button" class="chip" data-aksi="pilih-mood" data-id="${x}" aria-pressed="${k.mood === x}">${x}</button>`).join('')}</span>
    </label>
    <label class="lapangan"><span class="nama">Tag</span>
      <input class="isian" id="k-tag" value="${esc(k.tagsText)}" placeholder="#kerja #keluarga" autocapitalize="none"></label>`);
  $('#k-body').addEventListener('input', (e) => {
    k.body = e.target.value;
    $('#k-simpan').disabled = !(k.body.trim() || k.media.length);
    jadwalSimpanDraf();
  });
  $('#k-tag').addEventListener('input', (e) => { k.tagsText = e.target.value; jadwalSimpanDraf(); });
  $('#k-bab')?.addEventListener('input', (e) => { k.chapterTitle = e.target.value; jadwalSimpanDraf(); });
  $('#k-file').addEventListener('change', async (e) => {
    const files = [...e.target.files].slice(0, 10 - k.media.length);
    for (const f of files) {
      try {
        const blob = await prosesFoto(f);
        k.media.push({ id: null, blob, namaAsli: f.name, url: URL.createObjectURL(blob) });
      } catch (err) { toast(err.message); }
    }
    gambarKomposer();
    simpanDrafKomposerSekarang().catch(() => {});
  });
}

function pratinjauHtml() {
  const k = S.komposer;
  if (!k.media.length) return '';
  return `<div class="pratinjau">${k.media.map((m, i) => `<figure>
    <button type="button" class="foto-tombol" data-aksi="buka-foto-komposer" data-id="${i}" aria-label="Lihat foto ${i + 1} dari ${k.media.length} layar penuh"><img src="${m.url}" alt="Pratinjau foto ${i + 1}"></button>
    <button class="buang" data-aksi="buang-foto" data-id="${i}" aria-label="Hapus foto ${i + 1}">×</button>
  </figure>`).join('')}</div>`;
}

async function simpanKomposer() {
  const k = S.komposer;
  const body = k.body.trim();
  if (!body && !k.media.length) return;
  k.selesai = true; clearTimeout(timerDraf);
  const mediaIds = [];
  for (const m of k.media) mediaIds.push(m.id || await simpanMediaBaru(m.blob, m.namaAsli));
  const tags = M.kumpulkanTag(k.tagsText, body);

  if (k.postId) {
    const p = postById(k.postId);
    const berubah = p.body !== body || (!p.storyId && p.type !== k.type) || p.mood !== k.mood || p.chapterTitle !== k.chapterTitle.trim()
      || JSON.stringify(p.tags) !== JSON.stringify(tags) || JSON.stringify(p.media) !== JSON.stringify(mediaIds);
    tutupLembar();
    if (!berubah) { await hapusDrafId(k.drafId); render(); toast('Tidak ada perubahan'); return; }
    Object.assign(p, { body, mood: k.mood, tags, media: mediaIds, chapterTitle: k.chapterTitle.trim() });
    if (!p.storyId) p.type = k.type;
    p.editedAt = new Date().toISOString();
    p.version += 1;
    await simpanPost(p);
    await hapusDrafId(k.drafId);
    S.sorotId = p.id;
    render();
    toast('Perubahan disimpan');
    return;
  }

  const post = M.newPost({
    body, mood: k.mood, tags, media: mediaIds, type: k.type,
    threadId: k.storyId ? null : (k.threadId || undefined),
    parentId: k.parentId, storyId: k.storyId,
    chapter: k.storyId ? babCerita(k.storyId).length + 1 : null,
    chapterTitle: k.chapterTitle.trim(),
  });
  if (!k.storyId && !k.threadId) post.threadId = post.id;
  await simpanPost(post, 'buat');
  await hapusDrafId(k.drafId);
  tutupLembar();
  S.sorotId = post.id;
  if (post.storyId) { S.layar = 'detail-cerita'; S.ceritaId = post.storyId; }
  else if (post.parentId) { S.layar = 'utas'; S.utasId = post.threadId; }
  else { S.layar = 'beranda'; S.tab = 'hari-ini'; }
  render();
  toast('Tersimpan di perangkat ini');
}

// ---------- Ekspor & impor ----------

function unduh(nama, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nama;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
const teksBlob = (t) => new Blob([t], { type: 'text/markdown;charset=utf-8' });
const namaMedia = (id) => S.media.get(id)?.name || `${id}.jpg`;

async function fileVault(posts, { profil = false } = {}) {
  const enc = new TextEncoder();
  const files = [];
  const mediaIds = new Set(posts.flatMap((p) => p.media));
  if (profil && S.profil.avatarId) mediaIds.add(S.profil.avatarId);
  files.push({ name: 'vault.json', data: enc.encode(JSON.stringify({ app: 'jejak', version: M.VAULT_VERSION, dieksporPada: new Date().toISOString() }, null, 2)) });
  const storyIds = new Set(posts.map((p) => p.storyId).filter(Boolean));
  files.push({ name: 'stories.json', data: enc.encode(JSON.stringify(S.stories.filter((s) => storyIds.has(s.id) || profil), null, 2)) });
  if (profil) files.push({ name: 'profile.json', data: enc.encode(JSON.stringify(S.profil, null, 2)) });
  for (const p of posts) files.push({ name: M.namaFilePost(p), data: enc.encode(M.postKeMarkdown(p)) });
  for (const id of mediaIds) {
    const m = S.media.get(id);
    if (m) files.push({ name: `media/${m.name}`, data: new Uint8Array(await m.blob.arrayBuffer()) });
  }
  return files;
}

async function eksporZip(nama, posts, pilihan) {
  const zip = buatZip(await fileVault(posts, pilihan));
  unduh(nama, new Blob([zip], { type: 'application/zip' }));
}

function lembarEksporPeriode() {
  const key = S.hariDipilih;
  const opsi = [
    ['hari', 'Hari ini saja', M.tanggalPanjang(M.parseDayKey(key))],
    ['minggu', 'Minggu ini', ''],
    ['bulan', 'Bulan ini', ''],
  ].map(([jenis, nama, ket]) => {
    const r = M.rentangPeriode(jenis, key);
    const posts = aktif().filter((p) => M.dalamRentang(p, r));
    const foto = posts.reduce((n, p) => n + p.media.length, 0);
    const label = ket || `${M.tanggalSedang(M.parseDayKey(r.mulai))} – ${M.tanggalSedang(M.parseDayKey(r.selesai))}`;
    return `<button data-aksi="ekspor-jenis" data-id="${jenis}" ${posts.length ? '' : 'disabled style="opacity:.4"'}>
      <span>${nama}<br><span class="keterangan">${esc(label)}</span></span>
      <span class="keterangan">${posts.length ? `${posts.length} tulisan · ${foto} foto` : 'Kosong'}</span></button>`;
  }).join('');
  bukaLembar(`
    <div class="lembar-kepala"><button class="batal" data-aksi="tutup-lembar">Batal</button>
      <span class="judul">Ekspor periode</span><span style="width:56px"></span></div>
    <div class="menu-aksi">${opsi}</div>
    <h2 class="bagian">Rentang pilihan</h2>
    <label class="lapangan"><span class="nama">Mulai</span><input type="date" class="isian" id="x-mulai" value="${key}"></label>
    <label class="lapangan"><span class="nama">Selesai</span><input type="date" class="isian" id="x-selesai" value="${key}"></label>
    <p class="ringkas" id="x-galat" role="alert"></p>
    <button class="btn penuh" data-aksi="ekspor-rentang">Ekspor rentang ini</button>
    <p class="ringkas" style="margin-top:16px;line-height:1.52">Seluruh vault ada di Profil. Ekspor di sini hanya periode yang kamu pilih.</p>`);
}

async function imporVault(file) {
  let entries;
  try { entries = await bacaZip(await file.arrayBuffer()); }
  catch (e) { toast(`Impor gagal: ${e.message}`); return; }
  const dec = new TextDecoder();
  const cari = (nama) => entries.find((e) => e.name === nama || e.name.endsWith('/' + nama));
  const meta = cari('vault.json');
  if (meta) {
    try {
      const v = JSON.parse(dec.decode(meta.data));
      if (v.app !== 'jejak') { toast('ZIP ini bukan vault Jejak'); return; }
    } catch { toast('vault.json rusak'); return; }
  }
  const berkasPost = entries.filter((e) => /(^|\/)entries\/.+\.md$/.test(e.name));
  if (!berkasPost.length) { toast('Tidak ada tulisan di ZIP ini'); return; }

  let ceritaBaru = 0, postBaru = 0, dilewati = 0, mediaBaru = 0, rusak = 0;
  const storiesFile = cari('stories.json');
  if (storiesFile) {
    try {
      for (const s of JSON.parse(dec.decode(storiesFile.data))) {
        if (s.id && !ceritaById(s.id)) { await simpanCerita(s); ceritaBaru++; }
      }
    } catch { rusak++; }
  }
  for (const e of entries.filter((x) => /(^|\/)media\/[^/]+$/.test(x.name))) {
    const nama = e.name.split('/').pop();
    const id = nama.replace(/\.[^.]+$/, '');
    if (!S.media.has(id)) {
      const ext = nama.split('.').pop().toLowerCase();
      const type = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic' }[ext] || 'application/octet-stream';
      const rekaman = { id, blob: new Blob([e.data], { type }), name: nama, type, createdAt: new Date().toISOString() };
      await DB.simpan('media', rekaman);
      await DB.catatPerubahan('impor', 'media', id);
      S.media.set(id, rekaman);
      mediaBaru++;
    }
  }
  for (const e of berkasPost) {
    try {
      const post = M.markdownKePost(dec.decode(e.data));
      if (postById(post.id)) { dilewati++; continue; } // tidak pernah menimpa diam-diam
      await DB.simpan('posts', post);
      await DB.catatPerubahan('impor', 'post', post.id);
      S.posts.push(post);
      postBaru++;
    } catch { rusak++; }
  }
  for (const p of S.posts) await hidupkanCerita(p);
  tandaiBerubah();
  render();
  bukaLembar(`
    <div class="lembar-kepala"><span style="width:56px"></span><span class="judul">Impor selesai</span><span style="width:56px"></span></div>
    <div class="daftar">
      <div class="baris"><span>Tulisan baru</span><span class="keterangan">${postBaru}</span></div>
      <div class="baris"><span>Cerita baru</span><span class="keterangan">${ceritaBaru}</span></div>
      <div class="baris"><span>Foto baru</span><span class="keterangan">${mediaBaru}</span></div>
      <div class="baris"><span>Sudah ada, dilewati</span><span class="keterangan">${dilewati}</span></div>
      ${rusak ? `<div class="baris"><span>Tidak bisa dibaca</span><span class="keterangan">${rusak}</span></div>` : ''}
    </div>
    <p class="ringkas" style="line-height:1.52">Tulisan yang id-nya sudah ada tidak ditimpa. Profilmu yang sekarang juga tidak diubah.</p>
    <button class="btn penuh" data-aksi="tutup-lembar">Selesai</button>`);
}

// ---------- Menu & lembar lain ----------

// Bab aktif tidak pernah yatim: cerita yang ditandai terhapus (cangkangnya
// sengaja tidak dimusnahkan) hidup kembali begitu satu babnya dipulihkan
// atau diimpor dalam keadaan aktif.
async function hidupkanCerita(post) {
  if (!post?.storyId || post.deletedAt) return false;
  const s = ceritaById(post.storyId);
  if (!s?.deletedAt) return false;
  s.deletedAt = null; s.version = (s.version || 1) + 1;
  await simpanCerita(s);
  return true;
}

function menuCerita(id) {
  const s = ceritaById(id);
  if (!s) return;
  bukaLembar(`
    <div class="lembar-kepala"><button class="batal" data-aksi="tutup-lembar">Batal</button>
      <span class="judul">Cerita</span><span style="width:56px"></span></div>
    <div class="menu-aksi">
      ${babCerita(id).length ? `<button data-aksi="ekspor-cerita" data-id="${id}">Ekspor cerita <span class="keterangan">Markdown</span></button>` : ''}
      <button class="bahaya" data-aksi="hapus-cerita" data-id="${id}">Hapus cerita</button>
    </div>`);
}

function menuPost(id) {
  const p = postById(id);
  if (!p) return;
  bukaLembar(`
    <div class="lembar-kepala"><button class="batal" data-aksi="tutup-lembar">Batal</button>
      <span class="judul">Tulisan</span><span style="width:56px"></span></div>
    <div class="menu-aksi">
      <button data-aksi="edit-post" data-id="${id}">Edit tulisan</button>
      <button data-aksi="penting-menu" data-id="${id}">${p.important ? 'Lepas tanda penting' : 'Tandai penting'}</button>
      <button data-aksi="ekspor-post" data-id="${id}">Ekspor tulisan <span class="keterangan">Markdown</span></button>
      ${p.storyId
        ? `<button data-aksi="ekspor-cerita" data-id="${p.storyId}">Ekspor cerita <span class="keterangan">Markdown</span></button>`
        : `<button data-aksi="ekspor-utas" data-id="${p.threadId}">Ekspor utas <span class="keterangan">Markdown</span></button>`}
      <button class="bahaya" data-aksi="hapus-post" data-id="${id}">Pindahkan ke tong sampah</button>
    </div>`);
}

function lembarCeritaBaru() {
  bukaLembar(`
    <div class="lembar-kepala"><button class="batal" data-aksi="tutup-lembar">Batal</button>
      <span class="judul">Cerita baru</span><span style="width:56px"></span></div>
    <label class="lapangan"><span class="nama">Judul</span>
      <input class="isian" id="c-judul" placeholder="Judul ceritamu"></label>
    <label class="lapangan"><span class="nama">Tentang cerita ini (boleh kosong)</span>
      <textarea class="isian" id="c-deskripsi" rows="3" placeholder="Satu-dua kalimat pengantar"></textarea></label>
    <p class="ringkas" id="c-galat" role="alert"></p>
    <button class="btn penuh" data-aksi="buat-cerita">Buat dan tulis bab pertama</button>`);
  setTimeout(() => $('#c-judul')?.focus(), 60);
}

let avatarUbah = null;
function lembarIdentitas() {
  avatarUbah = null;
  bukaLembar(`
    <div class="lembar-kepala"><button class="batal" data-aksi="tutup-lembar">Batal</button>
      <span class="judul">Identitas</span><span style="width:56px"></span></div>
    <div class="pilih-avatar">
      <div id="pratinjau-avatar">${avatarHtml(true)}</div>
      <button class="btn sekunder" id="tombol-avatar" type="button">Ganti foto</button>
      <input type="file" id="file-avatar" accept="image/*" class="sembunyi" aria-label="Ganti foto profil">
    </div>
    <label class="lapangan"><span class="nama">Nama</span><input class="isian" id="i-nama" value="${esc(S.profil.nama)}"></label>
    <label class="lapangan"><span class="nama">Username</span><input class="isian" id="i-username" value="${esc(S.profil.username)}" autocapitalize="none"></label>
    <p class="ringkas" id="i-galat" role="alert"></p>
    <button class="btn penuh" data-aksi="simpan-identitas">Simpan</button>`);
  $('#tombol-avatar').addEventListener('click', () => $('#file-avatar').click());
  $('#file-avatar').addEventListener('change', async (e) => {
    if (!e.target.files[0]) return;
    avatarUbah = await prosesFoto(e.target.files[0]);
    $('#pratinjau-avatar').innerHTML = `<img class="avatar besar" src="${URL.createObjectURL(avatarUbah)}" alt="">`;
  });
}

function konfirmasi(judul, teks, label, aksi, id) {
  bukaLembar(`
    <div class="lembar-kepala"><span style="width:56px"></span><span class="judul">${esc(judul)}</span><span style="width:56px"></span></div>
    <p style="line-height:1.52;color:var(--muted)">${esc(teks)}</p>
    <button class="btn penuh" data-aksi="${aksi}" data-id="${id}" style="background:var(--danger);color:#fff;margin-top:14px">${esc(label)}</button>
    <button class="btn penuh sekunder" data-aksi="tutup-lembar" style="margin-top:10px">Batal</button>`);
}

// ---------- Aksi ----------

async function tangani(aksi, id, el) {
  switch (aksi) {
    case 'nav': S.layar = id; S.sorotId = null; render(); window.scrollTo(0, 0); break;
    case 'tab': S.tab = id; render(); window.scrollTo(0, 0); break;
    case 'bersihkan-cari':
      S.cariArsip = '';
      render({ fokus: id }); break;
    case 'tulis-baru': case 'komposer-penuh': {
      // Teks inline pindah jadi draf komposer penuh, bukan diduplikasi.
      const body = S.drafInline;
      if (body.trim()) { clearTimeout(timerDrafInline); S.drafInline = ''; await hapusDrafId('inline'); }
      bukaKomposer({ body, type: aksi === 'komposer-penuh' ? 'jurnal' : 'catatan' });
      if (body.trim()) await simpanDrafKomposerSekarang();
      break;
    }
    case 'buka-draf':
      S.kembaliDraf = ['beranda', 'profil'].includes(S.layar) ? S.layar : 'beranda';
      S.layar = 'draf'; render(); window.scrollTo(0, 0); break;
    case 'lanjut-draf':
      if (id === 'inline') { S.layar = 'beranda'; S.tab = 'hari-ini'; render({ fokus: 'inline' }); window.scrollTo(0, 0); }
      else if (drafById(id)) bukaKomposer({ drafId: id });
      break;
    case 'hapus-draf': {
      const d = drafById(id);
      if (d) konfirmasi('Hapus draf?', `Draf ${labelDraf(d).toLowerCase()} ini akan hilang dari perangkat ini dan tidak bisa dipulihkan. Tulisan yang sudah tersimpan tidak terpengaruh.`, 'Hapus draf', 'hapus-draf-ya', id);
      break;
    }
    case 'hapus-draf-ya':
      if (id === 'inline') S.drafInline = '';
      await hapusDrafId(id);
      tutupLembar(); render(); toast('Draf dihapus');
      break;
    case 'buang-draf-edit': {
      const k = S.komposer;
      if (k?.postId) { await hapusDrafId(k.drafId); bukaKomposer({ postId: k.postId }); }
      break;
    }
    case 'simpan-inline': {
      const body = S.drafInline.trim();
      if (!body) break;
      const post = M.newPost({ body, type: 'jurnal', tags: M.kumpulkanTag('', body) });
      clearTimeout(timerDrafInline);
      await simpanPost(post, 'buat');
      await hapusDrafId('inline');
      S.drafInline = ''; S.sorotId = post.id; S.tab = 'hari-ini';
      render(); toast('Tersimpan di perangkat ini');
      break;
    }
    case 'tutup-lembar': await tutupLembarAman(); break;
    case 'tutup-lembar-luar': if (el.classList.contains('tirai')) await tutupLembarAman(); break;
    case 'simpan-komposer': await simpanKomposer(); break;
    case 'tambah-foto': $('#k-file')?.click(); break;
    case 'buang-foto': S.komposer.media.splice(Number(id), 1); gambarKomposer(); jadwalSimpanDraf(); break;
    case 'buka-foto': {
      const p = postById(id);
      if (p) bukaLightbox(p.media.filter((mid) => S.media.has(mid)).map(urlUntuk), Number(el.dataset.indeks) || 0, el);
      break;
    }
    case 'buka-foto-komposer':
      if (S.komposer) bukaLightbox(S.komposer.media.map((m) => m.url), Number(id) || 0, el);
      break;
    case 'pilih-jenis':
      S.komposer.type = id;
      gambarKomposer(); jadwalSimpanDraf(); break;
    case 'pilih-mood':
      S.komposer.mood = S.komposer.mood === id ? '' : id;
      gambarKomposer(); jadwalSimpanDraf(); break;
    case 'buka-teks': case 'tutup-teks': {
      const y = window.scrollY;
      if (aksi === 'buka-teks') S.teksTerbuka.add(id); else S.teksTerbuka.delete(id);
      render(); window.scrollTo(0, y); break;
    }
    case 'menu-post': menuPost(id); break;
    case 'edit-post': bukaKomposer({ postId: id }); break;
    case 'penting': case 'penting-menu': {
      const p = postById(id);
      p.important = !p.important; p.version += 1;
      await simpanPost(p);
      if (aksi === 'penting-menu') tutupLembar();
      render(); break;
    }
    case 'hapus-post': {
      const p = postById(id);
      p.deletedAt = new Date().toISOString(); p.version += 1;
      await simpanPost(p, 'hapus');
      tutupLembar(); render(); toast('Dipindahkan ke tong sampah');
      break;
    }
    case 'pulihkan': {
      const p = postById(id);
      p.deletedAt = null; p.version += 1;
      await simpanPost(p);
      const hidup = await hidupkanCerita(p);
      render(); toast(hidup ? 'Bab dan ceritanya dipulihkan' : 'Tulisan dipulihkan');
      break;
    }
    case 'menu-cerita': menuCerita(id); break;
    case 'hapus-cerita': {
      const s = ceritaById(id);
      if (!s || s.deletedAt) break;
      const n = babCerita(id).length;
      konfirmasi('Hapus cerita?', n
        ? `\u201c${s.title}\u201d (${n} bab) akan hilang dari daftar Cerita. Bab-babnya masuk tong sampah dan masih bisa dipulihkan; memulihkan satu bab akan menghidupkan kembali ceritanya.`
        : `\u201c${s.title}\u201d belum punya bab, jadi tidak ada yang masuk tong sampah. Cerita ini akan hilang dari daftar Cerita.`,
        'Hapus cerita', 'hapus-cerita-ya', id);
      break;
    }
    case 'hapus-cerita-ya': {
      const s = ceritaById(id);
      if (!s || s.deletedAt) { tutupLembar(); break; }
      const sekarang = new Date().toISOString();
      const bab = babCerita(id);
      // Bab dulu ke tong sampah, baru cangkangnya ditandai terhapus.
      // Cangkang tidak dimusnahkan supaya pemulihan dan sinkronisasi
      // selalu punya cerita untuk dihidupkan kembali.
      for (const p of bab) { p.deletedAt = sekarang; p.version += 1; await simpanPost(p, 'hapus'); }
      s.deletedAt = sekarang; s.version = (s.version || 1) + 1;
      await simpanCerita(s);
      tutupLembar(); S.layar = 'cerita'; S.ceritaId = null; render(); window.scrollTo(0, 0);
      toast(bab.length ? 'Cerita dihapus · babnya di tong sampah' : 'Cerita dihapus');
      break;
    }
    case 'hapus-permanen':
      konfirmasi('Hapus permanen?', 'Tulisan ini akan hilang dari perangkat ini dan tidak bisa dipulihkan, kecuali kamu punya ekspor vault.', 'Hapus permanen', 'hapus-permanen-ya', id);
      break;
    case 'hapus-permanen-ya': {
      const p = postById(id);
      await DB.hapus('posts', id);
      await DB.catatPerubahan('hapus-permanen', 'post', id);
      S.tombstones.posts[id] = new Date().toISOString();
      S.posts = S.posts.filter((x) => x.id !== id);
      for (const mid of p?.media || []) {
        if (!S.posts.some((x) => x.media.includes(mid)) && S.profil.avatarId !== mid) {
          await DB.hapus('media', mid); S.media.delete(mid); S.urlMedia.delete(mid);
          S.tombstones.media[mid] = new Date().toISOString();
        }
      }
      await DB.simpanKv('tombstones', S.tombstones);
      tandaiBerubah();
      tutupLembar(); render(); toast('Dihapus permanen');
      break;
    }
    case 'lanjut-utas': {
      const p = postById(id);
      bukaKomposer({ threadId: p.threadId, parentId: p.id, type: p.type });
      break;
    }
    case 'buka-utas': S.layar = 'utas'; S.utasId = id; render(); window.scrollTo(0, 0); break;
    case 'buka-cerita': S.layar = 'detail-cerita'; S.ceritaId = id; render(); window.scrollTo(0, 0); break;
    case 'lanjut-cerita': bukaKomposer({ storyId: id }); break;
    case 'cerita-baru': lembarCeritaBaru(); break;
    case 'buat-cerita': {
      const title = $('#c-judul').value.trim();
      if (!title) { $('#c-galat').textContent = 'Beri judul dulu, walau sementara.'; break; }
      const s = { id: M.uid(), title, description: $('#c-deskripsi').value.trim(),
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), version: 1, deletedAt: null };
      await simpanCerita(s);
      bukaKomposer({ storyId: s.id });
      break;
    }
    case 'kal-geser': {
      const d = new Date(S.bulanArsip.y, S.bulanArsip.m + Number(id), 1);
      S.bulanArsip = { y: d.getFullYear(), m: d.getMonth() };
      render(); break;
    }
    case 'kal-hari': {
      S.hariDipilih = id;
      const d = M.parseDayKey(id);
      S.bulanArsip = { y: d.getFullYear(), m: d.getMonth() };
      render(); break;
    }
    case 'ekspor-periode': lembarEksporPeriode(); break;
    case 'ekspor-jenis': {
      const r = M.rentangPeriode(id, S.hariDipilih);
      const posts = aktif().filter((p) => M.dalamRentang(p, r)).sort(M.urutLama);
      await eksporZip(`jejak-${id}-${r.mulai}${r.mulai === r.selesai ? '' : `-sd-${r.selesai}`}.zip`, posts);
      tutupLembar(); toast(`${posts.length} tulisan diekspor`);
      break;
    }
    case 'ekspor-rentang': {
      const r = M.rentangPeriode('rentang', null, { mulai: $('#x-mulai').value, selesai: $('#x-selesai').value });
      if (!r) { $('#x-galat').textContent = 'Tanggal selesai harus sama atau setelah tanggal mulai.'; break; }
      const posts = aktif().filter((p) => M.dalamRentang(p, r)).sort(M.urutLama);
      if (!posts.length) { $('#x-galat').textContent = 'Tidak ada tulisan pada rentang itu.'; break; }
      await eksporZip(`jejak-${r.mulai}-sd-${r.selesai}.zip`, posts);
      tutupLembar(); toast(`${posts.length} tulisan diekspor`);
      break;
    }
    case 'ekspor-post': {
      const p = postById(id);
      unduh(M.namaFilePost(p).split('/').pop(), teksBlob(M.postKeMarkdown(p)));
      tutupLembar(); break;
    }
    case 'ekspor-utas': {
      const posts = isiUtas(id);
      unduh(`utas-${M.dayKey(posts[0].createdAt)}.md`,
        teksBlob(M.markdownGabungan(`Utas ${M.tanggalPanjang(posts[0].createdAt)}`, posts, (x) => `media/${namaMedia(x)}`)));
      tutupLembar(); break;
    }
    case 'ekspor-cerita': {
      const s = ceritaById(id);
      unduh(`${s.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'cerita'}.md`,
        teksBlob(M.markdownGabungan(s.title, babCerita(id), (x) => `media/${namaMedia(x)}`)));
      tutupLembar(); break;
    }
    case 'ekspor-vault':
      await eksporZip(`jejak-vault-${M.dayKey(new Date())}.zip`, aktif().sort(M.urutLama), { profil: true });
      toast('Vault diekspor. Simpan ZIP-nya di tempat aman.');
      break;
    case 'impor-vault': $('#file-impor')?.click(); break;
    case 'ubah-identitas': lembarIdentitas(); break;
    case 'ke-onboarding': S.layar = 'beranda'; render(); break;
    case 'hubungkan-sync': {
      const owner = $('#s-owner').value.trim();
      const repo = $('#s-repo').value.trim();
      const token = $('#s-token').value.trim();
      // Ingat ketikannya untuk sesi ini: token yang ditolak tidak boleh
      // membuat pemilik/repo yang baru diketik ikut terhapus saat render.
      S.isianSync = { owner, repo };
      const galat = $('#s-galat');
      if (!owner || !repo || !token) { galat.textContent = 'Isi pemilik, nama repo, dan tokennya dulu.'; break; }
      $('#s-hubungkan').disabled = true;
      try {
        await SYNC.periksaRepo({ owner, repo, token, fetchFn: fetchSync });
      } catch (e) {
        S.galatSync = e.message;
        render();
        break;
      }
      S.sync = { owner, repo, token, lastSyncAt: null };
      S.galatSync = '';
      await DB.simpanKv('sync', S.sync);
      await jalankanSinkron({ manual: true });
      if (S.profil && S.layar === 'sinkronisasi') render();
      break;
    }
    case 'sinkron-sekarang': await jalankanSinkron({ manual: true }); break;
    case 'putuskan-sync':
      konfirmasi('Putuskan sinkronisasi?', 'Token dihapus dari perangkat ini. Jurnal di perangkat ini dan di repo privatmu tetap utuh; kamu bisa menghubungkan lagi kapan pun.', 'Putuskan dan hapus token', 'putuskan-sync-ya', '');
      break;
    case 'putuskan-sync-ya':
      clearTimeout(timerSync);
      S.sync = null; S.statusSync = 'lokal'; S.galatSync = '';
      await DB.simpanKv('sync', null);
      await DB.simpanKv('syncBase', null);
      tutupLembar(); render(); toast('Token dihapus dari perangkat ini');
      break;
    case 'simpan-identitas': {
      const nama = $('#i-nama').value.trim();
      const username = $('#i-username').value.trim().replace(/^@/, '').toLowerCase();
      if (!nama) { $('#i-galat').textContent = 'Nama tidak boleh kosong.'; break; }
      if (!/^[a-z0-9._-]{2,30}$/.test(username)) { $('#i-galat').textContent = 'Username 2–30 karakter: huruf kecil, angka, titik, garis bawah, atau strip.'; break; }
      if (avatarUbah) S.profil.avatarId = await simpanMediaBaru(avatarUbah, 'avatar');
      Object.assign(S.profil, { nama, username, updatedAt: new Date().toISOString() });
      await DB.simpanKv('profil', S.profil);
      await DB.catatPerubahan('ubah', 'profil', 'profil');
      tandaiBerubah();
      tutupLembar(); render(); toast('Identitas diperbarui');
      break;
    }
  }
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-aksi]');
  if (!el || el.disabled) return;
  if (el.dataset.aksi === 'tutup-lembar-luar' && e.target !== el) return;
  tangani(el.dataset.aksi, el.dataset.id, el).catch((err) => { console.error(err); toast(`Ada yang gagal: ${err.message}`); });
});
document.addEventListener('keydown', (e) => {
  if (lightbox) {
    if (e.key === 'Escape') tutupLightbox();
    else if (e.key === 'ArrowLeft') geserLightbox(-1);
    else if (e.key === 'ArrowRight') geserLightbox(1);
    return; // lembar di bawah pratinjau tidak ikut tertutup
  }
  if (e.key === 'Escape') tutupLembarAman();
});

if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
  // Versi baru yang utuh mengambil alih: muat ulang sekali supaya halaman ini
  // tidak terus menjalankan kode lama di atas cache baru. Draf sudah tersimpan
  // otomatis, jadi tulisan yang belum selesai tidak hilang.
  const sudahAdaPengendali = !!navigator.serviceWorker.controller;
  let memuatUlang = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (sudahAdaPengendali && !memuatUlang) { memuatUlang = true; location.reload(); }
  });
  navigator.serviceWorker.register('sw.js').catch(() => { /* aplikasi tetap jalan tanpa service worker */ });
}

// Kait kecil untuk pengujian otomatis; tidak mengirim apa pun ke mana pun.
window.__jejak = { S, M, DB, render, simpanPost, imporVault, fileVault, buatZip, bacaZip,
  jalankanSinkron, aturFetchSync: (f) => { fetchSync = f; } };

// iOS bisa membunuh PWA tanpa peringatan; draf ditulis begitu aplikasi
// disembunyikan, tidak menunggu debounce.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { simpanDrafKomposerSekarang().catch(() => {}); simpanDrafInlineSekarang().catch(() => {}); }
});
window.addEventListener('pagehide', () => { simpanDrafKomposerSekarang().catch(() => {}); simpanDrafInlineSekarang().catch(() => {}); });

window.addEventListener('online', () => jalankanSinkron());
window.addEventListener('offline', () => { if (S.sync && S.statusSync !== 'menyinkronkan') { S.statusSync = S.antrean ? 'menunggu' : S.statusSync; render(); } });

muat().then(() => { render(); jalankanSinkron(); }).catch((err) => {
  $('#app').innerHTML = `<main class="onboarding"><h1>Jejak tidak bisa dibuka</h1>
    <p class="pengantar">Penyimpanan di perangkat ini tidak bisa dibuka: ${esc(err.message)}</p>
    <p class="pengantar">Tulisan yang sudah tersinkron tetap aman di GitHub. Coba muat ulang halaman ini; bila Jejak juga terbuka di tab lain, tutup tab itu dulu. Jangan hapus ikon aplikasi atau data Safari — itu tidak diperlukan dan bisa membuang data lokal.</p></main>`;
});
