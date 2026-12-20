// Model data Jejak — murni, tanpa DOM, supaya bisa diuji di Node.
// Satu postingan = satu file Markdown masa depan (front matter + isi).

export const VAULT_VERSION = 1;
export const MOODS = ['Senang', 'Tenang', 'Bersyukur', 'Biasa', 'Lelah', 'Sedih', 'Cemas', 'Semangat'];

export function uid() {
  const t = Date.now().toString(36);
  const r = Math.random().toString(36).slice(2, 9);
  return `${t}-${r}`;
}

export function newPost(fields = {}) {
  const now = new Date().toISOString();
  const id = fields.id || uid();
  return {
    id,
    // Cerita selalu mengikuti storyId. Data lama tanpa jenis jurnal tetap
    // dibaca apa adanya sebagai catatan; tidak ada migrasi yang menebak-nebak.
    type: fields.storyId ? 'cerita' : (['catatan', 'jurnal'].includes(fields.type) ? fields.type : 'catatan'),
    body: fields.body || '',
    createdAt: fields.createdAt || now,
    editedAt: fields.editedAt || null,
    updatedAt: fields.updatedAt || now,
    version: fields.version || 1,
    threadId: fields.threadId || (fields.storyId ? null : id),
    parentId: fields.parentId || null,
    storyId: fields.storyId || null,
    chapter: fields.chapter ?? null,
    chapterTitle: fields.chapterTitle || '',
    mood: fields.mood || '',
    tags: fields.tags || [],
    media: fields.media || [],
    important: !!fields.important,
    deletedAt: fields.deletedAt || null,
  };
}

// ---------- Tanggal (waktu lokal perangkat) ----------

