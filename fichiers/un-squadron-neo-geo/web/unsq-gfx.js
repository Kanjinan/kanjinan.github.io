// U.N. Squadron NEO : graphismes (C1, C2, S1), tables et textes.
// Traduction fidele de lib/cps1.py, lib/build_gfx.py et lib/logo.py (outil Python 0.2).
import { check, key, loadRegion, decode16, decode32, decode8, cpsRgb, buildPalLut, encodeTiles, encodeFix }
  from "../../web/cps1/cps1-gfx.js";

const PRG_ROMS = [["aru_30.11f", 0x00000, 2, 1], ["aru_35.11h", 0x00001, 2, 1],
  ["aru_31.12f", 0x40000, 2, 1], ["aru_36.12h", 0x40001, 2, 1], ["ar-32m.8h", 0x80000, 2, -2]];
const GFX_ROMS = [["ar-5m.7a", 0x000000, 8, 2], ["ar-7m.9a", 0x000002, 8, 2],
  ["ar-1m.3a", 0x000004, 8, 2], ["ar-3m.5a", 0x000006, 8, 2]];
export const loadProgram = (files) => loadRegion(PRG_ROMS, files, 0x100000);

const CROM_SIZE = 0x800000, S3_BASE = 0x4000, S3_FIRST = 0xc00, S3_COUNT = 0x400;
const S1_FIRST = 0x3000, S1_COUNT = 0x1000, LOGO_COLS = 20, SROM_SIZE = 0x20000;
const HI_MASKS = [0x007e, 0x7fc0, 0x3f00, 0x7e01, 0x01fe, 0x00fe, 0x7f00, 0x7f81,
  0x0001, 0x7efe, 0x79fe, 0x7807, 0x1ff8];

// --- logo.py ------------------------------------------------------------------
const LOGO_GRID = [
  [0xda3, 0xda7, 0xdda, 0xddb, 0xc00, 0xc00, 0xc00, 0xc00, 0xc00, 0xc00, 0xc00, 0xc00],
  [0xda8, 0xda9, 0xdaa, 0xdab, 0xdb0, 0xdb1, 0xdb2, 0xdb3, 0xdb8, 0xdb9, 0xdba, 0xdbb],
  [0xdac, 0xdad, 0xdae, 0xdaf, 0xdb4, 0xdb5, 0xdb6, 0xdb7, 0xdbc, 0xdbd, 0xdbe, 0xdbf]];
const LOGO_PAL_WORDS = [0xf111, 0xfc00, 0xfa00, 0xf06c, 0xf05a, 0xf008, 0xfdde, 0xfbbc,
  0xf88a, 0xff76, 0xf800, 0xf666, 0xfd54, 0xff89, 0xf000, 0xf000];
const LOGO_WIDTH = 288;

/** Pillow Image.resize(..., BOX) horizontal d'une image "F" (float32) : coefficients et
 *  somme en double (Resample.c, precompute_coeffs / ImagingResampleHorizontal_32bpc). */
function boxResizeH(src, w, h, outW) {
  const scale = w / outW, filterscale = Math.max(scale, 1), support = 0.5 * filterscale;
  const coef = [];
  for (let xx = 0; xx < outW; xx++) {
    const center = (xx + 0.5) * scale, ss = 1 / filterscale;
    const xmin = Math.max(0, Math.trunc(center - support + 0.5));
    const xmax = Math.min(w, Math.trunc(center + support + 0.5)) - xmin;
    const k = new Float64Array(xmax);
    let ww = 0;
    for (let x = 0; x < xmax; x++) {
      const t = (x + xmin - center + 0.5) * ss;
      k[x] = t > -0.5 && t <= 0.5 ? 1 : 0;
      ww += k[x];
    }
    if (ww !== 0) for (let x = 0; x < xmax; x++) k[x] /= ww;
    coef.push([xmin, k]);
  }
  const out = new Float64Array(outW * h);
  for (let y = 0; y < h; y++)
    for (let xx = 0; xx < outW; xx++) {
      const [xmin, k] = coef[xx];
      let s = 0;
      for (let x = 0; x < k.length; x++) s += src[y * w + xmin + x] * k[x];
      out[y * outW + xx] = Math.fround(s);
    }
  return out;
}

