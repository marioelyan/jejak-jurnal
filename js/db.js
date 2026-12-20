// IndexedDB Jejak. Semua data tinggal di perangkat ini pada Tahap 1.

const NAMA_DB = 'jejak';
const VERSI_DB = 2;
// v2 menambah 'drafts' (draf otomatis lokal). Migrasi hanya membuat store
// yang belum ada; data lama tidak disentuh sama sekali.
export const STORES = ['kv', 'posts', 'stories', 'media', 'queue', 'drafts'];

let dbPromise = null;

function bukaSekali(versi) {
  return new Promise((resolve, reject) => {
    const req = versi ? indexedDB.open(NAMA_DB, versi) : indexedDB.open(NAMA_DB);
    let selesai = false;
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) {
        if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
      }
    };
    // Koneksi lama (tab lain) masih memegang versi lama. Koneksi buatan kode
    // ini menutup diri lewat onversionchange di bawah, jadi beri waktu sebentar;
    // bila tetap terblokir, katakan apa adanya alih-alih menggantung selamanya.
    req.onblocked = () => setTimeout(() => {
      if (!selesai) { selesai = true; reject(new Error('Jejak masih terbuka di tab atau jendela lain dengan versi lama. Tutup tab itu, lalu muat ulang halaman ini.')); }
    }, 3000);
    req.onsuccess = () => {
      if (selesai) { req.result.close(); return; }
      selesai = true;
      const db = req.result;
      // Versi lebih baru mau masuk: tutup diri supaya tidak memblokirnya.
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => { if (!selesai) { selesai = true; reject(req.error); } };
  });
}

export function bukaDb() {
  if (dbPromise) return dbPromise;
  dbPromise = (async () => {
    // Buka apa adanya dulu, tanpa menuntut versi: DB yang pernah disembuhkan
    // bisa ber-versi lebih tinggi dari VERSI_DB, dan menuntut versi lama akan
    // ditolak IndexedDB (VersionError).
    let db = await bukaSekali();
    const hilang = () => STORES.filter((s) => !db.objectStoreNames.contains(s));
    if (db.version < VERSI_DB || hilang().length) {
      // Sembuhkan diri: store wajib yang hilang (mis. DB lama sempat dibuka
      // kode campuran antarversi) dibuat lewat upgrade sungguhan. Upgrade
      // hanya menambah store yang belum ada; data yang ada tidak disentuh.
      const target = Math.max(VERSI_DB, db.version + 1);
      db.close();
      db = await bukaSekali(target);
    }
    if (hilang().length) throw new Error('Bagian penyimpanan ' + hilang().join(', ') + ' tidak bisa dibuat.');
    return db;
  })();
  // Kegagalan tidak boleh diingat selamanya; panggilan berikutnya mencoba lagi.
  dbPromise.catch(() => { dbPromise = null; });
  return dbPromise;
}

function janji(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function store(nama, mode = 'readonly') {
  const db = await bukaDb();
  return db.transaction(nama, mode).objectStore(nama);
}

export async function ambilSemua(nama) { return janji((await store(nama)).getAll()); }
export async function ambil(nama, id) { return janji((await store(nama)).get(id)); }
export async function simpan(nama, nilai) { return janji((await store(nama, 'readwrite')).put(nilai)); }
export async function hapus(nama, id) { return janji((await store(nama, 'readwrite')).delete(id)); }

export async function ambilKv(id) {
  const r = await ambil('kv', id);
  return r ? r.nilai : null;
}
export async function simpanKv(id, nilai) { return simpan('kv', { id, nilai }); }

// Antrean perubahan untuk sinkronisasi GitHub pada Tahap 2.
// Tahap 1 hanya mencatat; tidak ada yang dikirim ke mana pun.
export async function catatPerubahan(jenis, entitas, id) {
  await simpan('queue', {
    id: `${entitas}:${id}`,
    jenis, entitas, entitasId: id,
    pada: new Date().toISOString(),
  });
}

export async function mintaPenyimpananPersisten() {
  try {
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch { /* tidak memblokir apa pun */ }
  return false;
}

export async function perkiraanPenyimpanan() {
  try {
    if (navigator.storage?.estimate) return await navigator.storage.estimate();
  } catch { /* abaikan */ }
  return null;
}
