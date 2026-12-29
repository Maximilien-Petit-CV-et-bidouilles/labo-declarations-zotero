// Salle d'attente : stockage, acceptation, refus, doublons. Zotero, Blobs et la connexion sont simulés ; noms inventés.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const F = (p) => path.join(__dirname, "..", "netlify", "functions", p);
process.env.ZOTERO_API_KEY = "k"; process.env.ZOTERO_LIBRARY_TYPE = "users"; process.env.ZOTERO_LIBRARY_ID = "1"; process.env.ADMIN_EMAILS = "a@b.fr";

const S = {}; let stale = null;      // stale : liste périmée renvoyée par le stockage (une suppression n'est visible qu'au bout d'une minute)
require.cache[require.resolve("@netlify/blobs")] = { id: "x", filename: "x", loaded: true, exports: { connectLambda() {}, getStore({ name }) {
  const m = (S[name] = S[name] || {});
  return { async get(k) { return m[k] ? JSON.parse(m[k]) : stale && stale[k] ? JSON.parse(stale[k]) : null; }, async setJSON(k, v) { m[k] = JSON.stringify(v); }, async delete(k) { delete m[k]; },
    async list(o) { return { blobs: [...new Set([...Object.keys(m), ...(name === "attente" && stale ? Object.keys(stale) : [])])].filter((k) => !o || !o.prefix || k.startsWith(o.prefix)).map((key) => ({ key })) }; } };
} } };
const A = require(F("lib/attente.js")), { buildItem } = require(F("lib/zotero-item.js"));
let posts, answer, lost = false;      // lost : Zotero enregistre, mais sa réponse se perd
 const lib = new Map();      // lib : notices du Zotero simulé, par clé
const reset = () => { S.attente = {}; S.journal = {}; stale = null; posts = []; answer = null; lib.clear(); };
global.fetch = async (url, o) => {
  const res = (st, d) => ({ ok: st < 400, status: st, json: async () => d, text: async () => JSON.stringify(d) });
  if (answer) return answer(res);
  if (!o.method) return res(200, new URL(url).searchParams.get("itemKey").split(",").filter((k) => lib.has(k)).map((key) => ({ key, data: { key, ...lib.get(key) } })));
  // Zotero : une clé déjà prise avec « version 0 » est refusée, les autres notices du paquet sont créées
  const out = { successful: {}, unchanged: {}, failed: {} };
  const token = o.headers["Zotero-Write-Token"];      // formulaires : pas de clé, un jeton
  if (token) { if (lib.has(token)) return res(412, {}); const [item] = JSON.parse(o.body); lib.set(token, item); posts.push(item); return res(200, { successful: { 0: { key: "KEYFORMU" } }, failed: {} }); }
  JSON.parse(o.body).forEach(({ key, version, ...item }, i) => { assert.match(key, /^[23456789A-HIJ-NP-Z]{8}$/); assert.equal(version, 0); if (lib.has(key)) { out.failed[i] = { code: 412, message: "existe" }; return; } lib.set(key, item); posts.push(item); out.successful[i] = { key }; });
  return lost ? (lost = false, res(503, {})) : res(200, out);
};
let ip = 0;
const call = async (method, body, o = {}) => {
  const r = await require(F("admin-attente.js")).handler({ httpMethod: method, queryStringParameters: o.qs, headers: { host: "x.fr", origin: o.origin || "https://x.fr", ...(o.out ? {} : { authorization: "Bearer t" }), "x-nf-client-connection-ip": "3.3.3." + ip++ }, body: body && JSON.stringify(body) }, o.out ? {} : { clientContext: { user: { email: o.email || "a@b.fr" } } });
  return { st: r.statusCode, d: JSON.parse(r.body) };
};
const article = (title, o) => buildItem({ pubType: "journalArticle", title, authors: [{ firstName: "Marie", lastName: "Durand" }], date: "2020", publication: "Revue A", extra: "Declarant: Marie Durand\n[DLAB]\nhal_create: yes\n[/DLAB]", ...o }).item;
const send = (titles, info) => A.put(null, { from: "Import", by: "Marie Durand", ...info }, titles.map((t) => article(t)));
const journal = () => Object.values(S.journal).map((v) => JSON.parse(v));

