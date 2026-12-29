// Outil « Corrections proposées » : seuls des champs vides sont remplis, conflits respectés, annulation sûre. Zotero et Blobs simulés.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const F = (p) => path.join(__dirname, "..", "netlify", "functions", p);
process.env.ZOTERO_API_KEY = "k"; process.env.ZOTERO_LIBRARY_TYPE = "users"; process.env.ZOTERO_LIBRARY_ID = "1"; process.env.ADMIN_EMAILS = "a@b.fr";

const S = {}; let failSet = false;
require.cache[require.resolve("@netlify/blobs")] = { id: "x", filename: "x", loaded: true, exports: { connectLambda() {}, getStore({ name }) {
  const m = (S[name] = S[name] || {});
  return { async get(k) { return m[k] ? JSON.parse(m[k]) : null; }, async setJSON(k, v) { if (failSet && name === "corrections") throw new Error("stockage"); m[k] = JSON.stringify(v); }, async getMetadata() { return null; },
    async list(o) { return { blobs: Object.keys(m).filter((k) => !o || !o.prefix || k.startsWith(o.prefix)).map((key) => ({ key })) }; } };
} } };
const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date());
const backup = (on) => { S.backups = on ? { [`zotero-${day}.json.gz`]: "1" } : {}; };

let Z, posts, between;
function reset() {
  posts = []; between = null; S.corrections = {}; S.journal = {}; backup(true); failSet = false;
  const it = (key, o) => [key, { key, version: 5, itemType: "journalArticle", title: "Titre " + key, ISSN: "", language: "", extra: "Declarant: X", ...o }];
  Z = new Map([it("AAAAAAAA"), it("BBBBBBBB", { ISSN: "1234-5679" }), it("CCCCCCCC", { itemType: "conferencePaper", ISSN: undefined }), it("DDDDDDDD", { deleted: 1 }), it("EEEEEEEE")]);
}
global.fetch = async (url, o) => {
  const res = (st, d) => ({ ok: st < 400, status: st, json: async () => d });
  if (!o.method) return res(200, new URL(url).searchParams.get("itemKey").split(",").filter((k) => Z.has(k)).map((k) => ({ key: k, data: { ...Z.get(k) } })));
  if (between) { between(); between = null; }
  const objs = JSON.parse(o.body); posts.push(objs); const out = { successful: {}, unchanged: {}, failed: {} };
  objs.forEach((x, i) => { const d = Z.get(x.key); if (d.version !== x.version) { out.failed[i] = { key: x.key, code: 412, message: "version" }; return; } Object.assign(d, x, { version: d.version + 1 }); out.successful[i] = { key: x.key }; });
  return res(200, out);
};
let ip = 0;
const call = async (method, body, o) => {
  const r = await require(F("admin-corrections.js")).handler({ httpMethod: method, headers: { host: "x.fr", origin: "https://x.fr", authorization: "Bearer t", "x-nf-client-connection-ip": "2.2.2." + (ip++), ...(o && o.headers) }, body: body && JSON.stringify(body) }, { clientContext: { user: { email: (o && o.email) || "a@b.fr" } } });
  return { st: r.statusCode, d: JSON.parse(r.body) };
};
const apply = (items, o) => call("POST", { action: "apply", items }, o);
const by = (r) => Object.fromEntries(r.d.results.map((x) => [x.key, x]));

test("remplit les champs vides, n'envoie que ces champs, laisse intacts : champ déjà rempli, corbeille, mauvais type, notice absente", async () => {
  reset();
  const r = await apply([{ key: "AAAAAAAA", set: { ISSN: "0152-7401, 1965-0620", language: "fr" } }, { key: "BBBBBBBB", set: { ISSN: "0152-7401" } }, { key: "CCCCCCCC", set: { ISSN: "0152-7401" } }, { key: "DDDDDDDD", set: { language: "fr" } }, { key: "ZZZZZZZZ", set: { language: "fr" } }]);
  assert.equal(r.st, 200); const x = by(r);
  assert.equal(x.AAAAAAAA.ok, true); ["BBBBBBBB", "CCCCCCCC", "DDDDDDDD", "ZZZZZZZZ"].forEach((k) => assert.equal(x[k].ok, false, k));
  assert.deepEqual(posts, [[{ key: "AAAAAAAA", version: 5, ISSN: "0152-7401, 1965-0620", language: "fr" }]]);
  assert.equal(Z.get("BBBBBBBB").ISSN, "1234-5679"); assert.equal(Z.get("AAAAAAAA").extra, "Declarant: X");
  const ev = Object.values(S.journal).map((v) => JSON.parse(v)); assert.equal(ev.length, 1); assert.equal(ev[0].action, "corrections"); assert.equal(ev[0].by, "a@b.fr");
});

