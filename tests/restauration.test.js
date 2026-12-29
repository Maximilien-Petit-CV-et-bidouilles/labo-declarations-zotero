// Restaurer une sauvegarde : comparaison, puis récupération avec un Zotero simulé (clés, versions, corbeille)
const test = require("node:test"), assert = require("node:assert/strict"), Module = require("node:module");
const R = require("../assets/restore-core.js");
const it = (key, o = {}) => ({ key, version: 5, itemType: "journalArticle", title: "Titre inventé " + key, creators: [{ creatorType: "author", firstName: "Zoé", lastName: "Morel" }], date: "2025", DOI: "", tags: [{ tag: "b" }, { tag: "a" }], collections: ["CCCC2222"], relations: {}, dateAdded: "2025-01-01T00:00:00Z", dateModified: "2025-01-01T00:00:00Z", ...o });

test("fichier : seule une vraie sauvegarde est acceptée", () => {
  assert.equal(R.read("pas du json").ok, false); assert.equal(R.read("[]").ok, false); assert.equal(R.read("null").ok, false); assert.equal(R.read('{"items":[{"key":"A"}]}').ok, false);
  const r = R.read(JSON.stringify({ exportedAt: "x", library: { type: "users", id: 1 }, complete: false, items: [{ key: "AAAA2222", data: it("AAAA2222") }] })); assert.equal(r.ok, true); assert.equal(r.data.complete, false); assert.equal(r.data.library.id, "1");
});
test("comparaison : supprimées, corbeille, modifiées, ajoutées, identiques", () => {
  const old = [it("AAAA2222"), it("BBBB2222"), it("CCCC3333"), it("DDDD2222"), it("EEEE2222", { DOI: "10.1234/X" }),
    { key: "NNNN2222", itemType: "note", note: "n", parentItem: "AAAA2222" }, { key: "PPPP2222", itemType: "attachment", linkMode: "imported_url", parentItem: "AAAA2222" }, { key: "QQQQ2222", itemType: "attachment", linkMode: "imported_url", title: "pdf", parentItem: "CCCC3333" }];
  const now = [it("BBBB2222", { deleted: 1 }), it("CCCC3333", { version: 9, dateModified: "2026", tags: [{ tag: "a" }, { tag: "b" }] }), it("DDDD2222", { date: "2026", title: "Titre changé" }), it("FFFF2222", { DOI: "https://doi.org/10.1234/x" })];
  const r = R.compare(old, now), d = Object.fromEntries(r.deleted.map((x) => [x.data.key, x]));
  assert.deepEqual(Object.keys(d).sort(), ["AAAA2222", "BBBB2222", "EEEE2222", "QQQQ2222"]);
  assert.deepEqual([d.AAAA2222.state, d.AAAA2222.kids.length, d.AAAA2222.files, d.BBBB2222.state, d.QQQQ2222.can], ["gone", 1, 1, "trash", false]);
  assert.equal(d.EEEE2222.twin.key, "FFFF2222"); assert.equal(d.AAAA2222.twin, null);
  assert.deepEqual(r.modified.map((x) => [x.data.key, x.diff.map((f) => f.field).sort()]), [["DDDD2222", ["date", "title"]]]); assert.deepEqual(r.added.map((x) => x.key), ["FFFF2222"]); assert.equal(r.same, 1);
});

