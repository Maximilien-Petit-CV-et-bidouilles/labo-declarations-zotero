// Lecture complète de Zotero (pagination stable) et sauvegarde automatique. fetch et Netlify Blobs sont simulés.
const test = require("node:test");
const assert = require("node:assert/strict");
const zlib = require("zlib");
const path = require("path");
const F = (p) => path.join(__dirname, "..", "netlify", "functions", p);

process.env.ZOTERO_API_KEY = "k"; process.env.ZOTERO_LIBRARY_TYPE = "users"; process.env.ZOTERO_LIBRARY_ID = "1";
process.env.ADMIN_EMAILS = "a@b.fr";

const stores = {};
require.cache[require.resolve("@netlify/blobs")] = { id: "x", filename: "x", loaded: true, exports: {
  connectLambda() {},
  getStore({ name }) {
    const m = (stores[name] = stores[name] || {});
    return {
      async get(k, o) { const v = m[k]; if (v == null) return null; if (o && o.type === "json") return JSON.parse(v); if (o && o.type === "arrayBuffer") { const b = Buffer.from(v); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } return v; },
      async set(k, v) { m[k] = Buffer.isBuffer(v) || typeof v === "string" ? v : Buffer.from(v); },
      async setJSON(k, v) { m[k] = JSON.stringify(v); },
      async delete(k) { delete m[k]; },
      async list() { return { blobs: Object.keys(m).map((key) => ({ key })) }; },
    };
  } } };

// la tâche fournit le vrai module de stockage à lib/blobstore.js : on remet la version simulée
async function loadAuto() {
  const mod = await import(F("backup-auto.mjs"));
  require(F("lib/blobstore.js")).useBlobs(require("@netlify/blobs"));
  return mod;
}

// bibliothèque simulée de N notices ; « onPage » permet de la modifier pendant la lecture
function library(n, hooks) {
  const items = Array.from({ length: n }, (_, i) => ({ key: "K" + String(i).padStart(4, "0"), data: { key: "K" + String(i).padStart(4, "0"), itemType: "journalArticle", title: "T" + i, dateAdded: i } }));
  let calls = 0;
  global.fetch = async (url) => {
    calls++;
    const u = new URL(url);
    assert.equal(u.searchParams.get("sort"), "dateAdded");       // tri immuable
    const start = +u.searchParams.get("start"), limit = +u.searchParams.get("limit");
    if (hooks && hooks.onPage) hooks.onPage(start, items);
    const slice = (hooks && hooks.pages ? hooks.pages(start, limit, items) : items.slice(start, start + limit));
    const more = start + limit < items.length;
    return { ok: true, status: 200, text: async () => JSON.stringify(slice),
      headers: { get: (h) => ({ "Total-Results": String(items.length), "Last-Modified-Version": "7", Link: more ? '<x>; rel="next"' : "" }[h] ?? null) } };
  };
  return { items, calls: () => calls };
}

test("fetchAll : 250 notices, aucune perdue, aucune en double", async () => {
  const { fetchAll } = require(F("lib/zotero-all.js"));
  library(250);
  const r = await fetchAll({ apiKey: "k", libraryType: "users", libraryId: "1" });
  assert.equal(r.items.length, 250);
  assert.equal(new Set(r.items.map((x) => x.key)).size, 250);
  assert.equal(r.complete, true);
});

test("fetchAll : un doublon renvoyé par Zotero est éliminé, un écart persistant est signalé", async () => {
  const { fetchAll } = require(F("lib/zotero-all.js"));
  library(150, { pages: (start, limit, items) => (start === 100 ? items.slice(99, 150) : items.slice(start, start + limit)) });  // la notice 99 revient en double
  let r = await fetchAll({ apiKey: "k", libraryType: "users", libraryId: "1" });
  assert.equal(r.items.length, 150);
  assert.equal(r.complete, true);
  library(150, { pages: (start, limit, items) => items.slice(start, start + limit).filter((x) => x.key !== "K0120") });          // une notice manque toujours
  r = await fetchAll({ apiKey: "k", libraryType: "users", libraryId: "1" });
  assert.equal(r.items.length, 149);
  assert.equal(r.complete, false);
});

