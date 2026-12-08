// U.N. Squadron NEO : constructeur dans le navigateur (moteur pour fichiers/web/ui.js).
// Traduction de builder.py (outil Python 0.2) ; partie commune : fichiers/web/cps1/cps1-port.js.
import { buildPort } from "../../web/cps1/cps1-port.js";
import { buildP1 } from "../../web/cps1/cps1-gfx.js";
import { loadProgram, buildGfx, renderRecipe } from "./unsq-gfx.js";

export const accept = ".zip";

export function build(files, ctx) {
  const P = {
    base: import.meta.url, manifest: "unsq-0.2.json", game: "unsquadneo", set: "unsquad", env: "SND",
    label: "U.N. Squadron (MAME unsquad, USA)", neoTitle: "U.N. Squadron", neoName: "UN Squadron.neo",
    zipTitle: "UN Squadron NEO", description: "U.N. Squadron (Neo Geo port)", ngh: 0x0780, loadProgram,
    async parts(roms, prg, man) {
      const g = buildGfx(roms, await P.bytes("logo_tiles.bin"));
      const tables = { pal_lut: g.palLut, s1_tab: g.s1Tab };
      for (const r of await (await fetch(new URL("text_fr.json", import.meta.url))).json()) tables[r.name] = renderRecipe(prg, r.parts);
      const { p1, want } = buildP1(prg, tables, man.layout, await P.inflate(await P.bytes("p1.patch")), "UNSQNEP1");
      return { p1, want, c1: g.c1, c2: g.c2, s1: g.s1 };
    },
  };
  return buildPort(files, ctx, P);
}
