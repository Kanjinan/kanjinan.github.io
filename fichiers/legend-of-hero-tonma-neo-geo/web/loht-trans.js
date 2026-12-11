// Legend of Hero Tonma NEO : recompilation statique V30 -> 68000, dans le navigateur.
// Traduction fidele de tools/v30.py, tools/disc.py et tools/trans.py du projet : le programme
// V30 du joueur (ses propres fichiers) est traduit ici, puis assemble par loht-asm.js.
// Seules des adresses (traces, crochets) viennent du manifeste ; aucune donnee du jeu.

export class Bad extends Error {}
const K = (o, k) => { if (!(k in o)) throw new Bad("cle " + k); return o[k]; };   // KeyError de Python
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// --- v30.py ------------------------------------------------------------------------------------
const SR = ["es", "cs", "ss", "ds"];
const CC = ["o", "no", "b", "ae", "e", "ne", "be", "a", "s", "ns", "p", "np", "l", "ge", "le", "g"];
const MRM = [["bx", "si"], ["bx", "di"], ["bp", "si"], ["bp", "di"], ["si", null], ["di", null], ["bp", null], ["bx", null]];
const ALU = ["add", "or", "adc", "sbb", "and", "sub", "xor", "cmp"];
const SHF = ["rol", "ror", "rcl", "rcr", "shl", "shr", "shl", "sar"];

export function decode(mem, seg, off) {
  const I = { ea: (seg * 16 + off) & 0xfffff, seg, off, n: 0, op: "", a: [], w: 1, rep: "", tgt: null };
  let p = I.ea;
  const u8 = () => mem[p++];
  const s8 = () => { const v = u8(); return v > 127 ? v - 256 : v; };
  const u16 = () => { const v = u8(); return v | (u8() << 8); };
  let so = null;
  const modrm = (w) => {
    const m = u8(), mod = m >> 6, reg = (m >> 3) & 7, rm = m & 7;
    if (mod === 3) return [reg, [w ? "r16" : "r8", rm]];
    if (mod === 0 && rm === 6) return [reg, ["m", so || "ds", null, null, u16(), w]];
    const [b, x] = MRM[rm];
    const d = mod === 0 ? 0 : (mod === 1 ? s8() & 0xffff : u16());
    return [reg, ["m", so || (b === "bp" ? "ss" : "ds"), b, x, d, w]];
  };
  const rg = (w, r) => [w ? "r16" : "r8", r];
  const rel = (v) => [seg, ((p - I.ea) + off + v) & 0xffff];
  const fin = (op, a = [], w = 1, tgt = null) => {
    I.op = op; I.a = [...a]; I.w = w; I.tgt = tgt; I.n = p - I.ea;
    return I;
  };
  let o;
  for (;;) {
    o = u8();
    if (o === 0x26 || o === 0x2e || o === 0x36 || o === 0x3e) { so = SR[(o >> 3) & 3]; continue; }
    if (o === 0xf2 || o === 0xf3) { I.rep = o === 0xf2 ? "repne" : "rep"; continue; }
    break;
  }
  let w = o & 1;
  if (o < 0x40 && (o & 7) < 6) {
    const op = ALU[o >> 3], k = o & 7;
    if (k < 4) {
      let [r, m] = modrm(w); r = rg(w, r);
      return fin(op, k < 2 ? [m, r] : [r, m], w);
    }
    return fin(op, [rg(w, 0), ["i", w ? u16() : u8()]], w);
  }
  if ([0x06, 0x0e, 0x16, 0x1e].includes(o)) return fin("push", [["sr", o >> 3]]);
  if ([0x07, 0x17, 0x1f].includes(o)) return fin("pop", [["sr", o >> 3]]);
  if (o === 0x0f) {
    const o2 = u8();
    if (o2 >= 0x10 && o2 <= 0x1f) {
      w = o2 & 1; const op = ["test1", "clr1", "set1", "not1"][(o2 >> 1) & 3];
      const [, m] = modrm(w);
      const b = o2 < 0x18 ? ["r8", 1] : ["i", u8() & (w ? 15 : 7)];
      return fin(op, [m, b], w);
    }
    if (o2 === 0x20 || o2 === 0x22 || o2 === 0x26) return fin({ 0x20: "add4s", 0x22: "sub4s", 0x26: "cmp4s" }[o2]);
    throw new Bad("0f " + o2);
  }
  if ([0x27, 0x2f, 0x37, 0x3f].includes(o)) return fin({ 0x27: "daa", 0x2f: "das", 0x37: "aaa", 0x3f: "aas" }[o]);
  if (o >= 0x40 && o < 0x60) return fin(["inc", "dec", "push", "pop"][(o - 0x40) >> 3], [["r16", o & 7]]);
  if (o === 0x60) return fin("pusha");
  if (o === 0x61) return fin("popa");
  if (o === 0x68) return fin("push", [["i", u16()]]);
  if (o === 0x6a) return fin("push", [["i", s8() & 0xffff]]);
  if (o === 0x69 || o === 0x6b) {
    const [r, m] = modrm(1);
    return fin("imul3", [["r16", r], m, ["i", o === 0x69 ? u16() : s8() & 0xffff]]);
  }
  if (o >= 0x70 && o < 0x80) { const d = s8(); return fin("j" + CC[o & 15], [], 1, rel(d)); }
  if (o >= 0x80 && o <= 0x83) {
    const [r, m] = modrm(w);
    const v = o === 0x81 ? u16() : (o === 0x83 ? s8() & 0xffff : u8());
    return fin(ALU[r], [m, ["i", v]], w);
  }
  if (o === 0x84 || o === 0x85) { const [r, m] = modrm(w); return fin("test", [m, rg(w, r)], w); }
  if (o === 0x86 || o === 0x87) { const [r, m] = modrm(w); return fin("xchg", [m, rg(w, r)], w); }
  if (o >= 0x88 && o <= 0x8b) {
    let [r, m] = modrm(w); r = rg(w, r);
    return fin("mov", o < 0x8a ? [m, r] : [r, m], w);
  }
  if (o === 0x8c) {
    const [r, m] = modrm(1);
    if (r > 3) throw new Bad("8c");
    return fin("mov", [m, ["sr", r]]);
  }
  if (o === 0x8e) {
    const [r, m] = modrm(1);
    if (r > 3) throw new Bad("8e");
    return fin("mov", [["sr", r], m]);
  }
  if (o === 0x8d) {
    const [r, m] = modrm(1);
    if (m[0] !== "m") throw new Bad("lea");
    return fin("lea", [["r16", r], m]);
  }
  if (o === 0x8f) { const [, m] = modrm(1); return fin("pop", [m]); }
  if (o === 0x90) return fin("nop");
  if (o >= 0x91 && o < 0x98) return fin("xchg", [["r16", 0], ["r16", o & 7]]);
  if (o === 0x98) return fin("cbw");
  if (o === 0x99) return fin("cwd");
  if (o === 0x9a) { const a = u16(), s = u16(); return fin("callf", [], 1, [s, a]); }
  if (o === 0x9b) return fin("nop");
  if (o === 0x9c) return fin("pushf");
  if (o === 0x9d) return fin("popf");
  if (o >= 0xa0 && o <= 0xa3) {
    const m = ["m", so || "ds", null, null, u16(), w], r = rg(w, 0);
    return fin("mov", o < 0xa2 ? [r, m] : [m, r], w);
  }
  if (o === 0xa4 || o === 0xa5) return fin("movs", [["sr", SR.indexOf(so || "ds")]], w);
  if (o === 0xa6 || o === 0xa7) return fin("cmps", [["sr", SR.indexOf(so || "ds")]], w);
  if (o === 0xa8 || o === 0xa9) return fin("test", [rg(w, 0), ["i", w ? u16() : u8()]], w);
  if (o === 0xaa || o === 0xab) return fin("stos", [], w);
  if (o === 0xac || o === 0xad) return fin("lods", [["sr", SR.indexOf(so || "ds")]], w);
  if (o === 0xae || o === 0xaf) return fin("scas", [], w);
  if (o >= 0xb0 && o < 0xb8) return fin("mov", [["r8", o & 7], ["i", u8()]], 0);
  if (o >= 0xb8 && o < 0xc0) return fin("mov", [["r16", o & 7], ["i", u16()]], 1);
  if ([0xc0, 0xc1, 0xd0, 0xd1, 0xd2, 0xd3].includes(o)) {
    const [r, m] = modrm(w);
    const c = o < 0xd0 ? ["i", u8()] : (o < 0xd2 ? ["i", 1] : ["r8", 1]);
    return fin(SHF[r], [m, c], w);
  }
  if (o === 0xc2) return fin("ret", [["i", u16()]]);
  if (o === 0xc3) return fin("ret");
  if (o === 0xc4 || o === 0xc5) {
    const [r, m] = modrm(1);
    if (m[0] !== "m") throw new Bad("lds");
    return fin(o === 0xc4 ? "les" : "lds", [["r16", r], m]);
  }
  if (o === 0xc6 || o === 0xc7) {
    const [r, m] = modrm(w);
    if (r) throw new Bad("c6");
    return fin("mov", [m, ["i", w ? u16() : u8()]], w);
  }
  if (o === 0xcb) return fin("retf");
  if (o === 0xcf) return fin("iret");
  if (o === 0xd7) return fin("xlat", [["sr", SR.indexOf(so || "ds")]], 0);
  if (o >= 0xe0 && o <= 0xe3) { const d = s8(); return fin(["loopne", "loope", "loop", "jcxz"][o & 3], [], 1, rel(d)); }
  if (o === 0xe4 || o === 0xe5) return fin("in", [rg(w, 0), ["i", u8()]], w);
  if (o === 0xe6 || o === 0xe7) return fin("out", [["i", u8()], rg(w, 0)], w);
  if (o === 0xec || o === 0xed) return fin("in", [rg(w, 0), ["r16", 2]], w);
  if (o === 0xee || o === 0xef) return fin("out", [["r16", 2], rg(w, 0)], w);
  if (o === 0xe8) { const d = u16(); return fin("call", [], 1, rel(d)); }
  if (o === 0xe9) { const d = u16(); return fin("jmp", [], 1, rel(d)); }
  if (o === 0xea) { const a = u16(), s = u16(); return fin("jmpf", [], 1, [s, a]); }
  if (o === 0xeb) { const d = s8(); return fin("jmp", [], 1, rel(d)); }
  if (o === 0xf4) return fin("hlt");
  if (o === 0xf5) return fin("cmc");
  if (o === 0xf6 || o === 0xf7) {
    const [r, m] = modrm(w);
    if (r === 1) throw new Bad("f6/1");
    if (r === 0) return fin("test", [m, ["i", w ? u16() : u8()]], w);
    return fin([null, null, "not", "neg", "mul", "imul", "div", "idiv"][r], [m], w);
  }
  if (o >= 0xf8 && o <= 0xfd) return fin(["clc", "stc", "cli", "sti", "cld", "std"][o & 7]);
  if (o === 0xfe || o === 0xff) {
    const [r, m] = modrm(w);
    if (r < 2) return fin(["inc", "dec"][r], [m], w);
    if (!w || r === 7) throw new Bad("fe");
    if ((r === 3 || r === 5) && m[0] !== "m") throw new Bad("ff");
    return fin([null, null, "calli", "callfi", "jmpi", "jmpfi", "push"][r], [m]);
  }
  throw new Bad("op " + o);
}

