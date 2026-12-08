// Samurai Spirits RPG (cartouche Neo Geo) - moteur du constructeur de ROM.
// Traduction fidele de builder.py / sspatch.py / ssmusic.py (outil Python 1.2).
// Aucune donnee du jeu original ici : tout vient du CD du joueur.
// Sans DOM : utilise par la page, par le worker et par les tests Node.

export const SECTOR = 2352;

// ---------------------------------------------------------------- CUE / CD

function msf(s) {
  const [m, sec, fr] = s.split(":").map(Number);
  return (m * 60 + sec) * 75 + fr;
}

/** -> [{name, tracks: [[numero, secteur de debut]]}] */
export function parseCue(text) {
  const files = [];
  for (let line of text.split(/\r?\n/)) {
    line = line.trim();
    let m = line.match(/^FILE\s+"?(.*?)"?\s+BINARY$/i);
    if (m) { files.push({ name: m[1], tracks: [] }); continue; }
    m = line.match(/^TRACK\s+(\d+)/i);
    if (m && files.length) { files.at(-1).tracks.push([parseInt(m[1], 10), null]); continue; }
    m = line.match(/^INDEX\s+(\d+)\s+(\d+:\d+:\d+)/i);
    if (m && files.length) {
      const tl = files.at(-1).tracks;
      if (tl.length && tl.at(-1)[1] === null) tl.at(-1)[1] = msf(m[2]);
    }
  }
  return files;
}

/** files : parseCue ; sizeOf(nom) -> taille ou undefined. -> {n: {file, offset, size}} */
export function cueTracks(files, sizeOf) {
  const tracks = {};
  for (const f of files) {
    const size = sizeOf(f.name);
    if (size === undefined) throw new CdError("missing", f.name);
    f.tracks.forEach(([n, start], k) => {
      const end = k + 1 < f.tracks.length ? f.tracks[k + 1][1] * SECTOR : size;
      tracks[n] = { file: f.name, offset: start * SECTOR, size: end - start * SECTOR };
    });
  }
  return tracks;
}

export class CdError extends Error {
  constructor(kind, detail) { super(kind + ": " + detail); this.kind = kind; this.detail = detail; }
}

/** Tous les fichiers de la piste de donnees (ISO 9660), tries par nom, bout a bout.
 *  read(offset, length) -> Promise<Uint8Array>, offset relatif au debut de la piste. */
export async function readIso(read) {
  const sec = async (lba, n = 1) => {
    const raw = await read(lba * SECTOR, n * SECTOR);
    const out = new Uint8Array(n * 2048);
    for (let i = 0; i < n; i++) out.set(raw.subarray(i * SECTOR + 16, i * SECTOR + 16 + 2048), i * 2048);
    return out;
  };
  const pvd = await sec(16);
  if (String.fromCharCode(...pvd.subarray(1, 6)) !== "CD001") throw new CdError("iso", "track 1");
  const u32 = (d, o) => (d[o] | d[o + 1] << 8 | d[o + 2] << 16 | d[o + 3] << 24) >>> 0;
  const files = [];
  const walk = async (lba, size, path) => {
    const d = await sec(lba, Math.ceil(size / 2048));
    let o = 0;
    while (o < d.length) {
      const n = d[o];
      if (n === 0) { o = (Math.floor(o / 2048) + 1) * 2048; continue; }
      const rl = u32(d, o + 2), rs = u32(d, o + 10), fl = d[o + 25], nl = d[o + 32];
      const name = d.subarray(o + 33, o + 33 + nl);
      if (!(nl === 1 && (name[0] === 0 || name[0] === 1))) {
        const nm = latin1(name).split(";")[0];
        if (fl & 2) await walk(rl, rs, path + nm + "/");
        else files.push([path + nm, rl, rs]);
      }
      o += n;
    }
  };
  const root = pvd.subarray(156, 190);
  await walk(u32(root, 2), u32(root, 10), "");
  files.sort((a, b) => cmpBytes(a[0], b[0]));
  const total = files.reduce((s, f) => s + f[2], 0);
  const out = new Uint8Array(total);
  let p = 0;
  for (const [, lba, size] of files) {
    out.set((await sec(lba, Math.ceil(size / 2048))).subarray(0, size), p);
    p += size;
  }
  return out;
}

