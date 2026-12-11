// Willow NEO : constructeur dans le navigateur (moteur pour fichiers/web/ui.js).
// Traduction de la chaine de build du projet (build_gfx.py, build_prom.py, build_sound.py) ;
// partie commune : fichiers/web/cps1/cps1-port.js (MAME CPS1 en WebAssembly pour le son).
import { buildPort } from "../../web/cps1/cps1-port.js";
import { buildP1 } from "../../web/cps1/cps1-gfx.js";
import { loadProgram, buildGfx, crtText } from "./wlw-gfx.js";

export const accept = ".zip";

export function build(files, ctx) {
  const P = {
    base: import.meta.url, manifest: "wlw-0.1.json", game: "willowneo", set: "willow", env: "SND",
    label: "Willow (MAME willow, World)", neoTitle: "Willow", neoName: "Willow.neo",
    zipTitle: "Willow NEO", description: "Willow (Neo Geo port)", ngh: 0x0780, loadProgram,
    encoder: new URL("./wlw-sound.js", import.meta.url).href,
    async parts(roms, prg, man) {
      const g = buildGfx(roms, prg, await P.bytes("logo_tiles.bin"), man);
      const tables = { pal_lut: g.palLut, s1_tab: g.s1Tab, hi_tab: g.hiTab };
      const { p1, want } = buildP1(crtText(prg), tables, man.layout, await P.inflate(await P.bytes("p1.patch")), "WLWNEOP1");
      return { p1, want, c1: g.c1, c2: g.c2, s1: g.s1 };
    },
  };
  return buildPort(files, ctx, P);
}