const fmtOp = (x) => JSON.stringify(x);
const insStr = (I) => `${I.seg.toString(16).padStart(4, "0")}:${I.off.toString(16).padStart(4, "0")} ${I.op} ${I.a.map(fmtOp).join(", ")}`;

// --- disc.py -----------------------------------------------------------------------------------
const END = new Set(["ret", "retf", "iret", "jmp", "jmpf", "jmpi", "jmpfi", "hlt"]);

function trace(MEM, code, owner, seeds, strict = false) {
  const nw = new Map(), own = new Map();
  const todo = seeds.map((s) => [...s]);
  while (todo.length) {
    let [seg, off] = todo.pop();
    for (;;) {
      if (seg !== 0 && seg !== 0x1000) {
        if (strict) throw new Bad("seg");
        break;
      }
      const ea = seg * 16 + off;
      if (code.has(ea) || nw.has(ea)) break;
      const I = decode(MEM, seg, off);
      for (let k = ea; k < ea + I.n; k++) {
        if (strict && (owner.has(k) || own.has(k))) throw new Bad("chevauche");
        own.set(k, ea);
      }
      nw.set(ea, I);
      if ((I.op === "in" || I.op === "out") && strict && I.a[0][0] !== "r16" && I.a[0][1] > 0xc2) throw new Bad("port");
      if (I.tgt && I.op !== "jmpf") todo.push(I.tgt);
      if (END.has(I.op)) break;
      off += I.n;
    }
  }
  for (const [k, v] of nw) code.set(k, v);
  for (const [k, v] of own) owner.set(k, v);
  return nw;
}

