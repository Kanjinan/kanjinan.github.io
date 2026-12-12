// Constructeur commun des portages CPS1 -> Neo Geo (moteur pour fichiers/web/ui.js).
// Traduction de builder.py, build_neo.py et export_carts.py des outils Python ;
// MAME 0.289 compile en WebAssembly enregistre les sons du jeu original, comme le
// fait l'outil Python avec mame.exe.
import * as rw from "../romweb.js";
import { CPS_FPS } from "./cps1-sound.js";

const cps1 = (f) => new URL(f, import.meta.url);
const inflate = async (u8) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());

function neoFile(P, p, s, m, v1, v2, c1, c2) {
  const c = rw.interleaveBytes(c1, c2);
  const head = new Uint8Array(4096), dv = new DataView(head.buffer);
  head.set([0x4e, 0x45, 0x4f, 0x01]);
  [p.length, s.length, m.length, v1.length, v2.length, c.length, 2026, 0, 0, typeof P.ngh === "function" ? P.ngh(p) : P.ngh].forEach((x, k) => dv.setUint32(4 + 4 * k, x, true));
  head.set(new TextEncoder().encode(P.neoTitle), 44);
  head.set(new TextEncoder().encode("HOMEBREW"), 77);
  return [head, p, s, m, v1, v2, c];
}

async function softlist(P, files) {
  const T = "    ", h6 = (n) => n.toString(16).padStart(6, "0"), GAME = P.game;
  const rom = async (key, offset, flag = "") => {
    const d = files[key], f = flag ? `loadflag="${flag}" ` : "";
    return `${T.repeat(4)}<rom ${f}name="${GAME}-${key}.${key}" offset="0x${h6(offset)}" size="0x${h6(d.length)}" ` +
      `crc="${rw.hex8(rw.crc32(d))}" sha1="${await rw.sha1(d)}" />`;
  };
  const area = (attrs, roms) => [`${T.repeat(3)}<dataarea ${attrs}>`, ...roms, `${T.repeat(3)}</dataarea>`];
  const pSize = files.p1.length + (files.p2 ? files.p2.length : 0);   // MAME : P1 seule ; BackBit : p1 + p2
  return [
    '<softwarelist name="neogeo" description="SNK Neo-Geo cartridges">',
    `${T}<software name="${GAME}">`,
    `${T.repeat(2)}<description>${P.description}</description>`,
    `${T.repeat(2)}<year>2026</year>`,
    `${T.repeat(2)}<publisher>Homebrew</publisher>`,
    `${T.repeat(2)}<sharedfeat name="release" value="MVS,AES" />`,
    `${T.repeat(2)}<sharedfeat name="compatibility" value="MVS,AES" />`,
    `${T.repeat(2)}<part name="cart" interface="neo_cart">`,
    ...area(`name="maincpu" width="16" endianness="big" size="0x${h6(pSize)}"`,
      [await rom("p1", 0, "load16_word_swap"), ...(files.p2 ? [await rom("p2", files.p1.length, "load16_word_swap")] : [])]),
    ...area('name="fixed" size="0x040000"', [await rom("s1", 0)]),
    ...area('name="audiocpu" size="0x020000"', [await rom("m1", 0)]),
    ...area(`name="ymsnd:adpcma" size="0x${h6(files.v1.length)}"`, [await rom("v1", 0)]),
    ...area(`name="sprites" size="0x${h6(files.c1.length * 2)}"`, [await rom("c1", 0, "load16_byte"), await rom("c2", 1, "load16_byte")]),
    `${T.repeat(2)}</part>`,
    `${T}</software>`,
    "</softwarelist>",
  ].join("\n") + "\n";
}

