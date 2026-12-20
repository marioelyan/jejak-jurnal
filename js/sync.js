// Sinkronisasi GitHub Jejak — offline-first, satu commit rapi per sinkronisasi.
//
// Data lokal selalu menang lebih dulu: aplikasi menulis ke IndexedDB, baru
// modul ini menukar salinan dengan repo PRIVAT pilihan pengguna lewat
// Git Data API resmi GitHub. Token hanya dipakai sebagai header Authorization
// ke api.github.com; tidak pernah dicatat ke console, ekspor, atau repo.
//
// Bentuk vault di repo (file sungguhan, terbaca tanpa aplikasi):
//   entries/2026/12/2026-12-20-0845-<id>.md   satu Markdown per postingan
//   media/<id>.jpg                             foto biner asli
//   stories/<id>.json                          metadata cerita
//   profile.json, vault.json, tombstones.json
//   README.md                                  milik pengguna, tidak disentuh
//
// Tulisan di tong sampah tetap berupa Markdown (deletedAt terisi), jadi tong
// sampah ikut tersinkron. Hapus permanen menghapus Markdown-nya dan mencatat
// id-nya di tombstones.json supaya tidak hidup lagi dari perangkat lain.
// Konflik (tulisan sama diubah di dua perangkat) tidak pernah hilang:
// versi repo menjadi yang utama, versi perangkat ini disimpan sebagai
// tulisan baru bertanda #konflik di tempat yang sama.
import * as M from './model.js';

export const API_GITHUB = 'https://api.github.com';

// ---------- Utilitas byte & hash ----------

const enc = new TextEncoder();
const dec = new TextDecoder();

