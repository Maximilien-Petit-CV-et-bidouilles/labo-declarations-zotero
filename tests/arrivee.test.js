// Année d'arrivée au laboratoire : validation, confidentialité (jamais dans /chercheurs.js) et collage d'une liste.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const fs = require("fs");
const F = (p) => path.join(__dirname, "..", p);

require.cache[require.resolve("@netlify/blobs")] = { id: "x", filename: "x", loaded: true, exports: {
  connectLambda() {},
  getStore() {
    const v = { list: [{ nom: "Alice Martin", arrivee: "2019" }] };
    return { async get() { return v; }, async list() { return { blobs: [{ key: "v/1234567890123-abcd" }] }; } };
  } } };

const L = require(F("netlify/functions/lib/chercheurs.js"));
const A = require(F("assets/arrivee-core.js"));

test("année d'arrivée : gardée si valide, absente si vide, refusée sinon", () => {
  assert.equal(L.validateList([{ nom: "Alice Martin", arrivee: "2019" }]).list[0].arrivee, "2019");
  assert.ok(!("arrivee" in L.validateList([{ nom: "Alice Martin", arrivee: "" }]).list[0]));
  for (const x of ["19", "septembre", "1800", "2999"]) assert.equal(L.validateList([{ nom: "Alice Martin", arrivee: x }]).ok, false, x);
});

test("année d'arrivée : jamais dans /chercheurs.js ni dans les listes du dépôt public", async () => {
  const r = await require(F("netlify/functions/chercheurs-js.js")).handler({ httpMethod: "GET", headers: {} });
  assert.match(r.body, /Alice Martin/);
  assert.doesNotMatch(r.body, /arrivee|2019/);
  for (const f of ["chercheurs.js", "netlify/functions/lib/chercheurs-seed.json"]) assert.doesNotMatch(fs.readFileSync(F(f), "utf8"), /arrivee/, f);
});

test("collage d'une liste « Nom ; année »", () => {
  const list = [{ nom: "Alice Martin" }, { nom: "Élodie Durand", variantes: ["Élodie Petit-Test"] }, { nom: "Bruno Leroy" }];
  const r = A.parse("Nom ; Année\nalice martin ; 2019\nElodie Petit-Test\t01/09/2021\nLeroy Bruno, septembre 2015\nInconnu Total ; 2020\nAlice Martin\n", list);
  assert.deepEqual(r.found, [{ index: 0, year: "2019" }, { index: 1, year: "2021" }, { index: 2, year: "2015" }]);
  assert.deepEqual(r.rejected, ["Inconnu Total ; 2020", "Alice Martin"]);
});

test("collage : deux années différentes pour une personne, ou deux années sur une ligne, sont refusées", () => {
  const list = [{ nom: "Alice Martin" }];
  assert.deepEqual(A.parse("Alice Martin ; 2019\nAlice Martin ; 2020", list), { found: [], rejected: ["Alice Martin ; 2019", "Alice Martin ; 2020"] });
  assert.deepEqual(A.parse("Alice Martin ; 2015-2019", list), { found: [], rejected: ["Alice Martin ; 2015-2019"] });
});

test("repère : avant l'arrivée seulement si aucun auteur du laboratoire n'était là", () => {
  const a = { arrivee: "2022" }, b = { arrivee: "2018" }, inconnu = {}, parti = { arrivee: "2015", depart: "2020" };
  assert.equal(A.status(2019, [a]), "avant");
  assert.equal(A.status(2022, [a]), "annee");
  assert.equal(A.status(2023, [a]), "");
  assert.equal(A.status(2019, [a, b]), "");
  assert.equal(A.status(2019, [a, inconnu]), "");
  assert.equal(A.status(2023, [parti]), "apres");
  assert.equal(A.status(2019, []), "");
  assert.equal(A.status(0, [a]), "");
});

test("repère : membres reconnus parmi les auteurs (signatures en texte ou Zotero) et les noms déjà rapprochés", () => {
  const CC = require(F("assets/collab-core.js"));
  const list = [{ nom: "Alice Martin", arrivee: "2022" }, { nom: "Bruno Leroy", arrivee: "2018" }];
  const find = A.finder(CC, list);
  assert.deepEqual(find(["Alice Martin", "Personne Externe"]).map((c) => c.nom), ["Alice Martin"]);
  assert.deepEqual(find([{ firstName: "Bruno", lastName: "Leroy" }], ["Alice Martin"]).map((c) => c.nom).sort(), ["Alice Martin", "Bruno Leroy"]);
});