function discover(MEM, seeds) {
  const code = new Map(), owner = new Map();
  trace(MEM, code, owner, seeds);
  const rejected = new Set();
  for (;;) {
    const n0 = code.size;
    const ends = [];
    for (const [ea, I] of code) if (END.has(I.op) && ea >= 0x10000) ends.push(ea + I.n);
    ends.sort((a, b) => a - b);
    for (const e of ends) {
      if (owner.has(e) || rejected.has(e) || e > 0x1fff0) continue;
      try { trace(MEM, code, owner, [[0x1000, e - 0x10000]], true); }
      catch (x) { if (x instanceof Bad) { rejected.add(e); continue; } throw x; }
    }
    if (code.size === n0) break;
  }
  return code;
}

const SEEDS = [[0x1000, 0x0], [0x1000, 0x3d5], [0x1000, 0x589], [0, 0x734]];

// --- trans.py ----------------------------------------------------------------------------------
const D = { 0: "%d0", 1: "%d1", 2: "%d2", 3: "%d3", 6: "%d4", 7: "%d5" };
const DN = { ax: "%d0", cx: "%d1", dx: "%d2", bx: "%d3", si: "%d4", di: "%d5" };
const C = 1, N = 2;
const CC68 = { o: "vs", no: "vc", b: "cs", ae: "cc", e: "eq", ne: "ne", be: "ls", a: "hi", s: "mi", ns: "pl", l: "lt",
  ge: "ge", le: "le", g: "gt" };
const CLEAN = new Set(["lea", "movea.l", "movea.w", "movem.l", "jsr", "rts", "jmp", "jbra", "jbsr", "exg", "nop", "pea",
  "adda.l", "suba.l", ...Object.values(CC68).map((c) => "j" + c)]);
const SEGREG = { ds: "%a3", es: "%a2", ss: "%a5" };
const SEGS = { 0xc000: "sh_spr", 0xd000: "sh_vram1", 0xd800: "sh_vram2" };
const NULLSEG = [0xc800, 0xcc00, 0xb000, 0xe000, 0xc480];
const HI_R = (n, t = "%d7") => [`move.w %d${n},-(%sp)`, `move.b (%sp)+,${t}`];
const HI_W = (n, t = "%d7") => [`move.w %d${n},-(%sp)`, `move.b ${t},(%sp)`, `move.w (%sp)+,%d${n}`];
const ALUM = { add: "add", sub: "sub", and: "and", or: "or", xor: "eor", cmp: "cmp" };
const SHM = { shl: "lsl", shr: "lsr", sar: "asr", rol: "rol", ror: "ror", rcl: "roxl", rcr: "roxr" };
const BITM = { test1: "btst", set1: "bset", clr1: "bclr", not1: "bchg" };

class Tr {
  constructor(ODDW, EVENB) { this.warn = []; this.const = new Map(); this.retpop = new Set(); this.ODDW = ODDW; this.EVENB = EVENB; }

  ea(m, byte = null) {
    const [, seg, b, x, d, w] = m;
    if (byte === null) byte = !w;
    let pre = [], A;
    if (seg === "cs") { pre = [`lea rom_x86+${this.I.seg * 16},%a1`]; A = "%a1"; }
    else A = K(SEGREG, seg);
    if (b === null) {
      const e = byte ? d ^ 1 : d;
      if (e < 0x8000) return [pre, `(${e},${A})`];
      return [[...pre, `lea (${A}),%a0`, `adda.l #${e},%a0`], "(%a0)"];
    }
    const sd = d >= (b === "bp" ? 0x8000 : 0xff00) ? d - 0x10000 : d;
    if (b === "bp" && x === null && seg === "ss") return [pre, `(${byte ? sd ^ 1 : sd},%a4)`];
    if (b === "bp")
      return [[...pre, "move.w %a4,%d7", ...(d ? [`add.w #${d},%d7`] : []), ...(byte ? ["bchg #0,%d7"] : []), `lea (${A},%d7.l),%a0`], "(%a0)"];
    const r = K(DN, b);
    if (x === null && (!byte || this.EVENB.has(this.I.ea))) {
      const e = byte ? sd ^ 1 : sd;
      if (e >= -128 && e <= 127) return [pre, `(${e},${A},${r}.l)`];
      if (e >= -0x8000 && e < 0x8000) return [[...pre, `lea (${e},${A}),%a0`], `(%a0,${r}.l)`];
      return [[...pre, `move.w ${r},%d7`, `add.w #${e},%d7`, `lea (${A},%d7.l),%a0`], "(%a0)"];
    }
    const L = [`move.w ${r},%d7`];
    if (x) L.push(`add.w ${K(DN, x)},%d7`);
    if (byte && sd && ((sd & 1) || !(sd >= -0x8000 && sd < 0x8000)))
      return [[...pre, ...L, `add.w #${d},%d7`, "bchg #0,%d7", `lea (${A},%d7.l),%a0`], "(%a0)"];
    if (byte) L.push("bchg #0,%d7");
    if (!sd) return [[...pre, ...L, `lea (${A},%d7.l),%a0`], "(%a0)"];
    if (sd >= -128 && sd <= 127) return [[...pre, ...L, `lea (${sd},${A},%d7.l),%a0`], "(%a0)"];
    if (sd >= -0x8000 && sd < 0x8000) return [[...pre, ...L, `lea (${sd},${A}),%a0`, "adda.l %d7,%a0"], "(%a0)"];
    return [[...pre, ...L, `add.w #${d},%d7`, `lea (${A},%d7.l),%a0`], "(%a0)"];
  }

  oddword(m) {
    return m[0] === "m" && !!m[5] && (((m[2] === null || m[2] === "bp") && m[3] === null && !!(m[4] & 1)) || this.ODDW.has(this.I.ea));
  }

  maybeodd(m) {
    return m[0] === "m" && !!m[5] && m[1] === "ds" && ["bx", "si", "di"].includes(m[2]) && !this.oddword(m);
  }

  dual(m, fast, slow) {
    const r = K(DN, m[2]);
    if (m[3]) return slow;
    const par = !(m[4] & 1) ? r : null;
    if (par === null) return slow;
    return [`btst #0,${r}`, "jne 5f", ...fast, "jra 6f", "5:", ...slow, "6:"];
  }

  isb(x) { return x[0] === "r16" && x[1] === 5; }
  ish(x) { return x[0] === "r8" && x[1] >= 4; }

  rd(x, w) {
    if (x[0] === "i") return [[], `#${x[1]}`];
    if (x[0] === "r16") return [[], x[1] === 5 ? "%a4" : K(D, x[1])];
    if (x[0] === "r8") return x[1] < 4 ? [[], `%d${x[1]}`] : [HI_R(x[1] - 4), "%d7"];
    if (w && (this.oddword(x) || this.maybeodd(x))) {
      const [lo, o] = this.ea([...x.slice(0, 5), 0], true);
      const [hi, o2] = this.ea([...x.slice(0, 4), (x[4] + 1) & 0xffff, 0], true);
      const slow = ["clr.w -(%sp)", ...hi, `move.b ${o2},(%sp)`, ...lo, `move.b ${o},(1,%sp)`, "move.w (%sp)+,%d7"];
      if (this.oddword(x)) return [slow, "%d7"];
      const [p, o3] = this.ea(x);
      return [this.dual(x, [...p, `move.w ${o3},%d7`], slow), "%d7"];
    }
    return this.ea(x);
  }

