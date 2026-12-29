// Revues et Mir@bel : comparaison des noms, ISSN, fonction serveur (fetch simulé avec de vraies réponses de l'API), traductions probables.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const R = (p) => path.join(__dirname, "..", p);
const V = require(R("assets/revues-core.js")), QC = require(R("controle-qualite.js"));
const FN = require(R("assets/fnege-core.js")), FNEGE = require(R("assets/fnege.json"));
const D = require("./donnees/mirabel.json");
const fn = (FN.create || FN.FnegeCore.create)(FNEGE);
const au = (n) => n.split(";").map((x) => { const [l, f] = x.split(","); return { creatorType: "author", lastName: l.trim(), firstName: (f || "").trim() }; });
const art = (publicationTitle, issn, year, o) => ({ itemType: "journalArticle", title: "T", publicationTitle, issn: issn || "", date: String(year || 2024), creators: au("Dupont, Jean"), language: "fr", ...o });

// Mir@bel simulé
const calls = [], HERMES = [{ id: 9001, revueid: 9001, titre: "Hermès. La revue", datedebut: "1988", issns: [] }];   // titre fictif : ponctuation différente
function mirabel(o) {
  calls.length = 0;
  global.fetch = async (url) => {
    const u = new URL(url), p = u.searchParams; calls.push(u); if (o && o.down) throw new Error("panne");
    const res = (st, d) => ({ ok: st < 400, status: st, json: async () => d });
    const list = (p.get("issn") || "").split(",").filter(Boolean);
    if (o && o.refuse && list.includes(o.refuse)) return res(400, { code: 400 });
    if (u.pathname.endsWith("/acces/titres")) { if (o && o.noAccess) throw new Error("accès"); return res(200, D.acces.filter((a) => a.issn.some((i) => list.includes(i)))); }
    if (p.get("id")) return res(200, [{ id: 30514, titre: "Management & prospective", issns: [{ issn: "3000-0009" }] }].filter((x) => p.get("id").split(",").includes(String(x.id))));
    if (p.get("titre")) { const t = p.get("titre"), n = (s) => s.toLowerCase(); const rx = new RegExp("^" + n(t).split("%").map((w) => w.replace(/[^\p{L}\p{N}\s]/gu, "\\$&")).join(".*") + "$"); return res(200, D.titres.concat(HERMES).filter((x) => rx.test(n(x.titre)))); }
    return res(200, D.titres.filter((x) => x.issns.some((i) => list.includes(i.issn))));
  };
}
let ip = 0;
const call = (qs) => require(R("netlify/functions/revues-mirabel.js")).handler({ httpMethod: "GET", headers: { host: "x.fr", "sec-fetch-site": "same-origin", "x-nf-client-connection-ip": "1.1.1." + (ip++) }, queryStringParameters: qs });
const journals = async (qs) => JSON.parse((await call(qs)).body).journals;

test("ISSN : chiffre de contrôle et lecture d'un champ libre", () => {
  assert.ok(V.issnOk("0152-7401")); assert.ok(V.issnOk("1163-913X")); assert.ok(!V.issnOk("0152-7402")); assert.ok(!V.issnOk(""));
  assert.deepEqual(V.issnList("ISSN 0152-7401, 1965-0620 ; 1163-913x"), ["0152-7401", "1965-0620", "1163-913X"]);
});

test("noms de revues : écritures différentes acceptées, revues différentes distinguées", () => {
  [["Management & Avenir", "Revue management & avenir"], ["Gestion et management public", "Gestion et management public : la Revue du RECEMAP"],
    ["Innovations", "Innovations. Cahiers d'économie de l'innovation"], ["Management & Prospective (Gestion 2000)", "Gestion 2000"],
    ["Management international/International Management/Gestiòn Internacional", "Management international"], ["Politiques et management public", "Politiques & management public"],
    ["J. Bus. Ethics", "Journal of Business Ethics"], ["RFAP", "Revue française d'administration publique"], ["Hermès, La Revue", "Hermès : cognition, communication, politique"], ["REVUE FRANÇAISE DE GESTION", "Revue française de gestion"]]
    .forEach(([a, b]) => assert.ok(V.sameName(a, b), a + " / " + b));
  [["Revue française de gestion", "Management international"], ["Santé Publique", "Vie sociale"], ["Journal de gestion et d'économie de la santé", "Journal de gestion et d'économie médicales"], ["Business History", "European Management Journal"], ["Revue française de gestion", "Revue française d'administration publique"]]
    .forEach(([a, b]) => assert.ok(!V.sameName(a, b), a + " / " + b));
});