test("réservé aux administrateurs, depuis le site", async () => {
  reset(); assert.equal((await call("GET", null, { out: true })).st, 401); assert.equal((await call("GET", null, { email: "autre@b.fr" })).st, 403); assert.equal((await call("POST", { action: "essai" }, { origin: "https://autre.fr" })).st, 403);
  for (const b of [{}, { action: "accept", items: [] }, { action: "accept", items: [{ id: "../p" }] }, { action: "refuse", ids: "x" }, { action: "vider", ids: ["1"] }]) assert.equal((await call("POST", b)).st, 400);
});

test("liste, compteur, acceptation : notice envoyée telle quelle à Zotero, une seule fois", async () => {
  reset(); const [a, b] = await send(["Premier titre exemplaire", "Second titre exemplaire"]);
  assert.equal((await call("GET", null, { qs: { count: "1" } })).d.pending, 2); let l = (await call("GET")).d; assert.deepEqual(l.items.map((x) => [x.id, x.by, x.from, x.item.title]), [[a.id, "Marie Durand", "Import", "Premier titre exemplaire"], [b.id, "Marie Durand", "Import", "Second titre exemplaire"]]);
  const before = { ...S.attente }; let r = (await call("POST", { action: "accept", items: [{ id: a.id }] })).d.results[0];
  assert.equal(r.ok, true); assert.match(r.url, /users\/1\/items\/[2-9A-Z]{8}$/); assert.deepEqual(posts[0], a.item); assert.match(posts[0].extra, /hal_create: yes/);
  // le stockage montre encore la notice supprimée : ni liste, ni second ajout
  stale = before; assert.deepEqual((await call("GET")).d.items.map((x) => x.id), [b.id]); r = (await call("POST", { action: "accept", items: [{ id: a.id }] })).d.results[0]; assert.equal(r.already, true); assert.equal(posts.length, 1);
  // même si la trace d'acceptation s'est perdue, Zotero reconnaît la clé
  Object.keys(S.attente).filter((k) => k.startsWith("a/")).forEach((k) => delete S.attente[k]); r = (await call("POST", { action: "accept", items: [{ id: a.id }] })).d.results[0]; assert.equal(r.ok, true); assert.equal(posts.length, 1);
  assert.equal(journal()[0].action, "attente"); assert.equal(journal()[0].label, "Premier titre exemplaire"); assert.match(journal()[0].detail, /acceptée, envoi de Marie Durand \(Import\)/);
});

test("correction avant d'accepter : champs de la notice seulement, valeurs contrôlées", async () => {
  reset(); const [a] = await send(["Titre mal écrti"]), go = (edit) => call("POST", { action: "accept", items: [{ id: a.id, edit }] }).then((r) => r.d.results[0]);
  for (const [e, m] of [[{ title: " " }, /titre/], [{ extra: "x" }, /non modifiable/], [{ itemType: "book" }, /non modifiable/], [{ bookTitle: "x" }, /non modifiable/], [{ date: "2020-13-01" }, /Date impossible/], [{ creators: [] }, /auteur/], [{ volume: "x".repeat(61) }, /trop long/]]) { const r = await go(e); assert.equal(r.ok, false); assert.match(r.error, m); }
  assert.equal(posts.length, 0); assert.equal((await go({ title: "Titre bien écrit", creators: [{ firstName: "Marie", lastName: "Durand-Petit" }] })).ok, true);
  assert.equal(posts[0].title, "Titre bien écrit"); assert.equal(posts[0].creators[0].lastName, "Durand-Petit"); assert.equal(posts[0].extra, a.item.extra);
});

