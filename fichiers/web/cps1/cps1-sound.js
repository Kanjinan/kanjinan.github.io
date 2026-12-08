// Portages CPS1 : son (V1, V2) a partir des enregistrements MAME.
// Traduction fidele de gnglib / unsqlib / punlib (load_mono, build_vrom(s), resample, write_wav)
// et de adpcmtool.py (ngdevkit, LGPL).

export const CPS_FPS = 59.637405, CMD_FRAME = 120, REC_RATE = 48000;

/** WAV PCM 16 bits -> {rate, ch, pcm: Int16Array} */
export function parseWav(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tag = (o) => String.fromCharCode(buf[o], buf[o + 1], buf[o + 2], buf[o + 3]);
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("WAV");
  let o = 12, rate = 0, ch = 0, bits = 0, pcm = null;
  while (o + 8 <= buf.length) {
    const id = tag(o), size = dv.getUint32(o + 4, true);
    if (id === "fmt ") { ch = dv.getUint16(o + 10, true); rate = dv.getUint32(o + 12, true); bits = dv.getUint16(o + 22, true); }
    if (id === "data") {
      const n = Math.min(size, buf.length - o - 8) >> 1;
      pcm = new Int16Array(n);
      for (let i = 0; i < n; i++) pcm[i] = dv.getInt16(o + 8 + 2 * i, true);
      break;
    }
    o += 8 + size + (size & 1);
  }
  if (!pcm || bits !== 16) throw new Error("WAV");
  return { rate, ch, pcm };
}

/** load_mono(cut=True) : retire le debut jusqu'a la commande (trame cmdFrame), moyenne des canaux -> Float64Array */
export function loadMono(wav, cmdFrame = CMD_FRAME) {
  const { rate, ch, pcm } = parseWav(wav);
  const skip = Math.trunc(cmdFrame / CPS_FPS * rate);
  const frames = Math.floor(pcm.length / ch);
  const n = Math.max(0, frames - skip), x = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let c = 0; c < ch; c++) s += pcm[(skip + i) * ch + c];
    x[i] = s / ch;
  }
  return { x, rate };
}

const roundHalfEven = (v) => {
  const f = Math.floor(v), d = v - f;
  return d > 0.5 ? f + 1 : d < 0.5 ? f : (f % 2 === 0 ? f : f + 1);
};

// --- adpcmtool.py -------------------------------------------------------------
const A_STEP = [16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157,
  173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552];
const A_ADJ = [-1, -1, -1, -1, 2, 5, 7, 9];
const B_TAB = [57, 57, 57, 57, 77, 102, 128, 153];

export function encodeA(pcm16) {
  const total = Math.ceil(pcm16.length / 512) * 512;
  const out = new Uint8Array(total >> 1);
  let idx = 0, prev = 0;
  for (let i = 0; i < total; i++) {
    const s = i < pcm16.length ? pcm16[i] >> 4 : 0;
    let diff = s - prev;
    const sign = diff < 0 ? 8 : 0;
    diff = Math.abs(diff);
    let mag = 0, th = A_STEP[idx];
    if (diff >= th) { mag |= 4; diff -= th; }
    th >>= 1;
    if (diff >= th) { mag |= 2; diff -= th; }
    th >>= 1;
    if (diff >= th) mag |= 1;
    // decodage (etat du codec)
    let q = ((2 * mag + 1) * A_STEP[idx]) >> 3;
    if (sign) q = -q;
    prev = Math.max(-2048, Math.min(prev + q, 2047));
    idx = Math.max(0, Math.min(idx + A_ADJ[mag], 48));
    const n = sign | mag;
    if (i & 1) out[i >> 1] |= n; else out[i >> 1] = n << 4;
  }
  return out;
}

export function encodeB(pcm16) {
  const total = Math.ceil(pcm16.length / 512) * 512;
  const out = new Uint8Array(total >> 1);
  let step = 127, prev = 0;
  for (let i = 0; i < total; i++) {
    const s = i < pcm16.length ? pcm16[i] : 0;
    const diff = s - prev;
    const mag = Math.min(Math.floor((Math.abs(diff) * 65536) / (step * 16384)), 7);
    const sign = diff < 0 ? 8 : 0;
    let q = ((2 * mag + 1) * step) >> 3;
    if (sign) q = -q;
    prev = Math.max(-32768, Math.min(prev + q, 32767));
    step = Math.max(127, Math.min((step * B_TAB[mag]) >> 6, 24576));
    const n = sign | mag;
    if (i & 1) out[i >> 1] |= n; else out[i >> 1] = n << 4;
  }
  return out;
}

/** Un segment du plan : extrait, gain (punlib), reechantillonne (resample(x, n) -> Float64Array), encode.
 *  -> Uint8Array de s.size octets */
export function encodeSegment(x, s, resample, gain = 1) {
  let seg = x.subarray(s.a, s.b);
  if (seg.length !== s.b - s.a) throw new Error(`enregistrement ${s.src} trop court / recording too short`);
  if (gain !== 1) seg = seg.map((v) => v * gain);
  const n = roundHalfEven((seg.length * s.rate) / (s.srate || REC_RATE));
  const y = n > 0 ? resample(seg, n) : new Float64Array(0);
  const pcm = new Int16Array(y.length);
  for (let i = 0; i < y.length; i++) { const v = roundHalfEven(y[i]); pcm[i] = v < -32768 ? -32768 : v > 32767 ? 32767 : v; }
  let data = s.kind === "a" ? encodeA(pcm) : encodeB(pcm);
  if (data.length % 256) { const d = new Uint8Array(data.length + 256 - (data.length % 256)); d.set(data); data = d; }
  if (data.length !== s.size) throw new Error(`${s.name} : ${data.length} octets au lieu de ${s.size}`);
  return data;
}

/** Encodage des segments d'un enregistrement (appele par cps1-worker.js).
 *  opts : {cmdFrame, gain} -> [{start, kind, data}] */
export function encodeJob(wav, segments, resample, opts) {
  const { x } = loadMono(wav, opts.cmdFrame || CMD_FRAME);
  return segments.map((s) => ({ start: s.start, kind: s.kind, data: encodeSegment(x, s, resample, opts.gain || 1) }));
}