const H = { host: "x.fr", origin: "https://x.fr", authorization: "Bearer t" };
async function world(lib, fn, opt = {}) {
  Object.assign(process.env, { ZOTERO_API_KEY: "k", ZOTERO_LIBRARY_TYPE: "users", ZOTERO_LIBRARY_ID: "1", ADMIN_EMAILS: "a@b.fr" });
  const load = Module._load, oldFetch = global.fetch, file = require.resolve("../netlify/functions/admin-restore.js"), log = [], posts = [], mem = new Map();
  const blobs = { setJSON: async (k, v) => { if (opt.noBlobs) throw new Error("x"); mem.set(k, JSON.parse(JSON.stringify(v))); }, get: async (k) => mem.get(k) || null, list: async () => ({ blobs: [...mem.keys()].map((key) => ({ key })) }) };
  Module._load = function (n, ...a) { if (/lib\/journal$/.test(n)) return { record: async (e, u, x) => { log.push(x); return true; } }; if (/lib\/blobstore$|^\.\/blobstore$/.test(n)) return { openStore: () => blobs }; return load.call(this, n, ...a); };
  const ok = (b, h = {}) => ({ ok: true, status: 200, headers: { get: (n) => h[n] || null }, json: async () => b, text: async () => JSON.stringify(b) });
  global.fetch = async (u, o = {}) => {
    u = String(u);
    if (o.method === "DELETE" || o.method === "PUT") throw new Error("écriture interdite");
    if (u.includes("/collections")) return ok({ CCCC2222: 3 });
    if (o.method === "POST") {
      const objs = JSON.parse(o.body), out = { successful: {}, unchanged: {}, failed: {} }; posts.push(objs);
      objs.forEach((x, i) => { const cur = lib.get(x.key), v = cur ? cur.version : 0; if (v !== x.version) out.failed[i] = { code: 412, message: "version" }; else { lib.set(x.key, { ...(cur || {}), ...x, version: 50, deleted: x.deleted === undefined ? cur && cur.deleted : x.deleted }); out.successful[i] = {}; } });
      return ok(out);
    }
    const q = new URL(u).searchParams, keys = q.get("itemKey"), all = [...lib.values()].filter((d) => (!d.deleted || q.get("includeTrashed")) && (!keys || keys.split(",").includes(d.key)));
    if (opt.race && keys) queueMicrotask(() => opt.race(lib));
    return ok(all.slice(+q.get("start") || 0).map((d) => ({ key: d.key, data: { ...d } })), { "Total-Results": String(all.length + (opt.short || 0)) });
  };
  delete require.cache[file];
  let ip = 0; const call = async (method, body, h = H) => { const r = await require(file).handler({ httpMethod: method, headers: { ...h, "x-nf-client-connection-ip": "9.9.9." + ip++ }, queryStringParameters: opt.q || {}, body: body && JSON.stringify(body) }, { clientContext: { user: { email: opt.email || "a@b.fr" } } }); return { st: r.statusCode, d: JSON.parse(r.body) }; };
  try { await fn(call, { log, posts, lib, opt }); } finally { Module._load = load; global.fetch = oldFetch; delete require.cache[file]; }
}
const LIB = { type: "users", id: "1" }, map = (l) => new Map(l.map((d) => [d.key, d]));