test("Zotero en panne ou refus de Zotero : la notice reste en attente", async () => {
  reset(); const [a] = await send(["Un titre exemplaire"]), go = async () => (await call("POST", { action: "accept", items: [{ id: a.id }] })).d.results[0];
  answer = (res) => res(503, {}); assert.match((await go()).error, /reste en attente/); answer = () => { throw new Error("réseau"); }; assert.equal((await go()).ok, false); answer = (res) => res(200, { successful: {}, failed: { 0: { message: "champ" } } }); assert.match((await go()).error, /Refusée par Zotero\s: champ/);
  answer = (res) => res(200, { successful: {}, unchanged: {}, failed: {} }); assert.equal((await go()).ok, false);
  assert.equal(await A.count(null), 1); assert.equal(journal().length, 0);
});

test("refus : gardé 30 jours, remis en attente sur demande, puis effacé", async () => {
  reset(); const [a, b] = await send(["Titre à refuser", "Titre à garder"]);
  assert.equal((await call("POST", { action: "refuse", ids: [a.id], reason: "hors laboratoire" })).d.done, 1); let l = (await call("GET")).d; assert.deepEqual(l.items.map((x) => x.id), [b.id]); assert.deepEqual([l.refused[0].item.title, l.refused[0].reason, l.refused[0].refusedBy], ["Titre à refuser", "hors laboratoire", "a@b.fr"]);
  assert.match(journal()[0].detail, /refusée, envoi de Marie Durand : hors laboratoire/); assert.equal((await call("POST", { action: "accept", items: [{ id: a.id }] })).d.results[0].gone, true);
  const back = (await call("POST", { action: "restore", ids: [a.id] })).d.items; assert.equal(back.length, 1); assert.notEqual(back[0].id, a.id); l = (await call("GET")).d; assert.equal(l.items.length, 2); assert.equal(l.refused.length, 0); assert.equal(l.items[0].refusedBy, undefined);
  await call("POST", { action: "refuse", ids: [b.id] }); assert.equal(await A.purge(null, Date.now() + 29 * 864e5), 0); assert.equal(await A.purge(null, Date.now() + 31 * 864e5), 1); assert.equal((await call("GET")).d.refused.length, 0); assert.equal(await A.count(null), 1);
});

test("envoi d'essai : jamais écrit dans Zotero ni dans le journal", async () => {
  reset(); const l = (await call("POST", { action: "essai" })).d.items; assert.equal(l.length, 4); assert.ok(l.every((x) => x.essai && x.item && x.item.title));
  const r = (await call("POST", { action: "accept", items: l.slice(0, 2).map((x) => ({ id: x.id })) })).d.results; assert.ok(r.every((x) => x.ok && x.essai)); await call("POST", { action: "refuse", ids: [l[2].id] }); assert.equal(posts.length, 0); assert.equal(journal().length, 0); assert.equal(await A.count(null), 1);
});

test("doublons : dans Zotero et entre notices en attente", () => {
  global.window = global; require("../hal-status.js"); const C = require("../assets/attente-core.js");
  const x = (id, title, o) => ({ id, title, date: "2020", doi: "", type: "journalArticle", ...o }), lib = [x("z:1", "Planifier le potager en temps de crise", { date: "2020-03" }), x("z:2", "Autre chose", { doi: "10.1000/ABC" })];
  const l = [x("a", "Planifier le potager en temps de crise"), x("b", "Titre sans rapport avec le reste", { doi: "https://doi.org/10.1000/abc" }), x("c", "Une étude entièrement nouvelle sur les vergers"), x("d", "Planifier le potager en temps de crise", { type: "book" })];
  const r = C.find(l, lib); assert.deepEqual([...r].map(([k, v]) => [k, v.sure, v.z.id]), [["a", true, "z:1"], ["b", true, "z:2"], ["d", false, "z:1"]]);
  assert.equal(C.find([l[0]], [l[0]]).size, 0); assert.equal(C.find(l, l).get("a").z.id, "d");
  assert.deepEqual(C.readPeople("Durand, Marie ; de la Tour, Jean ; Collectif"), [{ lastName: "Durand", firstName: "Marie" }, { lastName: "de la Tour", firstName: "Jean" }, { lastName: "Collectif", firstName: "" }]);
});

