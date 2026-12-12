// Rapport d'erreur des constructeurs web : un bouton sous le journal copie tout ce qu'il faut pour un
// diagnostic (jeu, version de l'outil, navigateur, fichiers choisis, journal, pile), a coller en commentaire.
export function addReport(box, T, files, err) {
  const lines = [
    `${box.dataset.titre || document.title} - outil v${box.dataset.version || "?"}`,
    location.href,
    `Navigateur : ${navigator.userAgent}`,
    `Processeurs : ${navigator.hardwareConcurrency || "?"} ; memoire : ${navigator.deviceMemory ? navigator.deviceMemory + " Go" : "?"}`,
    `Fichiers : ${(files || []).map((f) => `${f.name} (${f.size} o)`).join(", ") || "-"}`,
    "Journal :",
    ...[...box.querySelectorAll(".wb-log li")].map((li, i) => `${i + 1}. ${li.textContent}`),
  ];
  if (err && err.stack) lines.push("Pile :", String(err.stack).split("\n").slice(0, 8).join("\n"));
  const text = lines.join("\n");
  const p = document.createElement("p");
  p.className = "wb-report";
  const b = document.createElement("button");
  b.type = "button";
  b.className = "button wb-copy";
  b.textContent = T.copy_report || "Copy the error report";
  const msg = document.createElement("span");
  msg.className = "meta";
  b.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(text);
      msg.textContent = " " + (T.copied || "");
    } catch {
      msg.textContent = " " + (T.copy_fail || "");
      if (!p.querySelector("textarea")) {
        const ta = document.createElement("textarea");
        ta.readOnly = true;
        ta.rows = 8;
        ta.value = text;
        p.append(ta);
        ta.select();
      }
    }
  });
  p.append(b, msg);
  box.querySelector(".wb-result").append(p);
}
