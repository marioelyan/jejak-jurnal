// ZIP tanpa dependensi: penulis metode "store", pembaca store + deflate.
// Cukup untuk vault Jejak (Markdown + foto yang memang sudah terkompresi).

const TABEL_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = TABEL_CRC[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function waktuDos(d = new Date()) {
  const waktu = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const tanggal = (((d.getFullYear() - 1980) & 0x7f) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { waktu, tanggal };
}

// files: [{ name, data: Uint8Array }] -> Uint8Array ZIP
export function buatZip(files) {
  const enc = new TextEncoder();
  const { waktu, tanggal } = waktuDos();
  const bagian = [];
  const pusat = [];
  let offset = 0;
  for (const f of files) {
    const nama = enc.encode(f.name);
    const crc = crc32(f.data);
    const lokal = new DataView(new ArrayBuffer(30));
    lokal.setUint32(0, 0x04034b50, true);
    lokal.setUint16(4, 20, true);
    lokal.setUint16(6, 0x0800, true); // nama UTF-8
    lokal.setUint16(8, 0, true); // store
    lokal.setUint16(10, waktu, true);
    lokal.setUint16(12, tanggal, true);
    lokal.setUint32(14, crc, true);
    lokal.setUint32(18, f.data.length, true);
    lokal.setUint32(22, f.data.length, true);
    lokal.setUint16(26, nama.length, true);
    lokal.setUint16(28, 0, true);
    bagian.push(new Uint8Array(lokal.buffer), nama, f.data);

    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(10, 0, true);
    c.setUint16(12, waktu, true);
    c.setUint16(14, tanggal, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, f.data.length, true);
    c.setUint32(24, f.data.length, true);
    c.setUint16(28, nama.length, true);
    c.setUint32(42, offset, true);
    pusat.push(new Uint8Array(c.buffer), nama);
    offset += 30 + nama.length + f.data.length;
  }
  const ukuranPusat = pusat.reduce((n, b) => n + b.length, 0);
  const akhir = new DataView(new ArrayBuffer(22));
  akhir.setUint32(0, 0x06054b50, true);
  akhir.setUint16(8, files.length, true);
  akhir.setUint16(10, files.length, true);
  akhir.setUint32(12, ukuranPusat, true);
  akhir.setUint32(16, offset, true);
  const semua = [...bagian, ...pusat, new Uint8Array(akhir.buffer)];
  const out = new Uint8Array(semua.reduce((n, b) => n + b.length, 0));
  let p = 0;
  for (const b of semua) { out.set(b, p); p += b.length; }
  return out;
}

async function inflate(data) {
  if (typeof DecompressionStream === 'undefined') throw new Error('Browser ini tidak bisa membuka ZIP terkompresi');
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// ArrayBuffer/Uint8Array -> [{ name, data: Uint8Array }]
export async function bacaZip(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('File ini bukan ZIP yang valid');
  const jumlah = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const hasil = [];
  for (let n = 0; n < jumlah; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Struktur ZIP rusak');
    const metode = dv.getUint16(p + 10, true);
    const crc = dv.getUint32(p + 16, true);
    const ukuranKompres = dv.getUint32(p + 20, true);
    const panjangNama = dv.getUint16(p + 28, true);
    const panjangExtra = dv.getUint16(p + 30, true);
    const panjangKomen = dv.getUint16(p + 32, true);
    const offsetLokal = dv.getUint32(p + 42, true);
    const nama = dec.decode(bytes.slice(p + 46, p + 46 + panjangNama));
    p += 46 + panjangNama + panjangExtra + panjangKomen;
    if (nama.endsWith('/')) continue;
    const namaLokal = dv.getUint16(offsetLokal + 26, true);
    const extraLokal = dv.getUint16(offsetLokal + 28, true);
    const awal = offsetLokal + 30 + namaLokal + extraLokal;
    const mentah = bytes.slice(awal, awal + ukuranKompres);
    let data;
    if (metode === 0) data = mentah;
    else if (metode === 8) data = await inflate(mentah);
    else throw new Error(`Metode kompresi ZIP tidak didukung: ${metode}`);
    if (crc32(data) !== crc) throw new Error(`File rusak di dalam ZIP: ${nama}`);
    hasil.push({ name: nama, data });
  }
  return hasil;
}