  wr(x, w, src) {
    if (x[0] === "r16") {
      if (x[1] === 5) {
        if (src.startsWith("#")) {
          const v = parseInt(src.slice(1), 10); return [`lea (${v < 0x8000 ? v : v - 0x10000},%a5),%a4`];
        }
        if (src.startsWith("%d")) return [`lea (%a5,${src}.w),%a4`];
        return [`move.w ${src},%d7`, "lea (%a5,%d7.w),%a4"];
      }
      if (src.startsWith("#") && parseInt(src.slice(1), 10) < 128) return [`moveq ${src},${K(D, x[1])}`];
      return [`move.w ${src},${K(D, x[1])}`];
    }
    if (x[0] === "r8") {
      const n = x[1];
      if (n < 4) return src === "#0" ? [`clr.b %d${n}`] : [`move.b ${src},%d${n}`];
      return src === "#0" ? [`and.w #255,%d${n - 4}`] : HI_W(n - 4, src);
    }
    if (w && (this.oddword(x) || this.maybeodd(x))) {
      const [lo, o] = this.ea([...x.slice(0, 5), 0], true);
      const [hi, o2] = this.ea([...x.slice(0, 4), (x[4] + 1) & 0xffff, 0], true);
      const slow = [`move.w ${src},-(%sp)`, ...lo, `move.b (1,%sp),${o}`, ...hi, `move.b (%sp)+,${o2}`];
      if (this.oddword(x)) return slow;
      const [p, o3] = this.ea(x);
      if (src === "%d7" && p.some((l) => l.includes("%d7"))) return slow;
      return this.dual(x, [...p, `move.w ${src},${o3}`], slow);
    }
    const [p, o] = this.ea(x), sz = w ? "w" : "b";
    if (src === "%d7" && p.some((l) => l.includes("%d7"))) throw new Bad("conflit d7");
    return [...p, ...(src === "#0" ? [`clr.${sz} ${o}`] : [`move.${sz} ${src},${o}`])];
  }

  ins(I, live) {
    this.I = I;
    const f = this["op_" + I.op];
    if (f) return f.call(this, I, live);
    if (I.op[0] === "j" && I.op.slice(1) in CC68) return ["j" + CC68[I.op.slice(1)] + " " + this.lab(I.tgt)];
    throw new Bad("non traduit");
  }

  lab(t) { return "L" + (((t[0] * 16 + t[1]) & 0xfffff).toString(16).padStart(5, "0")); }

  op_nop() { return []; }
  op_cli() { return []; }
  op_cld() { return []; }
  op_sti() { return []; }
  op_daa() { return []; }
  op_das() { return []; }

  op_mov(I) {
    const [d, r] = I.a, w = I.w;
    if (d[0] === "sr") {
      if (d[1] === 2) return [];
      const A = d[1] === 3 ? "%a3" : "%a2";
      const k = this.const.get(r[1]);
      if (k !== undefined) return this.segload(A, k);
      return [`move.w ${r[1] === 5 ? "%a4" : K(D, r[1])},%d7`, `jsr x86_seg_${A.slice(1)}`];
    }
    if (r[0] === "sr") throw new Bad("mov x,sr");
    if (this.ish(d) && this.ish(r)) return [...HI_R(r[1] - 4), ...HI_W(d[1] - 4)];
    if (d[0] === "m" && this.ish(r)) {
      const [p, o] = this.ea(d); return [...p, `move.w %d${r[1] - 4},-(%sp)`, `move.b (%sp)+,${o}`];
    }
    if (this.ish(d) && r[0] === "m") {
      const [p, o] = this.ea(r); return [...p, ...HI_W(d[1] - 4, o)];
    }
    const [p, o] = this.rd(r, w);
    return [...p, ...this.wr(d, w, o)];
  }

  segload(A, k) {
    if (k === 0xa000) return [`movea.l %a5,${A}`];
    if (k in SEGS) return [`lea ${SEGS[k]},${A}`];
    if (k < 0x8000) return [`lea rom_x86+${k * 16},${A}`];
    if (!NULLSEG.includes(k)) this.warn.push("segment " + k);
    return [`lea 0,${A}`];
  }

