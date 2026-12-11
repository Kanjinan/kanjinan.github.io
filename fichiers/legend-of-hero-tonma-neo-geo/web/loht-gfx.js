// Legend of Hero Tonma NEO : graphismes dans le navigateur.
// Traduction fidele de tools/build_gfx.py, tools/m72.py (Planar) et tools/neo.py (encode_tile) :
// C ROM (sprites M72, quarts 16x16 des blocs de decor, palettes combinees par scene), S ROM
// (police et HUD M72 + sfix.sfix du BIOS du joueur) et texte de build/gfx.s (tables 68000).
// Les tuiles du logo NK (ajout du portage) viennent du dossier de l'outil.

const SPR0 = 0x100, SEGLO = 0x4000, SEGHI = 0x6c0a, COMP0 = 32;

// _SP[k][octet] : 8 pixels, bit fort d'abord, decales du plan k
const _SP = [0, 1, 2, 3].map((k) => Array.from({ length: 256 }, (_, b) => Array.from({ length: 8 }, (_, i) => ((b >> (7 - i)) & 1) << k)));

class Planar {
  constructor(planes, size) { this.planes = planes; this.size = size; this.stride = size === 8 ? 8 : 32; this.count = Math.floor(planes[0].length / this.stride); }
  px(n) {
    const s = this.size, out = new Array(s * s).fill(0), b = (n % this.count) * this.stride;
    this.planes.forEach((p, k) => {
      for (let h = 0; h < s / 8; h++) for (let y = 0; y < s; y++) {
        const o = y * s + h * 8, bits = _SP[k][p[s === 16 ? b + h * 16 + y : b + y]];
        for (let i = 0; i < 8; i++) out[o + i] |= bits[i];
      }
    });
    return out;
  }
}

/** neo.encode_tile : 16x16 -> (C1 64 octets, C2 64 octets) */
function encodeTile(px, c1, c2, at) {
  let pos = at;
  for (const [xo, yo] of [[8, 0], [8, 8], [0, 0], [0, 8]]) {
    for (let row = 0; row < 8; row++) {
      const p = [0, 0, 0, 0];
      for (let i = 0; i < 8; i++) {
        const v = px[(yo + row) * 16 + xo + i];
        for (let k = 0; k < 4; k++) if ((v >> k) & 1) p[k] |= 1 << i;
      }
      c1[pos] = p[0]; c1[pos + 1] = p[1]; c2[pos] = p[2]; c2[pos + 1] = p[3];
      pos += 2;
    }
  }
}

const dist = (a, b) => {
  const d0 = (a >> 16) - (b >> 16), d1 = ((a >> 8) & 255) - ((b >> 8) & 255), d2 = (a & 255) - (b & 255);
  return d0 * d0 + d1 * d1 + d2 * d2;
};
const setKey = (s) => [...s].sort((a, b) => a - b).join(",");
const cmpList = (a, b) => { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i]; return a.length - b.length; };
const isSubset = (a, b) => { for (const x of a) if (!b.has(x)) return false; return true; };
const inc = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);
/** Counter.most_common() : tri stable par compte decroissant */
const mostCommon = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]);

/** pack(sets) : jeux de couleurs -> palettes d'au plus 15 couleurs */
function pack(sets) {
  const bins = [];
  const L = [...sets].sort((a, b) => (b.size - a.size) || cmpList([...a].sort((x, y) => x - y), [...b].sort((x, y) => x - y)));
  for (const st of L) {
    let best = null;
    bins.forEach((c, i) => {
      let add = 0; for (const x of st) if (!c.has(x)) add++;
      if (c.size + add <= 15) {
        const sc = [add, c.size];
        if (best === null || sc[0] < best[0][0] || (sc[0] === best[0][0] && sc[1] < best[0][1])) best = [sc, i];
      }
    });
    if (best && (best[0][0] < st.size || best[0][0] === 0)) for (const x of st) bins[best[1]].add(x);
    else bins.push(new Set(st));
  }
  return bins;
}

/** M : espace V30 (m72.maincpu), roms : fichiers du romset, sfix : BIOS, logoTiles : nibbles du logo
 *  -> {c1, c2, s1, gfxText, romX86, ramBoot} */