function latin1(b) { let s = ""; for (const c of b) s += String.fromCharCode(c); return s; }
// tri Python des chaines (par point de code) ; les noms ISO sont en latin1
function cmpBytes(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

// ---------------------------------------------------------------- musique (ssmusic.py)

export const VSIZE = 0xC00000;
const MUSIC_GAIN = 5.0, LIM_T = 24000.0;
const B1 = [1, 3, 5, 7, 9, 11, 13, 15, -1, -3, -5, -7, -9, -11, -13, -15];
const B2 = [57, 57, 57, 57, 77, 102, 128, 153, 57, 57, 57, 57, 77, 102, 128, 153];

// somme "pairwise" de numpy pour n <= 128 (identite 0 + somme)
function npSum(a) {
  const n = a.length;
  let res;
  if (n < 8) { res = 0; for (let i = 0; i < n; i++) res += a[i]; return 0 + res; }
  const r = a.slice(0, 8);
  let i = 8;
  for (; i < n - (n % 8); i += 8) for (let j = 0; j < 8; j++) r[j] += a[i + j];
  res = ((r[0] + r[1]) + (r[2] + r[3])) + ((r[4] + r[5]) + (r[6] + r[7]));
  for (; i < n; i++) res += a[i];
  return 0 + res;
}

/** sizes : tailles en octets des pistes audio. -> parametres communs a toutes les pistes */
export function musicParams(sizes) {
  let frames = 0;
  for (const s of sizes) frames += Math.floor(s / 4);
  const total = frames / 44100.0;
  const dn = Math.trunc((VSIZE - sizes.length * 512) * 2 / total / 55555 * 65536);
  const rate = 55555.0 * dn / 65536;
  const fc = 0.45 * rate / 44100.0;
  const M = 127, h = new Float64Array(M);
  for (let k = 0; k < M; k++) {
    const t = k - 63;
    let x = 2 * fc * t;
    const y = Math.PI * (x === 0 ? 1.0e-20 : x);
    const sinc = Math.sin(y) / y;
    const nn = 1 - M + 2 * k;                       // np.hamming : arange(1-M, M, 2)
    const ham = 0.54 + 0.46 * Math.cos(Math.PI * nn / (M - 1));
    h[k] = 2 * fc * sinc * ham;
  }
  const s = npSum(h);
  for (let k = 0; k < M; k++) h[k] = h[k] / s;
  return { rate, h: Array.from(h) };
}

function roundHalfEven(v) {
  const f = Math.floor(v), d = v - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

/** pcm : Int16Array stereo entrelace (piste CD). -> Uint8Array ADPCM-B, taille multiple de 256 */
export function encodeTrack(pcm, params) {
  const rate = params.rate, h = Float64Array.from(params.h), K = h.length, HALF = (K - 1) >> 1;
  const n = pcm.length >> 1;
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = (pcm[2 * i] + pcm[2 * i + 1]) / 2;
  // np.convolve(x, h, "same") calcule seulement aux points utiles a np.interp
  const conv = (j) => {
    let acc = 0;
    const lo = j - HALF;
    const k0 = lo < 0 ? -lo : 0, k1 = j + HALF >= n ? n - lo : K;
    for (let k = k0; k < k1; k++) acc += x[lo + k] * h[K - 1 - k];
    return acc;
  };
  const m = Math.trunc(n * rate / 44100.0);
  const step = 44100.0 / rate;
  const y = new Int32Array(m);
  let cj = -1, cv = 0, cv1 = 0;                     // cache conv(j), conv(j+1)
  for (let i = 0; i < m; i++) {
    const xv = i * step;
    let v;
    if (xv >= n - 1) v = conv(n - 1);
    else {
      const j = Math.floor(xv);
      if (j !== cj) {
        if (j === cj + 1) { cv = cv1; cv1 = conv(j + 1); }
        else { cv = conv(j); cv1 = conv(j + 1); }
        cj = j;
      }
      v = xv === j ? cv : (cv1 - cv) / ((j + 1) - j) * (xv - j) + cv;
    }
    v = v * MUSIC_GAIN;
    const a = Math.abs(v);
    if (a > LIM_T) v = Math.sign(v) * (LIM_T + (32000 - LIM_T) * Math.tanh((a - LIM_T) / (32000 - LIM_T)));
    v = roundHalfEven(v);
    y[i] = v < -32768 ? -32768 : v > 32767 ? 32767 : v;
  }
  return adpcmbEncode(y);
}

export function adpcmbEncode(x) {
  let acc = 0, step = 127, hi = true, k = 0;
  const len = (x.length + 1) >> 1;
  const out = new Uint8Array(len + ((-len % 256) + 256) % 256).fill(0x08);
  for (let i = 0; i < len; i++) out[i] = 0;
  for (let i = 0; i < x.length; i++) {
    let d = x[i] - acc, n = 0;
    if (d < 0) { n = 8; d = -d; }
    const q = Math.floor(d * 4 / step);
    n |= q > 7 ? 7 : q;
    const t = B1[n] * step;
    acc += t >= 0 ? Math.floor(t / 8) : -Math.floor(-t / 8);
    if (acc > 32767) acc = 32767; else if (acc < -32768) acc = -32768;
    step = Math.floor(step * B2[n] / 64);
    if (step < 127) step = 127; else if (step > 24576) step = 24576;
    if (hi) out[k] = n << 4; else { out[k] |= n; k++; }
    hi = !hi;
  }
  return out;
}

// ---------------------------------------------------------------- patch (sspatch.py)

const C_PERM = [2, 0, 3, 1];

function rv(d, i) {
  let n = 0, mul = 1;
  for (;;) {
    const b = d[i++];
    n += (b & 0x7f) * mul;
    mul *= 128;
    if (!(b & 0x80)) return [n, i];
  }
}

function runOps(source, ops, size) {
  const out = new Uint8Array(size);
  let o = 0, i = 0, p, n;
  while (i < ops.length) {
    const op = ops[i++];
    if (op === 1) {
      [p, i] = rv(ops, i); [n, i] = rv(ops, i);
      if (p + n > source.length) throw new Error("source trop courte / source too short");
      out.set(source.subarray(p, p + n), o);
    } else if (op === 2) {
      [n, i] = rv(ops, i);
      out.set(ops.subarray(i, i + n), o);
      i += n;
    } else if (op === 3) {
      const b = ops[i];
      [n, i] = rv(ops, i + 1);
      if (b) out.fill(b, o, o + n);
    } else throw new Error("patch invalide / invalid patch");
    o += n;
  }
  if (o !== size) throw new Error("taille inattendue / unexpected size");
  return out;
}

function toNeo(d, tr) {
  if (tr === 1) {
    for (let i = 0; i + 1 < d.length; i += 2) { const t = d[i]; d[i] = d[i + 1]; d[i + 1] = t; }
    return d;
  }
  if (tr === 2) {
    const out = new Uint8Array(d.length);
    for (let i = 0; i < d.length; i += 4)
      for (let k = 0; k < 4; k++) out[i + C_PERM[k]] = d[i + k];
    return out;
  }
  return d;
}

/** patch : contenu "SSP1" decompresse. -> [{name, data}] au format .neo */
export function applyPatch(source, patch, progress) {
  const d = patch;
  if (latin1(d.subarray(0, 4)) !== "SSP1") throw new Error("patch invalide / invalid patch");
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
  let i = 4;
  const out = [];
  while (i < d.length) {
    const name = latin1(d.subarray(i, i + 4)).trim();
    const size = dv.getUint32(i + 4), tr = d[i + 8], nops = dv.getUint32(i + 9);
    i += 13;
    if (progress) progress(name);
    out.push({ name, data: toNeo(runOps(source, d.subarray(i, i + nops), size), tr) });
    i += nops;
  }
  return out;
}
