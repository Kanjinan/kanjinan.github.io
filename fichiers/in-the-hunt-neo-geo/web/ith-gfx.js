// In The Hunt NEO : graphismes (C1, C2 par recette, S1) et P1 (patch par copies).
// Traduction fidele de lib/ithlib.py (outil Python 1.4). La recette C et le patch P1 de l'outil
// (xz) sont ici recompresses en zlib (DecompressionStream), contenu identique.
import { check, key } from "../../web/cps1/cps1-gfx.js";

const SPR = 1 << 22, FIRST_TILE = 256;
const TILE_ROMS = ["ith_-c0-.ic26", "ith_-c1-.ic25", "ith_-c2-.ic24", "ith_-c3-.ic23"];
const SPRITE_ROMS = ["ith_-000-.ic34", "ith_-010-.ic35", "ith_-020-.ic36", "ith_-030-.ic37"];
const MAIN_ROMS = [["ith_-l0-d.ic39", "ith_-h0-d.ic28", 0x00000], ["ith_-l1-b.ic27", "ith_-h1-b.ic38", 0x80000]];
const PRG_SIZE = 0xc0000;

export function loadProgram(f) {
  const out = new Uint8Array(PRG_SIZE);
  for (const [lo, hi, base] of MAIN_ROMS) {
    const even = f[lo], odd = f[hi];
    for (let i = 0; i < even.length; i++) out[base + 2 * i] = even[i];
    for (let i = 0; i < odd.length; i++) out[base + 1 + 2 * i] = odd[i];
  }
  return out;
}

/** tuiles 8x8 -> (n, 8, 8) : plan k = bit k, premier pixel = bit 7 */
function tiles8(f) {
  const planes = TILE_ROMS.map((n) => f[n]);
  const n = planes[0].length >> 3, out = new Uint8Array(n * 64);
  for (let k = 0; k < 4; k++) {
    const p = planes[k];
    for (let i = 0; i < n * 8; i++) {
      const b = p[i];
      for (let x = 0; x < 8; x++) out[i * 8 + x] |= ((b >> (7 - x)) & 1) << k;
    }
  }
  return out;
}

/** sprites 16x16 -> (n, 16, 16) : octets 0-15 colonnes 0-7, 16-31 colonnes 8-15 */
function sprites16(f) {
  const planes = SPRITE_ROMS.map((n) => f[n]);
  const n = planes[0].length >> 5, out = new Uint8Array(n * 256);
  for (let k = 0; k < 4; k++) {
    const p = planes[k];
    for (let s = 0; s < n; s++)
      for (let h = 0; h < 2; h++)
        for (let r = 0; r < 16; r++) {
          const b = p[s * 32 + h * 16 + r];
          for (let x = 0; x < 8; x++) out[s * 256 + r * 16 + h * 8 + x] |= ((b >> (7 - x)) & 1) << k;
        }
  }
  return out;
}

// quart q du sprite s (gauche-haut, gauche-bas, droite-haut, droite-bas) -> 8x8
const QUAD = [[0, 0], [8, 0], [0, 8], [8, 8]];   // (rangee, colonne)
function spriteQuad(spr, m, dst) {
  const s = m >> 2, [r0, c0] = QUAD[m & 3];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) dst[y * 8 + x] = spr[s * 256 + (r0 + y) * 16 + c0 + x];
  return dst;
}
// miroir : f & 1 horizontal, f & 2 vertical
const flipIdx = (y, x, f) => ((f & 2 ? 7 - y : y) * 8) + (f & 1 ? 7 - x : x);
const lutFrom = (raw, o) => { const l = new Uint8Array(16); for (let i = 0; i < 8; i++) { l[2 * i] = raw[o + i] & 15; l[2 * i + 1] = raw[o + i] >> 4; } return l; };
const gidUnit = (g) => (g < SPR ? Math.floor(g / 64) : (1 << 20) + Math.floor((g - SPR) / 256));

