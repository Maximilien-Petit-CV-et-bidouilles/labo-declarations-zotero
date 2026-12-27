// Le lecteur du bloc [DLAB] est unique : les trois fonctions s'appuient sur lib/dlab.js
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { parseFlags, upsertDLAB } = require("../netlify/functions/lib/dlab.js");

test("parseFlags : cas courants et dégradés", () => {
  assert.deepEqual(parseFlags(""), {});
  assert.deepEqual(parseFlags(null), {});
  assert.deepEqual(parseFlags("[DLAB]\nhal_create: yes\n"), {});            // non fermé
  assert.deepEqual(parseFlags("[/DLAB]\n[DLAB]"), {});                       // inversé
  assert.deepEqual(parseFlags("Note\n[DLAB]\r\nhal_create: yes\r\naxes: PICMAP,OCSO\r\n[/DLAB]"), { hal_create: "yes", axes: "PICMAP,OCSO" });
  assert.deepEqual(parseFlags("[DLAB]\n  ddrs :  no  \nhal_id: hal-01: x\nvide\n[/DLAB]"), { ddrs: "no", hal_id: "hal-01: x" });
  assert.deepEqual(parseFlags("[DLAB]\nddrs: yes\nddrs: no\n[/DLAB]"), { ddrs: "no" });
});

test("upsertDLAB et parseFlags restent cohérents", () => {
  const out = upsertDLAB("Declarant: A\n\n[DLAB]\nhal_create: yes\n[/DLAB]", { hal_done: "yes", hal_create: null });
  assert.deepEqual(parseFlags(out), { hal_done: "yes" });
});

test("aucune fonction ne garde son propre lecteur", () => {
  const dir = path.join(__dirname, "..", "netlify", "functions");
  for (const f of ["public-suivi.js", "admin-items.js", "admin-update-status.js"]) {
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    assert.match(src, /require\("\.\/lib\/dlab"\)/, f);
    assert.doesNotMatch(src, /indexOf\("\[DLAB\]"\)/, f);
  }
});
