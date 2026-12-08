// In The Hunt NEO : constructeur dans le navigateur (moteur pour fichiers/web/ui.js).
// Traduction de builder.py (outil Python 1.4) ; partie commune : fichiers/web/cps1/cps1-port.js,
// MAME 0.289 pilote Irem M92 en WebAssembly (fichiers/web/m92/). Le joueur choisit inthunt.zip
// et neogeo.zip (BIOS : sfix.sfix sert a la S ROM).
import { buildPort } from "../../web/cps1/cps1-port.js";
import { loadProgram, applyCRecipe, applyPPatch, buildS1 } from "./ith-gfx.js";

export const accept = ".zip";
const m92 = (f) => new URL("../../web/m92/" + f, import.meta.url);

export function build(files, ctx) {
  const P = {
    base: import.meta.url, manifest: "ith-1.4.json", game: "ithneo", set: "inthunt",
    label: "In The Hunt (MAME inthunt, World) + neogeo.zip", neoTitle: "In The Hunt", neoName: "In The Hunt.neo",
    zipTitle: "In The Hunt NEO", description: "In The Hunt (Neo Geo port)", ngh: 0x077a, loadProgram,
    mameJs: m92("mame-m92.js"), mameWasm: m92("mame-m92.wasm"),
    encoder: new URL("./ith-sound.js", import.meta.url).href,
    extraArgs: ["-debug", "-debugger", "none"],
    // ithsound.render : un enregistrement par (commande, duree)
    jobKey: (s) => `c${s.cmd.toString(16).toUpperCase().padStart(2, "0")}_${s.secs}`,
    jobEnv: (src, secs) => ({ UC_SEQ: `${src.slice(1, 3)}@1.0`, UC_SECONDS: String(secs) }),
    // ithsound.assemble : 0x80 apres le dernier son
    finishV(vroms, plan) {
      let end = 0;
      for (const s of plan.segments) end = Math.max(end, s.start + s.size);
      vroms.v1.fill(0x80, end);
      return vroms;
    },
    async parts(roms, prg, man) {
      const { c1, c2, t8 } = applyCRecipe(await P.inflate(await P.bytes("c.recipe.z")), roms, man.c_size);
      const s1 = buildS1(roms["sfix.sfix"], t8);
      const { p1, want } = applyPPatch(await P.inflate(await P.bytes("p1.patch.z")), prg);
      return { p1, want, c1, c2, s1 };
    },
  };
  return fetch(new URL("ith-1.4.json", import.meta.url)).then((r) => r.json()).then((man) => {
    P.extraRoms = { "sfix.sfix": man.sfix };
    return buildPort(files, ctx, P);
  });
}
