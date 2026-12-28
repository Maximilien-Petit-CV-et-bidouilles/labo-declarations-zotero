// Notices HAL d'un chercheur : idHAL, sinon ORCID et IdRef, puis nom complet. HAL est simulé ; noms inventés.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { handler } = require(path.join(__dirname, "..", "netlify", "functions", "hal-check.js"));

let asked, answers, ip = 0;
const doc = (id, names, o) => ({ halId_s: id, uri_s: "https://hal.science/" + id, title_s: ["Titre " + id], producedDateY_i: 2020, docType_s: "ART", authLastName_s: names.map((n) => n.split(" ").pop()), authFullName_s: names, collCode_s: [], ...o });
global.fetch = async (url) => { const q = new URL(url).searchParams.get("q"); asked.push(q); const k = Object.keys(answers).find((x) => q.startsWith(x)), a = k ? answers[k] : []; if (a === "panne") throw new Error("réseau"); return a === "refus" ? { ok: false, status: 400, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({ response: { docs: a, numFound: a.length } }) }; };
const go = async (qs, a) => { asked = []; answers = a || {}; const r = await handler({ httpMethod: "GET", headers: { "x-nf-client-connection-ip": "8.1.1." + ip++ }, queryStringParameters: { mode: "author", ...qs } }); return { st: r.statusCode, d: JSON.parse(r.body) }; };

test("idHAL : une seule recherche s'il donne des notices", async () => {
  const r = await go({ idhal: "marie-durand", orcid: "0000-0002-1825-0097", nom: "Marie Durand" }, { authIdHal_s: [doc("hal-1", ["Marie Durand"])] });
  assert.equal(r.d.via, "idhal"); assert.deepEqual(r.d.docs.map((d) => [d.id, d.by]), [["hal-1", "id"]]); assert.deepEqual(asked, ['authIdHal_s:"marie-durand"']);
});

test("sans idHAL : ORCID et IdRef, puis nom complet, sans répétition ; un identifiant refusé par HAL n'arrête rien", async () => {
  const a = { authORCIDIdExt_s: [doc("hal-1", ["Marie Durand"])], authIdRefIdExt_s: "refus", authFullName_t: [doc("hal-1", ["Marie Durand"]), doc("hal-2", ["Paul Autre", "Marie A. Durand"], { producedDateY_i: 2022 })] };
  const r = await go({ orcid: "0000-0002-1825-0097", idref: "123456789", nom: "Marie Durand" }, a); assert.equal(r.d.via, "identifiant"); assert.deepEqual(r.d.docs.map((d) => [d.id, d.by]), [["hal-2", "nom"], ["hal-1", "id"]]); assert.equal(r.d.docs[0].uri, "https://hal.science/hal-2");
  const z = await go({ idhal: "faux", nom: "Marie Durand" }, a); assert.equal(z.d.via, "nom"); assert.equal(z.d.docs.length, 2);
});

test("nom : initiale seule, prénom différent ou nom composé différent écartés ; ancien nom et accents acceptés", async () => {
  const r = await go({ nom: "Élodie Durand-Petit|Élodie Durand" }, { authFullName_t: [["1", "E. Durand"], ["2", "Emma Durand"], ["3", "Elodie Durand"], ["4", "Durand Petit Elodie"], ["5", "Élodie Durand-Martin"]].map(([i, n]) => doc("hal-" + i, [n])) });
  assert.deepEqual(r.d.docs.map((d) => d.id).sort(), ["hal-3", "hal-4"]); assert.equal(asked.length, 2);
});

test("entrées refusées ; HAL muet : erreur, jamais « rien trouvé »", async () => {
  for (const q of [{}, { idhal: 'x" OR *:*' }, { orcid: "0000" }, { idref: "abc" }, { nom: "Durand" }, { nom: 'Marie" OR *:*' }]) assert.equal((await go(q)).st, 400, JSON.stringify(q));
  assert.equal(asked.length, 0); assert.equal((await go({ nom: "Marie Durand" }, { authFullName_t: "panne" })).st, 502); assert.equal((await go({ idhal: "marie-durand" }, { authIdHal_s: "panne" })).st, 502);
});
