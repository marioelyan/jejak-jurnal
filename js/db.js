// IndexedDB Jejak. Semua data tinggal di perangkat ini pada Tahap 1.

const NAMA_DB = 'jejak';
const VERSI_DB = 2;
// v2 menambah 'drafts' (draf otomatis lokal). Migrasi hanya membuat store
// yang belum ada; data lama tidak disentuh sama sekali.
export const STORES = ['kv', 'posts', 'stories', 'media', 'queue', 'drafts'];

let dbPromise = null;

export function bukaDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(NAMA_DB, VERSI_DB);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) {
        if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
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
