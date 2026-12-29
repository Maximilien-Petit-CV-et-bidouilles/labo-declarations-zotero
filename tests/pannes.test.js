// Services en panne : ni fausse réponse gardée en mémoire, ni message technique montré au public. Aucun appel réseau.
const test = require("node:test"), assert = require("node:assert/strict"), path = require("path");
const F = (p) => path.join(__dirname, "..", "netlify", "functions", p);
process.env.ZOTERO_API_KEY = "k"; process.env.ZOTERO_LIBRARY_TYPE = "groups"; process.env.ZOTERO_LIBRARY_ID = "9"; process.env.OPF_API_KEY = "o";
console.error = () => {};
let ip = 0; const get = (f, q) => require(F(f)).handler({ httpMethod: "GET", queryStringParameters: q || {}, headers: { host: "x.fr", origin: "https://x.fr", "x-nf-client-connection-ip": "4.4.4." + ip++ } }, {});
const answer = (st, d) => ({ ok: st < 400, status: st, headers: new Map(), json: async () => d, text: async () => (typeof d === "string" ? d : JSON.stringify(d)) });

test("politiques des éditeurs : une panne n'est pas « revue introuvable » et n'est pas gardée", async () => {
  const q = { issn: "1234-5679", title: "Revue inventée" };
  for (const st of [429, 500, 503]) { global.fetch = async () => answer(st, {}); const r = await get("sherpa-check.js", q); assert.equal(r.statusCode, 502); assert.match(r.headers["Cache-Control"], /no-store/); }
  global.fetch = async () => answer(404, {}); let r = await get("sherpa-check.js", q); assert.equal(r.statusCode, 200); assert.equal(JSON.parse(r.body).found, false);
  let n = 0; global.fetch = async () => (n++ ? answer(200, { items: [{ title: [{ title: "Revue inventée" }] }] }) : answer(503, {})); r = await get("sherpa-check.js", q); assert.equal(r.statusCode, 200);      // la recherche par titre aboutit
});
test("Suivi : le message brut de Zotero ne sort jamais", async () => {
  global.fetch = async () => answer(403, "Invalid key SECRET at internal"); let r = await get("public-suivi.js"); assert.equal(r.statusCode, 500); assert.ok(!/SECRET|Invalid|403/.test(r.body), r.body); assert.match(JSON.parse(r.body).message, /Réessayez/);
  const k = process.env.ZOTERO_API_KEY; delete process.env.ZOTERO_API_KEY; r = await get("public-suivi.js"); process.env.ZOTERO_API_KEY = k; assert.ok(!/env/i.test(r.body), r.body);
});
test("notice refusée par Zotero : message en français au public, détail brut réservé à l'administrateur", async () => {
  const { createItems } = require(F("lib/zotero-create.js"));
  global.fetch = async (u, o) => answer(200, o && o.method === "POST" ? { successful: {}, unchanged: {}, failed: { 0: { code: 400, message: "'x' is not a valid field" } } } : []);
  const [r] = await createItems({ url: "https://z.test/items", headers: {} }, ["a"], [{ title: "T" }]); assert.equal(r.ok, false); assert.ok(!/valid field/.test(r.error)); assert.match(r.detail, /valid field/);
});