/** apply_crecipe : raw (recette decompressee) -> {c1, c2} de size octets chacune */
export function applyCRecipe(raw, f, size) {
  check(key(raw, 0, 8) === "ITHCREC1", "recette C invalide");
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const ntiles = dv.getUint32(8, true);
  const t8 = tiles8(f), spr = sprites16(f);
  const nOut = size / 64;
  const out = new Uint8Array(nOut * 256);      // (tuile, bloc, 8, 8)
  const src = new Uint8Array(64);
  let pos = 12;
  for (let t = 0; t < ntiles; t++) {
    for (let b = 0; b < 4; b++) {
      const kind = raw[pos++], k = kind & 15, fl = kind >> 4;
      const o = ((FIRST_TILE + t) * 4 + b) * 64;
      if (k === 0) continue;
      if (k === 1 || k === 2) {
        if (k === 1) { const n = dv.getUint16(pos, true); pos += 2; src.set(t8.subarray(n * 64, n * 64 + 64)); }
        else { const n = raw[pos] | (raw[pos + 1] << 8) | (raw[pos + 2] << 16); pos += 3; spriteQuad(spr, n, src); }
        const lut = lutFrom(raw, pos); pos += 8;
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) out[o + y * 8 + x] = lut[src[flipIdx(y, x, fl)]];
      } else if (k === 3 || k === 6) {
        const gids = new Int32Array(64);
        for (let i = 0; i < 64; i++) gids[i] = dv.getInt32(pos + 4 * i, true);
        pos += 256;
        let grp = null;
        if (k === 6) { grp = raw.subarray(pos, pos + 64); pos += 64; }
        const cnt = raw[pos++];
        const table = new Map();
        for (let i = 0; i < cnt; i++) { table.set(dv.getUint32(pos, true) + ":" + raw[pos + 4], raw[pos + 5]); pos += 6; }
        for (let i = 0; i < 64; i++) {
          const g = gids[i];
          if (g < 0) { out[o + i] = 0; continue; }
          const v = g < SPR ? t8[g] : spr[g - SPR];
          const u = gidUnit(g) + (grp ? grp[i] : 0) * 16777216;
          const nv = table.get(u + ":" + v);
          check(nv !== undefined, "recette C : couleur absente");
          out[o + i] = nv;
        }
      } else if (k === 4) {
        for (let i = 0; i < 32; i++) { out[o + 2 * i] = raw[pos + i] & 15; out[o + 2 * i + 1] = raw[pos + i] >> 4; }
        pos += 32;
      } else if (k === 5) {
        const ff = raw[pos], ia = dv.getUint16(pos + 1, true), ib = dv.getUint16(pos + 3, true);
        const la = lutFrom(raw, pos + 5), lb = lutFrom(raw, pos + 13);
        pos += 21;
        for (let y = 0; y < 8; y++)
          for (let x = 0; x < 8; x++) {
            const a = t8[ia * 64 + flipIdx(y, x, ff & 15)], bb = t8[ib * 64 + flipIdx(y, x, ff >> 4)];
            out[o + y * 8 + x] = a !== 0 ? la[a] : lb[bb];
          }
      } else check(false, "recette C : enregistrement inconnu");
    }
  }
  // neo_encode : par tuile, 4 blocs x 8 rangees x (plan 0/1 -> C1, plan 2/3 -> C2), pixel x = bit x
  const c1 = new Uint8Array(size), c2 = new Uint8Array(size);
  for (let blk = 0; blk < nOut * 4; blk++)
    for (let r = 0; r < 8; r++) {
      let p0 = 0, p1 = 0, p2 = 0, p3 = 0;
      const base = blk * 64 + r * 8;
      for (let x = 0; x < 8; x++) {
        const v = out[base + x];
        p0 |= (v & 1) << x; p1 |= ((v >> 1) & 1) << x; p2 |= ((v >> 2) & 1) << x; p3 |= ((v >> 3) & 1) << x;
      }
      const q = blk * 16 + r * 2;
      c1[q] = p0; c1[q + 1] = p1; c2[q] = p2; c2[q + 1] = p3;
    }
  return { c1, c2, t8 };
}

// --- P ROM ------------------------------------------------------------------------
/** palette_view : chaque mot (petit-boutiste) lu comme couleur M92 -> couleur Neo (petit-boutiste) */
function paletteView(prg, start) {
  const n = (prg.length - start) >> 1, out = new Uint8Array(n * 2);
  for (let i = 0; i < n; i++) {
    const w = prg[start + 2 * i] | (prg[start + 2 * i + 1] << 8);
    const [r8, g8, b8] = [w & 31, (w >> 5) & 31, (w >> 10) & 31].map((v) => (v << 3) | (v >> 2));
    let neo = ((r8 >> 4) << 8) | ((g8 >> 4) << 4) | (b8 >> 4);
    neo |= (((r8 >> 3) & 1) << 14) | (((g8 >> 3) & 1) << 13) | (((b8 >> 3) & 1) << 12);
    out[2 * i] = neo & 0xff; out[2 * i + 1] = neo >> 8;
  }
  return out;
}

/** apply_ppatch(patch, p_sources(prg)) -> {p1, want} */
export function applyPPatch(raw, prg) {
  check(key(raw, 0, 8) === "ITHPPAT1", "patch P1 invalide");
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const size = dv.getUint32(8, true), nops = dv.getUint32(12, true), nlit = dv.getUint32(16, true);
  const sources = [prg, paletteView(prg, 0), paletteView(prg, 1)];
  let pos = 20;
  const ops = [];
  for (let i = 0; i < nops; i++) { ops.push([dv.getUint32(pos, true), raw[pos + 4], dv.getUint32(pos + 5, true), dv.getUint32(pos + 9, true)]); pos += 13; }
  const lit = raw.subarray(pos, pos + nlit);
  pos += nlit;
  const out = new Uint8Array(size);
  let li = 0, cur = 0;
  for (const [dst, sid, off, ln] of ops) {
    const n = dst - cur;
    out.set(lit.subarray(li, li + n), cur);
    li += n;
    out.set(sources[sid].subarray(off, off + ln), dst);
    cur = dst + ln;
  }
  out.set(lit.subarray(li, li + size - cur), cur);
  const want = Array.from(raw.subarray(pos, pos + 20), (x) => x.toString(16).padStart(2, "0")).join("");
  return { p1: out, want };
}

// --- S ROM ------------------------------------------------------------------------
const HUD_TILE0 = 0xc00, HUD_TILES = 0x300;
function fixEncode(px, o, mirror, s1, at) {
  const bases = [0x10, 0x18, 0x00, 0x08];
  for (let y = 0; y < 8; y++)
    for (let i = 0; i < 4; i++) {
      const p = (x) => px[o + y * 8 + (mirror ? 7 - x : x)];
      s1[at + bases[i] + y] = p(2 * i) | (p(2 * i + 1) << 4);
    }
}
/** build_s1 : sfix du BIOS + tuiles 8x8 M92 0x000-0x2FF (HUD) + 4 fleches retournees */
export function buildS1(sfix, t8) {
  const s1 = sfix.slice();
  for (let n = 0; n < HUD_TILES; n++) fixEncode(t8, n * 64, false, s1, (HUD_TILE0 + n) * 32);
  for (let k = 0; k < 4; k++) fixEncode(t8, (0x72 + k) * 64, true, s1, (HUD_TILE0 + HUD_TILES + k) * 32);
  return s1;
}
