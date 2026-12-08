// The Punisher NEO : textes du programme CPS1 remis en page pour les CRT.
// Traduction fidele de lib/pun_text.py + punlib.assemble_text (outil Python 0.2).
// Les chaines d'octets Python (bytes) sont des chaines JavaScript latin-1.
import { check } from "../../web/cps1/cps1-gfx.js";

const COL_MIN = 6, COL_MAX = 41, ROW_MAX = 27;
const TABLES = [
  [0xb7802, [0x3b9e], "p8"],
  [0xb948e, [0x3c26, 0xadd00, 0xadde8], "p16"],
  [0xbb9d8, [0x3ff8, 0x4728], "big"],
];
const BIG_NARROW = [0xa40, 0xa41], BIG_WIDE = [0x9a2, 0x9c2], BIG_MAP = 0x4088;
const TEST_WORDS = ["TEST", "<<", "[ ", "STAGE :", "STAGE=", "QSOUND", "PRIO.", "ROBOT", "OBJECT",
  "CATCH", "BLOCK", "INTERRUPT", "RELATIVE"];
const LAYOUTS = new Map([[0xb9266, [[10, 18, "@ 1993 MARVEL ENTERTAINMENT"], [18, 20, "GROUP, INC."]]]]);
const KEEP = new Set([0xbba70, 0xbbd41]);

// bytes.strip(b" ") / rstrip / split(b" ")
const strip = (t) => t.replace(/^ +| +$/g, "");
const rstrip = (t) => t.replace(/ +$/, "");
const u16 = (p, a) => (p[a] << 8) | p[a + 1];

class ValueError extends Error {}

function parse(p, a) {
  const segs = [];
  for (;;) {
    const col = p[a], row = p[a + 1], attr = p[a + 2];
    a += 3;
    let t = "";
    while (p[a] !== 0x2f && p[a] !== 0xff) t += String.fromCharCode(p[a++]);
    segs.push([col, row, attr, t]);
    a += 1;
    if (p[a - 1] === 0xff) return segs;
  }
}

class Font {
  constructor(p, kind) { this.p = p; this.kind = kind; this.h = kind === "p8" ? 1 : 2; }
  width(t) {
    if (this.kind !== "big") return t.length;
    let w = 0;
    for (let i = 0; i < t.length; i++) {
      const code = u16(this.p, BIG_MAP + 2 * t.charCodeAt(i));
      w += BIG_NARROW.includes(code) ? 1 : BIG_WIDE.includes(code) ? 3 : 2;
    }
    return w;
  }
  tw(t) { return this.width(rstrip(t)); }
}

function ext(segs, font) {
  const f = segs.filter((s) => strip(s[3]));
  if (f.length) segs = f;
  const lo = Math.min(...segs.map((s) => s[0]));
  const hi = Math.max(...segs.map((s) => s[0] + Math.max(font.tw(s[3]), 1) - 1));
  return [lo, hi];
}

function paragraphs(segs, font) {
  const wmax = Math.max(...segs.map((s) => font.tw(s[3])));
  const out = [];
  for (const s of segs) {
    if (out.length) {
      const g = out[out.length - 1], last = g[g.length - 1];
      const step = g.length > 1 ? g[1][1] - g[0][1] : null;
      const d = s[1] - last[1];
      const wl = font.tw(last[3]), ws = font.tw(s[3]);
      const same = s[0] === last[0];
      const centred = wl >= 20 && ws >= 20 && Math.abs((2 * last[0] + wl) - (2 * s[0] + ws)) <= 4;
      const words = strip(s[3]).split(" ");
      const nxt = words.length && words[0] ? font.width(words[0]) : 0;
      const end = rstrip(last[3]).slice(-1);
      const wanted = (end === "." || end === "!" || end === "?") && wl + 1 + nxt <= wmax;
      if ((same || centred) && d >= font.h && (step === null || d === step) && !wanted) { g.push(s); continue; }
    }
    out.push([s]);
  }
  return out;
}

