// Tests des garde-fous : bloc [DLAB] reconstruit côté serveur, provenance des requêtes, plafond global, back-office fermé sans ADMIN_EMAILS.
// Aucun appel réseau : fetch et Netlify Blobs sont simulés.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const F = (p) => path.join(__dirname, "..", "netlify", "functions", p);

process.env.ZOTERO_API_KEY = "k"; process.env.ZOTERO_LIBRARY_TYPE = "groups"; process.env.ZOTERO_LIBRARY_ID = "9";

// stockage simulé
const store = {};
let storeDown = false;
require.cache[require.resolve("@netlify/blobs")] = { id: "x", filename: "x", loaded: true, exports: {
  connectLambda() {},
  getStore() {
    return {
      async get(k) { if (storeDown) throw new Error("down"); return store[k] ?? null; },
      async set(k, v) { if (storeDown) throw new Error("down"); store[k] = v; },
    };
  } } };

const sent = [];
global.fetch = async (url, opt) => {
  sent.push({ url, body: opt && opt.body ? JSON.parse(opt.body) : null });
  const n = opt && opt.body ? JSON.parse(opt.body).length : 0;
  const successful = {}; for (let i = 0; i < n; i++) successful[i] = { key: "KEY0000" + i };
  return { ok: true, status: 200, text: async () => JSON.stringify({ successful }), json: async () => ({}) };
};

const { sanitizeExtra } = require(F("lib/zotero-item.js"));
const { sameSite } = require(F("lib/guard.js"));
const { spend } = require(F("lib/budget.js"));

test("sanitizeExtra laisse intacte une saisie légitime", () => {
  const ok = "Note\nHAL: hal-01234567\nDeclarant: Jean Dupont\nImport: BibTeX\n\n[DLAB]\nhal_create: yes\ncomms_publish: no\naxes: PICMAP,OCSO\n[/DLAB]\n\ntex.x-country: FR";
  assert.equal(sanitizeExtra(ok), ok);
});

test("sanitizeExtra retire les marqueurs réservés au back-office", () => {
  const evil = "[DLAB]\nhal_create: yes\nhal_done: yes\nhal_done_date: 2025-01-01\ncomms_done: yes\nddrs: yes\naxes_auto: no\naxes: OCSO,PIRATE\n[/DLAB]\nhal_id: hal-9\nDeclarant: A\nDeclarant: B\n[DLAB]\nhal_done: yes\n[/DLAB]";
  const out = sanitizeExtra(evil);
  assert.doesNotMatch(out, /hal_done|comms_done|ddrs|axes_auto|PIRATE|hal_id|Declarant: B/);
  assert.match(out, /hal_create: yes/);
  assert.match(out, /axes: OCSO\n/);
  assert.equal((out.match(/\[DLAB\]/g) || []).length, 1);
});

test("sanitizeExtra : valeurs invalides ignorées, marqueurs isolés retirés", () => {
  assert.equal(sanitizeExtra("[DLAB]\nhal_create: peut-être\n[/DLAB]"), "");
  assert.doesNotMatch(sanitizeExtra("texte [DLAB] seul"), /DLAB/);
  assert.equal(sanitizeExtra(""), "");
});

test("sameSite : écriture stricte, lecture tolérante", () => {
  const h = (o) => ({ headers: Object.assign({ host: "site.fr" }, o) });
  assert.equal(sameSite(h({ origin: "https://site.fr" }), true), true);
  assert.equal(sameSite(h({ origin: "https://autre.fr" }), true), false);
  assert.equal(sameSite(h({}), true), false);                              // script sans en-tête : refusé en écriture
  assert.equal(sameSite(h({}), false), true);                              // toléré en lecture (plafond par IP)
  assert.equal(sameSite(h({ "Sec-Fetch-Site": "same-origin" }), true), true);
  assert.equal(sameSite(h({ "sec-fetch-site": "cross-site" }), false), false);
});

test("spend : plafond horaire, et échec ouvert si le stockage est en panne", async () => {
  assert.equal(await spend({}, "t", 3, 5), true);
  assert.equal(await spend({}, "t", 3, 5), false);
  assert.equal(await spend({}, "t", 2, 5), true);
  storeDown = true;
  assert.equal(await spend({}, "t", 99, 5), true);
  storeDown = false;
});

const post = (h, body, headers) => h({ httpMethod: "POST", headers: Object.assign({ origin: "https://site.fr", host: "site.fr", "x-nf-client-connection-ip": "1.2.3." + Math.floor(Math.random() * 250) }, headers), body: JSON.stringify(body) });
const pub = { pubType: "journalArticle", title: "Titre", authors: [{ firstName: "A", lastName: "B" }], publication: "Revue" };

test("création : le bloc [DLAB] envoyé à Zotero est assaini ; sans Origin → 403", async () => {
  const { handler } = require(F("zotero-create-item.js"));
  sent.length = 0;
  const r = await post(handler, { ...pub, extra: "Declarant: X\n\n[DLAB]\nhal_create: yes\nhal_done: yes\nddrs: yes\naxes: none\n[/DLAB]" });
  assert.equal(r.statusCode, 200);
  const extra = sent[0].body[0].extra;
  assert.doesNotMatch(extra, /hal_done|ddrs/);
  assert.match(extra, /hal_create: yes/);
  const r2 = await handler({ httpMethod: "POST", headers: { host: "site.fr" }, body: JSON.stringify(pub) });
  assert.equal(r2.statusCode, 403);
});

test("création : disjoncteur global (100/heure)", async () => {
  const { handler } = require(F("zotero-create-item.js"));
  Object.keys(store).forEach((k) => delete store[k]);
  const key = Object.keys(store)[0];
  store[`create/${new Date().toISOString().slice(0, 13)}`] = "100";
  const r = await post(handler, pub);
  assert.equal(r.statusCode, 429);
  assert.match(r.body, /inhabituel/);
});

test("import : extra assaini et disjoncteur", async () => {
  const { handler } = require(F("zotero-import-items.js"));
  Object.keys(store).forEach((k) => delete store[k]);
  sent.length = 0;
  const r = await post(handler, { items: [{ ...pub, extra: "[DLAB]\ncomms_done: yes\naxes: OCSO\n[/DLAB]" }] });
  assert.equal(r.statusCode, 200);
  assert.doesNotMatch(sent[0].body[0].extra, /comms_done/);
  store[`import/${new Date().toISOString().slice(0, 13)}`] = "600";
  assert.equal((await post(handler, { items: [pub] })).statusCode, 429);
});

test("back-office fermé si ADMIN_EMAILS est vide, ouvert pour les adresses listées", async () => {
  const { requireUser } = require(F("lib/auth.js"));
  const ev = { headers: { authorization: "Bearer t" } }, ctx = { clientContext: { user: { email: "Max@Labo.fr" } } };
  delete process.env.ADMIN_EMAILS;
  let r = await requireUser(ev, ctx);
  assert.equal(r.error.statusCode, 403);
  assert.match(r.error.body, /ADMIN_EMAILS/);
  process.env.ADMIN_EMAILS = "autre@labo.fr";
  assert.equal((await requireUser(ev, ctx)).error.statusCode, 403);
  process.env.ADMIN_EMAILS = "max@labo.fr, autre@labo.fr";
  assert.equal((await requireUser(ev, ctx)).email, "max@labo.fr");
});
