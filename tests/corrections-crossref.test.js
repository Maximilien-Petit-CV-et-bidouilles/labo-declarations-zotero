// « Corrections proposées » : prénoms abrégés, rapprochement avec Crossref (service simulé), lignes tex.… du champ Extra, liste des pays.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const R = (p) => path.join(__dirname, "..", p);
const C = require(R("assets/corrections-core.js"));
const { creatorMatcher } = require(R("assets/collab-core.js"));
const { parseTex, setTex } = require(R("netlify/functions/lib/tex.js"));

test("prénoms : complétés seulement s'ils concordent", () => {
  const ok = [["J.", "Jihane", "Jihane"], ["B. L.", "Bérangère", "Bérangère L."], ["B. L.", "Bérangère L.", "Bérangère L."], ["J.-P.", "Jean-Pierre", "Jean-Pierre"], ["É", "Emilie", "Emilie"], ["J.-Ph.", "Jean-Philippe", "Jean-Philippe"], ["Ch.", "Charles", "Charles"]];
  ok.forEach(([a, b, c]) => assert.equal(C.expand(a, b), c));
  [["J.", "Stela"], ["J.-Ph.", "Jean-Marie"], ["Ch.", "Claire"], ["Jo", "Joseph"], ["J.-P.", "Jean-Marie"], ["J.", "J."], ["Jihane", "Jihane"], ["W. Gregory", "William"], ["J.", ""], ["", "Jihane"]].forEach(([a, b]) => assert.equal(C.expand(a, b), "", a + "/" + b));
  const lab = [{ nom: "Jihane Sebai" }, { nom: "Stela Raytcheva" }, { nom: "Aline Lemeur", variantes: ["Aline Courie-Lemeur"] }, { nom: "Karim Said" }, { nom: "Khalil Said" }];
  const it = { creators: [["J.", "Sebai"], ["Stela", "Raytcheva"], ["A.", "Courie-Lemeur"], ["K.", "Said"], ["M.", "Dupont"]].map(([firstName, lastName]) => ({ creatorType: "author", firstName, lastName })) };
  const rec = { authors: [{ given: "Marie", family: "Dupont" }] };
  assert.deepEqual(C.firstNames(it, lab, creatorMatcher(lab), null).map((n) => [n.i, n.to]), [[0, "Jihane"], [2, "Aline"]]);   // K. Said : deux personnes possibles
  assert.deepEqual(C.firstNames(it, lab, creatorMatcher(lab), rec).map((n) => [n.i, n.to, n.source])[2], [4, "Marie", "Crossref"]);
});

const art = (o) => ({ key: "A", itemType: "journalArticle", title: "L’action publique face aux problèmes pernicieux", date: "2025", publicationTitle: "PMP", doi: "", creators: [{ creatorType: "author", firstName: "Guillaume", lastName: "Delalieux" }], ...o });
const msg = (o) => ({ DOI: "10.1684/pmp.2025.74", type: "journal-article", title: ["L'action publique face aux problèmes pernicieux"], issued: { "date-parts": [[2025, 3]] }, "container-title": ["PMP"], volume: "42", issue: "1", page: "7-30", author: [{ given: "Guillaume", family: "Delalieux" }], ...o });

test("DOI : titre, année et premier auteur doivent tous concorder", () => {
  const p = (it, ...m) => { const r = C.pick(it, m.map(C.record)); return r && r.doi; };
  assert.equal(p(art(), msg()), "10.1684/pmp.2025.74");
  assert.equal(p(art({ title: "01. L’action publique face aux problèmes pernicieux" }), msg()), "10.1684/pmp.2025.74");
  assert.equal(p(art(), msg({ subtitle: ["quels dispositifs <i>stratégiques</i> ?"] })), "10.1684/pmp.2025.74");
  assert.equal(p(art(), msg({ title: ["L'action publique face aux crises"] })), null);
  assert.equal(p(art(), msg({ issued: { "date-parts": [[2021]] } })), null);
  assert.equal(p(art(), msg({ author: [{ given: "Paul", family: "Martin" }] })), null);
  assert.equal(p(art(), msg({ type: "posted-content" })), null);
  assert.equal(p(art(), msg(), msg({ DOI: "10.1/abc" })), "10.1684/pmp.2025.74");
  assert.equal(p(art(), msg(), msg({ DOI: "10.1000/autre" })), null, "deux DOI possibles : aucun");
  assert.equal(p(art(), msg(), msg({ DOI: "10.1000/autre", "container-title": ["Autre"] })), "10.1684/pmp.2025.74", "départagés par la revue");
});

