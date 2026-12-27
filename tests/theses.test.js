// Page « Thèses » : lecture de theses.fr (simulé, à partir de réponses réelles), rapprochement par IdRef, filtres et chiffres.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const R = (p) => path.join(__dirname, "..", p);
const DATA = require("./donnees/theses.json");
const T = require(R("assets/theses-core.js"));
const LIST = [["Stela Raytcheva", "084147229"], ["Inès Elena Gabarret", "146523431"], ["Benjamin Vedel", "078962099"], ["Annie Bartoli", "028809777"], ["Bérangère L. Szostak", "101290969"], ["Marcella Costin", ""]]
  .map(([nom, p]) => ({ nom, idref: p && "https://www.idref.fr/" + p, actif: nom !== "Annie Bartoli" }));
const P = require.resolve(R("netlify/functions/lib/chercheurs.js"));
require.cache[P] = { id: P, filename: P, loaded: true, exports: { publicList: async () => ({ list: LIST, source: "test" }) } };
const { handler } = require(R("netlify/functions/theses.js"));
let ip = 0;
const call = async () => { const r = await handler({ httpMethod: "GET", headers: { "x-nf-client-connection-ip": "5.5.5." + ip++ } }); return { st: r.statusCode, h: r.headers, d: JSON.parse(r.body) }; };
const reply = (d) => ({ ok: true, status: 200, json: async () => d });

test("recherche par IdRef et par laboratoire, réponse épurée, hors sujet écarté", async () => {
  const qs = [];
  global.fetch = async (u) => { const x = new URL(u); assert.equal(x.host, "theses.fr"); qs.push(x.searchParams.get("q")); return reply(DATA); };
  const r = await call();
  assert.deepEqual(qs, ["directeursPpn:(084147229 OR 146523431 OR 078962099 OR 028809777 OR 101290969)", "partenairesRecherchePpn:(06991298X) OR partenairesRechercheN:(LAREQUOI)"]);
  assert.equal(r.st, 200); assert.equal(r.d.known, 5); assert.equal(r.d.total, 6); assert.equal(r.d.complete, true); assert.match(r.h["Netlify-CDN-Cache-Control"], /max-age=86400/);
  const by = Object.fromEntries(r.d.theses.map((t) => [t.id, t]));
  assert.deepEqual(Object.keys(by).sort(), ["2011VERS004S", "2013LYO30001", "2026UPASI009", "s447315"]);
  assert.deepEqual([by.s447315.start, by.s447315.year, by.s447315.lab, by.s447315.school], [2026, 0, "oui", "École doctorale Économie et Management"]);
  assert.deepEqual([by["2026UPASI009"].year, by["2026UPASI009"].lab], [2026, "oui"]);
  assert.deepEqual([by["2011VERS004S"].year, by["2011VERS004S"].lab], [2011, ""]);
  assert.match(by["2011VERS004S"].title, /^L’intégration /);
  assert.deepEqual([by["2013LYO30001"].lab, by["2013LYO30001"].labName], ["autre", "Magellan"]);
  assert.ok(!JSON.stringify(r.d).includes("Rapporteur"));                       // les jurys ne sont pas publiés à cette étape
});

test("pages suivantes lues ; panne du complément signalée et non gardée ; panne totale : 502", async () => {
  let n = 0;
  global.fetch = async (u) => { const x = new URL(u).searchParams; if (!x.get("q").startsWith("directeurs")) return { ok: false, status: 500 }; n++; const d = +x.get("debut");
    return reply({ totalHits: 501, theses: Array.from({ length: d ? 1 : 500 }, (_, i) => ({ ...DATA.theses[0], id: "s" + (1000 + d + i) })) }); };
  let r = await call(); assert.equal(n, 2); assert.equal(r.d.theses.length, 501); assert.equal(r.d.complete, false); assert.equal(r.h["Cache-Control"], "no-store");
  global.fetch = async () => { throw new Error("réseau"); };
  r = await call(); assert.equal(r.st, 502);
});

test("rapprochement, filtres, chiffres", async () => {
  global.fetch = async () => reply(DATA);
  const all = T.attach((await call()).d.theses, LIST), ids = (f) => T.filter(all, f).map((t) => t.id);
  assert.deepEqual(ids({ who: "2" }), ["2026UPASI009"]); assert.deepEqual(ids({ who: "0" }), ["s447315"]);
  assert.deepEqual(ids({ status: "enCours" }), ["s447315"]); assert.deepEqual(ids({ lab: "inconnu" }), ["2011VERS004S"]); assert.deepEqual(ids({ lab: "autre" }), ["2013LYO30001"]);
  assert.deepEqual(ids({ from: "2012", to: "2020" }), ["2013LYO30001"]); assert.deepEqual(ids({ q: "resilience vedel" }), ["2026UPASI009"]);
  const s = T.stats(all); assert.deepEqual([s.done, s.open, s.joint, s.perYear.length], [3, 1, 1, 16]); assert.deepEqual(s.perYear[1], [2012, 0]);
  const x = T.attach([{ directors: [{ ppn: "", nom: "Costin", prenom: "Marcella" }, { ppn: "", nom: "Vedel", prenom: "B." }, { ppn: "111111111", nom: "Vedel", prenom: "Benjamin" }] }], LIST);
  assert.deepEqual(x[0].directors.map((d) => d.who), [5, -1, -1]);              // sans IdRef : nom complet seulement ; autre IdRef : un homonyme
});
