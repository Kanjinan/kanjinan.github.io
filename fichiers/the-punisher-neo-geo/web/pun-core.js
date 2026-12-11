// The Punisher NEO : constructeur dans le navigateur (moteur pour fichiers/web/ui.js).
// Traduction de builder.py (outil Python 0.3 : V ROM unique) ; partie commune : fichiers/web/cps1/cps1-port.js.
// MAME a besoin de la ROM du processeur QSound (dl-1425.bin, dans qsound.zip) : le
// joueur choisit punisher.zip et qsound.zip, les deux sont reunis dans un seul zip.
import { buildPort } from "../../web/cps1/cps1-port.js";
import { CPS_FPS } from "../../web/cps1/cps1-sound.js";
import { loadProgram, buildGfx, buildP1 } from "./pun-gfx.js";

export const accept = ".zip";
const GAME = "punisherneo";
const PAN_CENTER = 0x10;

/** punlib.entry : entree QSound de 12 octets en hexa */
function entry(code) {
  const e = new Uint8Array(12);
  e[0] = code >> 8; e[1] = code & 0xff; e[6] = PAN_CENTER;
  return Array.from(e, (x) => x.toString(16).padStart(2, "0")).join("");
}

/** patch_mame_xml.build_block (entree de la softlist MAME). BackBit : P en p1 + p2 (banque $100000),
 *  V1 (ADPCM-A) et V2 (ADPCM-B) separees comme dans MAME. */
async function softlist(files, rw) {
  const meta = {};
  for (const [k, d] of Object.entries(files)) {
    meta[`${k}.${k}`] = [`0x${d.length.toString(16).toUpperCase().padStart(6, "0")}`, rw.hex8(rw.crc32(d)), await rw.sha1(d)];
  }
  const rom = (key, extra = "", offset = "0x000000") => {
    const [size, crc, sha1] = meta[key];
    return `<rom ${extra}name="${GAME}-${key}" offset="${offset}" size="${size}" crc="${crc}" sha1="${sha1}" />`;
  };
  const sprite = `0x${(Math.max(files.c1.length, files.c2.length) * 2).toString(16).toUpperCase().padStart(6, "0")}`;
  return '<softwarelist name="neogeo" description="SNK Neo-Geo cartridges">\n' + `\t<software name="${GAME}">
\t\t<description>The Punisher (Neo Geo port)</description>
\t\t<year>2026</year>
\t\t<publisher>Homebrew</publisher>
\t\t<sharedfeat name="release" value="MVS" />
\t\t<sharedfeat name="compatibility" value="MVS" />
\t\t<part name="cart" interface="neo_cart">
\t\t\t<dataarea name="maincpu" width="16" endianness="big" size="0x200000">
\t\t\t\t${rom("p1.p1", 'loadflag="load16_word_swap" ')}
${files.p2 ? `\t\t\t\t${rom("p2.p2", 'loadflag="load16_word_swap" ', `0x${files.p1.length.toString(16).toUpperCase().padStart(6, "0")}`)}\n` : ""}\t\t\t</dataarea>
\t\t\t<dataarea name="fixed" size="${meta["s1.s1"][0]}">
\t\t\t\t${rom("s1.s1")}
\t\t\t</dataarea>
\t\t\t<dataarea name="audiocpu" size="0x020000">
\t\t\t\t${rom("m1.m1")}
\t\t\t</dataarea>
\t\t\t<dataarea name="ymsnd:adpcma" size="${meta["v1.v1"][0]}">
\t\t\t\t${rom("v1.v1")}
\t\t\t</dataarea>
${files.v2 ? `\t\t\t<dataarea name="ymsnd:adpcmb" size="${meta["v2.v2"][0]}">
\t\t\t\t${rom("v2.v2")}
\t\t\t</dataarea>
` : ""}\t\t\t<dataarea name="sprites" size="${sprite}">
\t\t\t\t${rom("c1.c1", 'loadflag="load16_byte" ')}
\t\t\t\t${rom("c2.c2", 'loadflag="load16_byte" ', "0x000001")}
\t\t\t</dataarea>
\t\t</part>
\t</software>
` + "</softwarelist>\n";
}

export function build(files, ctx) {
  const P = {
    base: import.meta.url, manifest: "pun-0.3.json", game: GAME, set: "punisher",
    label: "The Punisher (MAME punisher, World) + qsound.zip", neoTitle: "The Punisher", neoName: "The Punisher.neo",
    zipTitle: "The Punisher NEO", description: "The Punisher (Neo Geo port)",
    ngh: (p1) => (p1[0x109] << 8) | p1[0x108],
    loadProgram, cmdFrame: 310,
    extraRoms: { "dl-1425.bin": "d6cf5ef5" },
    jobEnv: (src, secs) => ({ SND_ENTRY: entry(parseInt(src.slice(-3), 16)), SND_FRAMES: String(Math.trunc(secs * CPS_FPS)) }),
    async parts(roms, prg, man) {
      const g = buildGfx(roms, await P.bytes("logo_tiles.bin"));
      const { p1, want } = buildP1(prg, man.recipe, g.palLut, g.s1Tab, await P.inflate(await P.bytes("p1.patch")));
      return { p1, want, c1: g.c1, c2: g.c2, s1: g.s1 };
    },
    async outputs(all, rw) {
      const out = Object.entries(all).map(([k, d]) => ({ path: `mame/${GAME}/${GAME}-${k}.${k}`, data: d }));
      out.push({ path: `mame/${GAME}/neogeo.xml`, data: new TextEncoder().encode(await softlist(all, rw)) });
      // BackBit Platinum MVS : P ROM de plus de 1 Mo en p1 + p2 (export_carts.export_backbit)
      const { p1, ...rest } = all;
      const bb = p1.length > 0x100000 ? { p1: p1.subarray(0, 0x100000), p2: p1.subarray(0x100000), ...rest } : all;
      for (const [k, d] of Object.entries(bb)) out.push({ path: `backbit/${GAME}/${GAME}-${k}.${k}`, data: d });
      out.push({ path: `backbit/${GAME}/neogeo.xml`, data: new TextEncoder().encode(await softlist(bb, rw)) });
      // Darksoft : seulement avec une V ROM unique (0.3 : ADPCM-A et ADPCM-B dans la V1)
      if (all.v2) return { files: out, title: "MAME BackBit", label: (T) => T.mame_bb_format || T.mame_format };
      const ds = `darksoft/${GAME}/`;
      out.push({ path: ds + "prom", data: p1 }, { path: ds + "crom0", data: rw.interleaveWords(all.c1, all.c2) },
        { path: ds + "srom", data: all.s1 }, { path: ds + "m1rom", data: all.m1 }, { path: ds + "vroma0", data: all.v1 },
        { path: ds + "fpga", data: new TextEncoder().encode("10") });
      return { files: out, title: "MAME Darksoft BackBit", label: (T) => T.other_formats };
    },
  };
  return buildPort(files, ctx, P);
}
