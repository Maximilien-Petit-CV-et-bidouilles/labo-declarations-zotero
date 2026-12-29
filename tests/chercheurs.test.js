// Liste des chercheurs : validation, enregistrement versionné, conflits, liste de secours, fonction publique /chercheurs.js, droits.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const vm = require("vm");
const F = (p) => path.join(__dirname, "..", "netlify", "functions", p);

process.env.ADMIN_EMAILS = "a@b.fr";

const stores = {};
let blobsDown = false;
require.cache[require.resolve("@netlify/blobs")] = { id: "x", filename: "x", loaded: true, exports: {
  connectLambda() {},
  getStore({ name }) {
    const m = (stores[name] = stores[name] || {});
    const guard = () => { if (blobsDown) throw new Error("stockage indisponible"); };
    return {
      async get(k, o) { guard(); const v = m[k]; if (v == null) return null; return o && o.type === "json" ? JSON.parse(v) : v; },
      async setJSON(k, v) { guard(); m[k] = JSON.stringify(v); },
      async delete(k) { delete m[k]; },
      async list(o) { guard(); return { blobs: Object.keys(m).filter((k) => !o || !o.prefix || k.startsWith(o.prefix)).map((key) => ({ key })) }; },
    };
  } } };

const L = require(F("lib/chercheurs.js"));
const ctx = { clientContext: { user: { email: "a@b.fr" } } };
const call = (handler, method, body) => handler({ httpMethod: method, headers: { authorization: "Bearer t" }, body: body ? JSON.stringify(body) : undefined, queryStringParameters: {} }, ctx);
const parse = (r) => JSON.parse(r.body);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("liste de secours : valide, ORCID à clé de contrôle correcte", () => {
  const v = L.validateList(L.SEED);
  assert.equal(v.ok, true);
  assert.equal(L.SEED.length, 28);
});

test("champs : normalisation et refus", () => {
  const ok = L.normalizeEntry({ nom: "  Jean   Dupont ", orcid: "0000-0003-0015-1354", idhal: "https://cv.hal.science/Jean-Dupont/", idref: "076049221", hal: "hal.science/search/x", scholar: "https://scholar.google.fr/citations?user=abc", cairn: "https://shs.cairn.info/x", variantes: ["Jean Durand", "Jean Dupont", "Jean Durand"] });
  assert.equal(ok.ok, true);
  assert.equal(ok.entry.nom, "Jean Dupont");
  assert.equal(ok.entry.orcid, "https://orcid.org/0000-0003-0015-1354");
  assert.equal(ok.entry.idhal, "jean-dupont");
  assert.equal(ok.entry.idref, "https://www.idref.fr/076049221");
  assert.equal(ok.entry.hal, "https://hal.science/search/x");
  assert.deepEqual(ok.entry.variantes, ["Jean Durand"]);
  assert.equal(ok.entry.actif, true);
  for (const bad of [{ nom: "Dupont" }, { nom: "A B", orcid: "0000-0003-0015-1355" }, { nom: "A B", orcid: "123" }, { nom: "A B", hal: "https://evil.com/x" },
    { nom: "A B", scholar: "https://scholar.google.fr.evil.com/x" }, { nom: "A B", cairn: "http://cairn.info/x" }, { nom: "A B", idref: "javascript:alert(1)" },
    { nom: "A B", hal: "https://user:pw@hal.science/x" }, { nom: "A B", depart: "20x4", actif: false }, { nom: "A B", idhal: "<b>" }]) {
    assert.equal(L.normalizeEntry(bad).ok, false, JSON.stringify(bad));
  }
  assert.equal(L.normalizeEntry({ nom: "A B", actif: false, depart: "2024" }).entry.depart, "2024");
  assert.equal(L.normalizeEntry({ nom: "A B", actif: true, depart: "2024" }).entry.depart, "");
});

test("liste : noms et variantes uniques, vide ou trop longue refusée", () => {
  assert.equal(L.validateList([]).ok, false);
  const r = L.validateList([{ nom: "Ann Un" }, { nom: "Bob Deux", variantes: ["ann un"] }]);
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /déjà utilisé/);
  assert.equal(L.validateList(Array.from({ length: 201 }, (_, i) => ({ nom: "Ann N" + i }))).ok, false);
});

test("résumé des changements", () => {
  const a = [{ nom: "Ann Un" }, { nom: "Bob Deux" }, { nom: "Cat Trois" }];
  const b = [{ nom: "Ann Un", actif: false }, { nom: "Bob Deux", orcid: "x" }, { nom: "Dan Quatre" }];
  const s = L.summarize(a, b);
  assert.match(s, /ajouté\s: Dan Quatre/); assert.match(s, /retiré\s: Cat Trois/); assert.match(s, /archivé\s: Ann Un/); assert.match(s, /1 fiche/);
});

