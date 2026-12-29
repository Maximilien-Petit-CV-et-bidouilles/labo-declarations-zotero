// Listes et chiffres justes : titres HAL en plusieurs langues, même titre mais autre type, fusions, fichiers abîmés, rang FNEGE. Données inventées.
const { test } = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, ".."), H = require("../assets/hal-todo-core.js"), P = require("../assets/import-parse.js"), F = require("../assets/fnege-core.js");
const S = (() => { const window = {}; new Function("window", "localStorage", fs.readFileSync(path.join(ROOT, "hal-status.js"), "utf8"))(window, { getItem: () => null, setItem() {} }); return window.HalStatus; })();
const FR = "Gouverner les potagers collectifs en ville", EN = "Governing collective vegetable gardens in cities";
const it = { key: "K", itemType: "journalArticle", title: FR, date: "2025", creators: [{ creatorType: "author", firstName: "Marie", lastName: "Durand" }] };

test("HAL : la notice est reconnue par son second titre, dans la collection comme dans tout HAL", async () => {
  const raw = { halId_s: "hal-01234567", uri_s: "https://hal.science/hal-01234567", title_s: [EN, FR], producedDateY_i: 2025, docType_s: "ART", authLastName_s: ["Durand"], collCode_s: ["LAREQUOI"] };
  const keep = global.fetch, urls = []; let coll = true;
  const fn = require("../netlify/functions/hal-check.js").handler;
  const hal = async (u) => { urls.push(String(u)); return { ok: true, json: async () => ({ response: { numFound: 1, docs: String(u).includes("LAREQUOI/") && !coll ? [] : [raw] } }) }; };
  // le navigateur appelle la fonction, qui appelle HAL (simulé)
  global.fetch = async (u, o) => { if (!String(u).startsWith("/")) return hal(u); const r = await fn({ httpMethod: (o && o.method) || "GET", headers: { host: "x", origin: "https://x", "sec-fetch-site": "same-origin" }, body: o && o.body, queryStringParameters: {} }); return { ok: r.statusCode === 200, json: async () => JSON.parse(r.body) }; };
  try {
    assert.equal((await S.run([{ ...it }])).get("K").s, "coll");
    coll = false; assert.equal((await S.run([{ ...it }])).get("K").s, "coll"); assert.ok(urls.some((u) => u.includes("rows=10&") || u.endsWith("rows=10")), "dix résultats par titre");
  } finally { global.fetch = keep; }
});
test("HAL : un seul titre, rien ne change ; un autre titre ne rapproche pas deux publications", () => {
  const doc = (o) => ({ title: EN, year: 2025, type: "ART", authors: ["Durand"], ...o });
  assert.equal(S.judge({ ...it }, doc({})), null); assert.equal(S.judge({ ...it }, doc({ titles: [FR] })), "sure"); assert.equal(S.judge({ ...it }, doc({ titles: [FR], type: "COMM" })), "prob");
  assert.equal(S.judge({ ...it }, doc({ titles: ["Tout autre sujet sans rapport aucun"] })), null);
});
test("publications à examiner : même titre, autre type ou autre année → à vérifier", () => {
  const ix = H.create([{ itemType: "conferencePaper", title: FR, date: "2024" }, { itemType: "bookSection", title: "Introduction", date: "2020" }]), c = (o) => ix.classify({ title: FR, year: 2024, type: "COMM", ...o });
  assert.equal(c({}).status, "known"); assert.equal(c({ year: 2025 }).status, "known", "un an d'écart");
  assert.deepEqual([c({ type: "ART" }).status, c({ type: "ART" }).differs], ["probable", "type"]); assert.deepEqual([c({ year: 2019 }).status, c({ year: 2019 }).differs], ["probable", "year"]);
  assert.equal(c({ title: EN, titles: [FR] }).status, "known", "titre dans une autre langue"); assert.equal(c({ title: EN }).status, "todo");
  assert.equal(ix.classify({ title: "Introduction", year: 2020, type: "ART" }).status, "probable"); assert.equal(ix.classify({ title: "Introduction", year: 2025, type: "COUV" }).status, "todo");
  const two = H.create([{ itemType: "conferencePaper", title: FR, date: "2024" }, { itemType: "journalArticle", title: FR, date: "2025" }]); assert.equal(two.classify({ title: FR, year: 2025, type: "ART" }).item.itemType, "journalArticle");
});
test("publications à examiner : un titre qui commence comme un autre", () => {
  const d = (o) => ({ halId: o.k, hal: "", doi: "", uri: "", title: FR, year: 2025, type: "ART", authors: ["Marie Durand"], venue: "Revue A", src: "HAL", who: ["Marie Durand"], ...o });
  const n = (o) => H.merge([d({ k: "1" }), d({ k: "2", title: FR + " : une étude", ...o })]).length;
  assert.equal(n({}), 1); assert.equal(n({ venue: "Revue B" }), 2, "autre revue"); assert.equal(n({ venue: "" }), 1, "revue inconnue");
  assert.equal(n({ authors: ["DURAND M."], who: ["Paul Martin"] }), 1, "auteur commun"); assert.equal(n({ authors: ["Marie Petit"], who: ["Paul Martin"] }), 2, "même prénom seulement");
  assert.equal(H.merge([d({ k: "1", title: EN, titles: [FR] }), d({ k: "2", src: "OpenAlex", venue: "Rev. A" })]).length, 1, "titre français d'une notice HAL en anglais");
});
test("CSV : un guillemet non refermé est signalé, avec le nombre de notices perdues", () => {
  const h = "type;titre;auteurs;date;revue_ouvrage_ou_manifestation\r\n", l = (n) => `article;Titre ${n};Durand, Marie;2025;Revue`;
  let c = P.parseCSV(h + [l(1), 'article;"Titre 2;Durand, Marie;2025;Revue', l(3), l(4)].join("\r\n")); assert.equal(c.lost, 2); assert.equal(c.rows.length, 2);
  let r = P.fromTemplateRow(c.rows[1]); assert.equal(r.ok, false); assert.match(r.reason, /Guillemet non refermé dans la ligne 3\s: les 2 notices suivantes/);
  c = P.parseCSV(h + [l(1), 'article;"Titre 2;Durand, Marie;2025;Revue', l(3), 'article;"Titre; 4";Durand, Marie;2025;Revue', l(5)].join("\n")); assert.ok(c.lost >= 1, "guillemet refermé plus loin par une autre ligne");
  c = P.parseCSV(h + l(1) + '\narticle;"Titre 2'); assert.equal(c.lost, 0); assert.equal(P.fromTemplateRow(c.rows[1]).ok, false, "dernière ligne");
  c = P.parseCSV(h + 'article;"Un titre\nsur deux lignes ; avec un ""mot""";Durand, Marie;2025;Revue\n' + l(2)); assert.equal(c.lost, 0); assert.ok(c.rows.every((x) => P.fromTemplateRow(x).ok), "cellule sur deux lignes : normale");
  c = P.parseCSV(P.templateCSV()); assert.equal(c.lost, 0); assert.ok(c.rows.every((x) => P.fromTemplateRow(x).ok && !P.fromTemplateRow(x).item._mixed));
});
test("BibTeX : une accolade manquante est signalée, l'entrée mélangée n'est pas importable", () => {
  const e = (n, end = "}") => `@article{cle${n},\n  title = {Titre ${n}},\n  author = {Durand, Marie and Martin, Paul},\n  year = {2025},\n  journal = {Revue}\n${end}\n`;
  let l = P.readBibtex(e(1) + e(2, "") + e(3) + e(4)); assert.deepEqual(l.map((x) => x.broken), [undefined, 2]);
  const r = P.fromBibtex(l[1]); assert.equal(r.ok, false); assert.equal(r.label, "cle2"); assert.match(r.reason, /les 2 notices suivantes/);
  l = P.readBibtex(e(1) + "@comment{ancienne\n@article{x, title={y}}\n}\n" + e(2)); assert.equal(l.length, 2); assert.ok(l.every((x) => P.fromBibtex(x).ok));
});
test("auteurs : plusieurs noms lus comme un seul", () => {
  ["Dupont Jean, Martin Paul", "Dupont, Jean, Martin, Paul", "Jean Dupont et Paul Martin"].forEach((t) => assert.equal(P.mixedAuthors(t), true, t));
  ["Dupont, Marie; Martin, Paul", "Dupont, Jean Paul", "de la Tour, Jean Paul", "Jean Dupont", "", "King, Martin, Jr"].forEach((t) => assert.equal(P.mixedAuthors(t), false, t));
  assert.equal(P.mixedAuthors("García Márquez, Gabriel José and Durand, Marie", "and"), false); assert.equal(P.mixedAuthors("Dupont, Jean, Martin, Paul", "and"), true);
  const r = P.fromTemplateRow({ _line: 2, type: "article", titre: "T", auteurs: "Dupont Jean, Martin Paul", date: "2025", revue_ouvrage_ou_manifestation: "R" }); assert.equal(r.ok, true); assert.match(r.item._check.missing.join(), /point-virgule/);
});
test("FNEGE : « & », « et » et « and » se valent, sans confondre deux revues de rangs différents", () => {
  const data = require("../assets/fnege.json"), fn = F.create(data), t = (n) => fn.rank(fn.match({ itemType: "journalArticle", publicationTitle: n }), 2025).code;
  ["Communication & management", "Communication et management", "COMMUNICATION AND MANAGEMENT"].forEach((n) => assert.equal(t(n), "4", n)); assert.equal(t("Business & Society"), t("Business and Society"));
  const by = new Map(); data.journals.forEach((j) => { const k = F.normTitle(j.t); by.set(k, (by.get(k) || new Set()).add(j.t.replace(/^THE /, "").replace(/&/g, "AND"))); });
  assert.ok([...by.values()].every((s) => s.size === 1), "aucune revue confondue avec une autre");
});