test("annulation : remet à vide, sauf une valeur changée depuis ; historique à jour", async () => {
  reset();
  const r = await apply([{ key: "AAAAAAAA", set: { ISSN: "0152-7401" } }, { key: "EEEEEEEE", set: { language: "en" } }]);
  Object.assign(Z.get("EEEEEEEE"), { language: "es", version: 9 });
  assert.equal((await call("GET")).d.batches[0].items.length, 2);
  const u = by(await call("POST", { action: "undo", id: r.d.id }));
  assert.equal(u.AAAAAAAA.ok, true); assert.equal(Z.get("AAAAAAAA").ISSN, ""); assert.equal(u.EEEEEEEE.ok, false); assert.equal(Z.get("EEEEEEEE").language, "es");
  assert.equal((await call("GET")).d.batches[0].undone, true);
});

test("modification entre la lecture et l'écriture : notice intacte, absente du lot annulable", async () => {
  reset(); between = () => Object.assign(Z.get("AAAAAAAA"), { language: "de", version: 6 });
  const r = await apply([{ key: "AAAAAAAA", set: { language: "fr" } }, { key: "EEEEEEEE", set: { language: "en" } }]);
  assert.match(by(r).AAAAAAAA.message, /entre-temps/); assert.equal(Z.get("AAAAAAAA").language, "de"); assert.equal(by(r).EEEEEEEE.ok, true);
  assert.deepEqual((await call("GET")).d.batches[0].items.map((i) => i.key), ["EEEEEEEE"]);
});

test("rien n'est écrit : sans sauvegarde, sans trace possible, entrées invalides, autre site, compte non autorisé", async () => {
  const good = [{ key: "AAAAAAAA", set: { language: "fr" } }];
  reset(); backup(false); assert.equal((await apply(good)).st, 409);
  backup(true); failSet = true; assert.equal((await apply(good)).st, 502); failSet = false;
  for (const set of [{ title: "x" }, { extra: "x" }, { creators: [] }, { constructor: "x" }, { DOI: "abc" }, { DOI: ["10.1000/a"] }, { volume: "<b>" }, { place: "Lyon" }, { place: "Lyon\ntex.x-audience: a, France" }, { "x-audience": "Yes" }, { "x-proceedings": "Yes\n[DLAB]" }, { "x-autre": "Yes" }, { firstNames: [] }, { firstNames: [{ i: 0, last: "Sebai", from: "Jihane", to: "Julie" }] }, { firstNames: [{ i: 0, last: "Sebai", from: "J.", to: "Stela" }] }, { ISSN: "0152-7402" }, { ISSN: "" }, { language: "xx" }, { language: "" }, {}, null, { ISSN: "0152-7401", creators: [] }]) assert.equal((await apply([{ key: "AAAAAAAA", set }])).st, 400, JSON.stringify(set));
  assert.equal((await apply([...good, ...good])).st, 400, "même notice deux fois"); assert.equal((await apply([{ key: "../x", set: { language: "fr" } }])).st, 400);
  assert.equal((await apply(Array.from({ length: 21 }, (_, i) => ({ key: "K" + String(i).padStart(7, "0"), set: { language: "fr" } })))).st, 400);
  assert.equal((await apply(good, { headers: { origin: "https://autre.fr" } })).st, 403); assert.equal((await apply(good, { email: "z@z.fr" })).st, 403);
  assert.equal((await call("POST", { action: "undo", id: "../../x" })).st, 400);
  assert.equal(posts.length, 0);
});

test("liste des sauvegardes : ouvrir l'Admin plusieurs fois dans la minute ne la bloque pas", async () => {
  reset();
  const { handler } = require(F("admin-backup.js"));
  const go = () => handler({ httpMethod: "GET", headers: { host: "x.fr", authorization: "Bearer t", "x-nf-client-connection-ip": "4.4.4.4" }, queryStringParameters: { list: "1" } }, { clientContext: { user: { email: "a@b.fr" } } });
  for (let i = 0; i < 12; i++) { const r = await go(); assert.equal(r.statusCode, 200); assert.equal(JSON.parse(r.body).health.state, "ok"); }
});