  alu(I, live) {
    const op = I.op, [d, r] = I.a, w = I.w, sz = w ? "w" : "b", m = ALUM[op];
    if (w && (this.oddword(d) || this.maybeodd(d))) {
      let src;
      if (r[0] === "i") src = `#${r[1]}`;
      else if (r[0] === "r16" && r[1] !== 5) src = K(D, r[1]);
      else throw new Bad("alu mot impair");
      const [p] = this.rd(d, 1);
      if (op === "cmp") return [...p, `cmp.w ${src},%d7`];
      let L;
      if (m === "eor" && src[0] === "#") L = [...p, `eor.w ${src},%d7`];
      else L = [...p, `${m}.w ${src},%d7`];
      return [...L, "move.w %sr,%d6", ...this.wr(d, 1, "%d7"), "move.w %d6,%ccr"];
    }
    if (op === "cmp") {
      let [p, o] = this.rd(d, w);
      if (r[0] === "i") {
        if (this.isb(d)) { p = ["move.w %a4,%d7"]; o = "%d7"; }
        return [...p, ...(r[1] === 0 ? [`tst.${sz} ${o}`] : [`cmp.${sz} #${r[1]},${o}`])];
      }
      if (o.startsWith("%d")) {
        let q, o2;
        if (this.ish(r)) { q = HI_R(r[1] - 4, "%d6"); o2 = "%d6"; }
        else {
          [q, o2] = this.rd(r, w);
          if (this.ish(d)) [p, q] = [q, p];
        }
        return [...p, ...q, `cmp.${sz} ${o2},${o}`];
      }
      if (this.ish(r)) return [...p, ...HI_R(r[1] - 4, "%d6"), `move.b ${o},%d7`, "cmp.b %d6,%d7"];
      const [q, o2] = this.rd(r, w);
      if (q.length) throw new Bad("assert");
      return [...p, `move.${sz} ${o},%d7`, `cmp.${sz} ${o2},%d7`];
    }
    if (eq(d, r) && (op === "xor" || op === "sub")) {
      if (d[0] === "r16") return [`moveq #0,${K(D, d[1])}`];
      return [...this.wr(d, w, "#0"), ...(live && this.ish(d) ? ["cmp.w %d7,%d7"] : [])];
    }
    if (eq(d, r) && (op === "and" || op === "or")) {
      if (this.isb(d)) return ["move.w %a4,%d7"];
      const [p, o] = this.rd(d, w); return [...p, `tst.${sz} ${o}`];
    }
    if (this.isb(d)) {
      if (r[0] !== "i") throw new Bad("bp");
      let v = r[1]; v = v > 32767 ? v - 65536 : v;
      if (!live && (op === "add" || op === "sub")) return [`lea (${op === "add" ? v : -v},%a4),%a4`];
      return ["move.w %a4,%d7", `${m}.w #${r[1]},%d7`, "lea (%a5,%d7.w),%a4"];
    }
    if (this.ish(d)) {
      const n = d[1] - 4;
      let p, o;
      if (r[0] === "m") { [p, o] = this.rd(r, w); p = [...p, `move.b ${o},%d6`]; o = "%d6"; }
      else if (this.ish(r)) { p = HI_R(r[1] - 4, "%d6"); o = "%d6"; }
      else [p, o] = this.rd(r, w);
      const L = [...p, ...HI_R(n), `${m}.b ${o},%d7`];
      return [...L, ...(live ? ["move.w %sr,%d6", ...HI_W(n), "move.w %d6,%ccr"] : HI_W(n))];
    }
    if (d[0] === "m") {
      const [p, o] = this.ea(d);
      if (this.ish(r)) return [...p, ...HI_R(r[1] - 4), `${m}.b %d7,${o}`];
      if (this.isb(r)) return [...p, "move.w %a4,%d7", `${m}.w %d7,${o}`];
      return [...p, `${m}.${sz} ${this.rd(r, w)[1]},${o}`];
    }
    const dn = w ? K(D, d[1]) : `%d${d[1]}`;
    let [p, o] = this.rd(r, w);
    if (m === "eor" && !(o.startsWith("#") || o.startsWith("%d"))) { p = [...p, `move.${sz} ${o},%d7`]; o = "%d7"; }
    return [...p, `${m}.${sz} ${o},${dn}`];
  }
  op_add(I, l) { return this.alu(I, l); }
  op_sub(I, l) { return this.alu(I, l); }
  op_and(I, l) { return this.alu(I, l); }
  op_or(I, l) { return this.alu(I, l); }
  op_xor(I, l) { return this.alu(I, l); }
  op_cmp(I, l) { return this.alu(I, l); }

  carry(I) {
    const [d, r] = I.a, m = I.op === "adc" ? "addx" : "subx";
    if (I.w) throw new Bad("adc mot");
    const [p, o] = this.rd(r, 0);
    const q = [...p, ...(o[0] === "#" ? [`moveq ${o},%d7`] : (o !== "%d7" ? [`move.b ${o},%d7`] : []))];
    if (d[0] === "m") {
      const e = this.ea(d); return [...q, ...e[0], `move.b ${e[1]},%d6`, `${m}.b %d7,%d6`, `move.b %d6,${e[1]}`];
    }
    const n = d[1] & 3;
    if (this.ish(d)) return [...q, ...HI_R(n, "%d6"), `${m}.b %d7,%d6`, ...HI_W(n, "%d6")];
    return [...q, `${m}.b %d7,%d${n}`];
  }
  op_adc(I, l) { return this.carry(I, l); }
  op_sbb(I, l) { return this.carry(I, l); }

  op_test(I) {
    const [d, r] = I.a, sz = I.w ? "w" : "b";
    const [p, o] = this.rd(d, I.w);
    if (eq(d, r) || eq(r, ["i", I.w ? 0xffff : 0xff])) return [...p, `tst.${sz} ${o}`];
    const q = o === "%d7" ? [] : [`move.${sz} ${o},%d7`];
    if (this.ish(r)) return [...p, ...q, ...HI_R(r[1] - 4, "%d6"), "and.b %d6,%d7"];
    return [...p, ...q, `and.${sz} ${this.rd(r, I.w)[1]},%d7`];
  }

  incdec(I, live) {
    const d = I.a[0], m = I.op === "inc" ? "addq" : "subq", sz = I.w ? "w" : "b";
    if (live & C) this.warn.push("C vivant");
    if (this.ish(d)) {
      const n = d[1] - 4, L = [...HI_R(n), `${m}.b #1,%d7`];
      return [...L, ...(live ? ["move.w %sr,%d6", ...HI_W(n), "move.w %d6,%ccr"] : HI_W(n))];
    }
    if (this.isb(d)) {
      if (live) throw new Bad("inc bp");
      return [`lea (${I.op === "inc" ? 1 : -1},%a4),%a4`];
    }
    const [p, o] = this.rd(d, I.w);
    if (I.w && (this.oddword(d) || this.maybeodd(d))) return [...p, `${m}.w #1,%d7`, "move.w %sr,%d6", ...this.wr(d, 1, "%d7"), "move.w %d6,%ccr"];
    return [...p, `${m}.${sz} #1,${o}`];
  }
  op_inc(I, l) { return this.incdec(I, l); }
  op_dec(I, l) { return this.incdec(I, l); }

  unary(I, live) {
    const d = I.a[0], sz = I.w ? "w" : "b";
    if (this.ish(d)) {
      if (live && I.op === "neg") this.warn.push("drapeaux");
      return [`move.w %d${d[1] - 4},-(%sp)`, `${I.op}.b (%sp)`, `move.w (%sp)+,%d${d[1] - 4}`];
    }
    const [p, o] = this.rd(d, I.w);
    return [...p, `${I.op}.${sz} ${o}`];
  }
  op_neg(I, l) { return this.unary(I, l); }
  op_not(I, l) { return this.unary(I, l); }

  shift(I, live) {
    const [d, c] = I.a, sz = I.w ? "w" : "b";
    const m = K(SHM, I.op);
    const body = (r) => {
      if (c[0] !== "i") return [`${m}.${sz} %d1,${r}`];
      let n = c[1]; const L = [];
      if (n === 1 && m === "lsl") return [`add.${sz} ${r},${r}`];
      while (n > 8) { L.push(`${m}.${sz} #8,${r}`); n -= 8; }
      return [...L, `${m}.${sz} #${n},${r}`];
    };
    const wrap = (B) => live ? ["move.w %sr,%d6", ...B, "move.w %d6,%ccr"] : B;
    if (d[0] === "m") {
      const [p, o] = this.ea(d);
      if (I.w && eq(c, ["i", 1])) return [...p, `${m}.w ${o}`];
      return [...p, `move.${sz} ${o},%d7`, ...body("%d7"), ...wrap([`move.${sz} %d7,${o}`])];
    }
    if (this.ish(d)) return [...HI_R(d[1] - 4), ...body("%d7"), ...wrap(HI_W(d[1] - 4))];
    return body(I.w ? K(D, d[1]) : `%d${d[1]}`);
  }
  op_shl(I, l) { return this.shift(I, l); }
  op_shr(I, l) { return this.shift(I, l); }
  op_sar(I, l) { return this.shift(I, l); }
  op_rol(I, l) { return this.shift(I, l); }
  op_ror(I, l) { return this.shift(I, l); }
  op_rcl(I, l) { return this.shift(I, l); }
  op_rcr(I, l) { return this.shift(I, l); }

