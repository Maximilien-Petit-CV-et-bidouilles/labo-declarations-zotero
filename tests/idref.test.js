// IdRef : lecture des références de chaque base, rôles gardés ; fusion d'une publication trouvée dans plusieurs bases. Formes réelles, noms et titres inventés.
const test = require("node:test");
const assert = require("node:assert/strict");
const I = require("../assets/idref-core.js");
const H = require("../assets/hal-todo-core.js");
const doc = (referentiel, id, citation, URL) => ({ citation, referentiel, id, URI: URL + "/id", URL });
const rep = (...roles) => ({ sudoc: { result: { role: roles.length === 1 ? roles[0] : roles } } });
const aut = (...d) => ({ unimarcCode: "070", roleName: "Auteur", doc: d.length === 1 ? d[0] : d });
const one = (d, from = 2000) => I.docs(rep(aut(d)), from).docs[0];
const C = "https://shs.cairn.info/";

test("identifiant IdRef lu dans la fiche du chercheur", () => {
  assert.equal(I.ppnOf({ idref: "https://www.idref.fr/12345678X" }), "12345678X"); assert.equal(I.ppnOf({ idref: "123456789" }), "123456789");
  ["", "https://www.idref.fr/123", null].forEach((idref) => assert.equal(I.ppnOf({ idref }), ""));
});
test("Cairn : article, chapitre, livre", () => {
  let x = one(doc("cairn", "2025", "DUPONT-MOREL Zoé, VOLT W. Gregory, FICTIF Jean L.. « Le droit : réflexions sur « l’essai » ». Revue inventée, 2025, p. 5 - 40.", C + "revue-inventee-2025-3-page-5?lang=fr"));
  assert.deepEqual([x.type, x.year, x.title, x.venue, x.src], ["ART", 2025, "Le droit : réflexions sur « l’essai »", "Revue inventée", "Cairn"]);
  assert.deepEqual(x.authors.slice(0, 2), ["Dupont-Morel Zoé", "Volt W. Gregory"]); assert.equal(x.uri, C + "revue-inventee-2025-3-page-5");
  x = one(doc("cairn", "9782000000001", "FICTIF Jean, MOREL Zoé L., « Chapitre 8. Les outils », dans : AUTRE Paul, TIERS Ana. Comprendre 2030 : Perspectives. Caen, Éditions Test, Lectures, 2024, p. 142 - 154.", C + "comprendre--9782000000001-page-142?lang=fr"));
  assert.deepEqual([x.type, x.year, x.title, x.venue], ["COUV", 2024, "Chapitre 8. Les outils", "Comprendre 2030 : Perspectives"]); assert.equal(x.authors.length, 2);
  assert.deepEqual([x.place, x.publisher, x.pages, x.isbn], ["Caen", "Éditions Test", "142-154", "9782000000001"]);
  x = one(doc("cairn", "9782000000002", "FICTIF Jean, MOREL Zoé L.. Gérer autrement : est-ce possible ?. Caen, Éditions Test, Société, 2025.", C + "gerer--9782000000002?lang=fr"));
  assert.deepEqual([x.type, x.year, x.title, x.venue], ["OUV", 2025, "Gérer autrement : est-ce possible ?", ""]); assert.deepEqual([x.place, x.publisher, x.isbn], ["Caen", "Éditions Test", "9782000000002"]);
  assert.deepEqual(x.people, [{ lastName: "Fictif", firstName: "Jean" }, { lastName: "Morel", firstName: "Zoé L" }]);
});
test("Érudit, OpenEdition : « Auteurs. Titre. année. », titre avec des points ou des dates", () => {
  let x = one(doc("erudit", "1ar", "Morel Zoé, Fictif Jean L., Autre Ana. Introduction. Les années 1990-2010 vues d’ici. 2024.", "http://id.erudit.org/iderudit/1ar#id"));
  assert.deepEqual([x.type, x.year, x.title, x.src, x.uri], ["ART", 2024, "Introduction. Les années 1990-2010 vues d’ici", "Érudit", "https://id.erudit.org/iderudit/1ar"]); assert.equal(x.authors.length, 3);
  x = one(doc("openedition", "10", "MOREL Zoé, FICTIF Jean . Éditorial . 2024", "https://journals.openedition.org/test/10#id")); assert.deepEqual([x.title, x.year], ["Éditorial", 2024]);
  x = one(doc("erudit", "2ar", "Autre Guy, Fictif Jean L. Mot des rédacteurs invités. 2017.", "http://id.erudit.org/iderudit/2ar#id")); assert.equal(x.title, "Mot des rédacteurs invités");
});
test("Sudoc : livre lu, thèse laissée de côté", () => {
  const x = one(doc("sudoc", "1", "L' essai durable  : cinq raisons  / coordonné par Zoé Morel et Jean Fictif / Caen : Éditions Test , DL 2025", "https://www.sudoc.fr/1"));
  assert.deepEqual([x.type, x.year, x.title, x.venue], ["OUV", 2025, "L'essai durable : cinq raisons", ""]); assert.deepEqual([x.place, x.publisher, x.authors, x.people], ["Caen", "Éditions Test", ["Zoé Morel", "Jean Fictif"], []]);
  const r = I.docs(rep(aut(doc("sudoc", "2", "Une thèse inventée / Zoé Morel ; sous la direction de Jean Fictif /  , 2024", "https://www.sudoc.fr/2"))), 2000); assert.equal(r.docs.length, 0); assert.equal(r.aside, 1);
});
test("HAL : identifiant seulement ; période ; jurys, thèses et catalogues étrangers écartés", () => {
  const r = I.docs(rep(
    aut(doc("hal", "hal-01234567", "Un titre. Z M, <i>Revue</i>, 2025", "https://hal.science/hal-01234567"), doc("hal", "hal-01234568", "Vieux. Z M, 2010", "x"), doc("theses", "2025X", "Thèse / Z M le 2025", "x"), doc("slsp", "9", "Livre /2024", "x"), doc("cairn", "1", "MOREL Zoé. « Ancien titre ». Revue, 2012, p. 1 - 2.", C + "revue-test-2012-1-page-1")),
    { unimarcCode: "340", roleName: "Éditeur scientifique", doc: doc("sudoc", "3", "Dirigé / Z M / Caen : Test , 2026", "https://www.sudoc.fr/3") },
    { unimarcCode: "555", roleName: "Membre du jury", doc: [doc("sudoc", "4", "Jury / A B / Paris : Test , 2025", "x")] }, { unimarcCode: "727", doc: doc("sudoc", "5", "Dir / A B / Paris : Test , 2025", "x") }), 2024);
  assert.deepEqual(r.hal, ["hal-01234567"]); assert.deepEqual(r.docs.map((d) => d.title), ["Dirigé"]); assert.equal(r.aside, 2);
});
test("réponse vide ou inattendue", () => {
  assert.deepEqual(I.docs({ sudoc: { result: { name: "x" } } }, 2024), { hal: [], docs: [], aside: 0 });
  [null, {}, { sudoc: {} }, []].forEach((x) => assert.equal(I.docs(x, 2024), null));
});

