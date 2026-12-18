// Ghouls'n Ghosts NEO : graphismes (C1, C2, S1), tables et P1.
// Traduction fidele de lib/cps1.py, lib/build_gfx.py et gnglib.py (outil Python 1.2).
import { PySet } from "./pyset.js";

const PRG_SIZE = 0x100000, GFX_SIZE = 0x300000, P_SIZE = 0x200000;
const PRG_ROMS = [["dme_29.10h", 0x00000, 2, 1], ["dme_30.10j", 0x00001, 2, 1],
  ["dme_27.9h", 0x40000, 2, 1], ["dme_28.9j", 0x40001, 2, 1], ["dm-17.7j", 0x80000, 2, 2]];
const GFX_ROMS = [
  ["dm-05.3a", 0x000000, 8, 2], ["dm-07.3f", 0x000002, 8, 2], ["dm-06.3c", 0x000004, 8, 2], ["dm-08.3g", 0x000006, 8, 2],
  ["09.4a", 0x200000, 8, 1], ["18.7a", 0x200001, 8, 1], ["13.4e", 0x200002, 8, 1], ["22.7e", 0x200003, 8, 1],
  ["11.4c", 0x200004, 8, 1], ["20.7c", 0x200005, 8, 1], ["15.4g", 0x200006, 8, 1], ["24.7g", 0x200007, 8, 1],
  ["10.4b", 0x280000, 8, 1], ["19.7b", 0x280001, 8, 1], ["14.4f", 0x280002, 8, 1], ["23.7f", 0x280003, 8, 1],
  ["12.4d", 0x280004, 8, 1], ["21.7d", 0x280005, 8, 1], ["16.4h", 0x280006, 8, 1], ["25.7h", 0x280007, 8, 1]];

function load(roms, files, size) {
  const out = new Uint8Array(size);
  for (const [name, offset, step, width] of roms) {
    const d = files[name], n = Math.floor(d.length / width);
    for (let k = 0; k < width; k++)
      for (let i = 0; i < n; i++) out[offset + k + i * step] = d[i * width + k];
  }
  return out;
}
export const loadProgram = (files) => load(PRG_ROMS, files, PRG_SIZE);
const loadGfx = (files) => load(GFX_ROMS, files, GFX_SIZE);

// groupe de 4 octets (octet k = plan k, bit 7 a gauche) -> 8 pixels
function row8(g, o, dst, d) {
  const b0 = g[o], b1 = g[o + 1], b2 = g[o + 2], b3 = g[o + 3];
  for (let x = 0; x < 8; x++) {
    const s = 7 - x;
    dst[d + x] = ((b0 >> s) & 1) | (((b1 >> s) & 1) << 1) | (((b2 >> s) & 1) << 2) | (((b3 >> s) & 1) << 3);
  }
}
// -> (n, 16, 16)
function decode16(g) {
  const n = g.length / 128, out = new Uint8Array(n * 256);
  for (let t = 0; t < n; t++)
    for (let r = 0; r < 16; r++)
      for (let h = 0; h < 2; h++) row8(g, t * 128 + r * 8 + h * 4, out, t * 256 + r * 16 + h * 8);
  return out;
}
// -> (n, 32, 32), seulement les count premiers
function decode32(g, count) {
  const out = new Uint8Array(count * 1024);
  for (let t = 0; t < count; t++)
    for (let r = 0; r < 32; r++)
      for (let q = 0; q < 4; q++) row8(g, t * 512 + r * 16 + q * 4, out, t * 1024 + r * 32 + q * 8);
  return out;
}
// -> (n, 2, 8, 8) : [tuile][moitie][rangee][colonne]
function decode8(g) {
  const n = g.length / 64, out = new Uint8Array(n * 128);
  for (let t = 0; t < n; t++)
    for (let r = 0; r < 8; r++)
      for (let h = 0; h < 2; h++) row8(g, t * 64 + r * 8 + h * 4, out, t * 128 + h * 64 + r * 8);
  return out;
}
const mapScroll1 = (code) => code & 0x7fff;

