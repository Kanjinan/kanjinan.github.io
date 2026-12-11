// Legend of Hero Tonma NEO : petit assembleur 68000 (syntaxe GNU as, m68k-elf -m68000).
// Il ne connait que les formes produites par loht-trans.js (build/x86.s) et loht-gfx.js
// (build/gfx.s), et fait les memes choix que gas : addq/subq pour #1-8, (0,An) -> (An),
// adresses absolues courtes pour les petites constantes, sauts jbra/jbsr/jCC relaxes
// (court, mot, puis jmp/jsr absolu sur 68000). Les adresses des symboles exterieurs et des
// sections viennent du manifeste (carte de l'edition de liens de la build de reference).

const SZ = { b: 0, w: 1, l: 2 };
const COND = { t: 0, f: 1, hi: 2, ls: 3, cc: 4, cs: 5, ne: 6, eq: 7, vc: 8, vs: 9, pl: 10, mi: 11, ge: 12, lt: 13, gt: 14, le: 15 };

function splitOps(s) {
  const out = []; let depth = 0, cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) { out.push(cur.trim()); cur = ""; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const reg = (s) => {
  if (s === "%sp") return { t: "a", n: 7 };
  if (s === "%fp") return { t: "a", n: 6 };
  const m = /^%([da])([0-7])$/.exec(s);
  return m ? { t: m[1], n: +m[2] } : null;
};

/** expression : nombre, symbole, symbole+nombre */
function parseExpr(s) {
  s = s.trim();
  if (/^-?(0x[0-9a-f]+|\d+)$/i.test(s)) return { v: Number(s) };
  const m = /^([A-Za-z_.$][\w.$]*)\s*([+-]\s*(0x[0-9a-f]+|\d+))?$/i.exec(s);
  if (m) return { sym: m[1], v: m[2] ? Number(m[2].replace(/\s+/g, "")) : 0 };
  throw new Error("expression : " + s);
}

function parseOp(s) {
  if (s === "%sr") return { k: "sr" };
  if (s === "%ccr") return { k: "ccr" };
  const r = reg(s);
  if (r) return { k: r.t === "d" ? "dn" : "an", n: r.n };
  if (s[0] === "#") return { k: "imm", e: parseExpr(s.slice(1)) };
  let m;
  if ((m = /^\((%\w+)\)\+$/.exec(s))) return { k: "postinc", n: reg(m[1]).n };
  if ((m = /^-\((%\w+)\)$/.exec(s))) return { k: "predec", n: reg(m[1]).n };
  if ((m = /^\((.*)\)$/.exec(s))) {
    const parts = m[1].split(",").map((x) => x.trim());
    let disp = 0;
    if (!reg(parts[0])) disp = Number(parts.shift());
    const an = reg(parts[0]);
    if (!an || an.t !== "a") throw new Error("operande : " + s);
    if (parts.length === 1) return disp === 0 ? { k: "ind", n: an.n } : { k: "disp", n: an.n, d: disp };
    const xm = /^(%\w+)\.([wl])$/.exec(parts[1]);
    const x = reg(xm[1]);
    return { k: "index", n: an.n, d: disp, x, xl: xm[2] === "l" };
  }
  if (/^\d+[fb]$/.test(s)) return { k: "local", name: s };
  return { k: "abs", e: parseExpr(s) };
}

function regList(s) {
  let mask = 0;
  for (const part of s.split("/")) {
    const [a, b] = part.split("-").map(reg);
    const idx = (r) => (r.t === "d" ? 0 : 8) + r.n;
    for (let i = idx(a); i <= idx(b || a); i++) mask |= 1 << i;
  }
  return mask;
}

export function assemble(src, env) {
  const { syms = {}, bases = {}, incbin = () => { throw new Error("incbin"); } } = env;
  const sections = { text: [], rodata: [] };
  let sec = "text";
  const labels = new Map();            // nom -> {sec, item}
  const locals = [];                    // {name, sec, idx}
  const items = sections;
  const push = (it) => { it.sec = sec; items[sec].push(it); return it; };

  for (const raw of src.split("\n")) {
    let line = raw.replace(/\|.*$/, "").trim();
    if (!line) continue;
    let m;
    while ((m = /^([A-Za-z_.$][\w.$]*|\d+):\s*/.exec(line))) {
      const name = m[1];
      const it = push({ kind: "label", name });
      if (/^\d+$/.test(name)) locals.push({ name, sec, it });
      else labels.set(name, it);
      line = line.slice(m[0].length);
    }
    if (!line) continue;
    const sp = line.search(/\s/);
    const mn = sp < 0 ? line : line.slice(0, sp), rest = sp < 0 ? "" : line.slice(sp).trim();
    if (mn[0] === ".") {
      if (mn === ".text") sec = "text";
      else if (mn === ".section") sec = rest.startsWith(".rodata") ? "rodata" : (() => { throw new Error(rest); })();
      else if (mn === ".align") push({ kind: "align", n: Number(rest) });
      else if (mn === ".globl") { /* rien */ }
      else if (mn === ".word" || mn === ".long") push({ kind: "data", size: mn === ".word" ? 2 : 4, vals: splitOps(rest) });
      else if (mn === ".fill") { const [n, s, v] = rest.split(",").map(Number); push({ kind: "fill", n, s, v }); }
      else if (mn === ".incbin") { const d = incbin(JSON.parse(rest)); push({ kind: "bytes", d }); }
      else throw new Error("directive " + mn);
      continue;
    }
    push({ kind: "ins", mn, ops: splitOps(rest).map((o) => (/^%[ad]\d-/.test(o) || /^%[ad]\d\//.test(o) ? { k: "list", mask: regList(o) } : parseOp(o))) });
  }

  // etiquettes locales : nf / nb -> item
  for (const s of Object.keys(sections)) {
    const L = sections[s];
    for (let i = 0; i < L.length; i++) {
      const it = L[i];
      if (it.kind !== "ins") continue;
      for (const o of it.ops) {
        if (o.k !== "local") continue;
        const num = o.name.slice(0, -1), fwd = o.name.endsWith("f");
        let t = null;
        if (fwd) { for (let j = i + 1; j < L.length; j++) if (L[j].kind === "label" && L[j].name === num) { t = L[j]; break; } }
        else { for (let j = i - 1; j >= 0; j--) if (L[j].kind === "label" && L[j].name === num) { t = L[j]; break; } }
        if (!t) throw new Error("etiquette locale " + o.name);
        o.k = "lab"; o.it = t;
      }
      for (const o of it.ops) if (o.k === "abs" && o.e.sym && labels.has(o.e.sym) && labels.get(o.e.sym).sec === it.sec) { o.k = "lab"; o.it = labels.get(o.e.sym); o.off = o.e.v; }
    }
  }

  // tailles fixes et sauts relaxables
  const branch = (mn) => {
    if (mn === "jbra" || mn === "jra") return { unc: true, c: 0 };
    if (mn === "jbsr") return { unc: true, c: 1, call: true };
    if (mn[0] === "j" && mn.slice(1) in COND && mn !== "jmp") return { unc: false, c: COND[mn.slice(1)] };
    return null;
  };
  for (const s of Object.keys(sections)) for (const it of sections[s]) {
    if (it.kind !== "ins") continue;
    const b = branch(it.mn);
    if (b && it.ops[0].k === "lab") { it.br = b; it.state = 0; }
    else it.bytes = encode(it, () => 0, true).length * 2;
  }
  const sizeOf = (it, addr) => {
    switch (it.kind) {
      case "label": return 0;
      case "align": return (-addr) & (it.n - 1);            // m68k-elf : .align en octets
      case "data": return it.size * it.vals.length;
      case "fill": return it.n * it.s;
      case "bytes": return it.d.length;
      default: return it.br ? [2, 4, it.br.unc ? 6 : 8][it.state] : it.bytes;
    }
  };
  const layout = (s) => {
    let a = 0;
    for (const it of sections[s]) { it.addr = a; a += sizeOf(it, a); }
    return a;
  };
  for (;;) {
    let grew = false;
    layout("text");
    for (const it of sections.text) {
      if (!it.br || it.state === 2) continue;
      const disp = it.ops[0].it.addr - (it.addr + 2);
      const fits = it.state === 0 ? disp >= -128 && disp <= 127 && disp !== 0 : disp >= -32768 && disp <= 32767;
      if (!fits) { it.state++; grew = true; }
    }
    if (!grew) break;
  }
  const sizes = { text: layout("text"), rodata: layout("rodata") };

  const symAddr = (name) => {
    if (labels.has(name)) { const it = labels.get(name); return bases[it.sec] + it.addr; }
    if (!(name in syms)) throw new Error("symbole inconnu " + name);
    return syms[name];
  };
  const value = (e) => (e.sym ? symAddr(e.sym) : 0) + e.v;
  const evalData = (s) => {
    s = s.trim();
    let m;
    if ((m = /^\(([\w.$]+)-([\w.$]+)\)\/(\d+)$/.exec(s))) {
      const a = labels.get(m[1]), b = labels.get(m[2]);
      return Math.trunc((a.addr - b.addr) / Number(m[3]));
    }
    return value(parseExpr(s));
  };

  const out = {};
  for (const s of Object.keys(sections)) {
    const buf = new Uint8Array(sizes[s]), dv = new DataView(buf.buffer);
    for (const it of sections[s]) {
      if (it.kind === "data") {
        it.vals.forEach((v, i) => {
          const x = evalData(v);
          if (it.size === 2) dv.setUint16(it.addr + 2 * i, x & 0xffff); else dv.setUint32(it.addr + 4 * i, x >>> 0);
        });
      } else if (it.kind === "fill") {
        for (let i = 0; i < it.n; i++) { if (it.s === 2) dv.setUint16(it.addr + 2 * i, it.v); else buf[it.addr + i] = it.v; }
      } else if (it.kind === "bytes") buf.set(it.d, it.addr);
      else if (it.kind === "ins") {
        const words = it.br ? encodeBranch(it, bases[s]) : encode(it, (o) => (o.k === "lab" ? bases[s] + o.it.addr + (o.off || 0) : value(o.e)), false);
        if (words.length * 2 !== sizeOf(it, it.addr)) throw new Error("taille " + it.mn);
        words.forEach((w, i) => dv.setUint16(it.addr + 2 * i, w & 0xffff));
      }
    }
    out[s] = buf;
  }
  const lab = {};
  for (const [k, it] of labels) lab[k] = bases[it.sec] + it.addr;
  return { ...out, labels: lab };
}

function encodeBranch(it, base) {
  const t = it.ops[0].it.addr, disp = t - (it.addr + 2);
  const { unc, c, call } = it.br;
  const op = 0x6000 | (c << 8);
  if (it.state === 0) return [op | (disp & 0xff)];
  if (it.state === 1) return [op, disp & 0xffff];
  const abs = base + t;
  if (unc) return [call ? 0x4eb9 : 0x4ef9, abs >>> 16, abs & 0xffff];
  return [0x6000 | ((c ^ 1) << 8) | 6, 0x4ef9, abs >>> 16, abs & 0xffff];
}

/** -> mots ; addrOf(operande) donne la valeur d'une adresse absolue (0 au premier passage) */
function encode(it, addrOf, sizing) {
  const full = it.mn;
  let [mn, sfx] = full.split(".");
  const size = sfx ? SZ[sfx] : 1;
  const ops = it.ops;

  // mode / registre / extensions d'une operande
  const ea = (o, sz = size) => {
    switch (o.k) {
      case "dn": return [0, o.n, []];
      case "an": return [1, o.n, []];
      case "ind": return [2, o.n, []];
      case "postinc": return [3, o.n, []];
      case "predec": return [4, o.n, []];
      case "disp": return [5, o.n, [o.d & 0xffff]];
      case "index": return [6, o.n, [((o.x.t === "a" ? 1 : 0) << 15) | (o.x.n << 12) | ((o.xl ? 1 : 0) << 11) | (o.d & 0xff)]];
      case "abs": case "lab": {
        if (o.k === "abs" && !o.e.sym && o.e.v >= -0x8000 && o.e.v <= 0x7fff) return [7, 0, [o.e.v & 0xffff]];
        const v = sizing ? 0 : addrOf(o);
        return [7, 1, [(v >>> 16) & 0xffff, v & 0xffff]];
      }
      case "imm": {
        const v = sizing ? 0 : (o.e.sym ? addrOf(o) : o.e.v);
        if (sz === 2) return [7, 4, [(v >>> 16) & 0xffff, v & 0xffff]];
        return [7, 4, [sz === 0 ? v & 0xff : v & 0xffff]];
      }
      default: throw new Error("mode " + o.k + " dans " + full);
    }
  };
  const eaBits = (e) => (e[0] << 3) | e[1];
  const one = (base, o, sz) => { const e = ea(o, sz); return [base | eaBits(e), ...e[2]]; };
  const [a, b] = ops;
  const isImm = (o) => o && o.k === "imm";

  // saut relaxable vers un symbole exterieur : forme longue d'emblee (comme gas)
  if (mn === "jbsr" || mn === "jbra" || mn === "jra" || (mn[0] === "j" && mn.slice(1) in COND)) {
    const v = sizing ? 0 : addrOf(a);
    if (mn === "jbsr") return [0x4eb9, v >>> 16, v & 0xffff];
    if (mn === "jbra" || mn === "jra") return [0x4ef9, v >>> 16, v & 0xffff];
    return [0x6000 | ((COND[mn.slice(1)] ^ 1) << 8) | 6, 0x4ef9, v >>> 16, v & 0xffff];
  }

  switch (mn) {
    case "nop": return [0x4e71];
    case "rts": return [0x4e75];
    case "move": {
      if (b.k === "ccr") return one(0x44c0, a, 1);
      if (a.k === "sr") return one(0x40c0, b, 1);
      if (b.k === "sr") return one(0x46c0, a, 1);
      const s = ea(a), d = ea(b);
      const code = size === 0 ? 0x1000 : size === 1 ? 0x3000 : 0x2000;
      if (b.k === "an") return [code | (b.n << 9) | 0x40 | eaBits(s), ...s[2]];
      return [code | (d[1] << 9) | (d[0] << 6) | eaBits(s), ...s[2], ...d[2]];
    }
    case "movea": {
      const s = ea(a);
      return [(size === 2 ? 0x2000 : 0x3000) | (b.n << 9) | 0x40 | eaBits(s), ...s[2]];
    }
    case "moveq": return [0x7000 | (b.n << 9) | (a.e.v & 0xff)];
    case "movem": {
      if (a.k === "list" || a.k === "dn" || a.k === "an") {        // registres -> memoire
        let mask = a.k === "list" ? a.mask : 1 << ((a.k === "dn" ? 0 : 8) + a.n);
        if (b.k === "predec") { let r = 0; for (let i = 0; i < 16; i++) if (mask & (1 << i)) r |= 1 << (15 - i); mask = r; }
        const e = ea(b);
        return [0x4880 | (size === 2 ? 0x40 : 0) | eaBits(e), mask, ...e[2]];
      }
      const mask = b.k === "list" ? b.mask : 1 << ((b.k === "dn" ? 0 : 8) + b.n);
      const e = ea(a);
      return [0x4c80 | (size === 2 ? 0x40 : 0) | eaBits(e), mask, ...e[2]];
    }
    case "lea": { const e = ea(a); return [0x41c0 | (b.n << 9) | eaBits(e), ...e[2]]; }
    case "pea": return one(0x4840, a, 2);
    case "clr": return one(0x4200 | (size << 6), a);
    case "neg": return one(0x4400 | (size << 6), a);
    case "not": return one(0x4600 | (size << 6), a);
    case "tst": return one(0x4a00 | (size << 6), a);
    case "ext": return [(size === 2 ? 0x48c0 : 0x4880) | a.n];
    case "swap": return [0x4840 | a.n];
    case "jsr": return one(0x4e80, a, 2);
    case "jmp": return one(0x4ec0, a, 2);
    case "exg": return [0xc140 | (a.n << 9) | b.n];
    case "abcd": return [0xc100 | (b.n << 9) | a.n];
    case "sbcd": return [0x8100 | (b.n << 9) | a.n];
    case "addx": return [0xd100 | (b.n << 9) | (size << 6) | a.n];
    case "subx": return [0x9100 | (b.n << 9) | (size << 6) | a.n];
    case "mulu": { const e = ea(a, 1); return [0xc0c0 | (b.n << 9) | eaBits(e), ...e[2]]; }
    case "divu": { const e = ea(a, 1); return [0x80c0 | (b.n << 9) | eaBits(e), ...e[2]]; }
    case "addq": case "subq":
      return one((mn === "addq" ? 0x5000 : 0x5100) | ((a.e.v & 7) << 9) | (size << 6), b);
    case "adda": case "suba": {
      const e = ea(a, size);
      return [(mn === "adda" ? 0xd000 : 0x9000) | (b.n << 9) | (size === 2 ? 0x1c0 : 0xc0) | eaBits(e), ...e[2]];
    }
    case "add": case "sub": case "and": case "or": case "eor": case "cmp": {
      if (isImm(a)) {
        const v = a.e.v;
        if ((mn === "add" || mn === "sub") && !a.e.sym && v >= 1 && v <= 8 && b.k !== "an")
          return one((mn === "add" ? 0x5000 : 0x5100) | ((v & 7) << 9) | (size << 6), b);
        if (b.k === "ccr") return [{ and: 0x023c, or: 0x003c, eor: 0x0a3c }[mn], v & 0xff];
        const base = { or: 0x0000, and: 0x0200, sub: 0x0400, add: 0x0600, eor: 0x0a00, cmp: 0x0c00 }[mn];
        const s = ea(a), d = ea(b);
        return [base | (size << 6) | eaBits(d), ...s[2], ...d[2]];
      }
      const hi = { or: 0x8000, sub: 0x9000, cmp: 0xb000, eor: 0xb000, and: 0xc000, add: 0xd000 }[mn];
      if (mn === "eor" || (b.k !== "dn")) {          // Dn -> ea
        const d = ea(b);
        return [hi | (a.n << 9) | ((4 + size) << 6) | eaBits(d), ...d[2]];
      }
      const s = ea(a);                                  // ea -> Dn
      return [hi | (b.n << 9) | (size << 6) | eaBits(s), ...s[2]];
    }
    case "btst": case "bchg": case "bclr": case "bset": {
      const k = { btst: 0, bchg: 1, bclr: 2, bset: 3 }[mn];
      if (isImm(a)) { const d = ea(b); return [0x0800 | (k << 6) | eaBits(d), a.e.v & 0xff, ...d[2]]; }
      const d = ea(b); return [0x0100 | (a.n << 9) | (k << 6) | eaBits(d), ...d[2]];
    }
    case "asl": case "asr": case "lsl": case "lsr": case "roxl": case "roxr": case "rol": case "ror": {
      const type = { as: 0, ls: 1, rox: 2, ro: 3 }[mn.slice(0, -1)], dr = mn.endsWith("l") ? 1 : 0;
      if (!b) { const e = ea(a); return [0xe0c0 | (type << 9) | (dr << 8) | eaBits(e), ...e[2]]; }
      if (isImm(a)) return [0xe000 | ((a.e.v & 7) << 9) | (dr << 8) | (size << 6) | (type << 3) | b.n];
      return [0xe000 | (a.n << 9) | (dr << 8) | (size << 6) | 0x20 | (type << 3) | b.n];
    }
    default: throw new Error("instruction " + full);
  }
}