test("article : DOI, volume, numéro, pages et prénom ; annulation exacte", async () => {
  reset(); const a = Z.get("AAAAAAAA"); a.volume = ""; a.creators = [{ creatorType: "author", firstName: "Aline", lastName: "Courie" }, { creatorType: "author", firstName: "J.", lastName: "Sebai" }];
  const avant = JSON.stringify(a.creators), set = { DOI: "10.1000/x.1", volume: "12", issue: "3-4", pages: "45–67", firstNames: [{ i: 1, last: "Sebai", from: "J.", to: "Jihane" }] };
  const r = await apply([{ key: "AAAAAAAA", set }]);
  assert.equal(by(r).AAAAAAAA.ok, true); assert.equal(a.DOI, "10.1000/x.1"); assert.deepEqual(a.creators.map((c) => c.firstName), ["Aline", "Jihane"]); assert.equal(a.creators[0].creatorType, "author");
  a.volume = "13";                                                                    // corrigé à la main entre-temps
  assert.equal(by(await call("POST", { action: "undo", id: r.d.id })).AAAAAAAA.ok, true);
  assert.equal(JSON.stringify(a.creators), avant); assert.equal(a.DOI, ""); assert.equal(a.volume, "13");
});

test("prénoms : refusés si les auteurs ont changé", async () => {
  reset(); Z.get("AAAAAAAA").creators = [{ creatorType: "author", firstName: "Jean", lastName: "Sebai" }];
  const r = await apply([{ key: "AAAAAAAA", set: { firstNames: [{ i: 0, last: "Sebai", from: "J.", to: "Jihane" }] } }]);
  assert.match(by(r).AAAAAAAA.message, /Auteurs modifiés/); assert.equal(posts.length, 0);
});

test("communication : lieu et réponses HAL dans Extra, bloc [DLAB] intact, annulation ; refus sur un article", async () => {
  reset(); const c = Z.get("CCCCCCCC"); c.place = "Lyon"; c.extra = "Declarant: X\n\n[DLAB]\nhal_create: yes\n[/DLAB]"; const src = c.extra;
  const set = { place: "Lyon, France", "x-country": "FR", "x-audience": "International", "x-peerreviewing": "Yes" };
  assert.equal(by(await apply([{ key: "AAAAAAAA", set }])).AAAAAAAA.ok, false);
  const r = await apply([{ key: "CCCCCCCC", set }]); assert.equal(by(r).CCCCCCCC.ok, true);
  assert.equal(c.place, "Lyon, France"); assert.ok(c.extra.startsWith(src)); assert.match(c.extra, /\ntex\.x-peerreviewing: Yes$/);
  assert.equal(by(await apply([{ key: "CCCCCCCC", set: { "x-audience": "National" } }])).CCCCCCCC.ok, false);          // déjà rempli
  assert.equal(by(await apply([{ key: "CCCCCCCC", set: { place: "Lyon, France, France" } }])).CCCCCCCC.ok, false);
  c.extra = c.extra.replace("tex.x-audience: International", "tex.x-audience: National");
  await call("POST", { action: "undo", id: r.d.id });
  assert.equal(c.place, "Lyon"); assert.equal(c.extra, src + "\n\ntex.x-audience: National");
});

test("annulation : une notice que le lot n'a pas pu écrire n'est pas touchée, même si un collègue y a saisi la même valeur", async () => {
  reset(); between = () => Object.assign(Z.get("EEEEEEEE"), { language: "en", version: 9 });
  const r = await apply([{ key: "AAAAAAAA", set: { language: "fr" } }, { key: "EEEEEEEE", set: { language: "en" } }]); assert.equal(by(r).EEEEEEEE.ok, false);
  const u = by(await call("POST", { action: "undo", id: r.d.id }));
  assert.equal(u.AAAAAAAA.ok, true); assert.equal(Z.get("AAAAAAAA").language, ""); assert.equal(u.EEEEEEEE, undefined); assert.equal(Z.get("EEEEEEEE").language, "en");
});
