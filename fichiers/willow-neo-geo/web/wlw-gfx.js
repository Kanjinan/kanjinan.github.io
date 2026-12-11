// Willow NEO : graphismes (C1, C2, S1) et tables (hi_tab, s1_tab).
// Traduction fidele de tools/cps1.py, build_gfx.py, title_logo.py et stage_names.py du projet.
import { check, key, loadRegion, decode16, decode32, decode8, buildPalLut, encodeTiles, encodeFix }
  from "../../web/cps1/cps1-gfx.js";

const PRG_ROMS = [["wle_30.11f", 0x00000, 2, 1], ["wle_35.11h", 0x00001, 2, 1],
  ["wlu_31.12f", 0x40000, 2, 1], ["wlu_36.12h", 0x40001, 2, 1], ["wlm-32.8h", 0x80000, 2, -2]];
const GFX_ROMS = [["wlm-7.7a", 0x000000, 8, 2], ["wlm-5.9a", 0x000002, 8, 2],
  ["wlm-3.3a", 0x000004, 8, 2], ["wlm-1.5a", 0x000006, 8, 2],
  ["wl_24.7d", 0x200000, 8, 1], ["wl_14.7c", 0x200001, 8, 1],
  ["wl_26.9d", 0x200002, 8, 1], ["wl_16.9c", 0x200003, 8, 1],
  ["wl_20.3d", 0x200004, 8, 1], ["wl_10.3c", 0x200005, 8, 1],
  ["wl_22.5d", 0x200006, 8, 1], ["wl_12.5c", 0x200007, 8, 1]];
export const loadProgram = (files) => loadRegion(PRG_ROMS, files, 0x100000);

const GFX_SIZE = 0x300000, CROM_SIZE = 0x400000, SROM_SIZE = 0x20000;
const T16_COUNT = GFX_SIZE / 128, S2_TILE_BASE = 0x4000, S2_COUNT = 0x2000;
const S3_BASE = T16_COUNT, S3_FIRST = 0xa00, S3_COUNT = 0x400;
const BLANK_TILE = S3_BASE + 4 * S3_COUNT, HI_BASE = BLANK_TILE + 1;
const S1_FIRST = 0x7000, S1_COUNT = 0x1000;
const PRIO_TABLE = 0xa52, PRIO_LEVELS = 6;
const toNeo = (v) => (v + 1) & 15;

// --- build_gfx.prio_masks / build_hi ------------------------------------------
function prioMasks(prg) {
  const masks = [];
  for (let lvl = 0; lvl < PRIO_LEVELS; lvl++)
    for (let g = 1; g < 4; g++) {
      const o = PRIO_TABLE + 8 * lvl + 2 * g, m = ((prg[o] << 8) | prg[o + 1]) & 0x7fff;
      if (m && m !== 0x7fff && !masks.includes(m)) masks.push(m);
    }
  return masks;
}

/** s2 : t16 a partir de S2_TILE_BASE -> {tiles: [Uint8Array(256)], tab: Uint8Array (mots big-endian)} */
function buildHi(t16, masks) {
  const n = S2_COUNT, tab = new Uint8Array(masks.length * n * 2), known = new Map(), tiles = [];
  const v = new Uint8Array(256);
  masks.forEach((mask, mi) => {
    for (let c = 0; c < n; c++) {
      const o = (S2_TILE_BASE + c) * 256;
      let empty = true, same = true;
      for (let i = 0; i < 256; i++) {
        const px = t16[o + i], k = (mask >> px) & 1 ? px : 15;
        v[i] = k;
        if (k !== 15) empty = false;
        if (k !== px) same = false;
      }
      if (empty) continue;
      let t;
      if (same) t = S2_TILE_BASE + c;
      else {
        const kk = key(v, 0, 256);
        if (!known.has(kk)) { known.set(kk, HI_BASE + tiles.length); tiles.push(v.slice()); }
        t = known.get(kk);
      }
      const p = 2 * (mi * n + c);
      tab[p] = t >> 8; tab[p + 1] = t & 0xff;
    }
  });
  check(HI_BASE + tiles.length - 1 <= 0xffff, "hi_tab : plus de 65536 tuiles");
  return { tiles, tab };
}

// --- title_logo.py --------------------------------------------------------------
const SPR_W = 288;

/** render : (h, 384) pixels CPS1 (15 transparent) et attributs ; t8 : demi-tuiles du fix */
function logoRender(t8, codes, attrs) {
  const h = codes.length * 8, w = 48 * 8, px = new Uint8Array(h * w).fill(15), at = new Uint8Array(h * w);
  codes.forEach((row, r) => row.forEach((code, c) => {
    if (!(code >= 0x7000 && code < 0x8000)) return;
    const o = (code - 0x7000) * 128 + (c & 1) * 64, a = attrs[r][c] & 31;
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) { const i = (r * 8 + y) * w + c * 8 + x; px[i] = t8[o + y * 8 + x]; at[i] = a; }
  }));
  return { px, at, h, w };
}

