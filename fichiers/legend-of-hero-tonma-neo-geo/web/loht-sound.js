// Legend of Hero Tonma NEO : encodage des sons (appele par fichiers/web/cps1/cps1-worker.js),
// et voix lues dans tom_m44 (fichier du joueur). Traduction fidele de tools/build_sound.py et
// tools/sound_loop.py (load_wav) : calculs en float32 comme numpy.
import { parseWav, encodeA, encodeB } from "../../web/cps1/cps1-sound.js";

const f32 = Math.fround;
const roundHalfEven = (v) => {
  const f = Math.floor(v), d = v - f;
  return d > 0.5 ? f + 1 : d < 0.5 ? f : (f % 2 === 0 ? f : f + 1);
};

/** mame() + load_wav : mono float32 (moyenne des canaux), debut coupe a t0 (V30 en 1000:0000) + 1 s */
function loadWav(wav, skip) {
  const { ch, pcm } = parseWav(wav);
  const frames = Math.floor(pcm.length / ch);
  const n = Math.max(0, frames - skip), x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let c = 0; c < ch; c++) s = f32(s + pcm[(skip + i) * ch + c]);
    x[i] = ch > 1 ? f32(s / ch) : s;
  }
  return x;
}

/** np.linspace(1, 0, n, dtype=float32) */
function linspace10(n) {
  const out = new Float32Array(n);
  if (n === 1) { out[0] = 1; return out; }
  const step = -1 / (n - 1);
  for (let i = 0; i < n; i++) out[i] = f32(i * step + 1);
  out[n - 1] = 0;
  return out;
}

/** encode(pcm * gain) : arrondi, ecretage, ADPCM-A ou B */
function encodeGain(y, seg) {
  const g = f32(seg.gain), pcm = new Int16Array(y.length);
  for (let i = 0; i < y.length; i++) {
    const v = roundHalfEven(f32(f32(y[i]) * g));
    pcm[i] = v < -32768 ? -32768 : v > 32767 ? 32767 : v;
  }
  const data = seg.kind === "a" ? encodeA(pcm) : encodeB(pcm);
  if (data.length !== seg.size) throw new Error(`son ${seg.name} : ${data.length} octets au lieu de ${seg.size}`);
  return data;
}

/** sons enregistres dans MAME : music_parts() / trim() pour chaque segment -> [{start, kind, data}] */
export function encodeJob(wav, segments, resample) {
  const x0 = loadWav(wav, segments[0].skip);
  return segments.map((seg) => {
    const { a, b } = seg;
    if (x0.length < b) throw new Error(`rendu trop court / recording too short (${seg.name})`);
    let x = x0;
    if (seg.fade) {
      x = x0.slice();
      const n = seg.fade, l = linspace10(n);
      for (let i = 0; i < n; i++) x[b - n + i] = f32(x[b - n + i] * l[i]);
    }
    const y = resample(Float64Array.from(x.subarray(a, b)), seg.n);
    return { start: seg.start, kind: seg.kind, data: encodeGain(y, seg) };
  });
}

/** voice_pcm() : echantillons 8 bits de tom_m44, (v - 128) * 94, reechantillonnes */
export function encodeVoices(m44, voices, resample) {
  return voices.map((seg) => {
    const x = new Float64Array(seg.b - seg.a);
    for (let i = 0; i < x.length; i++) x[i] = f32((m44[seg.a + i] - 128) * seg.level);
    return { start: seg.start, data: encodeGain(resample(x, seg.n), seg) };
  });
}
