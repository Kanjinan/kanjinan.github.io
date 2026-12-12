// Outils communs des constructeurs de ROM dans le navigateur (sans DOM).
// Lecture de zip (romsets MAME), ecriture de zip non compresse, CRC32, SHA-1, IPS.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(d) {
  let c = 0xffffffff;
  for (let i = 0; i < d.length; i++) c = CRC_TABLE[(c ^ d[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export const hex8 = (n) => n.toString(16).padStart(8, "0");

export async function sha1(d) {
  const h = await crypto.subtle.digest("SHA-1", d);
  return Array.from(new Uint8Array(h), (x) => x.toString(16).padStart(2, "0")).join("");
}

const u8 = async (blob) => new Uint8Array(await blob.arrayBuffer());

/** Lit le repertoire central d'un zip (Blob/File). -> [{name, crc, size, read()}] */
export async function readZip(blob) {
  const tailLen = Math.min(blob.size, 65557);
  const tail = await u8(blob.slice(blob.size - tailLen));
  let e = -1;
  for (let i = tail.length - 22; i >= 0; i--)
    if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 5 && tail[i + 3] === 6) { e = i; break; }
  if (e < 0) throw new Error("zip");
  const dv = new DataView(tail.buffer, tail.byteOffset);
  const count = dv.getUint16(e + 10, true), cdSize = dv.getUint32(e + 12, true), cdOff = dv.getUint32(e + 16, true);
  const cd = await u8(blob.slice(cdOff, cdOff + cdSize));
  const cv = new DataView(cd.buffer);
  const out = [];
  let p = 0;
  for (let k = 0; k < count; k++) {
    if (cv.getUint32(p, true) !== 0x02014b50) throw new Error("zip");
    const method = cv.getUint16(p + 10, true), crc = cv.getUint32(p + 16, true);
    const csize = cv.getUint32(p + 20, true), size = cv.getUint32(p + 24, true);
    const nl = cv.getUint16(p + 28, true), xl = cv.getUint16(p + 30, true), cl = cv.getUint16(p + 32, true);
    const off = cv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(cd.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    if (name.endsWith("/")) continue;
    out.push({
      name: name.split("/").pop(), crc, size,
      async read() {
        const lh = new DataView(await blob.slice(off, off + 30).arrayBuffer());
        const start = off + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
        const raw = blob.slice(start, start + csize);
        if (method === 0) return u8(raw);
        if (method !== 8) throw new Error("zip method " + method);
        return u8(await new Response(raw.stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob());
      },
    });
  }
  return out;
}

/** Fichiers choisis par le joueur (zip(s) et/ou fichiers isoles) -> {nom en minuscules: entree} */
export async function gatherRoms(files) {
  const all = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) all.push(...(await readZip(f)));
    else all.push({ name: f.name, crc: null, size: f.size, read: () => u8(f) });
  }
  return all;
}

/** Cherche chaque ROM attendue (par nom puis par CRC) et verifie son CRC32.
 *  wanted : {nom: crc hex}. -> {roms: {nom: Uint8Array}, bad: [[nom, crc lu ou null]]} */
export async function loadRoms(entries, wanted) {
  const byName = new Map(entries.map((e) => [e.name.toLowerCase(), e]));
  const byCrc = new Map(entries.filter((e) => e.crc !== null).map((e) => [e.crc, e]));
  const roms = {}, bad = [];
  for (const [name, crc] of Object.entries(wanted)) {
    const e = byName.get(name.toLowerCase()) || byCrc.get(parseInt(crc, 16));
    if (!e) { bad.push([name, null]); continue; }
    const d = await e.read();
    const c = hex8(crc32(d));
    if (c !== crc) bad.push([name, c]);
    else roms[name] = d;
  }
  return { roms, bad };
}

export function applyIps(data, patch) {
  if (String.fromCharCode(...patch.subarray(0, 5)) !== "PATCH") throw new Error("IPS");
  let out = data.slice(), i = 5;
  const be = (o, n) => { let v = 0; for (let k = 0; k < n; k++) v = v * 256 + patch[o + k]; return v; };
  while (!(patch[i] === 0x45 && patch[i + 1] === 0x4f && patch[i + 2] === 0x46)) {
    const off = be(i, 3), size = be(i + 3, 2);
    i += 5;
    let chunk;
    if (size) { chunk = patch.subarray(i, i + size); i += size; }
    else { chunk = new Uint8Array(be(i, 2)).fill(patch[i + 2]); i += 3; }
    if (off + chunk.length > out.length) { const g = new Uint8Array(off + chunk.length); g.set(out); out = g; }
    out.set(chunk, off);
  }
  return out;
}

/** Zip non compresse. files : [{path, data: Uint8Array}] -> Blob */
export function makeZip(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  const now = new Date();
  const dtime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const ddate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  let off = 0;
  for (const f of files) {
    const name = enc.encode(f.path), crc = crc32(f.data), n = f.data.length;
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
    lh.setUint16(10, dtime, true); lh.setUint16(12, ddate, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, n, true); lh.setUint32(22, n, true); lh.setUint16(26, name.length, true);
    parts.push(lh.buffer, name, f.data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint16(12, dtime, true); ch.setUint16(14, ddate, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, n, true); ch.setUint32(24, n, true); ch.setUint16(28, name.length, true);
    ch.setUint32(42, off, true);
    central.push(ch.buffer, name);
    off += 30 + name.length + n;
  }
  const cdSize = central.reduce((s, b) => s + b.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...central, end.buffer], { type: "application/zip" });
}

/** Un zip par systeme : files dont le chemin commence par darksoft/, backbit/, mame/ (dossier retire du
 *  zip : il reste <jeu>/...). base : debut du nom des zips. -> [{name, blob, label}] dans l'ordre d'affichage */
export function zipsBySystem(files, base) {
  const out = [];
  for (const [dir, label] of [["darksoft", "Darksoft"], ["backbit", "BackBit"], ["mame", "MAME"]]) {
    const own = files.filter((f) => f.path.startsWith(dir + "/")).map((f) => ({ path: f.path.slice(dir.length + 1), data: f.data }));
    if (own.length) out.push({ name: `${base} - ${label}.zip`, blob: makeZip(own), label: `${label} (.zip)` });
  }
  return out;
}

export function interleaveBytes(a, b) {
  const out = new Uint8Array(a.length * 2);
  for (let i = 0; i < a.length; i++) { out[2 * i] = a[i]; out[2 * i + 1] = b[i]; }
  return out;
}

export function interleaveWords(a, b) {
  const out = new Uint8Array(a.length * 2);
  for (let i = 0; i < a.length; i += 2) {
    out[2 * i] = a[i]; out[2 * i + 1] = a[i + 1]; out[2 * i + 2] = b[i]; out[2 * i + 3] = b[i + 1];
  }
  return out;
}

export function concat(...arrs) {
  const out = new Uint8Array(arrs.reduce((s, a) => s + a.length, 0));
  let p = 0;
  for (const a of arrs) { out.set(a, p); p += a.length; }
  return out;
}