/** logo_sprites -> [{x, attr, tiles: [Uint8Array(256) en couleurs CPS1]}] */
function logoSprites(t8, codes, attrs) {
  const { px, at, h, w } = logoRender(t8, codes, attrs);
  const xs = Array.from({ length: SPR_W }, (_, i) => Math.trunc(((i + 0.5) * w) / SPR_W));
  const hh = Math.ceil(h / 16) * 16;
  const spx = new Uint8Array(hh * SPR_W).fill(15), sat = new Uint8Array(hh * SPR_W);
  for (let y = 0; y < h; y++) for (let x = 0; x < SPR_W; x++) { spx[y * SPR_W + x] = px[y * w + xs[x]]; sat[y * SPR_W + x] = at[y * w + xs[x]]; }
  const used = new Set();
  for (let i = 0; i < spx.length; i++) if (spx[i] !== 15) used.add(sat[i]);
  const out = [];
  for (const attr of [...used].sort((a, b) => a - b)) {
    for (let c = 0; c < SPR_W / 16; c++) {
      let any = false;
      const tiles = [];
      for (let r = 0; r < hh / 16; r++) {
        const t = new Uint8Array(256).fill(15);
        for (let y = 0; y < 16; y++)
          for (let x = 0; x < 16; x++) {
            const i = (r * 16 + y) * SPR_W + c * 16 + x;
            if (sat[i] === attr && spx[i] !== 15) { t[y * 16 + x] = spx[i]; any = true; }
            else if (sat[i] === attr) t[y * 16 + x] = spx[i];
          }
        tiles.push(t);
      }
      if (any) out.push({ x: c * 16, attr, tiles });
    }
  }
  return out;
}

// --- stage_names.py -------------------------------------------------------------
const SAFE_COLS = 36, SCAN = [0x71400, 0x72500];

function findNames(prg) {
  const out = [];
  let i = SCAN[0];
  while (i < SCAN[1]) {
    if (prg[i] === 0x06 && prg[i + 1] >= 0x80) {
      const words = [];
      let j = i, w = 0;
      while (j < i + 128) {
        w = (prg[j] << 8) | prg[j + 1];
        if (w === 0x002f || !((w >> 8) === 0x06 || (w >> 8) === 0x0b || w === 0x01a6 || w === 0x0fee)) break;
        words.push(w);
        j += 2;
      }
      if (w === 0x002f && words.length >= 4) {
        if (2 * words.length > SAFE_COLS) out.push([i, words]);
        i = j + 2;
        continue;
      }
    }
    i += 2;
  }
  return out;
}

/** halves : (n, 8, 8) Neo (0 transparent), index (code - 0x7000) * 2 + parite -> tuiles [{v, t, px}] */
function renderName(words, halves) {
  const glyphs = words.map((w, k) => {
    const g = new Uint8Array(256);       // 16 x 16
    for (let v = 0; v < 2; v++)
      for (let h = 0; h < 2; h++) {
        const code = w + h + 0x10 * v, par = (2 * k + h) & 1, o = ((code << 1) | par) * 64;
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) g[(8 * v + y) * 16 + 8 * h + x] = halves[o + y * 8 + x];
      }
    return [g, 2 * k];
  });
  const colAny = (g, x) => { for (let y = 0; y < 16; y++) if (g[y * 16 + x]) return true; return false; };
  const boxes = glyphs.map(([g]) => {
    let l = -1, r = -1;
    for (let x = 0; x < 16; x++) if (colAny(g, x)) { if (l < 0) l = x; r = x; }
    return l < 0 ? null : [l, r];
  });
  const layout = (trim, space) => {
    const pos = [];
    let x = 0, end = 0;
    for (const b of boxes) {
      if (b === null) { pos.push(null); x += space; continue; }
      const [l, r] = b, cl = Math.min(l, trim), cr = Math.min(15 - r, trim);
      pos.push(x - cl);
      end = x - cl + r + 1;
      x += 16 - cl - cr;
    }
    let start = Infinity;
    pos.forEach((p, k) => { if (boxes[k] !== null) start = Math.min(start, p + boxes[k][0]); });
    return [pos.map((p) => (p !== null ? p - start : null)), end - start];
  };
  let best = null;
  for (let trim = 0; trim < 5 && !best; trim++)
    for (const space of [16, 12, 10, 8]) {
      const [pos, width] = layout(trim, space);
      if (width <= 8 * SAFE_COLS) { best = [pos, width]; break; }
    }
  check(best, "nom de stage impossible a resserrer");
  const [pos, width] = best, W = 8 * SAFE_COLS, x0 = (W - width) >> 1;
  const strip = new Uint8Array(16 * W), owner = [0, 1].map(() => Array.from({ length: SAFE_COLS }, () => false));
  glyphs.forEach(([g], k) => {
    if (boxes[k] === null) return;
    for (let x = 0; x < 16; x++) {
      if (!colAny(g, x)) continue;
      const X = x0 + pos[k] + x;
      for (let y = 0; y < 16; y++) if (g[y * 16 + x]) strip[y * W + X] = g[y * 16 + x];
      for (let v = 0; v < 2; v++) {
        let a = false;
        for (let y = 8 * v; y < 8 * v + 8; y++) if (g[y * 16 + x]) a = true;
        if (a) owner[v][X >> 3] = true;
      }
    }
  });
  const tiles = [];
  for (let v = 0; v < 2; v++)
    for (let t = 0; t < SAFE_COLS; t++)
      if (owner[v][t]) {
        const p = new Uint8Array(64);
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) p[y * 8 + x] = strip[(8 * v + y) * W + 8 * t + x];
        tiles.push(p);
      }
  return tiles;
}