export function dayKey(input) {
  const d = input instanceof Date ? input : new Date(input);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function parseDayKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(key, n) {
  const d = parseDayKey(key);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}

const fmtPanjang = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const fmtSedang = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtPendek = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short' });
const fmtBulan = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' });

export const tanggalPanjang = (d) => fmtPanjang.format(d instanceof Date ? d : new Date(d));
export const tanggalSedang = (d) => fmtSedang.format(d instanceof Date ? d : new Date(d));
export const namaBulan = (y, m) => fmtBulan.format(new Date(y, m, 1));

export function jam(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getHours())}.${p(d.getMinutes())}`;
}

// Penanda kecil di bawah nama/waktu, seperti prototipe:
// "Catatan", "Jurnal", atau "Cerita · Bab 6".
export function labelJenis(post) {
  if (post.storyId || post.type === 'cerita') {
    return post.chapter != null ? `Cerita · Bab ${post.chapter}` : 'Cerita';
  }
  return post.type === 'jurnal' ? 'Jurnal' : 'Catatan';
}

// "Diedit · 21.45" atau "Diedit · 19 Des · 21.45" bila beda hari dari pembuatan.
export function labelEdit(post) {
  if (!post.editedAt) return '';
  if (dayKey(post.editedAt) === dayKey(post.createdAt)) return `Diedit · ${jam(post.editedAt)}`;
  return `Diedit · ${fmtPendek.format(new Date(post.editedAt))} · ${jam(post.editedAt)}`;
}

export function labelWaktuPost(post, sekarang = new Date()) {
  const k = dayKey(post.createdAt);
  const hariIni = dayKey(sekarang);
  if (k === hariIni) return jam(post.createdAt);
  if (k === addDays(hariIni, -1)) return `Kemarin · ${jam(post.createdAt)}`;
  const d = new Date(post.createdAt);
  const tgl = d.getFullYear() === sekarang.getFullYear() ? fmtPendek.format(d) : fmtSedang.format(d);
  return `${tgl} · ${jam(post.createdAt)}`;
}

// Rentang ekspor, inklusif, dalam dayKey. Minggu = Senin–Minggu.
export function rentangPeriode(jenis, key, custom = {}) {
  if (jenis === 'hari') return { mulai: key, selesai: key };
  if (jenis === 'minggu') {
    const d = parseDayKey(key);
    const geser = (d.getDay() + 6) % 7; // Senin = 0
    const mulai = addDays(key, -geser);
    return { mulai, selesai: addDays(mulai, 6) };
  }
  if (jenis === 'bulan') {
    const d = parseDayKey(key);
    const mulai = dayKey(new Date(d.getFullYear(), d.getMonth(), 1));
    const selesai = dayKey(new Date(d.getFullYear(), d.getMonth() + 1, 0));
    return { mulai, selesai };
  }
  if (jenis === 'rentang') {
    const { mulai, selesai } = custom;
    if (!mulai || !selesai || mulai > selesai) return null;
    return { mulai, selesai };
  }
  return null;
}

export const dalamRentang = (post, r) => {
  const k = dayKey(post.createdAt);
  return k >= r.mulai && k <= r.selesai;
};

// ---------- Teks, tag, pencarian ----------

export function jumlahKata(teks) {
  const t = (teks || '').trim();
  return t ? t.split(/\s+/).length : 0;
}

export function normalTag(t) {
  return t.replace(/^#+/, '').trim().toLowerCase().replace(/\s+/g, '-');
}

export function kumpulkanTag(inputTag, body) {
  const dariInput = (inputTag || '').split(/[,\s]+/).map(normalTag).filter(Boolean);
  const dariBody = [...(body || '').matchAll(/#([\p{L}\p{N}_-]+)/gu)].map((m) => normalTag(m[1]));
  return [...new Set([...dariInput, ...dariBody])];
}

// Query bebas + #tag. Semua kata harus cocok (AND).
export function cariPost(posts, query) {
  const q = (query || '').trim().toLowerCase();
  if (!q) return posts;
  const tokens = q.split(/\s+/);
  return posts.filter((p) => tokens.every((tok) => {
    if (tok.startsWith('#')) return p.tags.includes(normalTag(tok));
    const hay = `${p.body} ${p.chapterTitle || ''} ${p.mood || ''} ${p.tags.map((t) => '#' + t).join(' ')}`.toLowerCase();
    return hay.includes(tok);
  }));
}

// Kenangan dari data nyata: tanggal yang sama bulan/tahun lalu, seminggu lalu.
export function kenangan(posts, sekarang = new Date()) {
  const hariIni = dayKey(sekarang);
  const d = sekarang;
  const target = new Map();
  const tandai = (key, label) => { if (key < hariIni && !target.has(key)) target.set(key, label); };
  tandai(addDays(hariIni, -7), 'Seminggu lalu');
  tandai(dayKey(new Date(d.getFullYear(), d.getMonth() - 1, d.getDate())), 'Sebulan lalu');
  tandai(dayKey(new Date(d.getFullYear(), d.getMonth() - 3, d.getDate())), 'Tiga bulan lalu');
  tandai(dayKey(new Date(d.getFullYear() - 1, d.getMonth(), d.getDate())), 'Setahun lalu');
  tandai(dayKey(new Date(d.getFullYear() - 2, d.getMonth(), d.getDate())), 'Dua tahun lalu');
  const grup = [];
  for (const [key, label] of target) {
    const isi = posts.filter((p) => dayKey(p.createdAt) === key);
    if (isi.length) grup.push({ key, label, posts: isi });
  }
  return grup;
}

// ---------- Markdown + front matter ----------
// Nilai front matter ditulis sebagai JSON supaya parsing-nya tidak ambigu,
// tapi tetap terbaca manusia dan valid sebagai YAML untuk kunci-kunci ini.

const KUNCI = ['id', 'type', 'createdAt', 'editedAt', 'updatedAt', 'version', 'threadId', 'parentId',
  'storyId', 'chapter', 'chapterTitle', 'mood', 'tags', 'media', 'important', 'deletedAt'];

export function postKeMarkdown(post) {
  const baris = ['---', `jejak: ${VAULT_VERSION}`];
  for (const k of KUNCI) baris.push(`${k}: ${JSON.stringify(post[k] ?? null)}`);
  baris.push('---', '');
  return baris.join('\n') + '\n' + (post.body || '') + '\n';
}

export function markdownKePost(teks) {
  const m = teks.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) throw new Error('Front matter tidak ditemukan');
  const data = {};
  for (const baris of m[1].split(/\r?\n/)) {
    const i = baris.indexOf(':');
    if (i < 0) continue;
    const k = baris.slice(0, i).trim();
    const v = baris.slice(i + 1).trim();
    try { data[k] = JSON.parse(v); } catch { data[k] = v; }
  }
  if (!data.id || !data.createdAt) throw new Error('Metadata tulisan tidak lengkap');
  const body = teks.slice(m[0].length).replace(/^\n/, '').replace(/\n$/, '');
  return newPost({ ...data, body });
}

export function namaFilePost(post) {
  const k = dayKey(post.createdAt);
  const [y, mo] = k.split('-');
  return `entries/${y}/${mo}/${k}-${jam(post.createdAt).replace('.', '')}-${post.id}.md`;
}

// Markdown gabungan yang enak dibaca (utas/cerita/periode), bukan format vault.
export function markdownGabungan(judul, posts, namaMedia = (id) => `media/${id}`) {
  const out = [`# ${judul}`, ''];
  for (const p of posts) {
    const kepala = p.chapterTitle
      ? `## ${p.chapter != null ? `Bab ${p.chapter} — ` : ''}${p.chapterTitle}`
      : `## ${tanggalPanjang(p.createdAt)} · ${jam(p.createdAt)}`;
    out.push(kepala, '');
    if (p.editedAt) out.push(`*${labelEdit(p)}*`, '');
    out.push(p.body, '');
    for (const id of p.media) out.push(`![](${namaMedia(id)})`, '');
    const meta = [p.mood, ...p.tags.map((t) => '#' + t)].filter(Boolean).join(' · ');
    if (meta) out.push(`*${meta}*`, '');
  }
  return out.join('\n');
}

export const urutBaru = (a, b) => b.createdAt.localeCompare(a.createdAt);
export const urutLama = (a, b) => a.createdAt.localeCompare(b.createdAt);