test("lecture : corbeille comprise ; page ouverte avant la mise à jour", async () => {
  await world(map([it("AAAA2222"), it("BBBB2222", { deleted: 1 })]), async (call) => { const r = await call("GET"); assert.equal(r.st, 200); assert.equal(r.d.next, null); assert.equal(r.d.total, 2); assert.equal(r.d.items.length, 2); assert.deepEqual(r.d.library, LIB); }, { q: { start: "0" } });
  await world(map([it("AAAA2222")]), async (call) => { const r = await call("GET"); assert.equal(r.st, 400); assert.match(r.d.message, /rechargez/); });
});
test("récupération : recréée sous la même clé, sortie de la corbeille, jamais remplacée", async () => {
  await world(map([it("BBBB2222", { deleted: 1, version: 7, title: "Corrigé ensuite" }), it("DDDD2222", { title: "Actuel" })]), async (call, w) => {
    const note = { key: "NNNN2222", itemType: "note", note: "<p>n</p>", parentItem: "AAAA2222", tags: [], relations: {} }, pdf = { key: "PPPP2222", itemType: "attachment", linkMode: "imported_url", parentItem: "AAAA2222" };
    const a = it("AAAA2222", { collections: ["CCCC2222", "ZZZZ9999"], lastRead: 3, extra: "Déclarant : X" });
    const r = await call("POST", { library: LIB, from: "zotero-2026-12-27.json.gz", items: [note, a, it("BBBB2222"), it("DDDD2222"), pdf] }), g = Object.fromEntries(r.d.results.map((x) => [x.key, x]));
    assert.deepEqual([g.AAAA2222.how, g.BBBB2222.how, g.NNNN2222.ok, g.DDDD2222.ok, g.PPPP2222.ok], ["recréée", "corbeille", true, false, false]);
    const sent = Object.fromEntries(w.posts[0].map((x) => [x.key, x])); assert.ok(w.posts[0].findIndex((x) => x.key === "AAAA2222") < w.posts[0].findIndex((x) => x.key === "NNNN2222"), "notice avant sa note");
    assert.deepEqual(sent.BBBB2222, { key: "BBBB2222", version: 7, deleted: 0 }); assert.equal(sent.AAAA2222.version, 0); assert.deepEqual(sent.AAAA2222.collections, ["CCCC2222"]); assert.equal(sent.AAAA2222.extra, "Déclarant : X"); assert.equal(sent.AAAA2222.dateAdded, "2025-01-01T00:00:00Z"); assert.ok(!("lastRead" in sent.AAAA2222) && !("dateModified" in sent.AAAA2222)); assert.ok(!sent.DDDD2222 && !sent.PPPP2222);
    assert.equal(w.lib.get("DDDD2222").title, "Actuel"); assert.equal(w.lib.get("BBBB2222").title, "Corrigé ensuite"); assert.equal(w.log.length, 1); assert.equal(w.log[0].action, "restauration"); assert.match(w.log[0].label, /^3 /);
    const again = await call("POST", { library: LIB, items: [a] }); assert.match(again.d.results[0].message, /Déjà présente/); assert.equal(w.posts.length, 1, "un second envoi n'écrit rien"); assert.equal(w.log.length, 1);
  });
});
test("notice réapparue entre la lecture et l'écriture : refusée par Zotero, pas écrasée", async () => {
  await world(new Map(), async (call, w) => { const r = await call("POST", { library: LIB, items: [it("AAAA2222")] }); assert.equal(r.d.results[0].ok, false); assert.equal(w.lib.get("AAAA2222").title, "Revenue"); assert.equal(w.log.length, 0); }, { race: (lib) => lib.set("AAAA2222", it("AAAA2222", { title: "Revenue" })) });
});
test("refus : autre bibliothèque, sélection invalide, origine, compte, note orpheline", async () => {
  await world(new Map(), async (call, w) => {
    assert.equal((await call("POST", { library: { type: "groups", id: "1" }, items: [it("AAAA2222")] })).st, 409); assert.equal((await call("POST", { library: { type: "users", id: "2" }, items: [it("AAAA2222")] })).st, 409); assert.equal((await call("POST", { items: [it("AAAA2222")] })).st, 409);
    for (const items of [[], [it("bad")], [it("AAAA2222"), it("AAAA2222")], [null], [it("AAAA2222", { itemType: "x y" })], Array.from({ length: 21 }, (_, i) => it("AAAA22" + (i + 22)))]) assert.equal((await call("POST", { library: LIB, items })).st, 400);
    assert.equal((await call("POST", { library: LIB, items: [it("AAAA2222")] }, { ...H, origin: "https://autre.fr" })).st, 403); assert.equal((await call("GET", null, { host: "x.fr" })).st, 401); assert.equal((await call("DELETE")).st, 405);
    const r = await call("POST", { library: LIB, items: [{ key: "NNNN2222", itemType: "note", note: "n", parentItem: "AAAA2222" }] }); assert.equal(r.d.results[0].ok, false); assert.equal(w.posts.length, 0);
  });
  await world(new Map(), async (call) => assert.equal((await call("GET")).st, 403), { email: "autre@b.fr" });
});

