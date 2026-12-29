// Aide au dépôt dans HAL, avec et sans la politique de l'éditeur (Open Policy Finder). Réponses simulées, aucun appel réseau.
const test = require("node:test"), assert = require("node:assert/strict"), path = require("path");
const { analyse } = require("../depot-aide.js");
const F = path.join(__dirname, "..", "netlify", "functions", "sherpa-check.js");

const article = { itemType: "journalArticle", date: "2025-01-15" }, now = new Date("2026-12-01");
const unknown = { funding: "no", coauth: "yes", manuscript: "yes" };

test("politique non consultée : ne pas dire que l'éditeur interdit le dépôt", () => {
  for (const s of [null, { found: false }]) { const v = analyse(article, unknown, s, now); assert.equal(v.kind, "no"); assert.match(v.text, /n’est pas connue ici/); }
  assert.match(analyse(article, unknown, { found: true, paths: [] }, now).text, /n’ouvre pas ce dépôt/);
});

test("dès que la clé est saisie : la réponse de l'éditeur donne la date de diffusion", async () => {
  const get = () => { delete require.cache[F]; return require(F).handler({ httpMethod: "GET", queryStringParameters: { issn: "1234-5679" }, headers: { host: "x.fr", origin: "https://x.fr" } }); };
  delete process.env.OPF_API_KEY; delete process.env.SHERPA_API_KEY;
  let r = await get(); assert.equal(r.statusCode, 503); assert.equal(JSON.parse(r.body).error, "no_key");

  process.env.OPF_API_KEY = "cle-de-test"; let sent;
  global.fetch = async (u, o) => { sent = o.headers["x-api-key"]; return { ok: true, status: 200, json: async () => ({ items: [{ title: [{ title: "Revue inventée" }], publishers: [{ publisher: { name: [{ name: "Éditeur inventé" }] } }], publisher_policy: [{ permitted_oa: [{ article_version: ["accepted"], additional_oa_fee: "no", location: { location: ["institutional_repository"] }, embargo: { amount: 6, units: "months" } }] }] }] }) }; };
  r = await get(); const s = JSON.parse(r.body);
  assert.equal(sent, "cle-de-test"); assert.equal(s.publisher, "Éditeur inventé");
  const v = analyse(article, unknown, s, now); assert.equal(v.kind, "ok"); assert.match(v.text, /embargo de 6 mois/);
});