// ── Étape 2 : la page Import ──
const raw = (title) => ({ pubType: "journalArticle", title, authors: [{ firstName: "Marie", lastName: "Durand" }], date: "2020", publication: "Revue A", extra: "Declarant: Marie Durand\nImport: CV 2026-12-28" });
async function importer(body, o = {}) {
  const r = await require(F("zotero-import-items.js")).handler({ httpMethod: "POST", headers: { host: "x.fr", origin: "https://x.fr", ...(o.email ? { authorization: "Bearer t" } : {}), "x-nf-client-connection-ip": "4.4.4." + ip++ }, body: JSON.stringify({ token: "a".repeat(31) + (ip % 10), hp: "", ...body }) }, o.email ? { clientContext: { user: o.email === "expiré" ? null : { email: o.email } } } : {});
  let d; try { d = JSON.parse(r.body); } catch (_) { d = r.body; } return { st: r.statusCode, d };
}
const etat = async () => { const r = await require(F("attente-etat.js")).handler({ httpMethod: "GET", headers: { "x-nf-client-connection-ip": "5.5.5." + ip++ } }); return JSON.parse(r.body); };
const allume = (on) => call("POST", { action: "switch", on });

test("interrupteur : arrêté au départ, trace dans le journal, illisible = on met en attente", async () => {
  reset(); assert.deepEqual(await etat(), { on: false }); assert.equal((await allume("oui")).st, 400); const s = (await allume(true)).d.state; assert.equal(s.on, true); assert.equal(s.by, "a@b.fr"); assert.deepEqual(await etat(), { on: true }); assert.equal((await call("GET")).d.state.on, true); assert.equal((await call("GET")).d.items.length, 0);
  assert.match(journal()[0].detail, /allumée/); await allume(false); assert.deepEqual(await etat(), { on: false });
  S.attente.etat = "{illisible"; assert.deepEqual(await etat(), { on: true }); assert.equal((await call("POST", { action: "switch", on: true }, { out: true })).st, 401);
});

test("import : direct si la salle est arrêtée, en attente si elle est allumée, direct pour un administrateur", async () => {
  reset(); let r = await importer({ items: [raw("Salle arrêtée, ajout direct")] }); assert.equal(posts.length, 1); assert.equal(r.d.created, 1);
  await allume(true); r = await importer({ items: [raw("Salle allumée, en attente"), { pubType: "journalArticle", title: "" }] }); assert.equal(posts.length, 1); assert.deepEqual([r.st, r.d.created, r.d.waiting, r.d.failed], [200, 0, 1, 1]); assert.deepEqual(r.d.results[0], { ok: true, waiting: true }); assert.equal(r.d.results[1].ok, false);
  const l = (await call("GET")).d.items; assert.deepEqual(l.map((x) => [x.by, x.from, x.item.title]), [["Marie Durand", "Import", "Salle allumée, en attente"]]);
  r = await importer({ items: [raw("Administrateur, ajout direct")] }, { email: "a@b.fr" }); assert.equal(posts.length, 2); assert.match(r.d.results[0].url, /zotero\.org/); assert.equal(await A.count(null), 1);
});

test("import : une connexion refusée n'est jamais remplacée en silence par un autre chemin", async () => {
  for (const on of [true, false]) {
    reset(); await allume(on); const env = process.env.URL; delete process.env.URL;
    assert.equal((await importer({ items: [raw("Session expirée")] }, { email: "expiré" })).st, 401); assert.equal((await importer({ items: [raw("Compte non autorisé")] }, { email: "autre@b.fr" })).st, 403); if (env) process.env.URL = env;
    assert.equal(posts.length, 0); assert.equal(await A.count(null), 0);
  }
});

test("import en plusieurs paquets : un seul envoi ; un paquet renvoyé ne crée pas de doublon ; repère inventé ignoré", async () => {
  reset(); await allume(true); const lot = Date.now() + "-0a1b2c3d", C = require("../assets/attente-core.js");
  await importer({ lot, start: 0, items: [raw("Titre un exemplaire"), raw("Titre deux exemplaire")] }); await importer({ lot, start: 20, items: [raw("Titre trois exemplaire")] }); await importer({ lot, start: 20, items: [raw("Titre trois exemplaire")] });
  const l = (await call("GET")).d.items; assert.equal(l.length, 3); assert.equal(C.lots(l).length, 1); assert.equal(l[2].id, lot + "-020");
  for (const x of [{ lot: "../etat" }, { lot: "1000000000000-0a1b2c3d" }, { lot, start: -5 }, { lot, start: 5000 }]) await importer({ ...x, items: [raw("Titre quatre")] }); const all = (await A.list(null)).items; assert.ok(all.every((x) => A.ID_RE.test(x.id))); assert.equal(all.length, 7);
});