/** Enregistrements MAME + encodage, repartis sur plusieurs workers. -> {v1[, v2]} */
function recordAll(P, plan, romZip, lua, progress, nWorkers) {
  const bySrc = new Map();
  for (const s of plan.segments) {
    const src = P.jobKey ? P.jobKey(s) : s.src;
    if (!bySrc.has(src)) bySrc.set(src, { src, secs: 0, segments: [] });
    const j = bySrc.get(src);
    j.secs = Math.max(j.secs, s.secs);
    j.segments.push(s);
  }
  const todo = [...bySrc.values()].sort((a, b) => b.secs - a.secs);
  const total = todo.length;
  // un seul V (plan.size) ou V1 ADPCM-A + V2 ADPCM-B (plan.sizes, punlib)
  const vroms = plan.sizes ? Object.fromEntries(Object.entries(plan.sizes).map(([k, n]) => [k, new Uint8Array(n)]))
    : { v1: new Uint8Array(plan.size) };
  const env = P.jobEnv || ((src, secs) => ({ [P.env + "_CMD"]: String(parseInt(src.slice(-2), 16)),
    [P.env + "_FRAMES"]: String(Math.trunc(secs * CPS_FPS)) }));
  let done = 0;
  // Un enregistrement qui echoue (memoire du navigateur, MAME...) est relance sur un worker neuf, avec
  // un MAME de moins en parallele ; abandon apres MAX_TRIES essais du meme enregistrement.
  const MAX_TRIES = 3;
  return new Promise((resolve, reject) => {
    const workers = new Set();
    let limit = Math.min(nWorkers, total), over = false;
    const stop = (err) => { over = true; workers.forEach((w) => w.terminate()); reject(err); };
    const next = (w) => {
      const job = todo.shift();
      w.job = job;
      if (!job) { w.terminate(); workers.delete(w); if (done === total) resolve(vroms); return; }
      w.postMessage({ type: "job", src: job.src, secs: job.secs, segments: job.segments, env: env(job.src, job.secs) });
    };
    const failed = (w, msg) => {
      if (over) return;
      w.terminate();
      workers.delete(w);
      const job = w.job;
      if (job) {
        job.tries = (job.tries || 0) + 1;
        console.warn(`enregistrement ${job.src}, essai ${job.tries} : ${msg}`);
        if (job.tries >= MAX_TRIES) return stop(new Error(msg));
        todo.unshift(job);
      } else if (!workers.size) return stop(new Error(msg));   // echec au demarrage de tous les workers
      limit = Math.max(1, limit - 1);
      if (workers.size < limit || !workers.size) spawn();
    };
    const spawn = () => {
      const w = new Worker(cps1("cps1-worker.js"), { type: "module" });
      workers.add(w);
      w.onerror = (e) => failed(w, e.message || "worker");
      w.onmessage = (e) => {
        const r = e.data;
        if (r.type === "ready") return next(w);
        if (r.type === "error") return failed(w, r.error);
        for (const o of r.out) vroms[plan.sizes && o.kind !== "a" ? "v2" : "v1"].set(o.data, o.start);
        progress(++done, total);
        next(w);
      };
      w.postMessage({ type: "init", mameJs: (P.mameJs || cps1("mame-cps1.js")).href, mameWasm: (P.mameWasm || cps1("mame-cps1.wasm")).href,
        romZip, lua, set: P.set, encoder: P.encoder, extraArgs: P.extraArgs,
        opts: { cmdFrame: P.cmdFrame || 120, gain: plan.gain || 1 } });
    };
    for (let i = 0; i < limit; i++) spawn();
  });
}

/** P : {base (URL du dossier du jeu), manifest, game, set, env, label (romset attendue),
 *  neoTitle, neoName, zipTitle, description, ngh (nombre ou fonction de la P1), loadProgram(roms),
 *  facultatifs : cmdFrame, jobEnv(src, secs), jobKey(segment), extraRoms {nom: crc}, outputs(all, rw),
 *  mameJs / mameWasm (URL), encoder (URL du module encodeJob), extraArgs, finishV(vroms, plan),
 *  parts(roms, prg, ctx) -> {p1, c1, c2, s1, m1, want}} */