  bitop(I) {
    const m = BITM[I.op], [d, b] = I.a;
    if (b[0] !== "i") {
      if (d[0] === "m") {
        const [p, o] = this.ea(d), sz = I.w ? "w" : "b";
        return [...p, `move.${sz} ${o},%d7`, `${m} %d1,%d7`, ...(m !== "btst" ? [`move.${sz} %d7,${o}`] : [])];
      }
      if (d[0] === "r8" && d[1] >= 4 && m === "btst") return [...HI_R(d[1] - 4), "btst %d1,%d7"];
      return [`${m} %d1,` + (d[0] === "r16" ? K(D, d[1]) : `%d${d[1]}`)];
    }
    const n = b[1];
    if (d[0] === "m") {
      let p, o;
      if (I.w && d[2] !== null && d[2] !== "bp" && !this.ODDW.has(I.ea) && d[1] !== "ds")
        [p, o] = this.ea([...d.slice(0, 4), (d[4] + (n >= 8 ? 0 : 1)) & 0xffff, 1]);
      else
        [p, o] = this.ea([...d.slice(0, 4), (d[4] + (n >= 8 ? 1 : 0)) & 0xffff, 0]);
      return [...p, `${m} #${n & 7},${o}`];
    }
    if (d[0] === "r16") return [`${m} #${n},${K(D, d[1])}`];
    return [`${m} #${n + (d[1] >= 4 ? 8 : 0)},%d${d[1] & 3}`];
  }
  op_test1(I, l) { return this.bitop(I, l); }
  op_set1(I, l) { return this.bitop(I, l); }
  op_clr1(I, l) { return this.bitop(I, l); }
  op_not1(I, l) { return this.bitop(I, l); }

  op_push(I) {
    const x = I.a[0];
    if (x[0] === "sr") return ["move.l " + K({ 3: "%a3", 0: "%a2" }, x[1]) + ",-(%sp)"];
    if (x[0] === "i") return [`pea ${x[1]}`];
    if (x[0] === "r16") return [`move.l ${x[1] === 5 ? "%a4" : K(D, x[1])},-(%sp)`];
    const [p, o] = this.rd(x, 1);
    return [...p, ...(o !== "%d7" ? [`move.w ${o},%d7`] : []), "move.l %d7,-(%sp)"];
  }

  op_pop(I, live) {
    const x = I.a[0];
    if (x[0] === "sr") return ["movea.l (%sp)+," + (x[1] === 3 ? "%a3" : "%a2")];
    if (x[1] === 5) return ["movea.l (%sp)+,%a4"];
    if (this.retpop.has(I.ea)) return ["addq.l #4,%sp"];
    return live ? [`movem.l (%sp)+,${K(D, x[1])}`] : [`move.l (%sp)+,${K(D, x[1])}`];
  }

  op_pushf() { return ["move.w %sr,-(%sp)"]; }
  op_popf() { return ["move.w (%sp)+,%ccr"]; }
  op_pusha() { return ["movem.l %d0-%d7/%a0-%a4/%a6,-(%sp)"]; }
  op_popa() { return ["movem.l (%sp)+,%d0-%d7/%a0-%a4/%a6"]; }

  op_call(I) { return ["jbsr " + this.lab(I.tgt)]; }
  op_callf(I) { return ["jbsr " + this.lab(I.tgt)]; }
  op_jmp(I) { return ["jbra " + this.lab(I.tgt)]; }
  op_jmpf() { return ["jmp x86_reset"]; }
  op_ret(I) {
    if (I.a.length) throw new Bad("ret n");
    return ["rts"];
  }
  op_retf(I) { return this.op_ret(I); }
  op_iret(I) { return this.op_ret(I); }
  indirect(I) {
    const [p, o] = this.rd(I.a[0], 1);
    return [...p, `move.w ${o},%d7`, (I.op === "calli" ? "jsr" : "jmp") + " x86_go"];
  }
  op_calli(I) { return this.indirect(I); }
  op_jmpi(I) { return this.indirect(I); }
  op_loop(I) { return ["subq.w #1,%d1", "jne " + this.lab(I.tgt)]; }

  op_xchg(I) {
    const [d, r] = I.a;
    if (I.w && d[0] === "r16" && r[0] === "r16" && d[1] !== 5 && r[1] !== 5) return [`exg ${K(D, d[1])},${K(D, r[1])}`];
    throw new Bad("xchg");
  }
  op_lea(I) {
    const [d, m] = I.a;
    return [`move.w ${K(DN, m[2])},%d7`, `add.w #${m[4]},%d7`, ...this.wr(d, 1, "%d7")];
  }
  op_cbw() { return ["ext.w %d0"]; }
  op_stc() { return ["or.b #1,%ccr"]; }
  op_clc() { return ["and.b #0xfe,%ccr"]; }
  op_cmc() { return ["eor.b #1,%ccr"]; }
  op_mul(I) {
    const [p, o] = this.rd(I.a[0], I.w);
    if (I.w) return [...p, `mulu ${o},%d0`, "move.l %d0,%d2", "clr.w %d2", "swap %d2", "swap %d0", "clr.w %d0", "swap %d0"];
    return [...p, ...(o !== "%d7" ? [`move.b ${o},%d7`] : []), "and.w #255,%d0", "and.w #255,%d7", "mulu %d7,%d0"];
  }
  op_div(I) {
    let [p, o] = this.rd(I.a[0], I.w);
    p = [...p, ...(o !== "%d7" ? [`move.${I.w ? "w" : "b"} ${o},%d7`] : [])];
    if (I.w) return [...p, "swap %d2", "move.w %d0,%d2", "divu %d7,%d2", "move.w %d2,%d0", "clr.w %d2", "swap %d2"];
    return [...p, "and.w #255,%d7", "divu %d7,%d0", "move.l %d0,%d7", "swap %d7", "lsl.w #8,%d7", "move.b %d0,%d7",
      "moveq #0,%d0", "move.w %d7,%d0", "moveq #0,%d7"];
  }
  op_in(I) { return [`move.w x86_in+${I.a[1][1]},%d0`]; }
  op_out(I) {
    if (I.a[0][0] !== "i") throw new Bad("out dx");
    const p = I.a[0][1];
    if (p === 0) return ["jsr x86_sound"];
    if (p === 0xc0) return ["jsr x86_sample"];
    if (p === 2 || p === 4 || p === 6) return [];
    return [`move.w %d0,x86_out+${p - 0x80}`];
  }
  op_lods(I) {
    if (I.a[0][1] !== 3) throw new Bad("lods");
    if (I.w) return ["btst #0,%d4", "jne 7f", "move.w (%a3,%d4.l),%d0", "addq.w #2,%d4", "jra 8f", "7:", "jsr x86_lodsw", "8:"];
    return ["move.w %d4,%d7", "bchg #0,%d7", "move.b (%a3,%d7.l),%d0", "addq.w #1,%d4"];
  }
  rept(I, L) { return I.rep ? ["1:", ...L, "subq.w #1,%d1", "jne 1b"] : L; }
  op_stos(I) {
    if (!I.w) throw new Bad("stosb");
    return this.rept(I, ["btst #0,%d5", "jne 7f", "move.w %d0,(%a2,%d5.l)", "addq.w #2,%d5", "jra 8f", "7:", "jsr x86_stosw", "8:"]);
  }
  op_movs(I) {
    if (!I.w) throw new Bad("movsb");
    return this.rept(I, ["move.w %d4,%d7", "or.w %d5,%d7", "btst #0,%d7", "jne 7f", "move.w (%a3,%d4.l),(%a2,%d5.l)",
      "addq.w #2,%d4", "addq.w #2,%d5", "jra 8f", "7:", "jsr x86_movsw", "8:"]);
  }
}