/** logo_pixels -> (96, 320) indices CPS1 (15 : transparent) */
export function logoPixels(t32all) {
  const H = 96, img = new Uint8Array(H * 384).fill(15);
  LOGO_GRID.forEach((row, r) => row.forEach((code, c) => {
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) img[(r * 32 + y) * 384 + c * 32 + x] = t32all[code * 1024 + y * 32 + x];
  }));
  let x0 = -1, x1 = -1;
  for (let x = 0; x < 384; x++) for (let y = 0; y < H; y++) if (img[y * 384 + x] !== 15) { if (x0 < 0) x0 = x; x1 = x + 1; break; }
  const w = x1 - x0;
  const rgb = LOGO_PAL_WORDS.map(cpsRgb);
  const planes = [0, 1, 2, 3].map(() => new Float64Array(w * H));
  const usedSet = new Set();
  for (let y = 0; y < H; y++)
    for (let x = 0; x < w; x++) {
      const v = img[y * 384 + x0 + x], a = v !== 15 ? 1 : 0, i = y * w + x;
      if (a) usedSet.add(v);
      for (let k = 0; k < 3; k++) planes[k][i] = Math.fround(rgb[v][k] * a);
      planes[3][i] = a;
    }
  const out = planes.map((p) => boxResizeH(p, w, H, LOGO_WIDTH));
  const used = [...usedSet].sort((a, b) => a - b);
  const res = new Uint8Array(H * LOGO_COLS * 16).fill(15);
  const xoff = (LOGO_COLS * 16 - LOGO_WIDTH) >> 1;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < LOGO_WIDTH; x++) {
      const i = y * LOGO_WIDTH + x, alpha = out[3][i];
      if (!(alpha >= 0.5)) continue;
      const div = Math.max(alpha, 1e-6);
      const col = [out[0][i] / div, out[1][i] / div, out[2][i] / div];
      let best = 0, bd = Infinity;
      used.forEach((u, j) => {
        const p = rgb[u];
        // numpy .sum(axis=-1) sur 3 valeurs : a0 + (a1 + a2)
        const d = (col[0] - p[0]) ** 2 + ((col[1] - p[1]) ** 2 + (col[2] - p[2]) ** 2);
        if (d < bd) { bd = d; best = j; }
      });
      res[y * 320 + xoff + x] = used[best];
    }
  return res;
}

// --- build_gfx.add_accents ----------------------------------------------------
const ACCENT_CODES = [[0x5b, "e", "aigu"], [0x5c, "e", "grave"], [0x5d, "e", "circ"],
  [0x7f, "a", "grave"], [0x10, "a", "circ"], [0x18, "c", "cedille"]];
const ACCENT_MARKS = { aigu: ["....21..", "...21..."], grave: ["..21....", "...21..."], circ: ["...21...", "..21.21."] };

/** t8 : (n, 2, 8, 8), index = code - 0x3000 */
function addAccents(t8) {
  for (const [code, base, mark] of ACCENT_CODES) {
    for (let i = 0; i < 128; i++) check(t8[code * 128 + i] === 15, `code ${code} deja utilise`);
    const g = t8.slice(base.charCodeAt(0) * 128, base.charCodeAt(0) * 128 + 128);
    if (mark === "cedille") {
      for (let h = 0; h < 2; h++) {
        g.copyWithin(h * 64, h * 64 + 8, h * 64 + 64);
        g.fill(15, h * 64 + 56, h * 64 + 64);
        [..."...21..."].forEach((ch, x) => { if (ch !== ".") g[h * 64 + 56 + x] = +ch; });
      }
    } else {
      ACCENT_MARKS[mark].forEach((row, r) => [...row].forEach((ch, x) => {
        if (ch !== ".") for (let h = 0; h < 2; h++) g[h * 64 + (1 + r) * 8 + x] = +ch;
      }));
    }
    t8.set(g, code * 128);
  }
}

/** roms : {nom: Uint8Array} ; logo : data/logo_tiles.bin (logo NK, couleurs Neo Geo).
 *  -> {c1, c2, s1, palLut, s1Tab} */