// ── Étape 3 : les formulaires, et les doublons parmi les notices en attente ──
async function declarer(body, o = {}) {
  const r = await require(F("zotero-create-item.js")).handler({ httpMethod: "POST", headers: { host: "x.fr", origin: "https://x.fr", ...(o.email ? { authorization: "Bearer t" } : {}), "x-nf-client-connection-ip": "6.6.6." + ip++ }, body: JSON.stringify({ token: require("crypto").randomBytes(16).toString("hex"), hp: "", ...body }) }, o.email ? { clientContext: { user: { email: o.email } } } : {});
  let d; try { d = JSON.parse(r.body); } catch (_) { d = r.body; } return { st: r.statusCode, d };
}
const talk = { pubType: "conferencePaper", title: "Mesurer l'enthousiasme des jardiniers", authors: [{ firstName: "Marie", lastName: "Durand" }], date: "2023-06-14", conferenceName: "Colloque inventé", proceedingsTitle: "Colloque inventé", place: "Lyon, France", extra: "Declarant: Marie Durand\n\n[DLAB]\nhal_create: yes\ncomms_publish: no\naxes: OCSO\n[/DLAB]\n\ntex.x-conferencestartdate: 2023-06-14\ntex.x-country: FR" };

test("formulaires : direct, en attente, administrateur, connexion refusée", async () => {
  reset(); let r = await declarer(raw("Formulaire, salle arrêtée")); assert.equal(r.d.ok, true); assert.match(r.d.url, /zotero\.org/); assert.equal(posts.length, 1);
  await allume(true); r = await declarer(raw("Formulaire, salle allumée")); assert.deepEqual(r.d, { ok: true, waiting: true }); await declarer(talk); assert.equal(posts.length, 1);
  assert.deepEqual((await call("GET")).d.items.map((x) => [x.from, x.by]).sort(), [["Conférence", "Marie Durand"], ["Publication", "Marie Durand"]]);
  r = await declarer(raw("Formulaire, administrateur"), { email: "a@b.fr" }); assert.equal(posts.length, 2); assert.equal((await declarer(raw("Autre compte"), { email: "autre@b.fr" })).st, 403); assert.equal(await A.count(null), 2); assert.equal((await declarer({ pubType: "book", title: "" })).st, 400);
});

test("formulaire renvoyé après une coupure : une seule notice en attente", async () => {
  reset(); await allume(true); const lot = Date.now() + "-0f0f0f0f"; await declarer({ ...raw("Titre envoyé deux fois"), lot, start: 0 }); await declarer({ ...raw("Titre envoyé deux fois, corrigé"), lot, start: 0 });
  const l = (await call("GET")).d.items; assert.equal(l.length, 1); assert.equal(l[0].item.title, "Titre envoyé deux fois, corrigé");
});

test("communication acceptée telle quelle ; une correction suit dans les champs recopiés pour X2HAL", async () => {
  reset(); await allume(true); await declarer(talk); const id = (await call("GET")).d.items[0].id, r = (await call("POST", { action: "accept", items: [{ id, edit: { conferenceName: "Colloque corrigé", date: "2023-06-15" } }] })).d.results[0];
  assert.equal(r.ok, true); assert.equal(posts[0].proceedingsTitle, "Colloque corrigé"); assert.match(posts[0].extra, /tex\.x-conferencestartdate: 2023-06-15/); assert.match(posts[0].extra, /tex\.x-country: FR/); assert.match(posts[0].extra, /axes: OCSO/);
});