function cpsRgb(c) {
  const bright = 0x0f + ((c >> 12) << 1);
  return [8, 4, 0].map((s) => Math.floor((((c >> s) & 0x0f) * 0x11 * bright) / 0x2d));
}
function neoColor([r, g, b]) {
  let w = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
  w |= (((r >> 3) & 1) << 14) | (((g >> 3) & 1) << 13) | (((b >> 3) & 1) << 12);
  return w;
}
function buildPalLut() {
  const out = new Uint8Array(0x20000);
  for (let c = 0; c < 0x10000; c++) { const w = neoColor(cpsRgb(c)); out[2 * c] = w >> 8; out[2 * c + 1] = w & 0xff; }
  return out;
}

const CROM_SIZE = 0x400000, S3_BASE = 0x6000, S3_COUNT = 0x1400;
const RAIN_TILE = S3_BASE + 4 * S3_COUNT, FLAME_TILE = RAIN_TILE + 65;
const FLAME_DATA = [0x57118, 0x5741c, 0x57720], FLAME_COL0 = 18;
const FIRE_TILE = FLAME_TILE + 48 * 3;
const FIRE_FLOOR = 0x56aac, FIRE_FLOOR_STEP = 0xc4, FIRE_EDGE = 0x56f52, FIRE_EDGE_STEP = 0x24, FIRE_EDGE2 = 0x57038;
const FIRE_COUNT = 6 * 12 + 6 * 2 + 6 * 2;
const FONT13_SRC = 0x5f20, FONT13_COLS = [0, 2, 3, 4, 6, 7, 8, 9];
const EDGE_W = 16, S1_FIRST = 0x2000, S1_COUNT = 0x800;
const FLIP_FIRST = 0x2480, FLIP_END = 0x2500, FLIP_KEEP = new Set([0x202c, 0x2420]);
const PRIO_MASKS = 0x54386, PRIO_LEVELS = 4, LEVEL_HDR = 0x89b58, LEVEL_MAPS = 0x8c508, S2_BLOCKS = 0xa1088;

class Fail extends Error {}
const check = (c, m) => { if (!c) throw new Fail(m); };
const key = (a, o, n) => { let s = ""; for (let i = 0; i < n; i++) s += String.fromCharCode(a[o + i]); return s; };

