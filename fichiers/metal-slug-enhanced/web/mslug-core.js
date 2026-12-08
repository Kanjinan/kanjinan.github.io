// Metal Slug Enhanced : constructeur dans le navigateur.
// Traduction fidele de patcher.py (outil 1.1) ; les patchs IPS sont dans ce dossier.
import * as rw from "../../web/romweb.js";

const GAME = "mslugenh", NEO_NAME = "METAL SLUG ENHANCED";
export const accept = ".zip,.p1,.s1,.m1,.v1,.v2,.c1,.c2,.c3,.c4";
const here = (f) => new URL(f, import.meta.url);

function neoFile(r) {
  const p1 = r["201-p1.p1"];
  const p = rw.concat(p1.subarray(0x100000), p1.subarray(0, 0x100000));
  const s = r["201-s1.s1"], m = r["201-m1.m1"];
  const v = rw.concat(r["201-v1.v1"], r["201-v2.v2"]);
  const c = rw.concat(rw.interleaveBytes(r["201-c1.c1"], r["201-c2.c2"]), rw.interleaveBytes(r["201-c3.c3"], r["201-c4.c4"]));
  const head = new Uint8Array(4096), dv = new DataView(head.buffer);
  head.set([0x4e, 0x45, 0x4f, 0x01]);
  [p.length, s.length, m.length, v.length, 0, c.length, 1996, 0, 0, 0x0201].forEach((x, k) => dv.setUint32(4 + 4 * k, x, true));
  head.set(new TextEncoder().encode(NEO_NAME).subarray(0, 32), 44);
  head.set(new TextEncoder().encode("SNK"), 77);
  return [head, p, s, m, v, c];
}

function softlist(files) {
  const T = "    ";
  const rom = (key, offset, flag = "") => {
    const d = files[key];
    const f = flag ? `loadflag="${flag}" ` : "";
    return `${T.repeat(4)}<rom ${f}name="${GAME}-${key}.${key}" offset="0x${offset.toString(16).padStart(6, "0")}" ` +
      `size="0x${d.length.toString(16).padStart(6, "0")}" crc="${rw.hex8(rw.crc32(d))}" sha1="${files._sha1[key]}" />`;
  };
  const area = (attrs, roms) => [`${T.repeat(3)}<dataarea ${attrs}>`, ...roms, `${T.repeat(3)}</dataarea>`];
  const c = files.c1.length, h6 = (n) => n.toString(16).padStart(6, "0");
  return [
    '<softwarelist name="neogeo" description="SNK Neo-Geo cartridges">',
    `${T}<software name="${GAME}">`,
    `${T.repeat(2)}<description>Metal Slug Enhanced (hack)</description>`,
    `${T.repeat(2)}<year>1996</year>`,
    `${T.repeat(2)}<publisher>Nazca / SNK (hack)</publisher>`,
    `${T.repeat(2)}<sharedfeat name="release" value="MVS,AES" />`,
    `${T.repeat(2)}<sharedfeat name="compatibility" value="MVS,AES" />`,
    `${T.repeat(2)}<part name="cart" interface="neo_cart">`,
    ...area('name="maincpu" width="16" endianness="big" size="0x200000"',
      [rom("p1", 0, "load16_word_swap"), rom("p2", 0x100000, "load16_word_swap")]),
    ...area('name="fixed" size="0x040000"', [rom("s1", 0)]),
    ...area('name="audiocpu" size="0x020000"', [rom("m1", 0)]),
    ...area(`name="ymsnd:adpcma" size="0x${h6(files.v1.length * 2)}"`, [rom("v1", 0), rom("v2", files.v1.length)]),
    ...area(`name="sprites" size="0x${h6(c * 4)}"`,
      [rom("c1", 0, "load16_byte"), rom("c2", 1, "load16_byte"), rom("c3", c * 2, "load16_byte"), rom("c4", c * 2 + 1, "load16_byte")]),
    `${T.repeat(2)}</part>`,
    `${T}</software>`,
    "</softwarelist>",
  ].join("\n") + "\n";
}

/** files : [File] choisis par le joueur ; ctx : interface (ui.js). -> [{name, blob, label?}] */
export async function build(files, ctx) {
  const { T, fmt } = ctx;
  const man = await (await fetch(here("mslug-1.1.json"))).json();
  ctx.say(fmt(T.step_rs, "mslug"));
  const { roms: r, bad } = await rw.loadRoms(await rw.gatherRoms(files), man.romset);
  if (bad.length) {
    for (const [n, c] of bad) ctx.say(c ? fmt(T.rs_crc, n, c, man.romset[n]) : fmt(T.rs_missing, n), "err");
    ctx.fail(fmt(T.rs_bad, "Metal Slug (MAME mslug, NGH 0201)"));
  }
  ctx.progress(1, 3);
  ctx.say(T.step_patch);
  for (const [rom, ips] of Object.entries(man.patches)) {
    r[rom] = rw.applyIps(r[rom], new Uint8Array(await (await fetch(here(ips))).arrayBuffer()));
    if ((await rw.sha1(r[rom])) !== man.result[rom]) ctx.fail(fmt(T.patch_bad, rom));
  }
  const neo = neoFile(r);
  if ((await rw.sha1(rw.concat(...neo))) !== man.result.neo) ctx.fail(fmt(T.patch_bad, ".neo"));
  ctx.progress(2, 3);

  ctx.say(T.step_formats);
  const out = [];
  for (const [name, d] of Object.entries(r)) out.push({ path: `mame/mslug/${name}`, data: d });
  const p = r["201-p1.p1"];
  const pLin = rw.concat(p.subarray(0x100000), p.subarray(0, 0x100000));
  const ds = `darksoft/${GAME}/`;
  out.push({ path: ds + "prom", data: pLin },
    { path: ds + "crom0", data: rw.concat(rw.interleaveWords(r["201-c1.c1"], r["201-c2.c2"]), rw.interleaveWords(r["201-c3.c3"], r["201-c4.c4"])) },
    { path: ds + "srom", data: r["201-s1.s1"] }, { path: ds + "m1rom", data: r["201-m1.m1"] },
    { path: ds + "vroma0", data: rw.concat(r["201-v1.v1"], r["201-v2.v2"]) }, { path: ds + "fpga", data: new TextEncoder().encode("10") });
  const bb = { p1: p.subarray(0x100000), p2: p.subarray(0, 0x100000), s1: r["201-s1.s1"], m1: r["201-m1.m1"],
    v1: r["201-v1.v1"], v2: r["201-v2.v2"], c1: r["201-c1.c1"], c2: r["201-c2.c2"], c3: r["201-c3.c3"], c4: r["201-c4.c4"] };
  bb._sha1 = {};
  for (const k of Object.keys(bb)) if (k !== "_sha1") { bb._sha1[k] = await rw.sha1(bb[k]); out.push({ path: `backbit/${GAME}/${GAME}-${k}.${k}`, data: bb[k] }); }
  out.push({ path: `backbit/${GAME}/neogeo.xml`, data: new TextEncoder().encode(softlist(bb)) });
  ctx.progress(3, 3);
  return [
    { name: `${NEO_NAME}.neo`, blob: new Blob(neo, { type: "application/octet-stream" }), label: "NeoSD / MiSTer (.neo)" },
    { name: `Metal Slug Enhanced ${man.version} - MAME Darksoft BackBit.zip`, blob: rw.makeZip(out), label: T.other_formats },
  ];
}