test("doublons : les notices en attente sont trouvées, sans nom de déclarant ; Zotero muet ou stockage muet, l'autre répond", async () => {
  reset(); A.forget(); await allume(true); await declarer({ ...raw("Planifier le potager collectif en temps de crise"), doi: "10.1000/ABC" }); const real = global.fetch;
  global.fetch = async () => ({ ok: true, status: 200, json: async () => [] });
  const check = async (q) => JSON.parse((await require(F("check-doublon.js")).handler({ httpMethod: "GET", headers: { "x-nf-client-connection-ip": "7.7.7." + ip++ }, queryStringParameters: q })).body);
  const many = async (items) => { const r = await require(F("check-doublon.js")).handler({ httpMethod: "POST", headers: { host: "x.fr", origin: "https://x.fr", "x-nf-client-connection-ip": "7.7.7." + ip++ }, body: JSON.stringify({ items }) }); return { st: r.statusCode, d: JSON.parse(r.body) }; };
  try {
    let d = await check({ doi: "", title: "Planifier le potager collectif en temps de crise" }); assert.deepEqual(d.items, [{ key: "", url: "", waiting: true, title: "Planifier le potager collectif en temps de crise", doi: "10.1000/abc", year: "2020", type: "journalArticle" }]);
    assert.equal((await check({ doi: "10.1000/abc", title: "Tout autre titre sans rapport" })).items.length, 1); assert.equal((await check({ doi: "", title: "Le potager" })).items.length, 0); assert.equal((await check({ doi: "", title: "Planifier le potager collectif en temps de crise", type: "conferencePaper" })).items.length, 0);
    assert.deepEqual((await many([{ title: "Planifier le potager collectif en temps de crise" }, { title: "Rien à voir" }])).d.waiting, [true, false]); assert.equal((await many([])).st, 400); assert.equal((await many(Array(501).fill({ title: "x" }))).st, 400);
  } finally { global.fetch = real; A.forget(); }
});