test("Crossref : requêtes groupées et espacées, DOI erroné mis de côté, DOI déjà pris non proposé, panne supportée", async () => {
  const items = [art(), art({ key: "B", title: "Titre bien différent du premier", doi: "https://doi.org/10.1000/b" }), art({ key: "C", title: "Un troisième article publié ailleurs", doi: "10.1000/c", volume: "3" }),
    art({ key: "D", title: "Article déjà complet partout", doi: "10.1000/d", volume: "1", issue: "2", pages: "3" }), { key: "E", itemType: "book", title: "Un livre sans rien", creators: [] }];
  let running = 0, urls = [];
  global.fetch = async (u) => { assert.equal(++running, 1, "une requête à la fois"); await new Promise((r) => setTimeout(r, 2)); running--; urls.push(new URL(u));
    const f = new URL(u).searchParams.get("filter");
    return { ok: true, status: 200, json: async () => ({ message: { items: f ? [msg({ DOI: "10.1000/B", title: ["Tout autre chose"] }), msg({ DOI: "10.1000/c", title: ["Un troisième article publié ailleurs"] })] : [msg()] } }) }; };
  let r = await C.crossref(items, null, { gap: 0 });
  assert.equal(urls.length, 2); assert.equal(urls[0].searchParams.get("filter"), "doi:10.1000/b,doi:10.1000/c"); assert.equal(urls[0].host, "api.crossref.org");
  assert.deepEqual([...r.recs.keys()].sort(), ["A", "C"]); assert.deepEqual([...r.found], ["A"]); assert.equal(r.mismatch, 1); assert.equal(r.failed, 0);
  assert.deepEqual(C.biblio(items[2], r.recs.get("C")), { issue: "1", pages: "7-30" });          // le volume saisi reste
  r = await C.crossref([art(), art({ key: "F", title: "Titre sans rapport avec", doi: "10.1684/PMP.2025.74", volume: "1", issue: "1", pages: "1" })], null, { gap: 0 });
  assert.equal(r.found.size, 0, "DOI déjà porté par une autre notice");
  r = await C.crossref([art(), art({ key: "G" })], null, { gap: 0 }); assert.equal(r.found.size, 0, "deux notices pour un DOI");
  global.fetch = async () => { throw new Error("réseau"); };
  r = await C.crossref(items, null, { gap: 0 }); assert.equal(r.recs.size, 0); assert.equal(r.failed, 2);
});

test("Extra : ajout puis retrait d'une ligne tex, le reste est intact", () => {
  const src = "Note libre\nDeclarant: X\n\n[DLAB]\nhal_create: yes\n[/DLAB]\n\ntex.x-audience: National\ntex.x-proceedings:";
  const out = setTex(src, { "x-proceedings": "No", "x-peerreviewing": "Yes" });
  assert.deepEqual(parseTex(out), { "x-audience": "National", "x-proceedings": "No", "x-peerreviewing": "Yes" });
  assert.ok(out.startsWith(src.slice(0, src.indexOf("tex."))));
  assert.equal(setTex(setTex("Declarant: X", { "x-audience": "National" }), { "x-audience": null }), "Declarant: X");
  assert.equal(setTex("", { "x-audience": "National" }), "tex.x-audience: National");
});

test("pays : noms acceptés par le serveur, France d'abord", () => {
  const l = require(R("assets/pays.js")).list();
  assert.ok(l.length > 230); assert.equal(l[0].c, "FR");
  l.forEach((x) => assert.match("Lyon, " + x.n, /^[\p{L}\p{M}\p{N} .,'’()\/-]{2,100}, [\p{L}\p{M} .,'’()-]{2,60}$/u));
});