test("fonction publique : liste de secours puis liste enregistrée, jamais d'erreur", async () => {
  const pub = require(F("chercheurs-js.js")).handler;
  const run = async () => { const r = await pub({ httpMethod: "GET", headers: {} }); assert.equal(r.statusCode, 200); assert.match(r.headers["Content-Type"], /javascript/); const sb = {}; vm.runInNewContext(r.body + ";this.R=CHERCHEURS", sb); return { list: sb.R, body: r.body }; };
  let r = await run();
  assert.equal(r.list.length, 28);
  assert.match(r.body, /source : secours/);
  assert.equal(r.list[0].actif, true);
  assert.equal(r.list[0].variantes.length, 0);
  blobsDown = true;
  r = await run();                                   // stockage en panne : liste de secours
  assert.equal(r.list.length, 28);
  blobsDown = false;
});

test("administration : droits, initialisation, modification, conflit, restauration, journal", async () => {
  const { handler } = require(F("admin-chercheurs.js"));
  const pub = require(F("chercheurs-js.js")).handler;
  // sans jeton
  assert.equal((await handler({ httpMethod: "GET", headers: {}, queryStringParameters: {} }, ctx)).statusCode, 401);
  // compte non autorisé
  assert.equal((await handler({ httpMethod: "GET", headers: { authorization: "Bearer t" }, queryStringParameters: {} }, { clientContext: { user: { email: "x@y.fr" } } })).statusCode, 403);

  let r = parse(await call(handler, "GET"));
  assert.equal(r.fromBackup, true); assert.equal(r.list.length, 28); assert.equal(r.current, null);

  // initialisation
  let res = await call(handler, "POST", { action: "init", base: null });
  assert.equal(res.statusCode, 200);
  const v1 = parse(res).version.key;
  await sleep(5);
  // deuxième initialisation avec une base périmée : conflit
  res = await call(handler, "POST", { action: "init", base: null });
  assert.equal(res.statusCode, 409);

  // ajout d'une personne
  r = parse(await call(handler, "GET"));
  assert.equal(r.fromBackup, false); assert.equal(r.current.key, v1);
  const list = r.list.concat([{ nom: "Zoé Nouvelle", orcid: "0000-0002-1825-0097", actif: true, variantes: [] }]);
  res = await call(handler, "POST", { action: "save", base: v1, list, note: "arrivée" });
  assert.equal(res.statusCode, 200);
  const v2 = parse(res).version;
  assert.match(v2.summary, /ajouté\s: Zoé Nouvelle/);
  await sleep(5);

  // la fonction publique sert la nouvelle liste
  const sb = {}; vm.runInNewContext((await pub({ httpMethod: "GET", headers: {} })).body + ";this.R=CHERCHEURS", sb);
  assert.equal(sb.R.length, 29); assert.equal(sb.R[28].orcid, "https://orcid.org/0000-0002-1825-0097");

  // base périmée : conflit ; liste invalide : 422 sans rien enregistrer
  assert.equal((await call(handler, "POST", { action: "save", base: v1, list })).statusCode, 409);
  const bad = await call(handler, "POST", { action: "save", base: v2.key, list: list.concat([{ nom: "Zoé Nouvelle" }]) });
  assert.equal(bad.statusCode, 422);
  assert.equal((await call(handler, "POST", { action: "save", base: v2.key, list: [{ nom: "Seul" }] })).statusCode, 422);
  assert.equal(Object.keys(stores.chercheurs).length, 2);

  // archivage puis restauration de la version précédente
  const arch = list.map((c, i) => (i === 0 ? { ...c, actif: false, depart: "2024" } : c));
  res = await call(handler, "POST", { action: "save", base: v2.key, list: arch });
  assert.equal(res.statusCode, 200);
  const v3 = parse(res).version;
  assert.match(v3.summary, /archivé/);
  await sleep(5);
  res = await call(handler, "POST", { action: "restore", base: v3.key, key: v2.key });
  assert.equal(res.statusCode, 200);
  assert.equal(parse(res).list[0].actif, true);
  assert.equal((await call(handler, "POST", { action: "restore", base: v3.key, key: "v/abc" })).statusCode, 404);

  // historique et journal
  r = parse(await call(handler, "GET"));
  assert.ok(r.history.length >= 4);
  const j = Object.values(stores.journal || {}).map((x) => JSON.parse(x)).filter((e) => e.action === "chercheurs");
  assert.ok(j.length >= 4);
  assert.ok(j.every((e) => e.by === "a@b.fr"));
  // actions inconnues
  assert.equal((await call(handler, "POST", { action: "supprimer-tout", base: null })).statusCode, 400);
});

test("_redirects : la règle passe avant le fichier du dépôt", () => {
  const t = require("fs").readFileSync(path.join(__dirname, "..", "_redirects"), "utf8");
  assert.match(t, /^\/chercheurs\.js\s+\/\.netlify\/functions\/chercheurs-js\s+200!/m);
});

test("lecture en retard (stockage à cohérence éventuelle) : pas de faux conflit", async () => {
  const C = require(F("lib/chercheurs.js"));
  const auth = { email: "a@b.fr" };
  const cur = await C.getCurrent({});
  const newer = "v/0000000000001-aaaa";                    // version de départ plus récente que celle que la lecture en retard montre
  const r1 = await C.saveVersion({}, auth, C.SEED, { base: newer, note: "" });
  assert.equal(r1.ok, true);
  const r2 = await C.saveVersion({}, auth, C.SEED, { base: null, note: "" });   // base inconnue alors qu'une version existe : conflit
  assert.equal(r2.ok, false);
  assert.ok(cur);
});