export function buildGfx(M, roms, sfix, logoTiles) {
  const W = (a) => M[a] | (M[a + 1] << 8);
  const rd = (n) => roms[n];
  const T1 = new Planar([21, 22, 20, 23].map((n) => rd(`tom_m${n}.ic${n}`)), 8);
  const T2 = new Planar([26, 27, 25, 24].map((n) => rd(`tom_m${n}.ic${n}`)), 8);
  const SP = new Planar([53, 51, 49, 47].map((n) => rd(`tom_m${n}.ic${n}`)), 16);
  const range = (a, b, s = 1) => { const r = []; for (let i = a; i < b; i += s) r.push(i); return r; };
  const HUD = range(0, 12).map((k) => W(0x22904 + 2 * k));
  const LST = (t, n) => {
    const out = [];
    for (const p of range(0, n).map((i) => W(0x20000 + t + 2 * i)))
      for (let k = 0; k < M[0x20000 + p] * M[0x20001 + p]; k++) out.push(W(0x20000 + p + 2 + 2 * k));
    return out;
  };
  const RNG = (...rs) => { const out = []; for (const [a, b] of rs) for (let k = a; k < b; k += 2) out.push(W(0x30000 + k)); return out; };
  const SCR = (p) => RNG([p, p + 0xc0]);
  const SC = [
    [[...HUD, ...RNG([0x30d0, 0x3c80])], RNG([0x3c80, 0x4200])],
    [HUD, RNG([0x4200, 0x49a8])],
    [[...HUD, ...RNG([0x49a8, 0x5660])], RNG([0x5660, 0x6210])],
    [HUD, RNG([0x6210, 0x69b8])],
    [HUD, RNG([0x69b8, 0x77f0])],
    [HUD, RNG([0x77f0, 0x8628])],
    [HUD, RNG([0x8628, 0x8788])],
    [[...SCR(0x8848), ...SCR(0x8a88)], RNG([0x8b48, 0x8b88])],
    [[...SCR(0x8788), ...LST(0x28de, 7)], []],
    [[...SCR(0x8908), ...SCR(0x89c8), ...LST(0x28ec, 11)], []],
  ].map(([a, b]) => [[...a, 0x4000], [...b, 0x4000]]);

  const rgb = (scene, key) => {
    const pal = key >> 4, pen = key & 15;
    const n = (M[0x33000 + 16 * scene + pal] - 0x10) & 0x7f, a = 0x31800 + 48 * n + 3 * pen;
    return (M[a] << 16) | (M[a + 1] << 8) | M[a + 2];
  };
  const cache = new Map();
  const cell = (l, code) => {
    const k = (l << 20) | code;
    if (!cache.has(k)) {
      let p = (l === 1 ? T1 : T2).px(code & 0x3fff);
      if (code & 0x4000) p = range(0, 64).map((i) => p[(i >> 3) * 8 + 7 - (i & 7)]);
      if (code & 0x8000) p = range(0, 64).map((i) => p[(7 - (i >> 3)) * 8 + (i & 7)]);
      cache.set(k, p);
    }
    return cache.get(k);
  };
  /** -> [256 cles (pal << 4 | pen), 256 booleens devant les sprites] */
  const quad = (l, seg, q) => {
    const px = new Array(256), fr = new Array(256).fill(false);
    for (const yy of [0, 1]) for (const xx of [0, 1]) {
      const a = seg * 16 + ((((q >> 1) * 2 + yy) * 4 + (q & 1) * 2 + xx) * 3);
      const code = W(a), at = M[a + 2];
      const p = cell(l, code);
      const pr = at & 0x80 ? 2 : (at & 0x40 ? 1 : 0);
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        const v = p[y * 8 + x], i = (yy * 8 + y) * 16 + xx * 8 + x;
        px[i] = ((at & 15) << 4) | v;
        fr[i] = (pr === 2 && v !== 0) || (pr === 1 && v >= 8);
      }
    }
    return [px, fr];
  };

  const tiles = [new Array(256).fill(0)], tindex = new Map([[String.fromCharCode(...tiles[0]), 0]]);
  const tile = (p) => {
    const k = String.fromCharCode(...p);
    if (!tindex.has(k)) { tindex.set(k, tiles.length); tiles.push(p); }
    return tindex.get(k);
  };
  const spr = range(0, SP.count).map((n) => SP.px(n));
  const base = SPR0 + spr.length;
  const segset = new Set();
  for (const sc of SC) for (const L of sc) for (const x of L) if (x >= SEGLO && x < SEGHI) segset.add(x);
  const allseg = [...segset].sort((a, b) => a - b);
  const segid = new Map(allseg.map((x, i) => [x, i + 1]));
  const info = new Map(), comps = [], backs = [];

  SC.forEach((lay, sc) => {
    const rep = new Map(), prep = [], need = new Map(), needSets = new Map(), bg0 = new Map();
    for (const l of [1, 2]) {
      const segs = [...new Set(lay[l - 1].filter((x) => segid.has(x)))].sort((a, b) => a - b);
      for (const seg of segs) for (let q = 0; q < 4; q++) {
        const [px, fr] = quad(l, seg, q);
        let used = new Map();
        for (const k of px) inc(used, k);
        if (l === 1) used = new Map([...used].filter(([k]) => k & 15));
        else for (const [k, n] of used) if ((k & 15) === 0) inc(bg0, k, n);
        const pals = new Set([...used.keys()].map((k) => k >> 4));
        const zero = l === 2 && [...used.keys()].some((k) => (k & 15) === 0);
        if (pals.size <= 1 && !zero) { prep.push([l, seg, q, px, fr, pals, null]); continue; }
        const col = new Map();
        for (const [k, n] of used) inc(col, rgb(sc, k), n);
        for (const k of [...used.keys()].sort((a, b) => (((a & 15) === 0) - ((b & 15) === 0)) || a - b))
          if (!rep.has(rgb(sc, k))) rep.set(rgb(sc, k), k);
        const order = mostCommon(col).map(([c]) => c);
        const mp = new Map(order.map((c) => [c, c]));
        if (order.length > 15) for (const c of order.slice(15)) {
          let bestc = order[0], bd = dist(order[0], c);
          for (const d of order.slice(1, 15)) { const dd = dist(d, c); if (dd < bd) { bd = dd; bestc = d; } }
          mp.set(c, bestc);
        }
        const st = new Set(mp.values()), key = setKey(st);
        inc(need, key); needSets.set(key, st);
        prep.push([l, seg, q, px, fr, pals, [used, mp]]);
      }
    }
    let bins = pack([...need.keys()].map((k) => needSets.get(k)));
    if (COMP0 + bins.length > 254) {
      need.clear();
      prep.forEach((r, i) => {
        const [l, seg, q, px, fr, pals, cm] = r;
        if (cm && pals.size === 1) prep[i] = [l, seg, q, px, fr, pals, null];
        else if (cm) { const st = new Set(cm[1].values()), key = setKey(st); inc(need, key); needSets.set(key, st); }
      });
      bins = pack([...need.keys()].map((k) => needSets.get(k)));
    }
    while (COMP0 + bins.length > 254) {
      let small = 0, sv = Infinity;
      bins.forEach((b, i) => {
        let s = 0; for (const [k, n] of need) if (isSubset(needSets.get(k), b)) s += n;
        if (s < sv) { sv = s; small = i; }
      });
      bins.splice(small, 1);
    }
    const sortedBins = bins.map((b) => [...b].sort((x, y) => x - y));
    const pos = sortedBins.map((b) => new Map(b.map((c, i) => [c, i + 1])));
    const ccache = new Map();
    const choose = (st) => {
      const key = setKey(st);
      if (!ccache.has(key)) {
        let ok = -1;
        for (let i = 0; i < bins.length; i++) if (isSubset(st, bins[i])) { ok = i; break; }
        if (ok < 0) {
          let bv = Infinity;
          bins.forEach((b, i) => {
            let s = 0;
            for (const c of st) { let m = Infinity; for (const d of b) m = Math.min(m, dist(c, d)); s += m; }
            if (s < bv) { bv = s; ok = i; }
          });
        }
        ccache.set(key, ok);
      }
      return ccache.get(key);
    };
    for (const [l, seg, q, px, fr, pals, cm] of prep) {
      let pal, p;
      if (cm === null) { pal = pals.size ? [...pals][0] : 0; p = px.map((k) => k & 15); }
      else {
        const st = new Set(cm[1].values()), k = choose(st); pal = COMP0 + k;
        const tr = new Map();
        for (const key of cm[0].keys()) {
          const c = cm[1].get(rgb(sc, key));
          if (!pos[k].has(c)) throw new Error("couleur hors palette");
          tr.set(key, pos[k].get(c));
        }
        p = px.map((x) => tr.get(x) || 0);
      }
      const f = p.map((v, i) => (fr[i] ? v : 0));
      const t = tile(p), ft = f.some((v) => v) ? tile(f) : 0;
      const ik = `${sc},${l},${seg}`;
      if (!info.has(ik)) info.set(ik, { sc, l, seg, v: [null, null, null, null] });
      info.get(ik).v[q] = [t, pal, ft];
    }
    comps[sc] = sortedBins.map((b) => b.map((c) => rep.get(c)));
    let bk = 0, bn = -1;
    for (const [k, n] of bg0) if (n > bn) { bn = n; bk = k; }
    backs[sc] = bk;
  });

  // logo NK : tuiles ajoutees a la banque du decor (meme ordre que build_logo.logo)
  for (let t = 0; t < logoTiles.length / 128; t++) {
    const p = new Array(256);
    for (let i = 0; i < 128; i++) { const b = logoTiles[t * 128 + i]; p[2 * i] = b >> 4; p[2 * i + 1] = b & 15; }
    tile(p);
  }

  // C ROM
  const nall = SPR0 + spr.length + tiles.length;
  let size = 0x100000;
  while (size < nall * 64) size *= 2;
  const c1 = new Uint8Array(size), c2 = new Uint8Array(size);
  const put = (i, t) => { if (t.some((v) => v)) encodeTile(t, c1, c2, i * 64); };
  spr.forEach((t, i) => put(SPR0 + i, t));
  tiles.forEach((t, i) => put(SPR0 + spr.length + i, t));

  // S ROM
  const s1 = new Uint8Array(0x20000);
  s1.set(sfix.subarray(0, 0x20000));
  const sput = (slot, p) => {
    const o = slot * 32;
    for (let y = 0; y < 8; y++) for (const [k, x] of [[16, 0], [24, 2], [0, 4], [8, 6]]) s1[o + k + y] = p[y * 8 + x] | (p[y * 8 + x + 1] << 4);
  };
  const clear = (p, stone = [2, 3, 4, 5, 6]) => {
    const q = p.map((v) => (stone.includes(v) ? 0 : v));
    const keep = (x, y) => x >= 0 && x < 8 && y >= 0 && y < 8 && q[y * 8 + x] !== 0 && q[y * 8 + x] !== 7;
    return q.map((v, i) => {
      if (v !== 7) return v;
      for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) if (keep((i % 8) + dx, Math.floor(i / 8) + dy)) return v;
      return 0;
    });
  };
  for (let n = 0; n < 0x400; n++) { const p = T1.px(n); sput(0x400 + n, p); sput(0x800 + n, clear(p)); }
  for (let n = 0; n < 0x100; n++) { sput(0xc00 + n, clear(T1.px(0x1000 + n))); sput(0xd00 + n, clear(T1.px(0x1800 + n), [3, 4])); }

  // tables (texte de build/gfx.s)
  const recs = [new Array(12).fill(0)], rmap = new Map([[recs[0].join(","), 0]]);
  const idx = new Map();
  for (let sc = 0; sc < SC.length; sc++) for (const l of [1, 2]) idx.set(`${sc},${l}`, new Array(allseg.length + 1).fill(0));
  const infos = [...info.values()].sort((a, b) => a.sc - b.sc || a.l - b.l || a.seg - b.seg);
  for (const { sc, l, seg, v } of infos) {
    const r = [];
    for (const [t, pal, ft] of v) r.push(t ? base + t : 0, pal << 8, ft ? base + ft : 0);
    const k = r.join(",");
    if (!rmap.has(k)) { rmap.set(k, recs.length); recs.push(r); }
    idx.get(`${sc},${l}`)[segid.get(seg)] = rmap.get(k);
  }
  const o = ["| genere par tools/build_gfx.py", "    .section .rodata", "    .align 2", "    .globl gfx_segid,gfx_blk,gfx_scenes,ram_boot"];
  const words = (L) => { const out = []; for (let i = 0; i < L.length; i += 32) out.push("    .word " + L.slice(i, i + 32).join(",")); return out; };
  o.push("gfx_segid:", ...words(range(SEGLO, SEGHI).map((x) => segid.get(x) || 0)));
  o.push("gfx_scenes:");
  for (let sc = 0; sc < SC.length; sc++) o.push(`    .long gfx_i${sc}_1,gfx_i${sc}_2,gfx_c${sc},gfx_v${sc}`);
  for (const [k, L] of idx) { const [sc, l] = k.split(","); o.push(`gfx_i${sc}_${l}:`, ...words(L)); }
  for (let sc = 0; sc < SC.length; sc++) {
    const inv = range(0, 16).map(() => []);
    comps[sc].forEach((c, j) => c.forEach((key, i) => { inv[key >> 4].push(((COMP0 + j) * 16 + 1 + i) * 2, key * 2); }));
    const start = [0];
    for (const L of inv) start.push(start[start.length - 1] + L.length / 2);
    o.push(`gfx_v${sc}:`, ...words([...start, ...inv.flat()]));
  }
  for (let sc = 0; sc < SC.length; sc++) {
    o.push(`gfx_c${sc}:`, ...words([comps[sc].length, backs[sc] * 2]));
    for (const c of comps[sc]) o.push(...words([...c.map((k) => k * 2), ...new Array(15 - c.length).fill(0xffff)]));
  }
  o.push("gfx_blk:", ...words(recs.flat()));
  o.push("    .align 2", 'ram_boot: .incbin "build/ram_boot.bin"');
  const romX86 = M.slice(0, 0x80000);
  for (let i = 0; i < romX86.length; i += 2) { const t = romX86[i]; romX86[i] = romX86[i + 1]; romX86[i + 1] = t; }
  return { c1, c2, s1, gfxText: o.join("\n") + "\n", romX86 };
}
