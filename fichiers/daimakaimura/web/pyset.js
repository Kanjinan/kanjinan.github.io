// Ordre d'iteration d'un set CPython (3.x) d'entiers positifs ou nuls, insertions seules.
// Reproduit setobject.c (set_add_entry, set_table_resize, set_insert_clean) :
// les outils Python parcourent des sets et l'ordre fixe la numerotation des tuiles.
const LINEAR_PROBES = 9, PERTURB_SHIFT = 5, MINSIZE = 8;

export class PySet {
  constructor() {
    this.mask = MINSIZE - 1;
    this.table = new Array(MINSIZE).fill(undefined);
    this.fill = 0;
    this.used = 0;
  }

  add(key) {
    let mask = this.mask, i = key & mask, perturb = key;
    const t = this.table;
    for (;;) {
      let probes = i + LINEAR_PROBES <= mask ? LINEAR_PROBES : 0, j = i;
      do {
        const e = t[j];
        if (e === undefined) {
          t[j] = key;
          this.fill++;
          this.used++;
          if (this.fill * 5 < mask * 3) return;
          this.resize(this.used > 50000 ? this.used * 2 : this.used * 4);
          return;
        }
        if (e === key) return;
        j++;
      } while (probes--);
      perturb = Math.floor(perturb / 32);           // perturb >>= PERTURB_SHIFT (non signe)
      i = (i * 5 + 1 + perturb) % (mask + 1);
    }
  }

  resize(minused) {
    let size = MINSIZE;
    while (size <= minused) size *= 2;
    const old = this.table;
    this.table = new Array(size).fill(undefined);
    this.mask = size - 1;
    this.fill = this.used;
    for (const k of old) if (k !== undefined) this.insertClean(k);
  }

  insertClean(key) {
    const mask = this.mask, t = this.table;
    let i = key & mask, perturb = key;
    for (;;) {
      if (t[i] === undefined) { t[i] = key; return; }
      if (i + LINEAR_PROBES <= mask) {
        for (let j = 1; j <= LINEAR_PROBES; j++) if (t[i + j] === undefined) { t[i + j] = key; return; }
      }
      perturb = Math.floor(perturb / 32);
      i = (i * 5 + 1 + perturb) % (mask + 1);
    }
  }

  *[Symbol.iterator]() { for (const k of this.table) if (k !== undefined) yield k; }
  get size() { return this.used; }
}