function buildPrio(prg, t16, firstTile) {
  const w = (a) => (prg[a] << 8) | prg[a + 1];
  const masks = [];
  for (let lv = 0; lv < PRIO_LEVELS; lv++) masks.push([0, 1, 2, 3].map((g) => w(PRIO_MASKS + 8 * lv + 2 * g) & 0x7fff));
  const levelCodes = [];
  for (let lv = 0; lv < PRIO_LEVELS; lv++) {
    const mp = LEVEL_MAPS + w(LEVEL_HDR + 8 * lv + 2);
    const blocks = new PySet();
    for (let i = 0; i < 128 * 8; i++) blocks.add(Math.max(prg[mp + 2 * i] - 1, 0));
    const codes = new PySet();
    for (const b of blocks) {
      const base = S2_BLOCKS + b * 0x600;
      for (let k = 0; k < 384; k++) codes.add((w(base + 4 * k) + 0x2000) & 0x3fff);
    }
    levelCodes.push(codes);
  }
  const all = new Set();
  for (let lv = 0; lv < PRIO_LEVELS; lv++) if (masks[lv].some((m) => m)) for (const c of levelCodes[lv]) all.add(c);
  const allcodes = [...all].sort((a, b) => a - b);
  const kof = new Map(allcodes.map((c, i) => [c, i + 1]));
  const nk = allcodes.length + 1;
  const ovl = new Uint32Array(PRIO_LEVELS * nk * 4);
  const variants = [], known = new Map();
  for (let lv = 0; lv < PRIO_LEVELS; lv++) {
    for (let g = 0; g < 4; g++) {
      const m = masks[lv][g];
      if (!m) continue;
      const fgp = new Uint8Array(16);
      for (let p = 0; p < 15; p++) fgp[p] = (m >> p) & 1;
      for (const c of levelCodes[lv]) {
        const o = c * 256;
        let any = false, other = false;
        for (let i = 0; i < 256; i++) {
          const px = t16[o + i];
          if (fgp[px]) any = true; else if (px !== 15) other = true;
        }
        if (!any) continue;
        const slot = (lv * nk + kof.get(c)) * 4 + g;
        if (!other) { ovl[slot] = c; continue; }
        const v = new Uint8Array(256);
        for (let i = 0; i < 256; i++) { const px = t16[o + i]; v[i] = fgp[px] ? px : 15; }
        const k = key(v, 0, 256);
        if (!known.has(k)) { known.set(k, firstTile + variants.length); variants.push(v); }
        ovl[slot] = known.get(k);
      }
    }
  }
  for (const x of ovl) check(x <= 0xffff, "calque de premier plan : tuiles au-dela de $FFFF");
  check(8 * nk <= 0x7fff, "calque de premier plan : trop de codes");
  const tabs = new Uint8Array(0x4000 * 2 + PRIO_LEVELS * 4 * 2 + ovl.length * 2);
  const put = (o, x) => { tabs[o] = x >> 8; tabs[o + 1] = x & 0xff; };
  for (const [c, k] of kof) put(2 * c, 8 * k);
  let o = 0x8000;
  for (const row of masks) for (const m of row) { put(o, m); o += 2; }
  for (const x of ovl) { put(o, x); o += 2; }
  const px = new Uint8Array(variants.length * 256);
  variants.forEach((v, i) => px.set(v, i * 256));
  return { px, tabs, nk, count: variants.length };
}

