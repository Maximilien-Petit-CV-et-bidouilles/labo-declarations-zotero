// Reconnaissance des auteurs : un seul algorithme (assets/collab-core.js) pour tout le site.
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../assets/collab-core.js");

const LAB = [{ nom: "Karim Saïd" }, { nom: "Khalil Ait Said" }, { nom: "Jean-Pierre Martin" }, { nom: "Marie Martin" }];
const sig = (firstName, lastName) => ({ creatorType: "author", firstName, lastName });
const who = (nom) => C.forResearcher(LAB, nom);

test("signatures complètes : chaque homonyme reconnaît uniquement ses publications", () => {
  assert.equal(who("Karim Saïd")(sig("Karim", "Saïd")), true);
  assert.equal(who("Khalil Ait Said")(sig("Karim", "Saïd")), false);
  assert.equal(who("Khalil Ait Said")(sig("Khalil", "Ait Said")), true);
  assert.equal(who("Khalil Ait Said")(sig("Khalil", "Said")), true);
  assert.equal(who("Karim Saïd")(sig("Khalil", "Said")), false);
});

test("« K. Said » est ambigu : attribué à personne", () => {
  assert.equal(who("Karim Saïd")(sig("K.", "Said")), false);
  assert.equal(who("Khalil Ait Said")(sig("K.", "Said")), false);
  const r = C.matchCreator(sig("K.", "Said"), LAB.map((l) => C.norm(l.nom).split(" ")));
  assert.equal(r.ids.length, 0);
  assert.equal(r.ambiguous.length, 2);
});

test("initiale seule : reconnue si un seul chercheur est possible", () => {
  assert.equal(who("Jean-Pierre Martin")(sig("J.-P.", "Martin")), true);
  assert.equal(who("Marie Martin")(sig("J.-P.", "Martin")), false);
  assert.equal(who("Marie Martin")(sig("M.", "Martin")), true);
  assert.equal(who("Jean-Pierre Martin")(sig("M.", "Martin")), false);
});

test("accents, casse, nom en un seul champ", () => {
  assert.equal(who("Karim Saïd")({ creatorType: "author", name: "SAID Karim" }), true);
  assert.equal(who("Karim Saïd")({ creatorType: "author", name: "Karim Said" }), true);
  assert.equal(who("Karim Saïd")(sig("", "Said")), false);        // nom seul : trop peu pour attribuer
});

test("personne hors liste : reconnue sous réserve de ne pas être confondue avec un chercheur", () => {
  const dupont = C.forResearcher(LAB, "Paul Dupont");
  assert.equal(dupont(sig("Paul", "Dupont")), true);
  assert.equal(dupont(sig("Karim", "Saïd")), false);
  assert.equal(C.forResearcher(LAB, "")(sig("A", "B")), false);
});