export async function buildPort(files, ctx, P) {
  const { T, fmt } = ctx;
  const here = (f) => new URL(f, P.base);
  const bytes = async (f) => new Uint8Array(await (await fetch(here(f))).arrayBuffer());
  P.bytes = bytes;
  P.inflate = inflate;
  const man = await (await fetch(here(P.manifest))).json();
  const plan = await (await fetch(here("sound_plan.json"))).json();
  const GAME = P.game;

  // [1] romset
  ctx.say(fmt(T.step_rs, P.set));
  const entries = await rw.gatherRoms(files);
  // Puces PAL/PLD connues de MAME (3e valeur = 1) : jamais exigees, voir plus bas.
  const mameRoms = (await (await fetch(new URL("../mame-roms.json", import.meta.url))).json())[P.set] || {};
  const wanted = { ...man.romset, ...(man.romset_mame || {}), ...(P.extraRoms || {}) };
  for (const n of Object.keys(wanted)) if (mameRoms[n.toLowerCase()]?.[2]) delete wanted[n];
  const { roms, bad } = await rw.loadRoms(entries, wanted);
  if (bad.length) {
    for (const [n, c] of bad) ctx.say(c ? fmt(T.rs_crc, n, c, wanted[n]) : fmt(T.rs_missing, n), "err");
    ctx.fail(fmt(T.rs_bad, P.label));
  }
  // Fichiers que MAME 0.289 exige mais dont la construction ne se sert pas (PAL/PLD ajoutes
  // aux romsets apres coup, ex. inthunt en 0.253) : absents d'un romset plus ancien, ils
  // bloqueraient MAME ("NOT FOUND"). On les remplace par des zeros : MAME ne signale alors
  // qu'un mauvais CRC (simple avertissement) et ces puces ne jouent aucun role dans le son.
  const have = new Set(entries.map((e) => e.name.toLowerCase()));
  const haveCrc = new Set(entries.map((e) => e.crc));
  // Seules les puces PAL/PLD (3e valeur = 1) sont remplacees ; toute autre ROM manquante (son...)
  // est signalee absente, car MAME s'en sert vraiment.
  const absent = Object.entries(mameRoms).filter(([n, [, crc]]) => !have.has(n.toLowerCase()) && !haveCrc.has(crc) && !(n in wanted));
  const fill = absent.filter(([, [, , pal]]) => pal);
  if (fill.length < absent.length) {
    for (const [n, [, , pal]] of absent) if (!pal) ctx.say(fmt(T.rs_missing, n), "err");
    ctx.fail(fmt(T.rs_bad, P.label));
  }
  const zips = files.filter((f) => /\.zip$/i.test(f.name));
  const romZip = zips.length === 1 && !fill.length ? new Uint8Array(await zips[0].arrayBuffer())
    : new Uint8Array(await rw.makeZip([
      ...(await Promise.all(entries.map(async (e) => ({ path: e.name, data: await e.read() })))),
      ...fill.map(([n, [size]]) => ({ path: n, data: new Uint8Array(size) }))]).arrayBuffer());
  if (fill.length) ctx.say(fmt(T.rs_fill, fill.length, fill.map(([n]) => n).join(", ")));
  const prg = P.loadProgram(roms);
  if ((await rw.sha1(prg)) !== man.prg_sha1) ctx.fail(fmt(T.rs_bad, P.label));

  // [2] graphismes et programme
  ctx.say(T.step_gfx);
  const g = await P.parts(roms, prg, man);
  const m1 = await bytes("m1.bin");
  const parts = { p1: g.p1, c1: g.c1, c2: g.c2, s1: g.s1, m1 };
  if ((await rw.sha1(g.p1)) !== g.want) ctx.fail(fmt(T.patch_bad, "P1"));
  for (const [k, d] of Object.entries(parts)) if ((await rw.sha1(d)) !== man.sha1[k]) ctx.fail(fmt(T.patch_bad, k.toUpperCase()));
  const { p1 } = g;

  // [3] son : MAME + ADPCM
  const nWorkers = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 2) - 1));
  const line = ctx.say(fmt(T.step_rec, 0, "?"));
  const lua = new TextDecoder().decode(await bytes("render_sound.lua"));
  let vroms = await recordAll(P, plan, romZip, lua, (d, n) => { line.textContent = fmt(T.step_rec, d, n); ctx.progress(d, n); }, nWorkers);
  if (P.finishV) vroms = P.finishV(vroms, plan);
  let vdiff = false;
  for (const [k, d] of Object.entries(vroms)) if ((await rw.sha1(d)) !== man.sha1[k]) vdiff = true;
  if (vdiff) ctx.say(T.v1_diff);
  const { v1 } = vroms, v2 = vroms.v2 || new Uint8Array(0);

  // [4] fichiers
  ctx.say(T.step_formats);
  const neo = neoFile(P, p1, g.s1, m1, v1, v2, g.c1, g.c2);
  const all = { p1, s1: g.s1, m1, v1, ...(vroms.v2 ? { v2 } : {}), c1: g.c1, c2: g.c2 };
  if (P.outputs) {
    const o = await P.outputs(all, rw);
    return [{ name: P.neoName, blob: new Blob(neo, { type: "application/octet-stream" }), label: "NeoSD / MiSTer (.neo)" },
      ...rw.zipsBySystem(o.files, `${P.zipTitle} ${man.version}`)];
  }
  const out = [];
  const ds = `darksoft/${GAME}/`;
  out.push({ path: ds + "prom", data: p1 }, { path: ds + "crom0", data: rw.interleaveWords(g.c1, g.c2) },
    { path: ds + "srom", data: g.s1 }, { path: ds + "m1rom", data: m1 }, { path: ds + "vroma0", data: v1 },
    { path: ds + "fpga", data: new TextEncoder().encode("10") });
  // export_carts.export_backbit : P1 de plus de 1 Mo decoupee en p1 + p2 (banque $200000)
  const bb = p1.length > 0x100000 ? { p1: p1.subarray(0, 0x100000), p2: p1.subarray(0x100000) } : { p1 };
  Object.assign(bb, { s1: g.s1, m1, v1, c1: g.c1, c2: g.c2 });
  for (const [k, d] of Object.entries(bb)) out.push({ path: `backbit/${GAME}/${GAME}-${k}.${k}`, data: d });
  if (bb.p2) out.push({ path: `backbit/${GAME}/neogeo.xml`, data: new TextEncoder().encode(await softlist(P, bb)) });
  for (const k of ["p1", "s1", "m1", "v1", "c1", "c2"]) out.push({ path: `mame/${GAME}/${GAME}-${k}.${k}`, data: all[k] });
  // entree de la liste logicielle neogeo de MAME (a ajouter dans hash/neogeo.xml, cf. FAQ de la fiche)
  out.push({ path: `mame/${GAME}/neogeo.xml`, data: new TextEncoder().encode(await softlist(P, all)) });
  return [
    { name: P.neoName, blob: new Blob(neo, { type: "application/octet-stream" }), label: "NeoSD / MiSTer (.neo)" },
    ...rw.zipsBySystem(out, `${P.zipTitle} ${man.version}`),
  ];
}
