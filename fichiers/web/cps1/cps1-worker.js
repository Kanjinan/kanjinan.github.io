// Worker commun aux portages (CPS1, M92) : enregistre une commande son du jeu original dans MAME
// (WebAssembly), puis encode en ADPCM les segments du plan qui viennent de cet enregistrement.
// Le module d'encodage (encodeJob) est propre a l'outil : cps1-sound.js par defaut.
import ResampleModule from "./resample.mjs";

let mameFactory, mameWasm, romZip, lua, fft, set, opts, enc, extraArgs, mem;

// Emscripten lance des objets qui ne sont pas des Error (exception C++ de MAME : CppException,
// erreur du systeme de fichiers : ErrnoError) ; String() en ferait "[object Object]".
function describe(e) {
  if (e instanceof Error) return (e.name && e.name !== "Error" ? e.name + ": " : "") + e.message;
  if (e && e.excPtr !== undefined) {
    let type = "?";
    try {   // ExceptionInfo (excPtr - 24) -> std::type_info -> nom decore (ex. St9bad_alloc)
      const u32 = new Uint32Array(mem.buffer), u8 = new Uint8Array(mem.buffer);
      let p = u32[(u32[(e.excPtr - 20) >> 2] + 4) >> 2], t = "";
      while (u8[p] && t.length < 120) t += String.fromCharCode(u8[p++]);
      if (t) type = t;
    } catch {}
    return `C++ exception ${type}`;
  }
  if (e && e.name === "ErrnoError") return `FS errno ${e.errno}`;
  try { return JSON.stringify(e); } catch { return String(e); }
}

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
  opts = d.opts || {};       // options de l'encodage (trame de la commande, gain...)
  extraArgs = d.extraArgs || [];
  enc = await import(d.encoder || new URL("./cps1-sound.js", import.meta.url).href);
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
  let M;
  try { M = await mameFactory({
    instantiateWasm: (imports, ok) => { WebAssembly.instantiate(mameWasm, imports).then((inst) => { mem = Object.values(inst.exports).find((v) => v instanceof WebAssembly.Memory); ok(inst, mameWasm); }); return {}; },
    print: (t) => log.push(t),
    printErr: (t) => log.push(t),
    preRun: [(m) => {
      for (const [k, v] of Object.entries(env)) m.ENV[k] = v;   // variables lues par le script Lua
      m.FS.mkdir("/roms");
      m.FS.writeFile(`/roms/${set}.zip`, romZip);
      m.FS.writeFile("/render_sound.lua", lua);
    }],
  }); } catch (e) { throw new Error(`MAME init (${src}) : ${describe(e)}`); }
  let code = 0;
  try {
    code = M.callMain([set, "-noreadconfig", "-rompath", "/roms", "-video", "none", "-sound", "none",
      "-nothrottle", "-skip_gameinfo", "-keyboardprovider", "none", "-mouseprovider", "none", "-joystickprovider", "none", "-lightgunprovider", "none", "-samplerate", "48000", "-wavwrite", "/rec.wav",
      "-autoboot_script", "/render_sound.lua", ...extraArgs]);
  } catch (e) {
    if (e && e.name === "ExitStatus") code = e.status;
    else throw new Error(`MAME (${src}) : ${describe(e)} | ${log.slice(-8).join(" | ")}`);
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
    const out = enc.encodeJob(wav, d.segments, resample, opts);
    self.postMessage({ type: "done", src: d.src, out, ms: [t1 - t0, performance.now() - t1] }, out.map((o) => o.data.buffer));
  } catch (err) {
    self.postMessage({ type: "error", src: d.src, error: describe(err) });
  }
};