test("sauvegarde automatique : fichier compressé, conservation de 30, journal", async () => {
  library(120);
  stores.backups = {};
  for (let d = 1; d <= 32; d++) stores.backups[`zotero-2026-01-${String(d).padStart(2, "0")}.json.gz`] = Buffer.from("vieux");
  const mod = await loadAuto();
  const res = await mod.default();
  assert.equal(res.status, 200);
  assert.equal(mod.config.schedule, "30 2 * * *");
  const names = Object.keys(stores.backups).filter((k) => k.endsWith(".json.gz"));
  assert.equal(names.length, 30);
  const today = names.filter((k) => !k.startsWith("zotero-2026-01-"));
  assert.equal(today.length, 1);
  const content = JSON.parse(zlib.gunzipSync(stores.backups[today[0]]).toString());
  assert.equal(content.count, 120);
  assert.equal(content.complete, true);
  const ev = Object.values(stores.journal).map((v) => JSON.parse(v));
  assert.ok(ev.some((e) => e.action === "backup" && e.by === "sauvegarde automatique" && /120 notices/.test(e.detail)));
});

test("sauvegarde automatique : un échec est écrit dans le journal", async () => {
  global.fetch = async () => ({ ok: false, status: 500, text: async () => "boom", headers: { get: () => null } });
  const mod = await loadAuto();
  const res = await mod.default();
  assert.equal(res.status, 500);
  const ev = Object.values(stores.journal).map((v) => JSON.parse(v));
  assert.ok(ev.some((e) => /ÉCHEC/.test(e.detail)));
});

test("fonctions .mjs : le module de stockage est importé directement (sinon Netlify ne l'embarque pas)", () => {
  const fs = require("fs"), dir = path.join(__dirname, "..", "netlify", "functions");
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".mjs"))) {
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    if (/lib\/(blobstore|journal)/.test(src)) assert.match(src, /^import .* from "@netlify\/blobs";$/m, f);
  }
});

const ctx = { clientContext: { user: { email: "a@b.fr" } } };
const get = (qs) => ({ httpMethod: "GET", headers: { authorization: "Bearer t" }, queryStringParameters: qs || {} });

test("admin-backup : liste et téléchargement d'une sauvegarde automatique", async () => {
  const { handler } = require(F("admin-backup.js"));
  let r = await handler(get({ list: "1" }), ctx);
  assert.equal(r.statusCode, 200);
  const list = JSON.parse(r.body).backups;
  assert.equal(list.length, 30);
  assert.ok(list[0] >= list[1]);                         // la plus récente d'abord
  r = await handler(get({ get: list[0] }), ctx);
  assert.equal(r.statusCode, 200);
  assert.equal(r.isBase64Encoded, true);
  assert.match(r.headers["Content-Disposition"], /sauvegarde-zotero-.*\.json\.gz/);
  assert.equal((await handler(get({ get: "../secret" }), ctx)).statusCode, 400);
  assert.equal((await handler(get({ get: "zotero-2000-01-01.json.gz" }), ctx)).statusCode, 404);
  assert.equal((await handler({ httpMethod: "GET", headers: {}, queryStringParameters: { list: "1" } }, {})).statusCode, 401);
});

test("admin-backup : sauvegarde immédiate complète", async () => {
  const { handler } = require(F("admin-backup.js"));
  library(130);
  const r = await handler(get(), ctx);
  assert.equal(r.statusCode, 200);
  assert.equal(r.isBase64Encoded, true); assert.match(r.headers["Content-Disposition"], /sauvegarde-zotero-[\d-]+\.json\.gz/);
  const b = JSON.parse(zlib.gunzipSync(Buffer.from(r.body, "base64")).toString());
  assert.equal(b.count, 130);
  assert.equal(b.complete, true);
});

