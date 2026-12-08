// Ghouls'n Ghosts NEO : constructeur dans le navigateur (moteur pour fichiers/web/ui.js).
// Traduction de builder.py (outil Python 1.2) ; partie commune : fichiers/web/cps1/cps1-port.js.
import { buildPort } from "../../web/cps1/cps1-port.js";
import { loadProgram, buildGfx, buildP1 } from "./gng-gfx.js";

export const accept = ".zip";

export function build(files, ctx) {
  const P = {
    base: import.meta.url, manifest: "gng-1.2.json", game: "ghoulsneo", set: "ghouls", env: "GNG",
    label: "Ghouls'n Ghosts (MAME ghouls, World)", neoTitle: "Ghouls n Ghosts", neoName: "Ghouls n Ghosts.neo",
    zipTitle: "Ghouls n Ghosts NEO", description: "Ghouls'n Ghosts (Neo Geo port)", ngh: 0x0778, loadProgram,
    async parts(roms, prg, man) {
      const g = buildGfx(roms, prg, await P.bytes("logo_tiles.bin"));
      const { p1, want } = buildP1(prg, { pal_lut: g.palLut, s1_flip: g.s1Flip, prio_tab: g.prioTab }, man.layout,
        await P.inflate(await P.bytes("p1.patch")));
      return { p1, want, c1: g.c1, c2: g.c2, s1: g.s1 };
    },
  };
  return buildPort(files, ctx, P);
}
