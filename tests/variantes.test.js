// Anciens noms (variantes) et membres archivés dans la reconnaissance des signatures.
const test = require("node:test");
const assert = require("node:assert/strict");
const CC = require("../assets/collab-core.js");

const A = (f, l) => ({ creatorType: "author", firstName: f, lastName: l });
const item = (key, creators, date = "2025-01-01") => ({ key, itemType: "journalArticle", title: "T" + key, date, creators });

test("une signature d'ancien nom est reconnue comme le même chercheur", () => {
  const R = [{ nom: "Marie Dupont", variantes: ["Marie Durand"] }, { nom: "Paul Martin" }];
  const pred = CC.forResearcher(R, "Marie Dupont");
  assert.equal(pred(A("Marie", "Durand")), true);
  assert.equal(pred(A("Marie", "Dupont")), true);
  assert.equal(pred(A("M.", "Durand")), true);
  assert.equal(pred(A("Paul", "Martin")), false);
  // sans la variante, l'ancien nom n'est pas reconnu
  assert.equal(CC.forResearcher([{ nom: "Marie Dupont" }], "Marie Dupont")(A("Marie", "Durand")), false);
});

test("nom principal et variante du même chercheur : aucune ambiguïté", () => {
  const R = [{ nom: "Marie Dupont", variantes: ["Marie Durand-Dupont"] }];
  const m = CC.matchCreator(A("M.", "Dupont"), [["marie", "dupont"], ["marie", "durand", "dupont"]], [0, 0]);
  assert.deepEqual(m.ids, [0]);
  assert.deepEqual(m.ambiguous, []);
  assert.equal(CC.forResearcher(R, "Marie Dupont")(A("Marie", "Durand-Dupont")), true);
});

test("une variante qui rejoint un autre chercheur rend la signature ambiguë", () => {
  const R = [{ nom: "Marie Dupont", variantes: ["Marie Martin"] }, { nom: "Marie Martin" }];
  const p0 = CC.forResearcher(R, "Marie Dupont"), p1 = CC.forResearcher(R, "Marie Martin");
  assert.equal(p0(A("Marie", "Martin")), false);
  assert.equal(p1(A("Marie", "Martin")), false);
});

test("collaborations : les membres archivés restent des membres, un ancien nom n'est pas « externe »", () => {
  const R = [{ nom: "Marie Dupont", variantes: ["Marie Durand"] }, { nom: "Paul Martin", actif: false, depart: "2024" }, { nom: "Zoé Autre" }];
  const items = [
    item("1", [A("Marie", "Durand"), A("Paul", "Martin"), A("Ext", "Erne")]),
    item("2", [A("Marie", "Dupont"), A("Ext", "Erne")]),
  ];
  const ex = CC.externals(items, R, { year: "", min: 2 });
  assert.deepEqual(ex.list.map((e) => e.name), ["Ext Erne"], "seul l'auteur hors laboratoire est externe");
  assert.equal(ex.unresolved.length, 0);
  assert.deepEqual(ex.list[0].lab.map((l) => [l.nom, l.n]), [["Marie Dupont", 2], ["Paul Martin", 1]]);
  const c = CC.compute(items, R, {});
  assert.ok(JSON.stringify(c).includes("Paul Martin"), "archivé encore reconnu dans le réseau");
});

test("creatorMatcher : renvoie l'index du chercheur, ou -1 si externe ou ambigu", () => {
  const R = [{ nom: "Marie Dupont", variantes: ["Marie Durand"] }, { nom: "Paul Martin" }, { nom: "Marie Martin" }];
  const m = CC.creatorMatcher(R);
  assert.equal(m(A("Marie", "Dupont")), 0);
  assert.equal(m(A("Marie", "Durand")), 0, "ancien nom reconnu");
  assert.equal(m(A("Paul", "Martin")), 1);
  assert.equal(m(A("Ext", "Erne")), -1, "externe");
});

test("doiClean / doiUrl : URL doi.org, préfixe doi:, ponctuation finale, caractères spéciaux, DOI invalide", () => {
  assert.equal(CC.doiClean("https://doi.org/10.1234/abc"), "10.1234/abc");
  assert.equal(CC.doiClean("http://dx.doi.org/10.1234/abc"), "10.1234/abc");
  assert.equal(CC.doiClean("DOI: 10.1234/abc."), "10.1234/abc");
  assert.equal(CC.doiClean(" doi:10.1234/abc) "), "10.1234/abc");
  assert.equal(CC.doiClean("pas un doi"), "");
  assert.equal(CC.doiClean(null), "");
  assert.equal(CC.doiUrl("https://doi.org/10.1234/abc"), "https://doi.org/10.1234/abc", "pas de double préfixe");
  assert.equal(CC.doiUrl("10.1234/a#b?c"), "https://doi.org/10.1234/a%23b%3Fc");
  assert.equal(CC.doiUrl("javascript:alert(1)"), "");
});

test("creatorLabel : nom et prénom, nom seul, champ unique (organisation)", () => {
  assert.equal(CC.creatorLabel({ firstName: "Jean", lastName: "Dupont" }), "Dupont Jean");
  assert.equal(CC.creatorLabel({ lastName: "Dupont" }), "Dupont");
  assert.equal(CC.creatorLabel({ name: "Médecins Sans Frontières" }), "Médecins Sans Frontières");
  assert.equal(CC.creatorLabel(null), "");
});

test("abréviations de plusieurs lettres (« J.-Ph. », « Th. ») : reconnues si elles commencent bien le prénom", () => {
  const { creatorMatcher } = require("../assets/collab-core.js"), who = (list, f, l) => creatorMatcher(list.map((nom) => ({ nom })))({ firstName: f, lastName: l });
  assert.equal(who(["Jean-Philippe Durand", "Alice Martin"], "J.-Ph.", "Durand"), 0); assert.equal(who(["Thierry Martin"], "Th.", "Martin"), 0);
  assert.equal(who(["Jean-Pierre Durand"], "J.-Ph.", "Durand"), -1); assert.equal(who(["Thomas Martin", "Thierry Martin"], "Th.", "Martin"), -1); assert.equal(who(["Thierry Martin"], "Ch.", "Martin"), -1);
  assert.equal(who(["Jean-Philippe Durand", "Jean-Pierre Durand"], "J.-Ph.", "Durand"), 0);
});