// px : couleurs Neo Geo, (n, 16, 16) -> C1, C2 (n * 64 octets)
function encodeTiles(px, n, c1, c2) {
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

function encodeFix(fix, n) {
  const out = new Uint8Array(n * 32);
  const bases = [0x10, 0x18, 0x00, 0x08];
  for (let t = 0; t < n; t++)
    for (let i = 0; i < 4; i++)
      for (let r = 0; r < 8; r++)
        out[t * 32 + bases[i] + r] = fix[t * 64 + r * 8 + 2 * i] | (fix[t * 64 + r * 8 + 2 * i + 1] << 4);
  return out;
}

function buildFixFlips(fix) {
  const n = fix.length / 64;
  const tileBlank = (s) => { for (let i = 0; i < 64; i++) if (fix[s * 64 + i]) return false; return true; };
  const free = [];
  for (let c = S1_FIRST + S1_COUNT - 1; c >= S1_FIRST; c--) {
    const s = 2 * (c - S1_FIRST);
    if (tileBlank(s) && tileBlank(s + 1) && !FLIP_KEEP.has(c) && !(c >= 0x2400 && c < 0x2480)) free.push(s, s + 1);
  }
  const freeset = new Set(free);
  const known = new Map();
  for (let i = n - 1; i >= 0; i--) if (!freeset.has(i)) known.set(key(fix, i * 64, 64), i);
  known.set(key(fix, 0x58 * 64, 64), 0x58);
  const tab = new Uint16Array(n).map((_, i) => i);
  let added = 0;
  for (let s = 2 * (FLIP_FIRST - S1_FIRST); s < 2 * (FLIP_END - S1_FIRST); s++) {
    const t = new Uint8Array(64);
    for (let r = 0; r < 8; r++) for (let x = 0; x < 8; x++) t[r * 8 + x] = fix[s * 64 + r * 8 + 7 - x];
    const k = key(t, 0, 64);
    if (!known.has(k)) {
      check(free.length, "S ROM : plus de place pour les tuiles retournees");
      const m = free.shift();
      fix.set(t, m * 64);
      known.set(k, m);
      added++;
    }
    tab[s] = known.get(k);
  }
  return { tab, added };
}

/** roms : {nom: Uint8Array} du romset ghouls ; logo : data/logo_tiles.bin.
 *  -> {prg, c1, c2, s1, palLut, s1Flip, prioTab} */
export function buildGfx(roms, prg, logo) {
  const gfx = loadGfx(roms);
  const t16 = decode16(gfx);
  check(t16.length / 256 === S3_BASE, "gfx");
  const t32 = decode32(gfx, S3_COUNT);
  const t8 = decode8(gfx);
  const cellPx = (code, half) => t8.subarray(mapScroll1(code) * 128 + half * 64, mapScroll1(code) * 128 + half * 64 + 64);
  const blit = (dst, tile, r0, x0, src) => {
    for (let r = 0; r < 8; r++) for (let x = 0; x < 8; x++) dst[tile * 256 + (r0 + r) * 16 + x0 + x] = src[r * 8 + x];
  };

  const nTiles = FIRE_TILE + FIRE_COUNT;
  const tiles = new Uint8Array(nTiles * 256);
  tiles.set(t16, 0);
  // elements 32x32 -> 4 tuiles, ordre 2 h + v
  for (let e = 0; e < S3_COUNT; e++)
    for (let h = 0; h < 2; h++)
      for (let v = 0; v < 2; v++) {
        const t = S3_BASE + 4 * e + 2 * h + v;
        for (let y = 0; y < 16; y++)
          for (let x = 0; x < 16; x++) tiles[t * 256 + y * 16 + x] = t32[e * 1024 + (16 * v + y) * 32 + 16 * h + x];
      }
  tiles.fill(15, RAIN_TILE * 256);
  const cell = (r, c) => { r &= 3; c &= 15; return cellPx(0x2200 + 16 * r + c, c & 1); };
  for (let k = 0; k < 64; k++) {
    const r = k >> 4, c = k & 15, t = RAIN_TILE + k;
    blit(tiles, t, 0, 0, cell(r, c)); blit(tiles, t, 0, 8, cell(r, c + 1));
    blit(tiles, t, 8, 0, cell(r + 1, c)); blit(tiles, t, 8, 8, cell(r + 1, c + 1));
  }
  const be32 = (a) => ((prg[a] << 24) | (prg[a + 1] << 16) | (prg[a + 2] << 8) | prg[a + 3]) >>> 0;
  FLAME_DATA.forEach((a, f) => {
    check(prg[a + 1] === 0x10 && prg[a + 2] === 11 && prg[a + 3] === 15, "flamme");
    for (let j = 0; j < 12; j++)
      for (let i = 0; i < 16; i++) {
        const v = be32(a + 4 + 4 * (j * 16 + i));
        check((v & 0xffff) === 0x000d, "flamme");
        const px = cellPx((v >>> 16) + 0x2000, (FLAME_COL0 + j) & 1);
        const k = FLAME_TILE + 48 * f + 8 * (j >> 1) + (i >> 1);
        blit(tiles, k, 8 * (i & 1), 8 * (j & 1), px);
      }
  });
  const fireBlock = (a, ncols, k0) => {
    check(prg[a] === 5 && prg[a + 1] === 6 && prg[a + 2] === ncols - 1 && prg[a + 3] === 0, "feu");
    for (let j = 0; j < ncols; j++)
      for (let i = 0; i < 4; i++) {
        const v = be32(a + 4 + 4 * (j * 4 + i));
        check((v & 0xffff) === 0, "feu");
        const px = cellPx((v >>> 16) + 0x2000, j & 1);
        blit(tiles, FIRE_TILE + k0 + 2 * (j >> 1) + (i >> 1), 8 * (i & 1), 8 * (j & 1), px);
      }
  };
  for (let f = 0; f < 6; f++) {
    fireBlock(FIRE_FLOOR + FIRE_FLOOR_STEP * f, 12, 12 * f);
    fireBlock(FIRE_EDGE + FIRE_EDGE_STEP * f, 2, 72 + 2 * f);
    fireBlock(FIRE_EDGE2 + FIRE_EDGE_STEP * f, 2, 84 + 2 * f);
  }
  // couleurs Neo Geo, logo, masque du bord, calque de premier plan
  const nLogo = logo.length / 256;
  const edgeTile = nTiles + nLogo;
  const fontTile = edgeTile + 1;
  const prioTile = fontTile + 64;
  const prio = buildPrio(prg, t16, prioTile);
  const total = prioTile + prio.count;
  const neo = new Uint8Array(total * 256);
  for (let i = 0; i < tiles.length; i++) neo[i] = (tiles[i] + 1) & 15;
  neo.set(logo, nTiles * 256);
  for (let y = 0; y < 16; y++) for (let x = 0; x < EDGE_W; x++) neo[edgeTile * 256 + y * 16 + x] = 1;
  // police des textes en sprites en proportions arcade (build_gfx.py FONT13) :
  // colonne i de la lettre (0-7) recopiee en FONT13_COLS[i]
  for (let k = 0; k < 64; k++) {
    const src = (FONT13_SRC + k) * 256, dst = (fontTile + k) * 256;
    let wide = false;
    for (let y = 0; y < 16 && !wide; y++) for (let x = 8; x < 16; x++) if (neo[src + y * 16 + x]) { wide = true; break; }
    if (wide) neo.copyWithin(dst, src, src + 256);
    else for (let y = 0; y < 16; y++) for (let i = 0; i < 8; i++) neo[dst + y * 16 + FONT13_COLS[i]] = neo[src + y * 16 + i];
  }
  for (let i = 0; i < prio.px.length; i++) neo[prioTile * 256 + i] = (prio.px[i] + 1) & 15;
  check(total * 64 <= CROM_SIZE, "C ROM trop petite");
  const c1 = new Uint8Array(CROM_SIZE), c2 = new Uint8Array(CROM_SIZE);
  encodeTiles(neo, total, c1, c2);

  // S ROM
  const nfix = 2 * S1_COUNT;
  const fix = new Uint8Array(nfix * 64);
  for (let c = 0; c < S1_COUNT; c++)
    for (let h = 0; h < 2; h++) {
      const src = cellPx(S1_FIRST + c, h);
      for (let i = 0; i < 64; i++) fix[(2 * c + h) * 64 + i] = (src[i] + 1) & 15;
    }
  for (let i = 0; i < 128; i++) check(!fix[0x58 * 64 + i], "le code scroll1 0x202C n'est pas vide");
  const { tab } = buildFixFlips(fix);
  const s1Flip = new Uint8Array(tab.length * 2);
  tab.forEach((x, i) => { s1Flip[2 * i] = x >> 8; s1Flip[2 * i + 1] = x & 0xff; });
  return { c1, c2, s1: encodeFix(fix, nfix), palLut: buildPalLut(), s1Flip, prioTab: prio.tabs };
}

/** gnglib.make_source + apply_patch. patchRaw : contenu zlib decompresse */
export function buildP1(prg, tables, layout, patchRaw, sha1sync) {
  const s = new Uint8Array(P_SIZE).fill(0xff);
  s.set(prg);
  for (const [name, off] of Object.entries(layout)) s.set(tables[name], off);
  for (let i = 0; i < P_SIZE; i += 2) { const t = s[i]; s[i] = s[i + 1]; s[i + 1] = t; }
  check(key(patchRaw, 0, 8) === "GNGNEOP1", "patch P1 invalide");
  const dv = new DataView(patchRaw.buffer, patchRaw.byteOffset, patchRaw.byteLength);
  check(dv.getUint32(8, true) === P_SIZE, "patch P1 : taille inattendue");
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