const d = (o) => ({ halId: o.k, hal: "", doi: "", uri: "https://exemple.fr/" + o.k, title: "Un titre assez long pour comparer", year: 2025, type: "ART", authors: ["A B"], venue: "", src: "HAL", who: ["Zoé"], ...o });
test("fusion : même identifiant, même DOI ou même titre → une ligne, avec toutes ses sources", () => {
  const m = H.merge([d({ k: "hal-1", hal: "hal-1" }), d({ k: "doi:10.1234/a", doi: "10.1234/a", src: "OpenAlex", who: ["Jean"], year: 2026, venue: "Revue" }), d({ k: "ir:1", src: "Cairn", title: "Un titre assez long pour comparer : sous-titre" }), d({ k: "doi:10.1234/A", doi: "10.1234/A", src: "DOI", title: "Other words", year: null, type: "" })]);
  assert.equal(m.length, 1); assert.deepEqual(m[0].links.map((l) => l.src), ["HAL", "OpenAlex", "Cairn", "DOI"]); assert.deepEqual(m[0].who, ["Zoé", "Jean"]);
  assert.deepEqual([m[0].halId, m[0].doi, m[0].venue, m[0].keys.length], ["hal-1", "10.1234/a", "Revue", 4]);
});
test("fusion : ce qui doit rester distinct", () => {
  const n = (...l) => H.merge(l.map((o, i) => d({ k: "k" + i, ...o }))).length;
  assert.equal(n({}, { type: "COUV" }), 2); assert.equal(n({}, { year: 2020 }), 2); assert.equal(n({ doi: "10.1234/a" }, { doi: "10.1234/b" }), 2);
  assert.equal(n({ type: "COMM", hal: "hal-1" }, { type: "COMM", hal: "hal-2" }), 2); assert.equal(n({ title: "Éditorial" }, { title: "Éditorial" }), 2);
  assert.equal(n({ title: "Design en santé pour tous 1 : penser" }, { title: "Design en santé pour tous 2 : penser" }), 2);
  assert.equal(n({ title: "Seul, sans date", year: null, type: "", doi: "10.1234/z" }), 0);
});
test("comparaison avec Zotero : numéro de chapitre ignoré ; titre passe-partout reconnu seulement la même année", () => {
  const ix = H.create([{ title: "Chapitre 3. Les outils de la gestion", date: "2025" }, { title: "Introduction", date: "2020" }]);
  assert.equal(ix.classify({ title: "Les outils de la gestion", year: 2025 }).status, "known");
  assert.equal(ix.classify({ title: "Introduction", year: 2025 }).status, "todo"); assert.equal(ix.classify({ title: "Introduction", year: 2020 }).status, "known");
});

test("admin-hal-author ?ids= : identifiants stricts, une seule demande", async () => {
  const auth = require("../netlify/functions/lib/auth.js"), keep = { u: auth.requireUser, f: global.fetch }, urls = []; auth.requireUser = async () => ({ user: {} });
  global.fetch = async (u) => { urls.push(decodeURIComponent(u)); return { ok: true, json: async () => ({ response: { docs: [{ halId_s: "hal-01234567", title_s: ["T"], docType_s: "COMM", producedDateY_i: 2025, uri_s: "https://hal.science/hal-01234567" }] } }) }; };
  try {
    const { handler } = require("../netlify/functions/admin-hal-author.js"), go = (ids) => handler({ httpMethod: "GET", queryStringParameters: { ids } }, {});
    const r = await go("hal-01234567,halshs-1234567"); assert.equal(r.statusCode, 200); assert.equal(JSON.parse(r.body).docs[0].type, "COMM"); assert.match(urls[0], /halId_s:\("hal-01234567"\+OR\+"halshs-1234567"\)/);
    for (const bad of ['hal-1") OR (*', "x", Array(61).fill("hal-01234567").join()]) assert.equal((await go(bad)).statusCode, 400);
    assert.equal(urls.length, 1);
  } finally { auth.requireUser = keep.u; global.fetch = keep.f; }
});
