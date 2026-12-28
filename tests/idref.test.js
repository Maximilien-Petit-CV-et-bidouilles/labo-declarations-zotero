// Lecture d'IdRef : forme de la réponse, rôles gardés, pannes. Références inventées.
const test = require("node:test");
const assert = require("node:assert/strict");
const I = require("../assets/idref-core.js");
const doc = (referentiel, id, citation) => ({ citation, referentiel, id, IMGTitle: "x", URI: "https://exemple.fr/" + id + "/id", URL: "https://exemple.fr/" + id });
const REP = { sudoc: { result: { name: "Test", countRoles: "4", role: [
  { unimarcCode: "070", marc21Code: "aut", roleName: "Auteur", count: "3", doc: [doc("hal", "hal-1", "Un article. A B, <i>Revue</i>, 2025, pp.1-9."), doc("cairn", "2020", "B A. « Autre ». Revue, 2020."), doc("sudoc", "123456789", "Livre / A B / Paris : Éditeur , 2024")] },
  { unimarcCode: "340", marc21Code: "edt", roleName: "Editeur scientifique", count: "1", doc: doc("sudoc", "123456780", "Dirigé / A B / Paris : Éditeur , 2026") },
  { unimarcCode: "727", marc21Code: "ths", roleName: "Directeur de thèse", count: "1", doc: doc("theses", "2025X", "Thèse / C D le 2025") },
  { unimarcCode: "555", marc21Code: "opn", roleName: "Membre du jury", count: "1", doc: [doc("theses", "2024Y", "Thèse 2 / E F le 2024")] }] } } };

test("identifiant IdRef lu dans la fiche du chercheur", () => {
  assert.equal(I.ppnOf({ idref: "https://www.idref.fr/12345678X" }), "12345678X");
  assert.equal(I.ppnOf({ idref: "123456789" }), "123456789");
  ["", "https://www.idref.fr/123", null].forEach((idref) => assert.equal(I.ppnOf({ idref }), ""));
});
test("un document seul (objet) est lu comme une liste ; jurys et directions de thèse ne comptent pas", () => {
  const s = I.summary(REP, 2024);
  assert.equal(s.mine, 4); assert.equal(s.recent, 3); assert.deepEqual(s.sources, { sudoc: 2, hal: 1, cairn: 1 });
  assert.ok(!s.samples.some((d) => d.referentiel === "theses")); assert.equal(s.roles.length, 4);
});
test("un seul rôle (objet), aucun rôle, réponse inattendue", () => {
  assert.equal(I.summary({ sudoc: { result: { role: REP.sudoc.result.role[1] } } }, 2024).mine, 1);
  assert.equal(I.summary({ sudoc: { result: { name: "x" } } }, 2024).mine, 0);
  [null, {}, { sudoc: {} }, []].forEach((x) => assert.equal(I.summary(x, 2024), null));
});

test("admin-idref : réponse, refus, pannes décrites", async () => {
  const auth = require("../netlify/functions/lib/auth.js"), keep = { u: auth.requireUser, f: global.fetch, e: console.error };
  let allowed = true; auth.requireUser = async () => (allowed ? { user: {} } : { error: { statusCode: 401, body: "{}" } }); console.error = () => {};
  const { handler } = require("../netlify/functions/admin-idref.js"), urls = [];
  const go = async (res, q = { ppn: "12345678x" }) => { global.fetch = async (u) => { urls.push(u); if (res instanceof Error) throw res; return res; }; const r = await handler({ httpMethod: "GET", queryStringParameters: q }, {}); return { s: r.statusCode, b: JSON.parse(r.body) }; };
  const page = (text, status = 200) => ({ ok: status < 400, status, text: async () => text, headers: { get: () => "text/html" } });
  try {
    let r = await go(page(JSON.stringify(REP))); assert.equal(r.s, 200); assert.equal(r.b.mine, 4); assert.equal(urls[0], "https://www.idref.fr/services/references/12345678X.json");
    r = await go(page("<html>")); assert.equal(r.s, 502); assert.match(r.b.message, /forme inattendue/);
    r = await go(page("", 503)); assert.match(r.b.message, /503/);
    r = await go(Object.assign(new Error("t"), { name: "TimeoutError" })); assert.match(r.b.message, /pas répondu en 8 secondes/);
    r = await go(new Error("coupure")); assert.match(r.b.message, /impossible/);
    const n = urls.length; r = await go(page("{}"), { ppn: "../x" }); assert.equal(r.s, 400);
    allowed = false; r = await go(page("{}")); assert.equal(r.s, 401); assert.equal(urls.length, n);
  } finally { auth.requireUser = keep.u; global.fetch = keep.f; console.error = keep.e; }
});
