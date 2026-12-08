// Fonctions communes aux portages CPS1 -> Neo Geo (graphismes, palette, P1).
// Traduction fidele de lib/cps1.py, lib/build_gfx.py et gnglib.py des outils Python.

export class Fail extends Error {}
export const check = (c, m) => { if (!c) throw new Fail(m); };
/** octets -> chaine (cle de dictionnaire, comme bytes en Python) */
export const key = (a, o, n) => { let s = ""; for (let i = 0; i < n; i++) s += String.fromCharCode(a[o + i]); return s; };

/** cps1._load : (fichier, offset, pas, largeur) ; largeur negative = ROM_LOAD16_WORD_SWAP */
export function loadRegion(roms, files, size) {
  const out = new Uint8Array(size);
  for (const [name, offset, step, w] of roms) {
    const d = files[name], swap = w < 0, width = Math.abs(w), n = Math.floor(d.length / width);
    for (let k = 0; k < width; k++) {
      const src = swap ? width - 1 - k : k;
      for (let i = 0; i < n; i++) out[offset + k + i * step] = d[i * width + src];
    }
  }
  return out;
}

// groupe de 4 octets (octet k = plan k, bit 7 a gauche) -> 8 pixels
function row8(g, o, dst, d) {
  const b0 = g[o], b1 = g[o + 1], b2 = g[o + 2], b3 = g[o + 3];
  for (let x = 0; x < 8; x++) {
    const s = 7 - x;
    dst[d + x] = ((b0 >> s) & 1) | (((b1 >> s) & 1) << 1) | (((b2 >> s) & 1) << 2) | (((b3 >> s) & 1) << 3);
  }
}
/** -> (n, 16, 16) */
export function decode16(g) {
  const n = g.length / 128, out = new Uint8Array(n * 256);
  for (let t = 0; t < n; t++)
    for (let r = 0; r < 16; r++)
      for (let h = 0; h < 2; h++) row8(g, t * 128 + r * 8 + h * 4, out, t * 256 + r * 16 + h * 8);
  return out;
}
/** -> (count, 32, 32), elements first..first+count */
export function decode32(g, count, first = 0) {
  const out = new Uint8Array(count * 1024);
  for (let t = 0; t < count; t++)
    for (let r = 0; r < 32; r++)
      for (let q = 0; q < 4; q++) row8(g, (first + t) * 512 + r * 16 + q * 4, out, t * 1024 + r * 32 + q * 8);
  return out;
}
/** -> (n, 2, 8, 8) : [tuile][moitie][rangee][colonne] */
export function decode8(g) {
  const n = g.length / 64, out = new Uint8Array(n * 128);
  for (let t = 0; t < n; t++)
    for (let r = 0; r < 8; r++)
      for (let h = 0; h < 2; h++) row8(g, t * 64 + r * 8 + h * 4, out, t * 128 + h * 64 + r * 8);
  return out;
}

export function cpsRgb(c) {
  const bright = 0x0f + ((c >> 12) << 1);
  return [8, 4, 0].map((s) => Math.floor((((c >> s) & 0x0f) * 0x11 * bright) / 0x2d));
}
export function neoColor([r, g, b]) {
  let w = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
  w |= (((r >> 3) & 1) << 14) | (((g >> 3) & 1) << 13) | (((b >> 3) & 1) << 12);
  return w;
}
export function buildPalLut() {
  const out = new Uint8Array(0x20000);
  for (let c = 0; c < 0x10000; c++) { const w = neoColor(cpsRgb(c)); out[2 * c] = w >> 8; out[2 * c + 1] = w & 0xff; }
  return out;
}

/** px : couleurs Neo Geo, (n, 16, 16) -> C1, C2 (n * 64 octets) */
export function encodeTiles(px, n, c1, c2) {
  const blocks = [[0, 8], [8, 8], [0, 0], [8, 0]];       // (rangee, colonne) de depart
  for (let t = 0; t < n; t++) {
    for (let bk = 0; bk < 4; bk++) {
      const [r0, x0] = blocks[bk];
      for (let r = 0; r < 8; r++) {
        let p0 = 0, p1 = 0, p2 = 0, p3 = 0;
        const base = t * 256 + (r0 + r) * 16 + x0;
        for (let x = 0; x < 8; x++) {
          const v = px[base + x];
          p0 |= (v & 1) << x; p1 |= ((v >> 1) & 1) << x; p2 |= ((v >> 2) & 1) << x; p3 |= ((v >> 3) & 1) << x;
        }
        const o = t * 64 + bk * 16 + r * 2;
        c1[o] = p0; c1[o + 1] = p1; c2[o] = p2; c2[o + 1] = p3;
      }
    }
  }
}

/** fix : (n, 8, 8) couleurs Neo Geo -> tuiles fix de 32 octets */
export function encodeFix(fix, n) {
  const out = new Uint8Array(n * 32);
  const bases = [0x10, 0x18, 0x00, 0x08];
  for (let t = 0; t < n; t++)
    for (let i = 0; i < 4; i++)
      for (let r = 0; r < 8; r++)
        out[t * 32 + bases[i] + r] = fix[t * 64 + r * 8 + 2 * i] | (fix[t * 64 + r * 8 + 2 * i + 1] << 4);
  return out;
}

/** make_source + apply_patch (gnglib / unsqlib). patchRaw : contenu zlib decompresse */
export function buildP1(prg, tables, layout, patchRaw, magic, pSize = 0x200000) {
  const s = new Uint8Array(pSize).fill(0xff);
  s.set(prg);
  for (const [name, off] of Object.entries(layout)) s.set(tables[name], off);
  return applyPatch(swapWords(s), patchRaw, magic);
}

/** echange les octets de chaque mot (format MAME de la P ROM) */
export function swapWords(s) {
  for (let i = 0; i < s.length; i += 2) { const t = s[i]; s[i] = s[i + 1]; s[i + 1] = t; }
  return s;
}

/** apply_patch : source (deja au format MAME) -> {p1, want (SHA-1 attendu)} */
export function applyPatch(s, patchRaw, magic) {
  check(key(patchRaw, 0, 8) === magic, "patch P1 invalide");
  const dv = new DataView(patchRaw.buffer, patchRaw.byteOffset, patchRaw.byteLength);
  check(dv.getUint32(8, true) === s.length, "patch P1 : taille inattendue");
  const n = dv.getUint32(12, true);
  let pos = 16;
  for (let r = 0; r < n; r++) {
    const off = dv.getUint32(pos, true), ln = dv.getUint32(pos + 4, true);
    pos += 8;
    s.set(patchRaw.subarray(pos, pos + ln), off);
    pos += ln;
  }
  const want = Array.from(patchRaw.subarray(pos, pos + 20), (x) => x.toString(16).padStart(2, "0")).join("");
  return { p1: s, want };
}
