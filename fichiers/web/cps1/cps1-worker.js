// Worker commun aux portages CPS1 : enregistre une commande son du jeu original dans MAME (WebAssembly),
// puis encode en ADPCM les segments du plan qui viennent de cet enregistrement.
import { loadMono, encodeSegment } from "./cps1-sound.js";
import ResampleModule from "./resample.mjs";

let mameFactory, mameWasm, romZip, lua, fft, set, cmdFrame, gain;

async function init(d) {
  const [src, wasm] = await Promise.all([
    fetch(d.mameJs).then((r) => r.text()),
    WebAssembly.compileStreaming(fetch(d.mameWasm)),
  ]);
  mameFactory = new Function(src + "\nreturn MameModule;")();
  mameWasm = wasm;
  romZip = d.romZip;
  lua = d.lua;
  set = d.set;               // jeu MAME : ghouls, unsquad, punisher...
  cmdFrame = d.cmdFrame;     // trame ou part la commande (debut coupe)
  gain = d.gain;
  fft = await ResampleModule();
}

// gnglib.resample (pocketfft de numpy) via WebAssembly
function resample(x, n) {
  const px = fft._malloc(x.length * 8), po = fft._malloc(n * 8);
  fft.HEAPF64.set(x, px / 8);
  fft._resample(px, x.length, n, po);
  const y = fft.HEAPF64.slice(po / 8, po / 8 + n);
  fft._free(px);
  fft._free(po);
  return y;
}

/** builder.py record() : mame <set> -video none -nothrottle -samplerate 48000 -wavwrite ... */
async function record(src, env) {
  const log = [];
  const M = await mameFactory({
    instantiateWasm: (imports, ok) => { WebAssembly.instantiate(mameWasm, imports).then((inst) => ok(inst, mameWasm)); return {}; },
    print: (t) => log.push(t),
    printErr: (t) => log.push(t),
    preRun: [(m) => {
      for (const [k, v] of Object.entries(env)) m.ENV[k] = v;   // variables lues par le script Lua
      m.FS.mkdir("/roms");
      m.FS.writeFile(`/roms/${set}.zip`, romZip);
      m.FS.writeFile("/render_sound.lua", lua);
    }],
  });
  let code = 0;
  try {
    code = M.callMain([set, "-noreadconfig", "-rompath", "/roms", "-video", "none", "-sound", "none",
      "-nothrottle", "-skip_gameinfo", "-keyboardprovider", "none", "-mouseprovider", "none", "-joystickprovider", "none", "-lightgunprovider", "none", "-samplerate", "48000", "-wavwrite", "/rec.wav",
      "-autoboot_script", "/render_sound.lua"]);
  } catch (e) {
    if (e && e.name === "ExitStatus") code = e.status; else throw e;
  }
  let wav;
  try { wav = M.FS.readFile("/rec.wav"); } catch { wav = null; }
  if (code !== 0 || !wav) throw new Error(`MAME (${src}, code ${code}) : ${log.slice(-8).join(" | ")}`);
  return wav;
}

self.onmessage = async (e) => {
  const d = e.data;
  try {
    if (d.type === "init") { await init(d); self.postMessage({ type: "ready" }); return; }
    const t0 = performance.now();
    const wav = await record(d.src, d.env);
    const t1 = performance.now();
    const { x } = loadMono(wav, cmdFrame);
    const out = d.segments.map((s) => ({ start: s.start, kind: s.kind, data: encodeSegment(x, s, resample, gain) }));
    self.postMessage({ type: "done", src: d.src, out, ms: [t1 - t0, performance.now() - t1] }, out.map((o) => o.data.buffer));
  } catch (err) {
    self.postMessage({ type: "error", src: d.src, error: String(err && err.message || err) });
  }
};