test("les écritures d'une même revue sont réunies", () => {
  const g = V.groups([art("Management international"), art("Management international"), art("Management international/International Management/Gestiòn Internacional"), art("Hermès, La Revue"), art("Hermès, La Revue - Cognition, communication, politique"), art("Santé Publique")], fn);
  assert.deepEqual(g.map((x) => [x.name, x.items.length]), [["Management international", 3], ["Hermès, La Revue", 2], ["Santé Publique", 1]]);
});

test("fonction : 15 revues réelles, éditeur, évaluation, titre suivant ; un ISSN refusé ne bloque pas les autres", async () => {
  const issns = D.titres.map((t) => t.issns[0].issn);
  mirabel(); let j = await journals({ issn: issns.join(",") });
  assert.equal(j.length, 16);
  const g = j.find((x) => x.title === "Gestion 2000"); assert.equal(g.to, 2022); assert.equal(g.next.title, "Management & prospective");
  assert.equal(j.find((x) => x.sigle === "RFG").peer, "oui"); assert.equal(j.find((x) => x.sigle === "RFAP").access.length, 3, "texte intégral seulement");
  mirabel({ refuse: issns[3] }); j = await journals({ issn: issns.join(",") }); assert.equal(j.length, 15);
});

test("fonction : entrées filtrées, joker retiré, panne signalée, réponse partielle non gardée", async () => {
  mirabel(); assert.equal((await call({ issn: "0152-7402,abc,<x>" })).statusCode, 400); assert.equal(calls.length, 0);
  assert.deepEqual((await journals({ titres: "Vie & sciences de l'entreprise|%%%%" })).map((x) => x.sigle), ["VSE"]);
  assert.deepEqual((await journals({ titres: "management & avenir" })).map((x) => x.title), ["Revue management & avenir"], "trouvée par recherche élargie");
  assert.deepEqual((await journals({ titres: "Hermès, La Revue" })).map((x) => x.id), [9001], "ponctuation différente");
  const ok = await call({ issn: "0152-7401" }); assert.match(ok.headers["Netlify-CDN-Cache-Control"], /604800/);
  mirabel({ noAccess: true }); const p = await call({ issn: "0152-7401" }); assert.equal(p.statusCode, 200); assert.equal(p.headers["Cache-Control"], "no-store");
  mirabel({ down: true }); const d = await call({ issn: "0152-7401" }); assert.equal(d.statusCode, 502); assert.equal(d.headers["Cache-Control"], "no-store");
});

test("accès : selon l'année de l'article, et résumé pour la revue", async () => {
  mirabel(); const [j] = await journals({ issn: "0152-7401" });
  assert.equal(V.accessFor(j, 2023), "libre"); assert.equal(V.accessFor(j, 1990), "libre"); assert.equal(V.accessFor(j, 2025), "restreint"); assert.equal(V.accessFor(j, 2002), "");
  assert.deepEqual(V.accessSummary(j, 2026), { code: "delay", text: "Libre après 1 an" });
  assert.equal(V.accessSummary({ access: [{ free: true, from: 2010, to: 0, embargo: "" }] }, 2026).code, "free");
  assert.equal(V.accessSummary({ access: [{ free: true, from: 1977, to: 2001, embargo: "" }, { free: false, from: 2002, to: 0 }] }, 2026).text, "Abonnement, archives libres");
  assert.equal(V.accessSummary({ access: [] }, 2026).code, "");
});

