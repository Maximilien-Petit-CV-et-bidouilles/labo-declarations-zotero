// Grande bibliothèque (3 000 notices à longs résumés) : Restaurer lit par morceaux, sauvegarde compressée, durée de lecture limitée. Tout est simulé.
const { test } = require("node:test"), assert = require("node:assert/strict"), zlib = require("zlib"), path = require("path"), Module = require("node:module");
const F = (n) => path.join(__dirname, "..", "netlify", "functions", n), R = require("../assets/restore-core.js");
Object.assign(process.env, { ZOTERO_API_KEY: "k", ZOTERO_LIBRARY_TYPE: "users", ZOTERO_LIBRARY_ID: "1", ADMIN_EMAILS: "a@b.fr" });
const load = Module._load; Module._load = function (n, ...a) { return /lib\/journal$/.test(n) ? { record: async () => true } : load.call(this, n, ...a); };
const restore = require(F("admin-restore.js")).handler, backup = require(F("admin-backup.js")).handler, { fetchAll, fetchPart } = require(F("lib/zotero-all.js"));
const MOTS = "analyse gestion territoire hôpital pratiques gouvernance étude modèle réseau durable".split(" ");
let g = 7; const mot = () => MOTS[(g = (g * 48271) % 2147483647) % MOTS.length] + (g % 97);
const notice = (i, mots) => { const key = "K" + String(i).padStart(7, "0"); return { key, version: 3, data: { key, version: 3, itemType: "journalArticle", title: "Titre inventé " + i, abstractNote: Array.from({ length: mots }, mot).join(" "), date: "2025" } }; };
// Zotero simulé ; hook(appel) peut modifier la bibliothèque ou renvoyer une réponse
function zotero(lib, hook) {
  const calls = [];
  global.fetch = async (u, o) => {
    const q = new URL(u).searchParams, s = +q.get("start"), n = +q.get("limit"); calls.push(s); const x = hook && await hook(calls.length, o); if (x) return x;
    const l = lib.items.slice(s, s + n), h = { "Total-Results": String(lib.items.length), "Last-Modified-Version": String(lib.version), Link: s + n < lib.items.length ? '<x>; rel="next"' : "" };
    return { ok: true, status: 200, text: async () => JSON.stringify(l), headers: { get: (k) => h[k] ?? null } };
  };
  return calls;
}
let ip = 0; const ev = (q) => [{ httpMethod: "GET", headers: { host: "x.fr", authorization: "Bearer t", "x-nf-client-connection-ip": "3.3.3." + ip++ }, queryStringParameters: q }, { clientContext: { user: { email: "a@b.fr" } } }];
const get = async (at) => { const r = await restore(...ev({ start: String(at) })); assert.ok(Buffer.byteLength(r.body) < 5900000, "sous la limite de Netlify"); const d = JSON.parse(r.body); if (r.statusCode !== 200) throw Object.assign(new Error(d.message), { status: r.statusCode }); return d; };

const BIG = Array.from({ length: 3000 }, (_, i) => notice(i, 230));
test("Restaurer : 3 000 notices lues en entier, par morceaux", async () => {
  assert.ok(JSON.stringify(BIG).length > 6e6, "au-delà de l'ancienne limite"); zotero({ items: BIG, version: 9 }); const steps = [];
  const r = await R.readAll(get, (n, t) => steps.push([n, t])); assert.equal(r.items.length, 3000); assert.deepEqual(r.library, { type: "users", id: "1" }); assert.deepEqual(steps[0], [400, 3000]); assert.deepEqual(steps.at(-1), [3000, 3000]);
  const c = R.compare(BIG.map((x) => x.data), r.items); assert.deepEqual([c.deleted.length, c.modified.length, c.added.length, c.same], [0, 0, 0, 3000]);
});
test("Restaurer : morceau trop lourd raccourci, rien de perdu", async () => {
  const items = Array.from({ length: 450 }, (_, i) => notice(i, 2500)); zotero({ items, version: 1 }); const p = await get(0); assert.ok(p.items.length < 400 && p.next === p.items.length);
  assert.equal((await R.readAll(get)).items.length, 450);
});
test("Restaurer : notice supprimée pendant la lecture → tout est relu ; changements sans fin → refus", async () => {
  const lib = { items: BIG.slice(0, 1000), version: 1 }; zotero(lib, (n) => { if (n === 5) { lib.items = lib.items.slice(1); lib.version++; } });
  const r = await R.readAll(get); assert.equal(r.items.length, 999); assert.ok(!r.items.some((d) => d.key === BIG[0].key));
  zotero(lib, () => { lib.version++; }); await assert.rejects(() => R.readAll(get), /comparaison serait fausse/);
  let n = 0; await assert.rejects(() => R.readAll(async () => { n++; return { items: [{ key: "A" }], total: 2, version: "1", next: null }; }), /lue en entier/); assert.equal(n, 3, "notice manquante");
  await assert.rejects(() => R.readAll(async () => { throw Object.assign(new Error("panne"), { status: 502 }); }), /panne/);
});
test("sauvegarde manuelle : 3 000 notices, compressée, relisible par Restaurer", async () => {
  zotero({ items: BIG, version: 9 }); const r = await backup(...ev({})); assert.equal(r.statusCode, 200); assert.ok(r.body.length < 6e6);
  const b = R.read(zlib.gunzipSync(Buffer.from(r.body, "base64")).toString()); assert.equal(b.ok, true); assert.equal(b.data.items.length, 3000); assert.equal(b.data.complete, true);
});
test("Zotero trop lent : arrêt dans le temps prévu, message clair", async (t) => {
  const cfg = { apiKey: "k", libraryType: "users", libraryId: "1" }, hang = (n, o) => new Promise((_, no) => o.signal.addEventListener("abort", () => no(new Error("délai")))), lib = { items: BIG.slice(0, 300), version: 1 };
  const alive = setInterval(() => {}, 50); t.after(() => clearInterval(alive));      // les délais de fetch ne retiennent pas Node
  const timed = async (f) => { const t = Date.now(); await assert.rejects(f, (e) => e.slow === true); assert.ok(Date.now() - t < 400); };
  zotero(lib, hang); await timed(() => fetchAll(cfg, { timeout: 5000, budget: 150 })); await timed(() => fetchPart(cfg, 0, 400, { timeout: 5000, budget: 150 }));
  zotero(lib, () => ({ ok: false, status: 503, text: async () => "", headers: { get: () => null } })); await timed(() => fetchAll(cfg, { budget: 200 }));
  // les quatre fonctions répondent avant la coupure (durée accélérée)
  const real = Date.now, t0 = real(); let extra = 0; Date.now = () => real() + extra; zotero(lib, () => { extra += 30000; throw new Error("délai"); });
  try {
    for (const [f, q] of [["admin-backup.js", {}], ["admin-restore.js", { start: "0" }], ["admin-items.js", {}]]) { const r = await require(F(f)).handler(...ev(q)); assert.equal(r.statusCode, 503, f); assert.match(JSON.parse(r.body).message, /trop de temps/, f); }
    const s = await require(F("public-suivi.js")).handler({ httpMethod: "GET", headers: { "sec-fetch-site": "same-origin" }, queryStringParameters: {} }); assert.equal(s.statusCode, 500);
  } finally { Date.now = real; assert.ok(real() - t0 < 1000); }
});