/** roms : {nom: Uint8Array} ; prg : programme original ; nk : logo_tiles.bin ; man : manifeste.
 *  -> {c1, c2, s1, palLut, s1Tab, hiTab} */
export function buildGfx(roms, prg, nk, man) {
  const gfx = loadRegion(GFX_ROMS, roms, GFX_SIZE);
  const t16 = decode16(gfx);
  check(t16.length / 256 === S3_BASE, "gfx");
  const t32 = decode32(gfx, S3_COUNT, S3_FIRST);
  const hi = buildHi(t16, prioMasks(prg));

  // fix : demi-tuiles dedoublonnees, tuile 0 vide
  const t8 = decode8(gfx).slice(S1_FIRST * 128, (S1_FIRST + S1_COUNT) * 128);
  const halves = t8.map(toNeo);
  const zero = new Uint8Array(64);
  const known = new Map([[key(zero, 0, 64), 0]]), fix = [zero];
  const s1Tab = new Uint8Array(2 * S1_COUNT * 2);
  for (let i = 0; i < 2 * S1_COUNT; i++) {
    const k = key(halves, i * 64, 64);
    if (!known.has(k)) { known.set(k, fix.length); fix.push(halves.slice(i * 64, i * 64 + 64)); }
    const v = known.get(k);
    s1Tab[2 * i] = v >> 8; s1Tab[2 * i + 1] = v & 0xff;
  }
  // noms de stage resserres (tuiles fix ajoutees)
  for (const [, words] of findNames(prg))
    for (const p of renderName(words, halves)) {
      const k = key(p, 0, 64);
      if (!known.has(k)) { known.set(k, fix.length); fix.push(p); }
    }

  // C ROM : t16, scroll3 en quarts, tuile vide, variantes hi, logo NK, logo WILLOW
  const lspr = logoSprites(t8, man.title_logo, man.title_attr);
  const nLogo = lspr.reduce((a, s) => a + s.tiles.length, 0);
  const nNk = nk.length / 256;
  const total = HI_BASE + hi.tiles.length + nNk + nLogo;
  check(total * 64 <= CROM_SIZE, "C ROM trop petite");
  const neo = new Uint8Array(total * 256);
  for (let i = 0; i < t16.length; i++) neo[i] = toNeo(t16[i]);
  for (let e = 0; e < S3_COUNT; e++)
    for (let h = 0; h < 2; h++)
      for (let v = 0; v < 2; v++) {
        const t = S3_BASE + 4 * e + 2 * h + v;
        for (let y = 0; y < 16; y++)
          for (let x = 0; x < 16; x++) neo[t * 256 + y * 16 + x] = toNeo(t32[e * 1024 + (16 * v + y) * 32 + 16 * h + x]);
      }
  // BLANK_TILE : 15 -> 0 (deja a zero)
  hi.tiles.forEach((tl, n) => { const o = (HI_BASE + n) * 256; for (let i = 0; i < 256; i++) neo[o + i] = toNeo(tl[i]); });
  let at = HI_BASE + hi.tiles.length;
  neo.set(nk, at * 256);
  at += nNk;
  for (const s of lspr) for (const tl of s.tiles) { for (let i = 0; i < 256; i++) neo[at * 256 + i] = toNeo(tl[i]); at++; }
  const c1 = new Uint8Array(CROM_SIZE), c2 = new Uint8Array(CROM_SIZE);
  encodeTiles(neo, total, c1, c2);

  check(fix.length <= SROM_SIZE / 32, `S ROM : ${fix.length} tuiles`);
  const fx = new Uint8Array(fix.length * 64);
  fix.forEach((f, n) => fx.set(f, n * 64));
  const s1 = new Uint8Array(SROM_SIZE);
  s1.set(encodeFix(fx, fix.length));
  return { c1, c2, s1, palLut: buildPalLut(), s1Tab, hiTab: hi.tab };
}