// ── Audit du 29/12/2026 ──
const hex = (c) => c.repeat(32), titles = () => [...lib.values()].map((x) => x.title).sort();
test("import : réponse perdue puis nouvel essai, aucune notice en double, même regroupée autrement", async () => {
  reset(); const T = ["Notice un exemplaire", "Notice deux exemplaire", "Notice trois exemplaire"], uids = [hex("a"), hex("b"), hex("c")];
  lost = true; let r = await importer({ uids, items: T.map(raw) }); assert.equal(r.st, 503); assert.match(r.d, /pas deux fois/); assert.equal(lib.size, 3);
  r = await importer({ uids, items: T.map(raw) }); assert.deepEqual([r.st, r.d.created, r.d.failed], [200, 3, 0]); assert.ok(r.d.results.every((x) => x.existing && /zotero\.org/.test(x.url)));
  r = await importer({ uids: [uids[2], hex("d")], items: [raw(T[2]), raw("Notice quatre exemplaire")] }); assert.equal(r.d.created, 2); assert.deepEqual(titles(), [...T, "Notice quatre exemplaire"].sort());
  // page ouverte avant la mise à jour : même jeton, mêmes notices
  await importer({ token: hex("e"), items: [raw("Ancienne page")] }); await importer({ token: hex("e"), items: [raw("Ancienne page")] }); assert.equal(lib.size, 5);
});
test("import : un vrai refus de Zotero n'est jamais présenté comme une réussite", async () => {
  reset(); answer = (res) => res(200, { successful: {}, failed: { 0: { code: 400, message: "champ refusé" } } }); const real = global.fetch;
  global.fetch = async (u, o) => (o.method ? real(u, o) : { ok: true, status: 200, json: async () => [] });
  try { const r = await importer({ uids: [hex("a")], items: [raw("Notice refusée")] }); assert.equal(r.d.results[0].ok, false); assert.match(r.d.results[0].error, /Refusée par Zotero/); assert.ok(!JSON.stringify(r.d).includes("champ refusé"), "message brut réservé au journal du serveur"); } finally { global.fetch = real; }
});
test("import en attente : une partie des notices renvoyée garde ses rangs, sans doublon ni perte", async () => {
  reset(); await allume(true); const lot = Date.now() + "-0a1b2c3d", T = ["Titre un", "Titre deux", "Titre trois"];
  await importer({ lot, start: 0, ranks: [0, 1, 2], items: T.map(raw) }); await importer({ lot, start: 1, ranks: [1, 2], items: T.slice(1).map(raw) });
  assert.deepEqual((await call("GET")).d.items.map((x) => x.item.title), T);
});
test("acceptation : refusée par Zotero puis corrigée, elle est vraiment créée ; réponse perdue puis corrigée, l'administrateur est prévenu", async () => {
  reset(); const [a, b] = await send(["Titre refusé d'abord", "Titre avec fote"]), go = async (id, edit) => (await call("POST", { action: "accept", items: [{ id, edit }] })).d.results[0], real = global.fetch;
  answer = (res) => res(200, { successful: {}, failed: { 0: { code: 400, message: "champ" } } }); global.fetch = async (u, o) => (o.method ? real(u, o) : { ok: true, status: 200, json: async () => [] });
  try { assert.equal((await go(a.id)).ok, false); } finally { global.fetch = real; } answer = null;
  assert.equal((await go(a.id, { title: "Titre corrigé" })).ok, true); assert.deepEqual(titles(), ["Titre corrigé"]);
  lost = true; assert.equal((await go(b.id)).ok, false); assert.equal(await A.count(null), 1);
  const r = await go(b.id, { title: "Titre sans faute" }); assert.equal(r.ok, true); assert.match(r.note, /Titre avec fote.*sans votre dernière correction/); assert.equal(lib.size, 2); assert.equal(await A.count(null), 0);
});
test("liste : sous 6 Mo quoi qu'il arrive, et un envoi antidaté ne passe pas devant les autres", async () => {
  reset(); const big = (i) => article("漢".repeat(480) + i, { abstract: "漢".repeat(9000), extra: "漢".repeat(3900), authors: Array.from({ length: 20 }, () => ({ firstName: "漢".repeat(90), lastName: "漢".repeat(90) })) });
  await A.put(null, { from: "Import" }, [article("Vraie notice, envoyée la première")]); await new Promise((r) => setTimeout(r, 5));
  const t0 = Date.now() - 80000000;      // heure lue une seule fois : sinon deux lots peuvent recevoir le même repère
  for (let l = 0; l < 13; l++) await A.put(null, { from: "Import", lot: `${t0 - l}-0a1b2c3d`, start: 0 }, Array.from({ length: 20 }, (_, i) => big(i)));
  let r = await require(F("admin-attente.js")).handler({ httpMethod: "GET", headers: { host: "x.fr", authorization: "Bearer t", "x-nf-client-connection-ip": "8.8.8.8" } }, { clientContext: { user: { email: "a@b.fr" } } }), d = JSON.parse(r.body);
  assert.ok(Buffer.byteLength(r.body) < 4.5e6); assert.equal(d.total, 261); assert.equal(d.items[0].item.title, "Vraie notice, envoyée la première"); assert.equal(d.items[1].item.abstractNote, undefined); assert.ok(d.state);
  const id = d.items[1].id; await call("POST", { action: "refuse", ids: [id] }); const back = (await call("POST", { action: "restore", ids: [id] })).d.items[0]; assert.equal(back.item.abstractNote.length, 9000);      // le résumé n'est perdu ni au refus ni à la remise en attente
});
test("plafond de l'heure : il arrête un robot, jamais un administrateur connecté", async () => {
  reset(); const h = new Date().toISOString().slice(0, 13); S["write-budget"] = { ["import/" + h]: "600", ["create/" + h]: "100" };
  try {
    assert.equal((await importer({ items: [raw("Robot")] })).st, 429); assert.equal((await declarer(raw("Robot"))).st, 429);
    assert.equal((await importer({ items: [raw("Administrateur, import")] }, { email: "a@b.fr" })).d.created, 1); assert.equal((await declarer(raw("Administrateur, formulaire"), { email: "a@b.fr" })).d.ok, true);
  } finally { delete S["write-budget"]; }
});