const DEFS = {};
for (const o of ["add", "or", "adc", "sbb", "and", "sub", "xor", "cmp", "test", "neg", "shl", "shr", "sar", "test1", "mul",
  "div", "daa", "das", "popf"]) DEFS[o] = C | N;
DEFS.inc = N; DEFS.dec = N;
for (const o of ["rcl", "rcr", "rol", "ror", "stc", "clc", "cmc"]) DEFS[o] = C;
const USES = { adc: C, sbb: C, rcl: C, rcr: C, cmc: C, pushf: C | N };
for (const [c, v] of Object.entries({ b: C, ae: C, be: C | N, a: C | N })) USES["j" + c] = v;
for (const c of ["e", "ne", "s", "ns", "o", "no", "l", "ge", "le", "g"]) USES["j" + c] = N;
const g0 = (o, k) => (o[k] === undefined ? 0 : o[k]);
const INDIRECT_FLAGS = [0x23ea, 0x23ec, 0x23ee, 0x23f0];
const FLAGFN = [0x1e546, 0x1e588, 0x1e5cc, 0x1e610];
const isFlagInd = (I) => (I.op === "calli" || I.op === "jmpi") && I.a[0][0] === "m" && INDIRECT_FLAGS.includes(I.a[0][4]);

function analyse(code) {
  const lin = (I) => I.tgt[0] * 16 + I.tgt[1];
  const succ = new Map(), callers = new Map();
  for (const [ea, I] of code) {
    const nx = ea + I.n;
    if (["ret", "retf", "iret", "jmpi", "jmpfi", "hlt", "jmpf"].includes(I.op)) succ.set(ea, []);
    else if (I.op === "jmp") succ.set(ea, [lin(I)]);
    else if (I.op === "call" || I.op === "callf") {
      succ.set(ea, [nx]);
      if (!callers.has(lin(I))) callers.set(lin(I), []);
      callers.get(lin(I)).push(ea);
    } else if (I.tgt) succ.set(ea, [nx, lin(I)]);
    else succ.set(ea, [nx]);
  }
  const entries = new Set([...callers.keys(), ...FLAGFN]);
  const rets = new Map(), tail = new Map();
  for (const e of entries) {
    const seen = new Set(), st = [e];
    while (st.length) {
      const x = st.pop();
      if (seen.has(x) || !code.has(x)) continue;
      seen.add(x); st.push(...succ.get(x));
    }
    rets.set(e, [...seen].filter((x) => ["ret", "retf"].includes(code.get(x).op)));
    tail.set(e, [...seen].some((x) => code.get(x).op === "jmpi" && isFlagInd(code.get(x))));
  }
  const liveout = new Map(), livein = new Map(), retlive = new Map();
  for (const k of code.keys()) { liveout.set(k, 0); livein.set(k, 0); }
  const order = [...code.keys()].sort((a, b) => b - a);
  const gl = (m, k) => (m.has(k) ? m.get(k) : 0);
  let ch = true;
  while (ch) {
    ch = false;
    const af = (e) => {
      let r = 0;
      for (const c of callers.get(e) || []) for (const b of [C, N]) if (gl(livein, c + code.get(c).n) & b) r |= b;
      return r;
    };
    let ind = 0;
    for (const [ea, I] of code) if (I.op === "calli" && isFlagInd(I)) ind |= gl(livein, ea + I.n);
    for (const e of entries) if (tail.get(e)) ind |= af(e);
    for (const e of entries) {
      const L = af(e) | (FLAGFN.includes(e) ? ind : 0);
      for (const r of rets.get(e)) {
        if ((gl(retlive, r) | L) !== gl(retlive, r)) { retlive.set(r, gl(retlive, r) | L); ch = true; }
      }
    }
    for (const ea of order) {
      const I = code.get(ea);
      let lo = gl(retlive, ea);
      for (const x of succ.get(ea)) lo |= gl(livein, x);
      let li;
      if (["call", "callf", "calli"].includes(I.op)) li = I.tgt ? gl(livein, lin(I)) : 0;
      else li = (lo & ~g0(DEFS, I.op)) | g0(USES, I.op);
      if (lo !== liveout.get(ea) || li !== livein.get(ea)) { liveout.set(ea, lo); livein.set(ea, li); ch = true; }
    }
  }
  const retpop = new Set();
  for (const e of entries) {
    const seen = new Map(), st = [[e, []]];
    while (st.length) {
      let [x, k] = st.pop();
      if (!code.has(x)) continue;
      if (seen.has(x)) continue;
      seen.set(x, k); const I = code.get(x);
      if (I.op === "push") k = [...k, I.a[0][0] + String(I.a[0][1])];
      else if (I.op === "pushf" || I.op === "pusha") k = [...k, I.op];
      else if (["pop", "popf", "popa"].includes(I.op)) {
        if (!k.length) retpop.add(x);
        else k = k.slice(0, -1);
      }
      for (const y of succ.get(x)) st.push([y, k]);
    }
  }
  return { liveout, retpop };
}

function clobbers(L) {
  for (const l of L) {
    const t = l.split(/\s+/).filter(Boolean)[0];
    if (CLEAN.has(t) || t.endsWith(":") || t === "jra") continue;
    if ((t === "addq.l" || t === "move.l") && (l.endsWith("#4,%sp") || l.endsWith("%a4"))) continue;
    return true;
  }
  return false;
}

