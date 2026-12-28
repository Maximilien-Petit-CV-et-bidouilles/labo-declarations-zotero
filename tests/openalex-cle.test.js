// Clé OpenAlex facultative : envoyée en en-tête, jamais visible ; refusée, la recherche continue sans elle. Clé inventée.
const test = require("node:test");
const assert = require("node:assert/strict");
const auth = require("../netlify/functions/lib/auth.js");
auth.requireUser = async () => ({ user: { email: "a@exemple.fr" } });
const { handler } = require("../netlify/functions/admin-openalex-author.js");
const CLE = "cle-inventee-pour-le-test";

async function run(cle, status) {
  const keep = { fetch: global.fetch, err: console.error, cle: process.env.OPENALEX_API_KEY }, calls = [], logs = [];
  if (cle) process.env.OPENALEX_API_KEY = cle; else delete process.env.OPENALEX_API_KEY;
  console.error = (...a) => logs.push(a.join(" "));
  global.fetch = async (u, o) => {
    const a = o.headers.Authorization; calls.push({ u: String(u), a });
    const s = a && status ? status : 200;
    return { ok: s === 200, status: s, json: async () => ({ meta: { count: 0 }, results: [] }) };
  };
  try {
    const r = await handler({ httpMethod: "GET", headers: {}, queryStringParameters: { orcid: "0000-0000-0000-0000" } }, {});
    assert.ok(!(r.body + logs.join() + calls.map((c) => c.u).join()).includes(CLE), "la clé ne doit apparaître nulle part");
    return { r, calls };
  } finally { global.fetch = keep.fetch; console.error = keep.err; if (keep.cle === undefined) delete process.env.OPENALEX_API_KEY; else process.env.OPENALEX_API_KEY = keep.cle; }
}

test("sans clé : aucun en-tête, comme avant", async () => {
  const { r, calls } = await run("");
  assert.equal(r.statusCode, 200); assert.deepEqual(calls.map((c) => c.a), [undefined]);
});
test("avec clé : envoyée en en-tête", async () => {
  const { r, calls } = await run(" " + CLE + " ");
  assert.equal(r.statusCode, 200); assert.deepEqual(calls.map((c) => c.a), ["Bearer " + CLE]);
});
test("clé refusée : nouvelle tentative sans clé", async () => {
  for (const s of [401, 403]) {
    const { r, calls } = await run(CLE, s);
    assert.equal(r.statusCode, 200); assert.deepEqual(calls.map((c) => c.a), ["Bearer " + CLE, undefined]);
  }
});
test("quota de la clé épuisé : panne annoncée, pas de contournement", async () => {
  const { r, calls } = await run(CLE, 429);
  assert.equal(r.statusCode, 502); assert.equal(calls.length, 1);
});