test("admin-items : liste stable et marquée complète", async () => {
  const { handler } = require(F("admin-items.js"));
  library(210);
  const r = await handler(get(), ctx);
  const b = JSON.parse(r.body);
  assert.equal(b.count, 210);
  assert.equal(b.complete, true);
});

// ── Audit du 29/12/2026 : conservation et baisse du nombre de notices ──
const H = require(F("lib/backup-health.js"));
const magasin = (infos) => { const m = new Map(infos.map((x, i) => [`zotero-2026-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}.json.gz`, x])); return { names: [...m.keys()], async getMetadata(k) { return { metadata: m.get(k) }; } }; };
const rep = (n, x) => Array.from({ length: n }, () => x), OK = { complete: true, count: 134 }, KO = { complete: false, count: 90 }, PEU = { complete: true, count: 10, drop: true, before: 134 };
test("conservation : les dernières bonnes copies et la plus fournie survivent à 40 mauvaises nuits", async () => {
  for (const bad of [KO, PEU, { complete: true, count: 0, drop: true }]) {
    const st = magasin([...rep(8, OK), { complete: true, count: 140 }, ...rep(40, bad)]), del = await H.toDelete(st, st.names, 30), kept = st.names.filter((k) => !del.includes(k));
    assert.equal(kept.length, 35); assert.ok(kept.includes(st.names[8])); assert.deepEqual(kept.slice(0, 5), st.names.slice(4, 9));
  }
  const st = magasin(rep(33, OK)); assert.equal((await H.toDelete(st, st.names, 30)).length, 3); assert.deepEqual(await H.toDelete(st, st.names.slice(0, 30), 30), []);
});
test("baisse : signalée au-delà de 10 %, puis admise après 7 nuits (jamais pour une bibliothèque vide)", async () => {
  assert.deepEqual([[134, 134], [125, 134], [120, 134], [0, 134], [0, 3], [2, 4], [5, 0]].map(([n, b]) => H.dropped(n, b)), [false, false, true, true, true, false, false]);
  const ref = (l) => { const st = magasin(l); return H.reference(st, st.names); };
  assert.equal(await ref([]), 0); assert.equal(await ref([OK, KO]), 134); assert.equal(await ref([OK, ...rep(6, PEU)]), 134); assert.equal(await ref([OK, ...rep(7, PEU)]), 10); assert.equal(await ref([OK, ...rep(9, { ...PEU, count: 0 })]), 134);
  const st = magasin([OK, PEU]), h = await H.backupHealth(st, st.names.slice().reverse(), Date.parse("2026-01-02T12:00:00Z")); assert.deepEqual([h.state, h.count, h.before], ["drop", 10, 134]);
});
test("sauvegarde automatique : une bibliothèque lue vide est signalée dans le journal, et n'efface rien d'utile", async () => {
  const meta = {}, b = require("@netlify/blobs"), real = b.getStore; stores.backups = {}; stores.journal = {};
  b.getStore = (o) => { const s = real(o); return o.name !== "backups" ? s : { ...s, async set(k, v, x) { await s.set(k, v); meta[k] = x && x.metadata; }, async getMetadata(k) { return { metadata: meta[k] }; } }; };
  try {
    stores.backups["zotero-2026-01-01.json.gz"] = Buffer.from("x"); meta["zotero-2026-01-01.json.gz"] = OK; library(0); assert.equal((await (await loadAuto()).default()).status, 200);
    assert.ok(Object.values(stores.journal).some((v) => /BAISSE\s: 134 notices auparavant/.test(JSON.parse(v).detail))); assert.equal(Object.values(meta).pop().drop, true); assert.ok(stores.backups["zotero-2026-01-01.json.gz"]);
  } finally { b.getStore = real; }
});
