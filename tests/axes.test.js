// Repérage des axes (points, mots ambigus, second axe) et lecture du résumé par le serveur. Notices inventées.
const test = require("node:test");
const assert = require("node:assert/strict");
const D = require("../assets/ddrs-core.js");
const A = require("../assets/axes-core.js");
const d = D.build(), a = A.build();
const axes = (it) => Object.keys(a.forItem(typeof it === "string" ? { title: it } : it));

test("axes : un titre clair donne un seul axe", () => {
  assert.deepEqual(axes("La conduite du changement dans une entreprise familiale"), ["PICMAP"]);
  assert.deepEqual(axes("Les politiques publiques de santé en milieu rural"), ["MOPTIS"]);
  assert.deepEqual(axes("Le télétravail et l’intelligence artificielle"), ["OCSO"]);
});
test("axes : deux axes quand ils sont proches, le second écarté quand il est loin derrière", () => {
  assert.deepEqual(axes("Innovation et leadership dans les hôpitaux et les administrations publiques"), ["PICMAP", "MOPTIS"]);
  assert.deepEqual(axes("La communication stratégique des collectivités territoriales et des services publics"), ["MOPTIS", "OCSO"]);
  assert.deepEqual(axes("Hôpitaux, soins et patients : les données"), ["MOPTIS"]);
});
test("axes : un mot ambigu seul ne suffit pas, une expression trompeuse non plus", () => {
  ["Une stratégie", "Les données", "Un sens commun", "Trends in hospitality", "Les sociétés cotées", "Remerciements"].forEach((t) => assert.deepEqual(axes(t), [], t));
});
test("axes : revue, ouvrage et résumé aident un titre muet", () => {
  assert.deepEqual(axes({ title: "Repenser les parcours", abstractNote: "Nous étudions les patients et les soins à l’hôpital." }), ["MOPTIS"]);
  assert.deepEqual(axes({ title: "Repenser les parcours" }), []);
});

test("DDRS : mot ambigu du titre, seul puis confirmé", () => {
  const t = "Les entreprises et leur environnement";
  assert.deepEqual(D.forItem(d, { title: t }), []);
  assert.deepEqual(D.forItem(d, { title: t, abstractNote: "Une étude de la pollution." }), ["environnement", "pollution (résumé)"]);
  assert.deepEqual(D.forItem(d, { title: t, tags: ["RSE", "FNEGE 3"] }), ["rse (mots-clés)"]);
});
test("DDRS : titres trompeurs non repérés", () => {
  ["Le climat social dans les entreprises familiales", "Adapter sa stratégie à un environnement concurrentiel turbulent", "Les environnements numériques de travail à l’université",
    "Une analyse fondée sur l’inclusion de variables qualitatives", "The inclusion of moderating variables in structural models"].forEach((title) => assert.deepEqual(D.forItem(d, { title }), [], title));
});
test("DDRS : oublis corrigés", () => {
  ["Sobriété et low-tech : repenser les modèles d’affaires", "Loi PACTE, devoir de vigilance et CSRD", "Corporate governance and human rights in global value chains", "Agriculture biologique et circuits courts"]
    .forEach((title) => assert.ok(D.forItem(d, { title }).length, title));
});
test("DDRS : dans le résumé, une mention du contexte ne suffit pas", () => {
  const r = (abstractNote) => D.forItem(d, { title: "Un modèle de concours d’idées", abstractNote });
  assert.deepEqual(r("In a world of climate crisis and environmental change, firms compete."), []);
  assert.deepEqual(r("An inclusive approach to talent. Inclusive practices matter."), []);
  assert.deepEqual(r("Ecotourism preserves natural resources."), ["ecotourism (résumé)", "natural resources (résumé)"]);
});

test("Suivi et Admin : seuls les mots du résumé sont envoyés, et les deux pages suggèrent la même chose", async () => {
  const data = { key: "AAAA1111", itemType: "journalArticle", title: "Accepter le changement", creators: [], tags: [{ tag: "Hôpital" }, { tag: "HALID:hal-1" }], extra: "", abstractNote: "Phrase confidentielle. Ecotourism and natural resources; social and solidarity economy; patients." };
  const keep = { fetch: global.fetch, env: { ...process.env } };
  Object.assign(process.env, { ZOTERO_API_KEY: "x", ZOTERO_LIBRARY_TYPE: "groups", ZOTERO_LIBRARY_ID: "1" });
  global.fetch = async () => ({ ok: true, status: 200, text: async () => JSON.stringify([{ key: data.key, data }]), json: async () => [{ key: data.key, data }], headers: { get: () => null } });
  const auth = require("../netlify/functions/lib/auth.js"), requireUser = auth.requireUser;
  auth.requireUser = async () => ({ user: { email: "a@exemple.fr" } });
  try {
    const direct = { ...data, tags: ["Hôpital"] };
    for (const f of ["public-suivi", "admin-items"]) {
      const r = await require("../netlify/functions/" + f + ".js").handler({ httpMethod: "GET", headers: {}, queryStringParameters: {} }, {});
      assert.equal(r.statusCode, 200, f);
      assert.ok(!r.body.includes("Phrase confidentielle"), f);
      const it = JSON.parse(r.body).items[0];
      assert.deepEqual(D.forItem(d, it), D.forItem(d, direct), f);
      assert.deepEqual(a.forItem(it), a.forItem(direct), f);
      assert.ok(a.forItem(it).MOPTIS, f);
    }
  } finally { global.fetch = keep.fetch; process.env = keep.env; auth.requireUser = requireUser; }
});