function wrap(lines, width, font) {
  let text = "";
  for (let ln of lines) {
    ln = strip(ln);
    if (!text) text = ln;
    else if (text.endsWith("-") && /^[a-z]/.test(ln.slice(0, 1))) text = text.slice(0, -1) + ln;
    else text += " " + ln;
  }
  const words = text.split(" ").filter((w) => w);
  const out = [];
  let cur = "";
  for (const w of words) {
    if (!cur) cur = w;
    else if (font.width(cur + " " + w) <= width) cur += " " + w;
    else { out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  return out;
}

const sameSegs = (a, b) => a.length === b.length && a.every((s, i) => s.every((v, j) => v === b[i][j]));

function relayout(segs, font, colmap) {
  if (colmap && colmap.size) {
    const moved = segs.map((s) => [s[0] + (colmap.get(s[0]) || 0), s[1], s[2], s[3]]);
    const [lo, hi] = ext(moved, font);
    if (lo >= COL_MIN && hi <= COL_MAX) return sameSegs(moved, segs) ? null : moved;
  }
  const [lo, hi] = ext(segs, font);
  if (lo >= COL_MIN && hi <= COL_MAX) return null;
  if (hi - lo <= COL_MAX - COL_MIN) {
    const d = lo < COL_MIN ? COL_MIN - lo : COL_MAX - hi;
    return segs.map((s) => [s[0] + d, s[1], s[2], s[3]]);
  }
  const blocks = [];
  for (const g of paragraphs(segs, font)) {
    const step = g.length > 1 ? g[1][1] - g[0][1] : font.kind === "big" ? 3 : 2;
    const [glo, ghi] = ext(g, font);
    let lines;
    if (glo >= COL_MIN && ghi <= COL_MAX) lines = g.map((s) => [s[0], s[2], s[3]]);
    else if (ghi - glo <= COL_MAX - COL_MIN) {
      const d = glo < COL_MIN ? COL_MIN - glo : COL_MAX - ghi;
      lines = g.map((s) => [s[0] + d, s[2], s[3]]);
    } else {
      const centred = new Set(g.map((s) => s[0])).size > 1 || font.kind === "big";
      const col = centred ? COL_MIN : Math.max(g[0][0], COL_MIN);
      const nw = wrap(g.map((s) => s[3]), COL_MAX - col + 1, font);
      lines = centred
        ? nw.map((t) => [COL_MIN + Math.floor((COL_MAX - COL_MIN + 1 - font.width(t)) / 2), g[0][2], t])
        : nw.map((t) => [col, g[0][2], t]);
    }
    blocks.push([lines, step, g[0][1], g[g.length - 1][1]]);
  }
  const stack = (compress) => {
    const rows = [], grow = [];
    for (const [lines, step, r0, r1] of blocks) {
      const st = compress ? font.h : step;
      const d = grow.reduce((a, [thr, gg]) => a + (r0 > thr ? gg : 0), 0);
      const rws = lines.map((_, i) => r0 + d + i * st);
      check(rws.length, "pun_text : paragraphe vide");
      const gg = rws[rws.length - 1] - (r1 + d);
      if (gg > 0) grow.push([r1, gg]);
      rows.push(...rws);
    }
    return rows;
  };
  let rows = stack(false);
  if (Math.max(...rows) + font.h - 1 > ROW_MAX) {
    let up = Math.max(...rows) + font.h - 1 - ROW_MAX;
    if (Math.min(...rows) - up < 0 && font.kind === "p8") {
      rows = stack(true);
      up = Math.max(Math.max(...rows) + font.h - 1 - ROW_MAX, 0);
      if (Math.min(...rows) - up < 0) throw new ValueError("trop de lignes");
    }
    rows = rows.map((r) => r - up);
  }
  const out = [];
  let k = 0;
  for (const [lines] of blocks) for (const [col, attr, t] of lines) out.push([col, rows[k++], attr, t]);
  return out;
}

function encode(segs) {
  const b = [];
  segs.forEach(([col, row, attr, t], i) => {
    for (const v of [col, row, attr]) { check(v >= 0 && v < 256, "pun_text : valeur hors octet"); b.push(v); }
    for (let j = 0; j < t.length; j++) b.push(t.charCodeAt(j));
    b.push(i < segs.length - 1 ? 0x2f : 0xff);
  });
  return b;
}

/** pun_text.main + assemble_text : prg (programme CPS1) -> octets de la table "text"
 *  placee a l'adresse base de la P ROM */
export function buildText(p, base) {
  const out = [];
  let pc = base;
  const even = () => { if (pc & 1) { out.push(0); pc++; } };
  even();
  for (const [tbase, codes, kind] of TABLES) {
    const font = new Font(p, kind);
    const n = u16(p, tbase) >> 1;
    const offs = [];
    for (let k = 0; k < n; k++) offs.push(u16(p, tbase + 2 * k));
    const uniq = [...new Set(offs)].sort((a, b) => a - b);
    let colmap = null;
    if (kind === "big") {
      const right = new Map();
      for (const o of uniq)
        for (const sg of parse(p, tbase + o))
          if (sg[1] > 2 && sg[1] <= ROW_MAX && strip(sg[3])) {
            const r = sg[0] + font.tw(sg[3]) - 1;
            right.set(sg[0], Math.max(right.get(sg[0]) || 0, r));
          }
      colmap = new Map();
      for (const [c, r] of right) {
        let d = c < COL_MIN ? COL_MIN - c : 0;
        if (r + d > COL_MAX) d = c + (COL_MAX - r) >= COL_MIN ? COL_MAX - r : d;
        colmap.set(c, d);
      }
    }
    const msgs = new Map();
    for (const o of uniq) {
      const a = tbase + o;
      const segs = parse(p, a);
      let raw = encode(segs), nw = null;
      const text = segs.map((s) => s[3]).join(" ");
      if (KEEP.has(a)) { /* laisse */ }
      else if (LAYOUTS.has(a)) nw = LAYOUTS.get(a).map(([c, r, t]) => [c, r, segs[0][2], t]);
      else if (segs.every((s) => s[1] <= 2) || TEST_WORDS.some((w) => text.includes(w))) { /* HUD, tests */ }
      else if (segs.some((s) => s[1] > ROW_MAX)) { /* defile */ }
      else {
        try { nw = relayout(segs, font, colmap); } catch (e) { if (!(e instanceof ValueError)) throw e; }
      }
      if (nw !== null) raw = encode(nw);
      msgs.set(o, raw);
    }
    // .word <label>_m<o> - <label> pour chaque entree, puis les messages
    const start = pc, pos = new Map();
    let q = start + 2 * offs.length;
    for (const [o, raw] of msgs) { pos.set(o, q); q += raw.length; }
    for (const o of offs) { const v = (pos.get(o) - start) & 0xffff; out.push(v >> 8, v & 0xff); pc += 2; }
    for (const raw of msgs.values()) { out.push(...raw); pc += raw.length; }
    even();
    for (const c of codes) check(((p[c] << 24) | (p[c + 1] << 16) | (p[c + 2] << 8) | p[c + 3]) >>> 0 === tbase, `reference ${c.toString(16)}`);
  }
  return Uint8Array.from(out);
}
