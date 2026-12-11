// Legend of Hero Tonma NEO : constructeur dans le navigateur (moteur pour fichiers/web/ui.js).
// Refait chez le joueur ce que fait build.sh du projet : traduction du programme V30 en 68000
// (loht-trans.js), assemblage (loht-asm.js), graphismes (loht-gfx.js), son enregistre dans
// MAME 0.289 (pilote Irem M72 en WebAssembly, fichiers/web/m72/) puis encode en ADPCM.
// Partie commune : fichiers/web/cps1/cps1-port.js. Le joueur choisit loht.zip et neogeo.zip.
import { buildPort } from "../../web/cps1/cps1-port.js";
import ResampleModule from "../../web/cps1/resample.mjs";
import * as rw from "../../web/romweb.js";
import { translate, maincpu } from "./loht-trans.js";
import { assemble } from "./loht-asm.js";
import { buildGfx } from "./loht-gfx.js";
import { encodeVoices } from "./loht-sound.js";

export const accept = ".zip";
const VERSION = "1.0";
const m72 = (f) => new URL("../../web/m72/" + f, import.meta.url);

/** resample (pocketfft de numpy) via WebAssembly, pour les voix */
async function resampler() {
  const fft = await ResampleModule();
  return (x, n) => {
    const px = fft._malloc(x.length * 8), po = fft._malloc(n * 8);
    fft.HEAPF64.set(x, px / 8);
    fft._resample(px, x.length, n, po);
    const y = fft.HEAPF64.slice(po / 8, po / 8 + n);
    fft._free(px);
    fft._free(po);
    return y;
  };
}

/** P ROM : gabarit (notre code) + code traduit + tables + programme V30 en banque ($200000) */
export async function buildP1(roms, man, P) {
  const M = maincpu(roms);
  const tr = translate(M, man.trans);
  if (tr.nerr) throw new Error(`traduction : ${tr.nerr} erreur(s)`);
  const z = man.zones;
  const code = assemble(tr.text, { syms: man.syms, bases: { text: z.x86_text[0], rodata: z.x86_tab[0] } });
  // RAM du V30 au demarrage : etat + table des scores recopiee du programme, mots echanges
  const ram = await P.bytes("ramboot.bin");
  for (const [dst, src, n] of man.ramboot) ram.set(M.subarray(src, src + n), dst);
  for (let i = 0; i < ram.length; i += 2) { const t = ram[i]; ram[i] = ram[i + 1]; ram[i + 1] = t; }
  const g = buildGfx(M, roms, roms["sfix.sfix"], await P.bytes("logo_tiles.bin"));
  const tab = assemble(g.gfxText, { syms: {}, bases: { text: 0, rodata: z.gfx[0] }, incbin: () => ram });
  const main = await P.inflate(await P.bytes("p1.tpl.z"));
  const put = (zone, d) => {
    if (d.length !== zone[1] - zone[0]) throw new Error("P1 : taille " + d.length);
    main.set(d, zone[0]);
  };
  put(z.x86_text, code.text);
  put(z.x86_tab, code.rodata);
  put(z.gfx, tab.rodata);
  // tools/pad_rom.py --p2 --swap : 1er Mo + programme V30 (banque), octets echanges, 0xFF jusqu'a 2 Mo
  const p1 = new Uint8Array(0x200000).fill(0xff);
  p1.set(main.subarray(0, 0x100000));
  p1.set(g.romX86, 0x100000);
  for (let i = 0; i < 0x180000; i += 2) { const t = p1[i]; p1[i] = p1[i + 1]; p1[i + 1] = t; }
  return { p1, c1: g.c1, c2: g.c2, s1: g.s1, M };
}

export function build(files, ctx) {
  let voices = null;
  const P = {
    base: import.meta.url, manifest: `loht-${VERSION}.json`, game: "lohtneo", set: "loht",
    label: "Legend of Hero Tonma (MAME loht, World) + neogeo.zip", neoTitle: "Legend of Hero Tonma",
    neoName: "Legend of Hero Tonma.neo", zipTitle: "Legend of Hero Tonma NEO", description: "Legend of Hero Tonma (Neo Geo port)",
    ngh: 0x077c, loadProgram: (roms) => maincpu(roms),
    mameJs: m72("mame-m72.js"), mameWasm: m72("mame-m72.wasm"),
    encoder: new URL("./loht-sound.js", import.meta.url).href,
    extraArgs: ["-debug", "-debugger", "none"],
    // build_sound.render : un enregistrement par commande (arrete apres le dernier echantillon utile du plan) ;
    // commande sur le port 0x00 1 s apres t0
    jobKey: (s) => `c${s.cmd.toString(16).toUpperCase().padStart(2, "0")}`,
    jobEnv: (src, secs) => ({ LS_SEQ: `0:${src.slice(1, 3)}@1.0`, LS_SECONDS: String(secs) }),
    // voix (tom_m44) a leur place, puis 0x80 apres le dernier son
    finishV(vroms, plan) {
      let end = 0;
      for (const v of voices) vroms.v1.set(v.data, v.start);
      for (const s of [...plan.segments, ...plan.voices]) end = Math.max(end, s.start + s.size);
      vroms.v1.fill(0x80, end);
      return vroms;
    },
    async parts(roms, prg, man) {
      const g = await buildP1(roms, man, P);
      const plan = await (await fetch(new URL("sound_plan.json", import.meta.url))).json();
      voices = encodeVoices(roms["tom_m44.ic44"], plan.voices, await resampler());
      return { p1: g.p1, want: man.sha1.p1, c1: g.c1, c2: g.c2, s1: g.s1 };
    },
  };
  return fetch(new URL(P.manifest, import.meta.url)).then((r) => r.json()).then((man) => {
    P.extraRoms = { "sfix.sfix": man.sfix };
    return buildPort(files, ctx, P);
  });
}

export { rw };