const PATCH = new Map([
  [0x1e44d, ["move.w #0,%ccr", "abcd %d2,%d0"]],
  [0x1e454, [...HI_R(2), "abcd %d7,%d0"]],
  [0x13864, ["moveq #1,%d7", "move.w #0,%ccr", "sbcd %d7,%d0"]],
  [0x13871, ["moveq #1,%d7", "move.w #0,%ccr", "sbcd %d7,%d0"]],
  [0x10012, ["jsr neo_idle", "jbsr L1005e", "jeq L10012", "move.w %d0,%d7", "jsr x86_go", "jbra L10012"]],
  [0x1045b, []], [0x1045d, ["moveq #1,%d7"]],
  [0x1e448, ["rts"]],
]);
const ENTRY = new Map([[0x10000, "x86_start"], [0x103d5, "x86_vblank"]]);

function loadCode(MEM, pcs) {
  const seeds = [...SEEDS, ...pcs.filter((p) => p >= 0x10000).map((p) => [0x1000, p - 0x10000])];
  const all = discover(MEM, seeds);
  const s0 = new Map();
  trace(MEM, s0, new Map(), [[0, 0xbe9]]);
  const code = new Map();
  for (const [k, v] of all) if (k >= 0x10000) code.set(k, v);
  for (const [k, v] of s0) if (k < 0x10000) code.set(k, v);
  return code;
}

/** cfg : {pcs: [adresses], oddw: [...], evenb: [...], hooks: {replace, before, after}} -> texte de build/x86.s */
export function translate(MEM, cfg) {
  const code = loadCode(MEM, cfg.pcs);
  const { liveout, retpop } = analyse(code);
  const ODDW = new Set(cfg.oddw), EVENB = new Set(cfg.evenb || []);
  const hk = (n) => new Map(Object.entries((cfg.hooks || {})[n] || {}).map(([k, v]) => [parseInt(k, 16), v]));
  const rep = hk("replace"), bef = hk("before"), aft = hk("after");
  const T = new Tr(ODDW, EVENB); T.retpop = retpop;
  const xs = [...code.keys()].sort((a, b) => a - b);
  const jt = new Set();
  for (const I of code.values()) if (I.tgt) jt.add(I.tgt[0] * 16 + I.tgt[1]);
  const out = ["| genere par tools/trans.py - ne pas modifier", "    .text", "    .align 2"];
  const mid = xs[xs.length >> 1];
  let prev = null, nerr = 0, i = 0;
  const hex5 = (v) => v.toString(16).padStart(5, "0");
  while (i < xs.length) {
    const ea = xs[i], I = code.get(ea);
    if (ea === mid) out.push("    .globl x86_mid", "x86_mid:");
    if (prev !== null && prev !== ea && !END.has(code.get(xs[i - 1]).op)) out.push("    jmp x86_bad");
    if (jt.has(ea) || prev !== ea) T.const = new Map();
    if (ENTRY.has(ea)) out.push(`    .globl ${ENTRY.get(ea)}`, `${ENTRY.get(ea)}:`);
    out.push(`L${hex5(ea)}:`);
    let live = liveout.get(ea);
    if (rep.has(ea)) out.push("    jmp " + rep.get(ea));
    if (bef.has(ea)) out.push("    jsr " + bef.get(ea));
    let k = 1;
    if (["shl", "shr", "sar"].includes(I.op) && I.a[0][0] === "r16" && eq(I.a[1], ["i", 1]) && I.a[0][1] !== 5) {
      while (k < 8 && i + k < xs.length && !jt.has(xs[i + k]) && code.get(xs[i + k]).op === I.op && eq(code.get(xs[i + k]).a, I.a)) k++;
    }
    let L;
    try {
      if (PATCH.has(ea)) L = PATCH.get(ea);
      else if (k > 1) {
        L = [`${{ shl: "lsl", shr: "lsr", sar: "asr" }[I.op]}.w #${k},${K(D, I.a[0][1])}`];
        live = liveout.get(xs[i + k - 1]);
      } else L = T.ins(I, live);
    } catch (x) {
      if (!(x instanceof Bad)) throw x;
      L = ["jmp x86_bad"]; nerr++;
    }
    const keep = live & ~g0(DEFS, I.op);
    if (keep && clobbers(L) && I.op !== "pushf") {
      if (g0(DEFS, I.op) & live) T.warn.push("drapeaux mixtes");
      else if (out.length > 1 && out[out.length - 2].trim() === "move.w %d6,%ccr" && !jt.has(ea)) {
        out.splice(out.length - 2, 1); L = [...L, "move.w %d6,%ccr"];
      } else L = ["move.w %sr,%d6", ...L, "move.w %d6,%ccr"];
    }
    for (const l of L) out.push(/^\d/.test(l) && l.endsWith(":") ? l : "    " + l);
    if (aft.has(ea)) out.push("    jsr " + aft.get(ea));
    if (I.op === "mov" && I.a[0][0] === "r16" && I.a[1][0] === "i") T.const.set(I.a[0][1], I.a[1][1]);
    else if (!(I.op === "mov" && I.a[0][0] === "sr") && I.op !== "push") T.const = new Map();
    for (let kk = 1; kk < k; kk++) out.push(`L${hex5(xs[i + kk])}:`);
    i += k;
    prev = xs[i - 1] + code.get(xs[i - 1]).n;
  }
  out.push("    jmp x86_bad", "    .section .rodata", "    .align 2", "    .globl x86_tab", "x86_tab:");
  const top = xs[xs.length - 1] + 1;
  for (let a = 0x10000; a < top; a++) out.push(code.has(a) ? `    .word (L${hex5(a)}-x86_mid)/2` : "    .word 0x8000");
  out.push(`    .fill ${0x20000 - top},2,0x8000`);
  return { text: out.join("\n") + "\n", ninst: xs.length, nerr };
}

/** m72.maincpu() : espace V30 de 1 Mo a partir des 4 ROM du programme */
export function maincpu(roms) {
  const m = new Uint8Array(0x100000).fill(0xff);
  const put = (lo, hi, base) => {
    const a = roms[lo], b = roms[hi];
    for (let i = 0; i < a.length; i++) m[base + 2 * i] = a[i];
    for (let i = 0; i < b.length; i++) m[base + 1 + 2 * i] = b[i];
  };
  put("tom_c-l0-b.ic37", "tom_c-h0-b.ic40", 0);
  put("tom_c-l3-.ic34", "tom_c-h3-.ic43", 0x40000);
  m.copyWithin(0xffff0, 0x7fff0, 0x80000);
  return m;
}