export function buildGfx(roms, logo) {
  const gfx = loadRegion(GFX_ROMS, roms, 0x200000);
  const t16 = decode16(gfx);
  check(t16.length / 256 === S3_BASE, "gfx");
  const t32all = decode32(gfx, gfx.length / 512);
  const lp = logoPixels(t32all);
  const hiBase = S3_BASE + 4 * S3_COUNT + 1 + 6 * LOGO_COLS;
  const nCps = hiBase + 0x1000 * HI_MASKS.length;
  const cps = new Uint8Array(nCps * 256);
  cps.set(t16, 0);
  // q : elements 32x32 -> 4 tuiles (2 h + v)
  for (let e = 0; e < S3_COUNT; e++)
    for (let h = 0; h < 2; h++)
      for (let v = 0; v < 2; v++) {
        const t = S3_BASE + 4 * e + 2 * h + v, src = (S3_FIRST + e) * 1024;
        for (let y = 0; y < 16; y++)
          for (let x = 0; x < 16; x++) cps[t * 256 + y * 16 + x] = t32all[src + (16 * v + y) * 32 + 16 * h + x];
      }
  const blank = S3_BASE + 4 * S3_COUNT;
  cps.fill(15, blank * 256, (blank + 1) * 256);
  // logo : tuile 6 c + r
  for (let c = 0; c < LOGO_COLS; c++)
    for (let r = 0; r < 6; r++) {
      const t = blank + 1 + 6 * c + r;
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) cps[t * 256 + y * 16 + x] = lp[(16 * r + y) * 320 + 16 * c + x];
    }
  // couche haute de scroll2
  HI_MASKS.forEach((mask, m) => {
    const o = (hiBase + 0x1000 * m) * 256, s = 0x2000 * 256;
    for (let i = 0; i < 0x1000 * 256; i++) { const px = t16[s + i]; cps[o + i] = (mask >> px) & 1 ? px : 15; }
  });

  // fix : demi-tuiles dedoublonnees, tuile 0 vide
  const t8 = decode8(gfx).slice(S1_FIRST * 128, (S1_FIRST + S1_COUNT) * 128);
  addAccents(t8);
  const known = new Map([[key(new Uint8Array(64), 0, 64), 0]]);
  const fixList = [new Uint8Array(64)];
  const tab = new Uint8Array(2 * S1_COUNT * 2);
  const half = new Uint8Array(64);
  for (let i = 0; i < 2 * S1_COUNT; i++) {
    for (let j = 0; j < 64; j++) half[j] = (t8[i * 64 + j] + 1) & 15;
    const k = key(half, 0, 64);
    if (!known.has(k)) { known.set(k, fixList.length); fixList.push(half.slice()); }
    const v = known.get(k);
    tab[2 * i] = v >> 8; tab[2 * i + 1] = v & 0xff;
  }
  const nFix = fixList.length;

  const nLogo = logo.length / 256;
  const total = nCps + nFix + nLogo;
  check(total * 64 <= CROM_SIZE, "C ROM trop petite");
  const neo = new Uint8Array(total * 256);
  for (let i = 0; i < cps.length; i++) neo[i] = (cps[i] + 1) & 15;
  fixList.forEach((f, n) => {
    const o = (nCps + n) * 256;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) neo[o + y * 16 + x] = f[y * 8 + x];
  });
  neo.set(logo, (nCps + nFix) * 256);
  const c1 = new Uint8Array(CROM_SIZE), c2 = new Uint8Array(CROM_SIZE);
  encodeTiles(neo, total, c1, c2);

  check(nFix <= SROM_SIZE / 32, `S ROM : ${nFix} tuiles`);
  const fix = new Uint8Array(nFix * 64);
  fixList.forEach((f, n) => fix.set(f, n * 64));
  const s1 = new Uint8Array(SROM_SIZE);
  s1.set(encodeFix(fix, nFix));
  return { c1, c2, s1, palLut: buildPalLut(), s1Tab: tab };
}

/** unsqlib.render_recipe : [debut, fin] -> octets du programme, chaine -> hex */
export function renderRecipe(prg, parts) {
  const chunks = parts.map((p) => Array.isArray(p) ? prg.subarray(p[0], p[1])
    : Uint8Array.from(p.match(/../g) || [], (h) => parseInt(h, 16)));
  const out = new Uint8Array(chunks.reduce((a, c) => a + c.length, 0));
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