test("Contrôle : ISSN d'une autre revue, ISSN proposé, revue arrêtée, chiffre faux ; rien sans anomalie", async () => {
  const items = [art("Revue française de gestion", "1206-1697"), art("Management & Avenir", ""), art("Management & Prospective (Gestion 2000)", "0773-0543", 2024), art("Management & Prospective (Gestion 2000)", "0773-0543", 2020),
    art("Santé Publique", "0995-3914"), art("Innovations", "1267-4982"), art("Vie & sciences de l'entreprise", "2262-5322"), art("Revue inconnue de tous", "")];
  const q = V.query(items, fn); assert.ok(q.issns.includes("1768-5958"), "ISSN trouvé dans la liste FNEGE"); assert.deepEqual(q.titres, ["Revue inconnue de tous"], "sans ISSN connu : recherche par le nom"); assert.ok(q.issns.some((i) => fn.match(art("Vie et sciences de l'entreprise", "")).journal.i.includes(i)), "ISSN faux, « & » pour « et » : ISSN de la liste FNEGE");
  mirabel(); const rev = V.build(items, await journals({ issn: q.issns.join(",") }), fn);
  const res = new Map(QC.check(items, items, rev).map((r) => [r.it, r.codes]));
  const has = (i, c) => (res.get(items[i]) || []).find((x) => x.code === c);
  assert.match(has(0, "issnother").detail, /Management international/);
  assert.match(has(1, "noissn").detail, /1768-5958 ou 1969-6574 \(Mir@bel\)/);
  assert.match(has(2, "journalended").detail, /2022.*Management & prospective/); assert.ok(!has(3, "journalended"));
  assert.match(has(6, "issn").detail, /chiffre de contrôle/);
  [4, 5].forEach((i) => ["issnother", "issn", "journalended"].forEach((c) => assert.ok(!has(i, c), i + c)));
  assert.equal(has(7, "noissn").detail, "");
  assert.ok(QC.check(items, items).length, "sans Mir@bel, les autres contrôles fonctionnent");
});

test("traduction probable : même article en plusieurs langues, sans confondre deux articles d'un même auteur", () => {
  const S = "Parmentier, Guy; Szostak, Bérangère", t = (title, creators, j, y) => art(j || "Revue française de gestion", "", y || 2025, { title, creators: au(creators || S) });
  const it = [t("Les capacités créatives des organisations : origine et cadre conceptuel"), t("Las capacidades creativas de las organizaciones: Origen y marco conceptual", "Parmentier, Guy; Szostak, Bérangère L."), t("The creative capabilities of organizations: Origin and conceptual framework"),
    t("Gouverner l’action publique à l’épreuve des paradoxes", "Bartoli, Annie", "Gestion et management public"), t("Diversité des approches participatives en management public", "Bartoli, Annie", "Gestion et management public"),
    t("The role of trust in teams", S, "Autre revue"), t("Le rôle de la confiance dans les équipes", S, "Autre revue", 2020)];
  const T = QC.translations(it);
  assert.deepEqual(it.map((x) => T.has(x)), [true, true, true, false, false, false, false]);
  const c = QC.check(it, it).find((r) => r.it === it[0]).codes.find((x) => x.code === "translation");
  assert.match(c.detail, /espagnol, anglais/);
});

test("Contrôle : cas réels qui ne sont pas des erreurs (deux ISSN, prénom usuel après une initiale), revue renommée", async () => {
  const codes = (it, rev) => (QC.check([it], [it], rev)[0] || { codes: [] }).codes.map((c) => c.code);
  for (const i of ["1478-3363, 1478-3371", "0953-7287 1366-5871", "ISSN: 0936-9937", "0152-7401;1965-0620"]) assert.ok(!codes(art("R", i)).includes("issn"), i);
  for (const i of ["1478-336", "abc", "1478-3363, xx"]) assert.ok(codes(art("R", i)).includes("issn"), i);
  assert.ok(!codes(art("R", "", 2024, { creators: au("Voss, W. Gregory") })).includes("firstname"));
  for (const n of ["Sebai, J.", "Szostak, B. L.", "Martin, J.-P."]) assert.ok(codes(art("R", "", 2024, { creators: au(n) })).includes("firstname"), n);
  const it = art("Gestion 2000", "", 2024); mirabel();
  const rev = V.build([it], await journals({ issn: "0773-0543" }), fn);
  assert.deepEqual(rev.suggest(it), { issns: ["3000-0009"], source: "Mir@bel, titre suivant" });
});
