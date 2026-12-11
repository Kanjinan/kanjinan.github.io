// Willow NEO : encodage du son (charge par fichiers/web/cps1/cps1-worker.js).
// Comme cps1-sound.js, plus les boucles imposees de tools/build_sound.py (manual_loop) :
// fin de boucle en fondu enchaine vers l'audio qui precede son debut, puis boucle etiree
// a un nombre entier de blocs ADPCM-B. xfade.bin : fenetre sin^2 calculee par numpy.
import { loadMono, encodeSegment, CMD_FRAME } from "../../web/cps1/cps1-sound.js";

const XF = new Float64Array(await (await fetch(new URL("xfade.bin", import.meta.url))).arrayBuffer());

export function encodeJob(wav, segments, resample, opts) {
  const { x } = loadMono(wav, opts.cmdFrame || CMD_FRAME);
  return segments.map((s) => {
    if (!s.xf) return { start: s.start, kind: s.kind, data: encodeSegment(x, s, resample, opts.gain || 1) };
    const L = s.a, P = s.b - s.a, F = s.xf;
    if (F !== XF.length || x.length < s.b) throw new Error(`${s.name} : enregistrement trop court / recording too short`);
    const loop = x.slice(L, L + P);
    for (let i = 0; i < F; i++) {
      const k = P - F + i, w = XF[i];
      loop[k] = loop[k] * (1 - w) + x[L - F + i] * w;
    }
    const y = resample(loop, s.to);
    return { start: s.start, kind: s.kind, data: encodeSegment(y, { ...s, a: 0, b: y.length }, resample, opts.gain || 1) };
  });
}
