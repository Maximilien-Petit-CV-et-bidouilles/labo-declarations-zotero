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

// ── initiales collées, lettres non latines de base, titres identiques à des années éloignées ──
{
  const C = require("../assets/collab-core.js");
  const au = (firstName, lastName) => ({ creatorType: "author", firstName, lastName });
  test("initiales collées : « JP Martin » reconnu, sans prendre un prénom court pour des initiales", () => {
    const m = C.creatorMatcher([{ nom: "Jean-Pierre Martin" }, { nom: "Anne Durand" }]);
    assert.equal(m(au("JP", "Martin")), 0);
    assert.equal(m({ creatorType: "author", name: "JP Martin" }), 0);
    assert.equal(m(au("PJ", "Martin")), -1);
    assert.equal(m(au("Jp", "Martin")), -1, "« Jp » n'est pas en majuscules : on ne devine pas");
    assert.equal(m(au("ANNE", "DURAND")), 1);
    assert.equal(m({ creatorType: "author", name: "LI MARTIN" }), -1);
    assert.equal(C.creatorMatcher([{ nom: "Jean-Pierre Martin" }, { nom: "Julie Paule Martin" }])(au("JP", "Martin")), -1, "deux candidats : ambigu");
  });
  test("lettres ł, ø, ß, œ : mêmes noms avec ou sans", () => {
    const m = C.creatorMatcher([{ nom: "Jan Łukasiewicz" }, { nom: "Søren Strauß" }]);
    assert.equal(m(au("Jan", "Lukasiewicz")), 0); assert.equal(m(au("Jan", "Łukasiewicz")), 0);
    assert.equal(m(au("Soren", "Strauss")), 1);
  });
  test("titres identiques : regroupés jusqu'à 3 ans d'écart, distincts au-delà", () => {
    const R = [{ nom: "Marie Dupont" }], T = "Introduction to the special issue on management accounting";
    const it = (date) => ({ title: T, date, creators: [au("Marie", "Dupont")] });
    const n = (items, year) => C.compute(items, R, { year: year || "" }).nodes[0]?.pubs || 0;
    assert.equal(n([it("2018"), it("2024")]), 2);
    assert.equal(n([it("2018"), it("2024")], "2024"), 1);
    assert.equal(n([it("2022"), it("2024")]), 1);
    assert.equal(n([it("2024"), it("2022"), it("")]), 1);
  });
}