export function byteKeBase64(byte) {
  let s = '';
  for (let i = 0; i < byte.length; i += 0x8000) {
    s += String.fromCharCode(...byte.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function base64KeByte(b64) {
  const biner = atob(String(b64).replace(/\s+/g, ''));
  const byte = new Uint8Array(biner.length);
  for (let i = 0; i < biner.length; i++) byte[i] = biner.charCodeAt(i);
  return byte;
}

async function hashTeks(teks) {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(teks));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// JSON dengan kunci terurut, supaya hash tidak berubah hanya karena urutan kunci.
export function jsonStabil(nilai) {
  if (Array.isArray(nilai)) return '[' + nilai.map(jsonStabil).join(',') + ']';
  if (nilai && typeof nilai === 'object') {
    return '{' + Object.keys(nilai).sort()
      .filter((k) => nilai[k] !== undefined)
      .map((k) => JSON.stringify(k) + ':' + jsonStabil(nilai[k])).join(',') + '}';
  }
  return JSON.stringify(nilai ?? null);
}
const jsonCantik = (nilai) => JSON.stringify(JSON.parse(jsonStabil(nilai)), null, 2) + '\n';

async function bersama(daftar, batas, kerja) {
  const hasil = new Array(daftar.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(batas, daftar.length) }, async () => {
    while (i < daftar.length) { const j = i++; hasil[j] = await kerja(daftar[j], j); }
  }));
  return hasil;
}

// ---------- Klien API GitHub ----------

export class GalatSync extends Error {
  constructor(pesan, status = 0) { super(pesan); this.status = status; }
}

function pesanGalat(status, sisaKuota) {
  if (status === 401) return 'Token ditolak GitHub. Periksa tokennya, atau buat token baru bila sudah kedaluwarsa.';
  if (status === 403 && sisaKuota === '0') return 'Kuota API GitHub untuk jam ini habis. Tulisanmu aman di perangkat ini; coba lagi nanti.';
  if (status === 403) return 'GitHub menolak aksesnya. Pastikan token boleh membaca dan menulis Contents di repo vault ini.';
  if (status === 404) return 'Repo tidak ditemukan, atau token tidak punya akses ke repo itu. Periksa pemilik, nama repo, dan pilihan repo pada token.';
  if (status === 409 || status === 422) return 'Repo berubah saat sinkronisasi berjalan.';
  if (status === 429) return 'GitHub meminta kita pelan-pelan. Tulisanmu aman; coba lagi beberapa menit lagi.';
  if (status >= 500) return 'GitHub sedang bermasalah. Tulisanmu aman di perangkat ini; coba lagi nanti.';
  return `GitHub menjawab ${status}. Tulisanmu aman di perangkat ini.`;
}

export function buatKlien({ owner, repo, token, fetchFn = (...a) => fetch(...a), apiBase = API_GITHUB }) {
  const akar = `${apiBase}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  async function panggil(metode, jalur, isi) {
    let r;
    try {
      r = await fetchFn(akar + jalur, {
        method: metode,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(isi !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(isi !== undefined ? { body: JSON.stringify(isi) } : {}),
      });
    } catch {
      throw new GalatSync('Tidak bisa menghubungi GitHub. Periksa jaringan; tulisanmu aman di perangkat ini.');
    }
    if (!r.ok) throw new GalatSync(pesanGalat(r.status, r.headers?.get?.('x-ratelimit-remaining')), r.status);
    return r.status === 204 ? null : r.json();
  }
  return {
    repo: () => panggil('GET', ''),
    ref: (cabang) => panggil('GET', `/git/ref/heads/${encodeURI(cabang)}`),
    commit: (sha) => panggil('GET', `/git/commits/${sha}`),
    pohon: (sha) => panggil('GET', `/git/trees/${sha}?recursive=1`),
    blob: (sha) => panggil('GET', `/git/blobs/${sha}`),
    buatBlob: (byte) => panggil('POST', '/git/blobs', { content: byteKeBase64(byte), encoding: 'base64' }),
    buatPohon: (dasar, entri) => panggil('POST', '/git/trees', { base_tree: dasar, tree: entri }),
    buatCommit: (pesan, pohon, induk) => panggil('POST', '/git/commits', { message: pesan, tree: pohon, parents: [induk] }),
    geserRef: (cabang, sha) => panggil('PATCH', `/git/refs/heads/${encodeURI(cabang)}`, { sha, force: false }),
  };
}

// Repo wajib ada dan PRIVAT sebelum satu byte pun ditulis.
export async function periksaRepo(pilihan) {
  const klien = buatKlien(pilihan);
  const r = await klien.repo();
  if (!r.private) {
    throw new GalatSync('Repo itu publik, jadi Jejak menolak menyinkronkan jurnal ke sana. Buat repo privat khusus vault, lalu coba lagi.');
  }
  return { cabang: r.default_branch || 'main', namaLengkap: r.full_name || `${pilihan.owner}/${pilihan.repo}` };
}

// ---------- Penggabungan ----------

const TIPE_MEDIA = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif', avif: 'image/avif' };

function salinanKonflik(post, sekarang) {
  const id = M.uid();
  return {
    ...structuredClone(post),
    id,
    // Tetap di utas/cerita yang sama supaya terlihat berdampingan.
    threadId: post.storyId ? null : (post.threadId || post.id),
    tags: [...new Set([...(post.tags || []), 'konflik'])],
    version: 1,
    updatedAt: sekarang,
    deletedAt: post.deletedAt || null,
  };
}

async function satuPutaran({ klien, cabang, kunciRepo, lokal, ambilMediaBytes, sekarang }) {
  const ref = await klien.ref(cabang);
  const kepala = ref.object.sha;
  const commit = await klien.commit(kepala);
  const pohon = await klien.pohon(commit.tree.sha);
  if (pohon.truncated) throw new GalatSync('Repo vault terlalu besar untuk dibaca sekali jalan. Tulisanmu aman di perangkat ini.');
  const berkas = new Map(pohon.tree.filter((e) => e.type === 'blob').map((e) => [e.path, e.sha]));

  async function bacaTeks(jalur) {
    const b = await klien.blob(berkas.get(jalur));
    return dec.decode(base64KeByte(b.content));
  }
  const jalurTeks = [...berkas.keys()].filter((p) =>
    /^entries\/.+\.md$/.test(p) || /^stories\/[^/]+\.json$/.test(p) ||
    ['profile.json', 'tombstones.json', 'vault.json'].includes(p));
  const teksJauh = new Map();
  await bersama(jalurTeks, 8, async (p) => { teksJauh.set(p, await bacaTeks(p)); });

  // Keadaan repo
  const postJauh = new Map();   // id -> {post, jalur, teks, hash}
  for (const [jalur, teks] of teksJauh) {
    if (!/^entries\/.+\.md$/.test(jalur)) continue;
    try {
      const post = M.markdownKePost(teks);
      postJauh.set(post.id, { post, jalur, teks: M.postKeMarkdown(post) });
    } catch { /* Markdown asing/rusak di repo dibiarkan, tidak dihapus */ }
  }
  const ceritaJauh = new Map();
  for (const [jalur, teks] of teksJauh) {
    if (!/^stories\/[^/]+\.json$/.test(jalur)) continue;
    try { const s = JSON.parse(teks); if (s.id) ceritaJauh.set(s.id, s); } catch { /* biarkan */ }
  }
  const bacaJson = (nama) => { try { return teksJauh.has(nama) ? JSON.parse(teksJauh.get(nama)) : null; } catch { return null; } };
  const profilJauh = bacaJson('profile.json');
  const makamJauh = bacaJson('tombstones.json') || { posts: {}, media: {} };
  const mediaJauh = new Map();  // id -> {jalur, nama, sha}
  for (const [jalur, sha] of berkas) {
    const m = jalur.match(/^media\/([^/]+)$/);
    if (m) mediaJauh.set(m[1].replace(/\.[^.]+$/, ''), { jalur, nama: m[1], sha });
  }

  const dasar = (lokal.base && lokal.base.repo === kunciRepo) ? lokal.base : { posts: {}, stories: {}, profil: null };
  const makamLokal = lokal.tombstones || { posts: {}, media: {} };
  const makam = {
    posts: { ...makamJauh.posts, ...makamLokal.posts },
    media: { ...makamJauh.media, ...makamLokal.media },
  };

  const postLokal = new Map(lokal.posts.map((p) => [p.id, p]));
  const hasilPost = new Map();
  const jalurPost = new Map();
  const tulis = new Map();      // jalur -> Uint8Array yang perlu diunggah
  const hapusJalur = new Set();
  let konflik = 0, diunggah = 0, ditarik = 0;

  const teksLokal = new Map();
  for (const [id, p] of postLokal) teksLokal.set(id, M.postKeMarkdown(p));
  const hashLokal = new Map(), hashJauh = new Map();
  await bersama([...teksLokal], 8, async ([id, t]) => { hashLokal.set(id, await hashTeks(t)); });
  await bersama([...postJauh], 8, async ([id, j]) => { hashJauh.set(id, await hashTeks(j.teks)); });

  function terima(post, jalur) {
    hasilPost.set(post.id, post);
    jalurPost.set(post.id, jalur || M.namaFilePost(post));
  }
  function unggah(post, jalur) {
    terima(post, jalur);
    tulis.set(jalurPost.get(post.id), enc.encode(M.postKeMarkdown(post)));
    diunggah++;
  }

  for (const id of new Set([...postLokal.keys(), ...postJauh.keys()])) {
    const L = postLokal.get(id), J = postJauh.get(id);
    const hL = hashLokal.get(id), hJ = hashJauh.get(id);
    const hB = dasar.posts?.[id]?.hash || null;

    if (makam.posts[id]) {
      // Hapus permanen menang, tetapi suntingan yang belum sempat terlihat
      // pihak penghapus diselamatkan sebagai salinan konflik.
      const suntinganLokal = L && makamJauh.posts?.[id] && !makamLokal.posts?.[id] && hL !== hB;
      const suntinganJauh = J && makamLokal.posts?.[id] && !makamJauh.posts?.[id] && hJ !== hB;
      for (const sumber of [suntinganLokal ? L : null, suntinganJauh ? J.post : null].filter(Boolean)) {
        const salinan = salinanKonflik({ ...sumber, deletedAt: null }, sekarang);
        unggah(salinan); konflik++;
      }
      if (J) hapusJalur.add(J.jalur);
      continue;
    }
    if (L && !J) { unggah(L, dasar.posts?.[id]?.jalur); continue; }
    if (J && !L) { terima(J.post, J.jalur); ditarik++; continue; }
    if (hL === hJ) { terima(L, J.jalur); continue; }
    if (hB && hJ === hB) { unggah(L, J.jalur); continue; }        // hanya kita yang berubah
    if (hB && hL === hB) { terima(J.post, J.jalur); ditarik++; continue; } // hanya repo yang berubah
    // Dua-duanya berubah, atau belum pernah bertemu: repo jadi utama,
    // versi perangkat ini hidup terus sebagai salinan #konflik.
    terima(J.post, J.jalur); ditarik++;
    unggah(salinanKonflik(L, sekarang)); konflik++;
  }

  // Cerita: metadata kecil; yang paling baru diperbarui menang.
  const hasilCerita = new Map();
  const ceritaLokal = new Map(lokal.stories.map((s) => [s.id, s]));
  for (const id of new Set([...ceritaLokal.keys(), ...ceritaJauh.keys()])) {
    const L = ceritaLokal.get(id), J = ceritaJauh.get(id);
    if (L && J && jsonStabil(L) === jsonStabil(J)) { hasilCerita.set(id, L); continue; }
    const menang = !J ? L : !L ? J
      : (L.updatedAt || '') >= (J.updatedAt || '') ? L : J;
    hasilCerita.set(id, menang);
    if (menang === L) tulis.set(`stories/${id}.json`, enc.encode(jsonCantik(L)));
    else ditarik++;
  }

  // Invarian keamanan: cerita terhapus yang masih punya bab aktif hasil
  // gabungan (mis. perangkat lain menambah/memulihkan bab selagi cerita
  // ini dihapus) dihidupkan kembali, supaya babnya tidak pernah yatim
  // tak terlihat. Penghapusan biasa tidak terpengaruh: bab-babnya ikut
  // terhapus dalam gabungan yang sama, jadi tidak ada bab aktif tersisa.
  for (const s of hasilCerita.values()) {
    if (s.deletedAt && [...hasilPost.values()].some((p) => p.storyId === s.id && !p.deletedAt)) {
      s.deletedAt = null;
      s.version = (s.version || 1) + 1;
      s.updatedAt = sekarang;
      tulis.set(`stories/${s.id}.json`, enc.encode(jsonCantik(s)));
    }
  }

  // Profil: perangkat kosong memulihkan profil repo; selain itu yang terbaru.
  let profil = lokal.profil || null;
  if (profilJauh && (!profil || (!lokal.posts.length && postJauh.size && jsonStabil(profil) !== jsonStabil(profilJauh)))) {
    profil = profilJauh; ditarik++;
  } else if (profil && profilJauh && jsonStabil(profil) !== jsonStabil(profilJauh)) {
    const hL = await hashTeks(jsonStabil(profil));
    const hJ = await hashTeks(jsonStabil(profilJauh));
    if (dasar.profil && hL === dasar.profil && hJ !== dasar.profil) { profil = profilJauh; ditarik++; }
    else if (!(dasar.profil && hJ === dasar.profil) && (profilJauh.updatedAt || '') > (profil.updatedAt || '')) { profil = profilJauh; ditarik++; }
    else tulis.set('profile.json', enc.encode(jsonCantik(profil)));
  } else if (profil && !profilJauh) {
    tulis.set('profile.json', enc.encode(jsonCantik(profil)));
  }

  if (!berkas.has('vault.json')) {
    tulis.set('vault.json', enc.encode(jsonCantik({ app: 'jejak', version: M.VAULT_VERSION })));
  }
  const makamTeks = jsonCantik(makam);
  if ((Object.keys(makam.posts).length || Object.keys(makam.media).length || berkas.has('tombstones.json'))
      && teksJauh.get('tombstones.json') !== makamTeks) {
    tulis.set('tombstones.json', enc.encode(makamTeks));
  }

  // Media yang dirujuk hasil gabungan (foto tulisan + avatar).
  const dirujuk = new Set([...hasilPost.values()].flatMap((p) => p.media || []));
  if (profil?.avatarId) dirujuk.add(profil.avatarId);
  const mediaLokal = new Map(lokal.media.map((m) => [m.id, m]));
  const mediaBaru = [];
  const mediaHapus = [];
  for (const id of dirujuk) {
    if (!mediaJauh.has(id) && mediaLokal.has(id)) {
      const byte = await ambilMediaBytes(id);
      if (byte) { tulis.set(`media/${mediaLokal.get(id).name}`, byte); diunggah++; }
    } else if (mediaJauh.has(id) && !mediaLokal.has(id)) {
      const jauh = mediaJauh.get(id);
      const b = await klien.blob(jauh.sha);
      const ext = jauh.nama.split('.').pop().toLowerCase();
      mediaBaru.push({ id, name: jauh.nama, type: TIPE_MEDIA[ext] || 'application/octet-stream', bytes: base64KeByte(b.content) });
      ditarik++;
    }
  }
  for (const id of Object.keys(makam.media)) {
    if (dirujuk.has(id)) continue;               // masih dipakai: jangan hapus
    if (mediaJauh.has(id)) hapusJalur.add(mediaJauh.get(id).jalur);
    if (mediaLokal.has(id)) mediaHapus.push(id);
  }

  // Satu commit untuk semuanya, atau tidak ada commit sama sekali.
  let commitBaru = null;
  const entri = [];
  await bersama([...tulis], 4, async ([jalur, byte]) => {
    const b = await klien.buatBlob(byte);
    entri.push({ path: jalur, mode: '100644', type: 'blob', sha: b.sha });
  });
  for (const jalur of hapusJalur) {
    if (berkas.has(jalur) && !tulis.has(jalur)) entri.push({ path: jalur, mode: '100644', type: 'blob', sha: null });
  }
  if (entri.length) {
    const pohonBaru = await klien.buatPohon(commit.tree.sha, entri);
    const c = await klien.buatCommit(
      `Sinkronisasi Jejak · ${sekarang.slice(0, 10)} ${sekarang.slice(11, 16).replace(':', '.')} UTC`,
      pohonBaru.sha, kepala);
    await klien.geserRef(cabang, c.sha);   // force:false — repo yang bergerak = putaran ulang
    commitBaru = c.sha;
  }

  // Dasar baru: hash persis keadaan yang sekarang sama di dua sisi.
  const baseBaru = { repo: kunciRepo, posts: {}, stories: {}, profil: null };
  await bersama([...hasilPost.values()], 8, async (p) => {
    baseBaru.posts[p.id] = { hash: await hashTeks(M.postKeMarkdown(p)), jalur: jalurPost.get(p.id) };
  });
  for (const [id, s] of hasilCerita) baseBaru.stories[id] = await hashTeks(jsonStabil(s));
  if (profil) baseBaru.profil = await hashTeks(jsonStabil(profil));

  return {
    profil,
    posts: [...hasilPost.values()],
    stories: [...hasilCerita.values()],
    mediaBaru, mediaHapus,
    tombstones: makam,
    base: baseBaru,
    konflik, diunggah, ditarik,
    commit: commitBaru,
  };
}

export async function sinkronkan({ owner, repo, token, fetchFn, apiBase, lokal, ambilMediaBytes, sekarang = new Date().toISOString() }) {
  const { cabang } = await periksaRepo({ owner, repo, token, fetchFn, apiBase });
  const klien = buatKlien({ owner, repo, token, fetchFn, apiBase });
  const kunciRepo = `${owner}/${repo}`;
  try {
    return await satuPutaran({ klien, cabang, kunciRepo, lokal, ambilMediaBytes, sekarang });
  } catch (e) {
    // Perangkat lain menyela di tengah jalan: baca ulang dan gabung sekali lagi.
    if (e instanceof GalatSync && [409, 422].includes(e.status)) {
      return satuPutaran({ klien, cabang, kunciRepo, lokal, ambilMediaBytes, sekarang });
    }
    throw e;
  }
}
