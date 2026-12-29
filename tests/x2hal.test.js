// Export X2HAL : règles de doc.hal.science/x2hal (champs obligatoires et recommandés, formats)
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const w = {}; vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../hal-bibtex.js"), "utf8"), { window: w });
const { toBibtex, review, nameDoubt } = w.HalBib, A = [{ creatorType: "author", firstName: "Zoé", lastName: "Morel" }];
const art = { key: "AAAA1111", itemType: "journalArticle", title: "Achats & « valeur »", date: "2025-06-04", creators: A, publicationTitle: "Revue inventée", language: "fr", doi: "https://doi.org/10.1234/a_b%c#d", url: "https://exemple.fr/x_y?a=1&b=2", tags: ["FNEGE 4", "PICMAP", "RSE ; achats", "absences", "odds ratio"] };
const has = (r, x) => assert.ok(r.entry.includes(x), x + "\n" + r.entry), not = (r, x) => assert.ok(!r.entry.includes(x), x + "\n" + r.entry);

test("DOI et adresse recopiés tels quels ; les autres textes restent protégés", () => {
  const r = toBibtex(art); has(r, "doi = {10.1234/a_b%c#d}"); has(r, "url = {https://exemple.fr/x_y?a=1&b=2}"); has(r, "title = {Achats \\& « valeur »}");
});
test("domaine : shs par défaut, modifiable, signalé s'il est vide", () => {
  has(toBibtex(art), "x-domain = {shs}"); has(toBibtex(art, { domain: "shs.gestion" }), "x-domain = {shs.gestion}"); assert.ok(toBibtex(art, { domain: "" }).block.includes("domaine"));
});
test("mots-clés : jamais les classements ni les axes ; « ; » réservé à la séparation", () => {
  const r = toBibtex(art, { tagsAsKeywords: true }); has(r, "keywords = {RSE , achats; absences; odds ratio}"); not(r, "FNEGE"); not(r, "PICMAP");
  const k = toBibtex({ ...art, tags: ["FNEGE 3"] }, { tagsAsKeywords: true }); not(k, "keywords"); assert.ok(!k.missing.includes("mots-clés")); not(toBibtex(art), "keywords");
});
test("réglages du lot : écrits seulement s'ils sont choisis ; comité de lecture pour les articles", () => {
  const r = toBibtex(art, { audience: "international", popular: "no", peer: "yes" }); has(r, "x-audience = {International}"); has(r, "x-popularlevel = {No}"); has(r, "x-peerreviewing = {Yes}");
  const v = toBibtex(art); ["x-audience", "x-popularlevel", "x-peerreviewing"].forEach((k) => not(v, k));
  not(toBibtex({ ...art, itemType: "book" }, { peer: "yes" }), "x-peerreviewing");
});
test("parution : mois et jour ; rien d'inventé", () => {
  const r = toBibtex(art); has(r, "month = jun"); has(r, "day = {4}");
  const m = toBibtex({ ...art, date: "09/2025" }); has(m, "month = sep"); not(m, "day ="); const y = toBibtex({ ...art, date: "2025" }); not(y, "month"); not(y, "day =");
});
test("livre et chapitre : ville d'édition", () => {
  has(toBibtex({ ...art, itemType: "book", place: "Caen" }), "x-publicationlocation = {Caen}"); has(toBibtex({ ...art, itemType: "bookSection", bookTitle: "L", place: "Caen" }), "x-publicationlocation = {Caen}");
});
test("communication : ses propres réponses passent avant celles du lot ; lieu et mois du colloque", () => {
  const c = { ...art, itemType: "conferencePaper", conferenceName: "Colloque inventé", place: "Lyon, France", date: "2025-06", tex: { "x-audience": "national", "x-peerreviewing": "no" } };
  const r = toBibtex(c, { audience: "international", peer: "yes" }); has(r, "x-audience = {National}"); has(r, "x-peerreviewing = {No}"); has(r, "address = {Lyon,France}"); has(r, "x-conferencestartdate = {2025-06}"); not(r, "month ="); assert.equal(r.block.length, 0);
  assert.ok(toBibtex({ ...c, place: "" }).block.includes("lieu (ville, pays)"));
  const x = toBibtex({ ...c, place: "Lyon", tex: { "x-country": "fr" } }); has(x, "x-city = {Lyon}"); has(x, "x-country = {FR}"); assert.equal(x.block.length, 0);
});
test("noms à relire dans Zotero", () => {
  const n = (firstName, lastName) => nameDoubt({ firstName, lastName });
  assert.equal(n("Jean Aït", "Fictif"), "nom mal coupé"); assert.equal(n("Ana Philip De", "Test"), "nom mal coupé"); assert.equal(n("J.-P.", "Fictif"), "prénom abrégé"); assert.equal(n("", "Fictif"), "sans prénom");
  ["Jean", "Élise", "Jo", "Marie-Adèle", "W. Gregory", "Alain"].forEach((f) => assert.equal(n(f, "Fictif"), "", f)); assert.equal(nameDoubt({ name: "Collectif" }), "");
  const v = review([art, { ...art, language: "", tags: [], creators: [{ firstName: "Z", lastName: "Morel" }] }]); assert.deepEqual([v.names, v.place, v.lang, v.other].map((l) => l.length), [1, 0, 1, 0]);
});

test("direction d'ouvrage : signalée ; les directeurs d'un volume ne deviennent jamais auteurs d'un chapitre", () => {
  const ed = [{ creatorType: "editor", firstName: "Paul", lastName: "Martin" }], livre = { ...art, itemType: "book", publisher: "Presses imaginaires", creators: ed };
  const r = toBibtex(livre); has(r, "author = {Martin, Paul}"); assert.equal(r.directed, true); assert.ok(!r.block.includes("auteur"));
  assert.equal(review([livre, art]).directed.length, 1); assert.equal(review([livre]).directed[0][1], "Martin, Paul");
  assert.equal(toBibtex({ ...livre, creators: [...A, ...ed] }).directed, false);
  const ch = toBibtex({ ...livre, itemType: "bookSection", bookTitle: "L" }); not(ch, "author ="); assert.ok(ch.block.includes("auteur")); assert.equal(ch.directed, false);
});