const rv = (key, version, set, o = {}) => ({ key, version, itemType: "journalArticle", set, ...o });
test("remise en état : champs choisis seulement, trace avant écriture, historique, annulation", async () => {
  await world(map([it("AAAA2222", { version: 9, title: "Titre cassé", date: "1900", extra: "suivi", creators: [] }), it("BBBB2222", { version: 4 })]), async (call, w) => {
    const old = it("AAAA2222"), r = await call("POST", { action: "revert", library: LIB, from: "s", items: [rv("AAAA2222", 9, { title: old.title, creators: old.creators, language: null })] });
    assert.equal(r.d.results[0].ok, true); assert.ok(r.d.id); const n = w.lib.get("AAAA2222"); assert.equal(n.title, old.title); assert.equal(n.creators[0].lastName, "Morel"); assert.equal(n.date, "1900"); assert.equal(n.extra, "suivi"); assert.deepEqual(Object.keys(w.posts[0][0]).sort(), ["creators", "key", "language", "title", "version"]);
    w.opt.q = { history: "1" }; const h = await call("GET"); assert.equal(h.d.batches.length, 1); assert.deepEqual(h.d.batches[0].items[0].fields, ["Titre", "Auteurs", "Langue"]); assert.ok(!JSON.stringify(h.d).includes("cassé")); w.opt.q = {};
    w.lib.get("AAAA2222").creators = [{ creatorType: "author", firstName: "Ana", lastName: "Test" }];                      // changé depuis par quelqu'un
    const u = await call("POST", { action: "undo", id: r.d.id }); assert.equal(u.d.results[0].ok, true); assert.match(u.d.results[0].message, /laissés/); assert.equal(w.lib.get("AAAA2222").title, "Titre cassé"); assert.equal(w.lib.get("AAAA2222").creators[0].lastName, "Test");
    w.opt.q = { history: "1" }; assert.equal((await call("GET")).d.batches[0].undone, true); assert.equal(w.log.length, 2); assert.equal(w.lib.get("BBBB2222").version, 4);
  });
});
test("remise en état refusée : version changée, corbeille, type, champ interdit, valeur illisible, trace impossible", async () => {
  await world(map([it("AAAA2222", { version: 9, title: "x" }), it("BBBB2222", { deleted: 1 }), it("CCCC3333", { itemType: "book" })]), async (call, w) => {
    const r = await call("POST", { action: "revert", library: LIB, items: [rv("AAAA2222", 8, { title: "y" }), rv("BBBB2222", 5, { title: "y" }), rv("CCCC3333", 5, { title: "y" }), rv("DDDD2222", 5, { title: "y" })] }); assert.ok(r.d.results.every((x) => !x.ok)); assert.equal(r.d.id, null);
    assert.equal((await call("POST", { action: "revert", library: LIB, items: [rv("AAAA2222", 9, { title: { a: 1 } })] })).d.results[0].ok, false); assert.match((await call("POST", { action: "revert", library: LIB, items: [rv("AAAA2222", 9, { title: "x" })] })).d.results[0].message, /déjà la même/);
    for (const set of [{ key: "Z" }, { version: 1 }, { deleted: 1 }, { itemType: "book" }, { parentItem: "AAAA2222" }, { filename: "f" }, {}, null, []]) assert.equal((await call("POST", { action: "revert", library: LIB, items: [rv("AAAA2222", 9, set)] })).st, 400, JSON.stringify(set));
    assert.equal((await call("POST", { action: "revert", library: { type: "users", id: "2" }, items: [rv("AAAA2222", 9, { title: "y" })] })).st, 409); assert.equal((await call("POST", { action: "autre", library: LIB, items: [] })).st, 400); assert.equal((await call("POST", { action: "undo", id: "../x" })).st, 400); assert.equal((await call("POST", { action: "undo", id: "1234567890123-0123abcd" })).st, 404);
    w.opt.noBlobs = true; assert.equal((await call("POST", { action: "revert", library: LIB, items: [rv("AAAA2222", 9, { title: "y" })] })).st, 502); assert.equal(w.posts.length, 0); assert.equal(w.lib.get("AAAA2222").title, "x"); assert.equal(w.log.length, 0);
  });
});
test("champs que l'on peut remettre", () => {
  const r = R.compare([it("AAAA2222"), it("BBBB2222")], [it("AAAA2222", { title: "z" }), it("BBBB2222", { itemType: "book", title: "z" })]); const c = Object.fromEntries(r.modified.map((x) => [x.data.key, x.diff.map((f) => f.can)])); assert.deepEqual(c, { AAAA2222: [true], BBBB2222: [false, false] });
});
