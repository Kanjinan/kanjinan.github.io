// The Punisher NEO : graphismes (C1, C2, S1), tables et P1.
// Traduction fidele de lib/cps1.py, lib/build_gfx.py et punlib.make_source (outil Python 0.2).
import { check, key, loadRegion, decode16, decode32, decode8, buildPalLut, encodeTiles, encodeFix, swapWords, applyPatch }
  from "../../web/cps1/cps1-gfx.js";
import { buildText } from "./pun-text.js";

const PRG_ROMS = [["pse_26.11e", 0x00000, 2, 1], ["pse_30.11f", 0x00001, 2, 1],
  ["pse_27.12e", 0x40000, 2, 1], ["pse_31.12f", 0x40001, 2, 1],
  ["pse_24.9e", 0x80000, 2, 1], ["pse_28.9f", 0x80001, 2, 1],
  ["pse_25.10e", 0xc0000, 2, 1], ["pse_29.10f", 0xc0001, 2, 1],
  ["ps_21.6f", 0x100000, 2, -2]];
const GFX_ROMS = [["ps-1m.3a", 0x000000, 8, 2], ["ps-3m.5a", 0x000002, 8, 2],
  ["ps-2m.4a", 0x000004, 8, 2], ["ps-4m.6a", 0x000006, 8, 2],
  ["ps-5m.7a", 0x200000, 8, 2], ["ps-7m.9a", 0x200002, 8, 2],
  ["ps-6m.8a", 0x200004, 8, 2], ["ps-8m.10a", 0x200006, 8, 2]];
export const loadProgram = (files) => loadRegion(PRG_ROMS, files, 0x180000);

const CROM_SIZE = 0x800000, S3_BASE = 0x8000, S3_COUNT = 0x2000, S1_COUNT = 0x1000;
const S3M_BASE = 0x18000, S3M_MASK = 0x01ff, SROM_SIZE = 0x20000;

/** roms : {nom: Uint8Array} ; logo : data/logo_tiles.bin (logo NK, couleurs Neo Geo).
 *  -> {c1, c2, s1, palLut, s1Tab} */
export function buildGfx(roms, logo) {
  const gfx = loadRegion(GFX_ROMS, roms, 0x400000);
  const t16 = decode16(gfx);
  check(t16.length / 256 === S3_BASE, "gfx");
  const t32 = decode32(gfx, S3_COUNT);
  // q : element 32x32 c -> tuiles 4 c + 2 h + v
  const q = new Uint8Array(S3_COUNT * 4 * 256);
  for (let e = 0; e < S3_COUNT; e++)
    for (let h = 0; h < 2; h++)
      for (let v = 0; v < 2; v++) {
        const t = 4 * e + 2 * h + v;
        for (let y = 0; y < 16; y++)
          for (let x = 0; x < 16; x++) q[t * 256 + y * 16 + x] = t32[e * 1024 + (16 * v + y) * 32 + 16 * h + x];
      }
  let blank = -1;
  for (let t = 0; t < S3_BASE && blank < 0; t++) {
    let all = true;
    for (let i = 0; i < 256 && all; i++) all = t16[t * 256 + i] === 15;
    if (all) blank = t;
  }
  check(blank >= 0, "aucun element 16x16 vide pour BLANK_TILE");

  // fix : demi-tuiles des codes scroll1 0-$FFF dedoublonnees, tuile 0 vide
  const t8 = decode8(gfx);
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

  const nLogo = logo.length / 256;
  check(S3_BASE + S3_COUNT * 4 + nLogo <= S3M_BASE, "logo NK trop grand");
  const total = S3M_BASE + S3_COUNT * 4;
  check(total * 64 <= CROM_SIZE, "C ROM trop petite");
  const neo = new Uint8Array(total * 256);
  for (let i = 0; i < t16.length; i++) neo[i] = (t16[i] + 1) & 15;
  const qo = S3_BASE * 256;
  for (let i = 0; i < q.length; i++) neo[qo + i] = (q[i] + 1) & 15;
  neo.set(logo, (S3_BASE + S3_COUNT * 4) * 256);
  // scroll3 masque : couleurs hors S3M_MASK transparentes
  const mo = S3M_BASE * 256;
  for (let i = 0; i < q.length; i++) { const px = q[i]; neo[mo + i] = (((S3M_MASK >> px) & 1 ? px : 15) + 1) & 15; }
  const c1 = new Uint8Array(CROM_SIZE), c2 = new Uint8Array(CROM_SIZE);
  encodeTiles(neo, total, c1, c2);

  const nFix = fixList.length;
  check(nFix <= SROM_SIZE / 32, `S ROM : ${nFix} tuiles`);
  const fix = new Uint8Array(nFix * 64);
  fixList.forEach((f, n) => fix.set(f, n * 64));
  const s1 = new Uint8Array(SROM_SIZE);
  s1.set(encodeFix(fix, nFix));
  return { c1, c2, s1, palLut: buildPalLut(), s1Tab: tab };
}

// --- punlib.make_source ---------------------------------------------------------
const P_SIZE = 0x200000, RT_BASE = 0x200000, HI_START = 0x100000, HI_END = 0x180000;
const fileOff = (addr) => (addr < 0x100000 ? addr : 0x100000 + addr - RT_BASE);

function atanTable(prg, src) {
  const out = [];
  for (let a = src; !(prg[a] & 0x80); a += 2) for (let k = 0; k < prg[a + 1]; k++) out.push(prg[a]);
  return Uint8Array.from(out);
}

/** recipe : manifest.recipe ; patchRaw : p1.patch decompresse -> {p1, want} */
export function buildP1(prg, recipe, palLut, s1Tab, patchRaw) {
  const s = new Uint8Array(P_SIZE).fill(0xff);
  s.set(prg.subarray(0, HI_START));
  s.set(prg.subarray(HI_START, HI_END), 0x100000);
  for (const [dest, src, n] of recipe.blocks) s.set(prg.subarray(src, src + n), fileOff(dest));
  const [adest, asrc] = recipe.atan;
  s.set(atanTable(prg, asrc), fileOff(adest));
  const tables = { pal_lut: palLut, s1_tab: s1Tab, text: buildText(prg, recipe.layout.text) };
  for (const [name, addr] of Object.entries(recipe.layout)) s.set(tables[name], fileOff(addr));
  return applyPatch(swapWords(s), patchRaw, "PUNNEOP1");
}