// --- crt_text.py : textes recoupes pour la zone sure d'un CRT ---------------------
const BASES = [0x70000], REC = 168, HDR = 8, ROW = 40, SAFE = 36, SHOP_END = 0x70f20, SHOP_SAFE = 32;

function layoutRows(text) {
  const rows = [];
  let cur = "";
  for (const ch of text) {
    if (ch === "&") { rows.push([cur, true]); cur = ""; continue; }
    cur += ch;
    if (cur.length === ROW) { rows.push([cur, false]); cur = ""; }
  }
  if (cur) rows.push([cur, true]);
  return rows;
}
const rstrip = (s) => s.replace(/\s+$/, "");
const pySplit = (s) => s.split(/\s+/).filter((w) => w);

function wrap(words, safe) {
  const lines = [];
  let cur = "";
  for (const w of words) {
    if (!cur) cur = w;
    else if (cur.length + 1 + w.length <= safe) cur += " " + w;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}

function refit(text, maxrows, safe) {
  const rows = layoutRows(text);
  let spare = Math.max(0, maxrows - rows.length);
  if (rows.every(([r]) => rstrip(r).length <= safe)) return null;
  const paras = [];
  let cur = [];
  for (const [r, hard] of rows) { cur.push(r); if (hard) { paras.push(cur); cur = []; } }
  if (cur.length) paras.push(cur);
  const out = [];
  const lastIn = (s) => ".!,".includes(rstrip(s).slice(-1));
  let i = 0;
  while (i < paras.length) {
    const p = paras[i];
    if (p.every((r) => rstrip(r).length <= safe)) {
      out.push(p.length === 1 ? p.map((r) => rstrip(r)).join("&") : p.join(""));
      i++;
      continue;
    }
    let lines = null, j = 0, found = false;
    const cands = [];
    for (const x of [0, spare]) for (let jj = i + 1; jj <= paras.length; jj++) cands.push([x, jj]);
    for (const [extra, jj] of cands) {
      j = jj;
      const rows_ = paras.slice(i, j).flat();
      let blank = 0;
      while (blank < rows_.length - 1 && !rows_[blank].trim()) blank++;
      lines = wrap(rows_.flatMap((r) => pySplit(r)), safe);
      if (blank + lines.length <= rows_.length) lines = Array(blank).fill("").concat(lines);
      if (lines.length <= rows_.length + extra) { found = true; break; }
    }
    if (!found) {
      if (p.length === 1 && p[0].trim().length === safe + 1 && lastIn(p[0])) { lines = [rstrip(p[0]).slice(0, -1)]; j = i + 1; }
      else return "?" + text;
    }
    spare -= Math.max(0, lines.length - paras.slice(i, j).reduce((a, q) => a + q.length, 0));
    if (j > i + 1 && p.length === 1 && p[0].trim().length === safe + 1 && lastIn(p[0])) { lines = [rstrip(p[0]).slice(0, -1)]; j = i + 1; }
    out.push(lines.join("&"));
    i = j;
  }
  return out.join("&");
}

function* messages(prg, base) {
  const isTxt = (b) => b >= 0x20 && b < 0x7f;
  for (let k = 0; (k + 1) * REC <= 0x4000 && base + (k + 1) * REC <= prg.length; k++) {
    const body = prg.subarray(base + k * REC + HDR, base + (k + 1) * REC);
    if (!body.every(isTxt)) continue;
    let o = 0;
    while (o < 160) {
      if (body[o] === 0x20) { o += ROW; continue; }
      const end = body.indexOf(0x2f, o);
      if (end < 0) break;
      const text = String.fromCharCode(...body.subarray(o, end));
      if (text.trim()) {
        const c = [];
        for (let s = o + ROW; s < 160; s += ROW) if (s > end && body[s] !== 0x20) c.push(s);
        const nxt = c.length ? Math.min(...c) : 160;
        yield [base + k * REC + HDR + o, nxt - o, text];
      }
      o = (Math.floor(end / ROW) + 1) * ROW;
    }
  }
}

/** build_prom.py : textes recoupes appliques au programme (copie) */
export function crtText(prg) {
  const p = prg.slice();
  for (const base of BASES)
    for (const [addr, room, text] of messages(prg, base)) {
      const nw = refit(text, Math.trunc(room / ROW), addr < SHOP_END ? SHOP_SAFE : SAFE);
      if (nw === null) continue;
      check(!nw.startsWith("?") && nw.length + 1 <= room, `texte ${addr.toString(16)} trop large`);
      const s = (nw + "/").padEnd(room, " ");
      for (let i = 0; i < room; i++) p[addr + i] = s.charCodeAt(i);
    }
  return p;
}
