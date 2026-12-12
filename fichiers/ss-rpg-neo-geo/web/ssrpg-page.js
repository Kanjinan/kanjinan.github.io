// Constructeur dans le navigateur : interface de la fiche du jeu.
// Tout se passe sur l'ordinateur du joueur ; rien n'est envoye sur Internet.
import * as core from "./ssrpg-core.js";
import { addReport } from "../../web/report.js";

const box = document.getElementById("webbuild");
const T = JSON.parse(box.dataset.t);                  // textes traduits (_data/i18n.yml)
const BASE = new URL(".", import.meta.url);
const $ = (s) => box.querySelector(s);
const input = $("input[type=file]"), drop = $(".wb-drop"), go = $(".wb-go"), log = $(".wb-log"), bar = $("progress");
let chosen = [];                                       // [File]

const fmt = (s, ...a) => a.reduce((r, v) => r.replace("%s", v), s);
function say(msg, cls) {
  const li = document.createElement("li");
  li.textContent = msg;
  if (cls) li.className = cls;
  log.append(li);
  return li;
}

function choose(files) {
  chosen = files.filter((f) => /\.(cue|bin)$/i.test(f.name));
  const cue = chosen.filter((f) => /\.cue$/i.test(f.name)).length;
  const bin = chosen.length - cue;
  $(".wb-files").textContent = fmt(T.chosen, cue, bin);
  go.disabled = !(cue && bin);
}

input.addEventListener("change", () => choose([...input.files]));
drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", async (e) => {
  e.preventDefault();
  drop.classList.remove("over");
  const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
  choose(entries.length ? await walkEntries(entries) : [...e.dataTransfer.files]);
});

async function walkEntries(entries) {
  const out = [];
  for (const en of entries) {
    if (en.isFile) out.push(await new Promise((ok, ko) => en.file(ok, ko)));
    else if (en.isDirectory) {
      const rd = en.createReader();
      let batch;
      do {
        batch = await new Promise((ok, ko) => rd.readEntries(ok, ko));
        out.push(...(await walkEntries(batch)));
      } while (batch.length);
    }
  }
  return out;
}

go.addEventListener("click", () => {
  go.disabled = input.disabled = true;
  log.replaceChildren();
  $(".wb-result").replaceChildren();
  build().catch((err) => {
    say(T.error + " " + (err.userMsg || String(err.message || err)), "err");
    console.error(err);
    addReport(box, T, chosen, err);
  }).finally(() => { go.disabled = input.disabled = false; bar.hidden = true; });
});

const fail = (msg) => { const e = new Error(msg); e.userMsg = msg; throw e; };
const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");

async function build() {
  const t0 = performance.now();
  const man = await (await fetch(new URL(box.dataset.manifest, BASE))).json();
  const patchP = fetch(new URL(man.patch, BASE)).then(async (r) => {
    if (!r.ok) throw new Error("patch " + r.status);
    const ds = r.body.pipeThrough(new DecompressionStream("gzip"));
    return new Uint8Array(await new Response(ds).arrayBuffer());
  });

  // [1] le CD
  say(T.step_cd);
  const cues = chosen.filter((f) => /\.cue$/i.test(f.name));
  const byName = new Map(chosen.map((f) => [f.name.toLowerCase(), f]));
  let tracks, cueFile;
  for (const c of cues) {
    try {
      tracks = core.cueTracks(core.parseCue(await c.text()), (n) => byName.get(n.toLowerCase())?.size);
      cueFile = c;
      break;
    } catch (e) {
      if (!(e instanceof core.CdError)) throw e;
      if (cues.length === 1) fail(fmt(T.missing, e.detail));
    }
  }
  if (!tracks) fail(T.no_cue);
  const fileOf = (t) => byName.get(t.file.toLowerCase());
  const want = man.tracks;
  for (const n of Object.keys(want))
    if (!tracks[n] || tracks[n].size !== want[n].size) fail(fmt(T.bad_cd, n, man.cd_name));
  const nAudio = Object.keys(want).length - 1;
  bar.hidden = false;
  bar.max = nAudio + 2;
  bar.value = 0;

  // piste 1 : verification + fichiers du CD
  const t1 = tracks[1];
  const buf1 = await fileOf(t1).slice(t1.offset, t1.offset + t1.size).arrayBuffer();
  if (hex(await crypto.subtle.digest("SHA-1", buf1)) !== want[1].sha1) fail(fmt(T.bad_cd, 1, man.cd_name));
  const raw1 = new Uint8Array(buf1);
  const iso = await core.readIso(async (o, l) => raw1.subarray(o, o + l));
  bar.value++;
  say(fmt(T.step_iso, Math.round(iso.length / 1048576)));

  // [2] la musique, en parallele
  const line = say(fmt(T.step_music, 0, nAudio));
  const enc = await musicPool(tracks, fileOf, man, nAudio, (done) => {
    line.textContent = fmt(T.step_music, done, nAudio);
    bar.value = 1 + done;
  });

  // [3] la ROM
  say(T.step_rom);
  const source = new Uint8Array(iso.length + core.VSIZE);
  source.set(iso);
  let p = iso.length;
  for (let n = 2; n <= nAudio + 1; n++) { source.set(enc[n], p); p += enc[n].length; }
  const parts = core.applyPatch(source, await patchP);
  let ok = true;
  for (const { name, data } of parts) {
    const same = hex(await crypto.subtle.digest("SHA-1", data)) === man.sha1[name];
    if (!same) { ok = false; say(fmt(T.sect_bad, name), "err"); }
  }
  bar.value = bar.max;
  if (!ok) fail(T.rom_bad);

  const blob = new Blob(parts.map((x) => x.data), { type: "application/octet-stream" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = man.neo_name;
  a.className = "button";
  a.textContent = "⬇ " + man.neo_name;
  $(".wb-result").append(a);
  say(fmt(T.done, Math.round((performance.now() - t0) / 1000)), "ok");
  if (window.goatcounter && window.goatcounter.count)
    window.goatcounter.count({ path: "outil-web-" + box.dataset.slug, title: "Outil web " + man.version, event: true });
}

function musicPool(tracks, fileOf, man, nAudio, progress) {
  const nw = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
  const todo = [];
  for (let n = 2; n <= nAudio + 1; n++) todo.push(n);
  todo.sort((a, b) => tracks[b].size - tracks[a].size);   // les plus longues d'abord
  const enc = {};
  let done = 0;
  return new Promise((resolve, reject) => {
    const workers = [];
    const stop = (e) => { workers.forEach((w) => w.terminate()); reject(e); };
    const next = async (w) => {
      const n = todo.shift();
      if (n === undefined) { w.terminate(); if (done === nAudio) resolve(enc); return; }
      const t = tracks[n];
      const buf = await fileOf(t).slice(t.offset, t.offset + t.size).arrayBuffer();
      w.postMessage({ n, buf, music: man.music }, [buf]);
    };
    for (let i = 0; i < nw; i++) {
      const w = new Worker(new URL("ssrpg-worker.js", import.meta.url), { type: "module" });
      workers.push(w);
      w.onerror = (e) => stop(new Error(e.message || "worker"));
      w.onmessage = (e) => {
        const r = e.data;
        if (r.error) return stop(new Error(r.error));
        if (r.sha1 !== man.tracks[r.n].sha1) {
          const err = new Error();
          err.userMsg = fmt(T.bad_cd, r.n, man.cd_name);
          return stop(err);
        }
        enc[r.n] = r.enc;
        progress(++done);
        next(w).catch(stop);
      };
      next(w).catch(stop);
    }
  });
}
