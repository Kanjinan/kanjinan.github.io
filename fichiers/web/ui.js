// Interface commune des constructeurs de ROM dans le navigateur (fiche d'un jeu).
// Le moteur du jeu (data-engine) exporte build(files, ctx) -> [{name, blob, label}].
// Tout se passe sur l'ordinateur du joueur ; rien n'est envoye sur Internet.

import { addReport } from "./report.js";

const box = document.getElementById("webbuild");
const T = JSON.parse(box.dataset.t);
const $ = (s) => box.querySelector(s);
const input = $("input[type=file]"), drop = $(".wb-drop"), go = $(".wb-go"), log = $(".wb-log"), bar = $("progress");
const engineP = import(new URL(box.dataset.engine, location.href).href);
let chosen = [];

const fmt = (s, ...a) => a.reduce((r, v) => r.replace("%s", v), s);
function say(msg, cls) {
  const li = document.createElement("li");
  li.textContent = msg;
  if (cls) li.className = cls;
  log.append(li);
  return li;
}
class UserError extends Error {}
const fail = (msg) => { throw new UserError(msg); };

function choose(files) {
  chosen = files;
  $(".wb-files").textContent = files.length === 1 ? files[0].name : fmt(T.chosen_n, files.length);
  go.disabled = !files.length;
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

go.addEventListener("click", async () => {
  go.disabled = input.disabled = true;
  log.replaceChildren();
  $(".wb-result").replaceChildren();
  const t0 = performance.now();
  try {
    const engine = await engineP;
    bar.hidden = false;
    bar.removeAttribute("value");
    const ctx = { T, fmt, say, fail, progress: (v, max) => { bar.max = max; bar.value = v; } };
    const results = await engine.build(chosen, ctx);
    for (const r of results) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(r.blob);
      a.download = r.name;
      a.className = "button";
      a.textContent = "⬇ " + (r.label || r.name);
      a.title = r.name;
      $(".wb-result").append(a, " ");
    }
    say(fmt(T.done, Math.max(1, Math.round((performance.now() - t0) / 1000))), "ok");
    if (window.goatcounter && window.goatcounter.count)
      window.goatcounter.count({ path: "outil-web-" + box.dataset.slug, title: "Outil web " + box.dataset.slug, event: true });
  } catch (err) {
    say(T.error + " " + (err instanceof UserError ? err.message : String(err.message || err)), "err");
    console.error(err);
    addReport(box, T, chosen, err);
  } finally {
    go.disabled = input.disabled = false;
    bar.hidden = true;
  }
});
