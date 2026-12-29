// Import d'un CV, lot 2 : notices proches, OpenAlex, livres (BnF et Sudoc), compléments des notices déjà dans Zotero. Tout est simulé, noms inventés.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const R = (p) => path.join(__dirname, "..", p), F = (p) => R("netlify/functions/" + p);
Object.assign(process.env, { ZOTERO_API_KEY: "k", ZOTERO_LIBRARY_TYPE: "users", ZOTERO_LIBRARY_ID: "1", ADMIN_EMAILS: "a@b.fr" });
const S = {};
require.cache[require.resolve("@netlify/blobs")] = { id: "x", filename: "x", loaded: true, exports: { connectLambda() {}, getStore({ name }) {
  const m = (S[name] = S[name] || {});
  return { async get(k) { return m[k] ? JSON.parse(m[k]) : null; }, async setJSON(k, v) { m[k] = JSON.stringify(v); }, async delete(k) { delete m[k]; }, async getMetadata() { return null; }, async list() { return { blobs: Object.keys(m).map((key) => ({ key })) }; } };
} } };
const C = require(R("assets/corrections-core.js"));
const it = (o) => ({ key: "0", itemType: "journalArticle", title: "Les organisations publiques face au numérique", date: "2019", doi: "", publicationTitle: "", creators: [{ creatorType: "author", firstName: "M.", lastName: "Durand" }], ...o });
const rec = (o) => ({ doi: "", type: "journal-article", titles: [o.title], years: [2019], journal: "", isbn: "", authors: [{ given: "Marie", family: "Durand" }], ...o });

test("notice proche : même auteur, titre voisin, époque voisine ; jamais un autre auteur ni un titre sans rapport", () => {
  assert.ok(C.closeness(it(), rec({ title: "Organisations publiques face au défi du numérique" })) > 0.6);
  assert.equal(C.closeness(it(), rec({ title: "Organisations publiques face au défi du numérique", authors: [{ given: "Paul", family: "Martin" }] })), 0);
  assert.equal(C.closeness(it(), rec({ title: "La logistique hospitalière en question" })), 0);
  assert.equal(C.closeness(it(), rec({ title: "Les organisations publiques face au numérique", years: [2009] })), 0);
  assert.equal(C.closeness(it({ creators: [] }), rec({ title: "Les organisations publiques face au numérique" })), 0);
  const l = C.near(it(), [rec({ title: "Organisations publiques et numérique", years: [2021] }), rec({ title: "Les organisations publiques face au numérique : un bilan", doi: "10.1000/A" }), rec({ title: "Les organisations publiques face au numérique : un bilan", doi: "10.1000/a" })]);
  assert.deepEqual(l.map((r) => r.doi), ["10.1000/A", ""]);
});

test("OpenAlex : lecture, archive ouverte jamais prise pour une revue, notice sûre ou proche, arrêt au premier refus", async () => {
  const w = (o) => ({ id: "https://openalex.org/W123", doi: "https://doi.org/10.1000/OA.1", title: "Les organisations publiques face au numérique", publication_year: 2019, type: "article", primary_location: { source: { display_name: "Revue A", type: "journal", issn: ["1111-1111", "2222-2222", "3"] } },
    biblio: { volume: "12", issue: "3", first_page: "4", last_page: "19" }, authorships: [{ author: { display_name: "Marie Durand" } }, { author: { display_name: "Paul Martin" } }], ...o });
  const r = C.fromOpenalex(w()); assert.deepEqual([r.doi, r.journal, r.volume, r.issue, r.pages, r.issn, r.authors[0]], ["10.1000/OA.1", "Revue A", "12", "3", "4-19", "1111-1111, 2222-2222", { given: "Marie", family: "Durand" }]);
  assert.equal(C.fromOpenalex(w({ primary_location: { source: { display_name: "HAL", type: "repository" } } })).journal, ""); assert.equal(C.fromOpenalex(w({ type: "dataset" })), null); assert.equal(C.fromOpenalex(w({ biblio: { first_page: "7", last_page: "7" }, id: "javascript:1" })).pages, "7");
  assert.equal(C.lead("Danone, ou l'ironie du sort : retour sur un cas"), "Danone ou l ironie du sort"); assert.equal(C.lead("Stratégie : une, deux | trois"), "Stratégie une deux trois");
  const u = new URL(C.openalexUrl(it({ title: 'A,b|c "d" : e' }))); assert.equal(u.searchParams.get("filter"), "title.search:A b c d,from_publication_date:2017-01-01,to_publication_date:2021-12-31");
  let n = 0; const items = Array.from({ length: 7 }, (_, i) => it({ key: String(i), title: i === 1 ? "Les organisations publiques face au numérique, dix ans après" : it().title }));
  global.fetch = async () => { const k = ++n; return k > 3 ? { ok: false, status: 429 } : { ok: true, status: 200, json: async () => ({ results: [w(k === 2 ? { title: "Des organisations publiques et du numérique" } : {})] }) }; };
  const seen = []; const o = await C.openalex(items, null, { each: (k) => seen.push(k) }); assert.equal(n, 5); assert.deepEqual(seen.sort(), ["0", "1", "2", "3", "4", "5", "6"]); assert.deepEqual([...o.recs.keys()], ["0", "2"]); assert.deepEqual([...o.close.keys()], ["1"]); assert.equal(o.failed.size, 4);
  const p = await C.openalex(items, null, { stop: () => true }); assert.equal(p.failed.size, 7); assert.equal(n, 5);
});

const field = (px, tag, subs) => `<${px}datafield ind1="1" ind2=" " tag="${tag}">${subs.map(([c, t]) => `<${px}subfield code="${c}">${t}</${px}subfield>`).join("")}</${px}datafield>`;
const book = (px, o) => `<srw:record><srw:recordData><${px}record><${px}controlfield tag="001">X</${px}controlfield><${px}controlfield tag="003">${o.url}</${px}controlfield>${o.isbn ? field(px, "010", [["a", o.isbn], ["b", "br."]]) : ""}${field(px, "100", [["a", "20190312d" + o.year + "    m  y0frey50      ba"]])}${field(px, "200", [["a", o.title], ["b", "Texte imprimé"], ["e", o.sub || ""], ["f", "Marie Durand"]])}${field(px, o.pub || "210", [["a", "Paris"], ["c", "Éditions Exemple"], ["d", o.date || "DL " + o.year]])}${field(px, "215", [["a", "1 vol. (230 p.)"]])}${field(px, "700", [["3", "1"], ["a", "Durand"], ["b", "Marie"]])}${field(px, "702", [["a", "Martin"], ["b", "Paul"]])}</${px}record></srw:recordData></srw:record>`;
const sru = (l) => `<?xml version="1.0"?><srw:searchRetrieveResponse xmlns:srw="x"><srw:numberOfRecords>${l.length}</srw:numberOfRecords><srw:records>${l.join("")}</srw:records></srw:searchRetrieveResponse>`;

test("livres : UNIMARC de la BnF et du Sudoc, marques de tri et entités, adresse vérifiée, choix de la bonne édition", async () => {
  const L = require(F("livres.js")), P = L.__test.parse;
  const a = P(sru([book("mxc:", { url: "http://catalogue.bnf.fr/ark:/12148/cb123456789", title: "&#152;Le &#156;management &amp; l&#39;&#xE9;thique", sub: "cas pratiques", year: 2019, isbn: "978-2-10-080123-4" })]), "BnF")[0];
  assert.deepEqual(a, { source: "BnF", url: "https://catalogue.bnf.fr/ark:/12148/cb123456789", title: "Le management & l'éthique", sub: "cas pratiques", year: 2019, publisher: "Éditions Exemple", place: "Paris", isbn: "978-2-10-080123-4", edition: "", authors: [{ family: "Durand", given: "Marie" }, { family: "Martin", given: "Paul" }] });
  const b = P(sru([book("", { url: "http://www.sudoc.fr/012345678", title: "Stratégie", year: 2016, pub: "214", date: "[s.d.]" }), book("", { url: "https://pirate.example/x", title: "Stratégie", year: 2023 }), "<srw:record><srw:recordData></srw:recordData></srw:record>"]), "Sudoc");
  assert.deepEqual(b.map((x) => [x.year, x.url]), [[2016, "https://www.sudoc.fr/012345678"], [2023, ""]]); assert.deepEqual(P("<html>panne</html>", "BnF"), []);
  const cv = it({ itemType: "book", title: "Stratégie", date: "2023" }), recs = b.concat(P(sru([book("mxc:", { url: "", title: "Stratégie", year: 2023 })]), "BnF")).map(C.fromBook);
  assert.deepEqual(C.sure(cv, recs).years, [2023]); assert.equal(C.sure({ ...cv, date: "2010" }, recs), null); assert.equal(C.near({ ...cv, date: "2018" }, recs)[0].years[0], 2016);

  let ip = 0; const seen = [], call = async (body, h) => { const r = await L.handler({ httpMethod: "POST", headers: { host: "x.fr", origin: "https://x.fr", "x-nf-client-connection-ip": "8.8.8." + ip++, ...h }, body: JSON.stringify(body) }); return { st: r.statusCode, d: JSON.parse(r.body) }; };
  global.fetch = async (u) => { const x = new URL(u); seen.push([x.host, x.searchParams.get("query")]); if (x.host.includes("sudoc")) throw new Error("muet"); return { ok: true, status: 200, text: async () => sru([book("mxc:", { url: "http://catalogue.bnf.fr/ark:/12148/cb1", title: "Stratégie", year: 2023 })]) }; };
  let r = await call({ items: [{ k: "0", title: 'Stratégie") or (x="1', author: "O'Neil" }] }); assert.equal(r.st, 200); assert.equal(r.d.books["0"].length, 1); assert.deepEqual(r.d.down, ["Sudoc"]);
  assert.deepEqual(seen, [["catalogue.bnf.fr", '(bib.title all "Stratégie or x 1") and (bib.author all "O Neil")'], ["www.sudoc.abes.fr", "mti=Stratégie and aut=O Neil"]]);
  r = await call({ items: [{ k: "0", title: "Stratégie", author: "Durand" }] }); assert.equal(seen.length, 3); assert.deepEqual(r.d.down, ["Sudoc"]);      // source muette : au repos dix minutes
  L.__test.quiet.BnF = Date.now(); r = await call({ items: [{ k: "0", title: "Stratégie", author: "Durand" }] }); assert.equal(r.st, 502);
  assert.equal((await call({ items: [] })).st, 400); assert.equal((await call({ items: [{}] }, { origin: "https://autre.fr" })).st, 403);
});

test("complément : seulement les champs vides, valeurs plausibles, jamais un nombre déjà rangé ailleurs", () => {
  const z = { itemType: "journalArticle", doi: "", volume: "", issue: "203", pages: "", issn: "", publisher: "" };
  assert.deepEqual(C.complement({ pubType: "journalArticle", doi: "https://doi.org/10.1000/x", articleVolume: "203", articleIssue: "4", articlePages: "4-9", issn: "0338-4551, 1234-0000" }, z), { DOI: "10.1000/x", pages: "4-9", ISSN: "0338-4551" });
  assert.deepEqual(C.complement({ pubType: "bookSection", pages: "4-9", publisher: "Dunod", isbn: "978-2-10-080123-4" }, { itemType: "bookSection", pages: "4-9", publisher: "", isbn: "" }), { publisher: "Dunod" });      // ISBN faux
  assert.deepEqual(C.complement({ pubType: "book", isbn: "2-07-036373-2 (br.)" }, { itemType: "book", publisher: "EMS", isbn: "" }), { ISBN: "2-07-036373-2" });
  assert.deepEqual(C.complement({ pubType: "book", publisher: "EMS" }, z), {});
  assert.equal(C.isbnOk("9782070363735"), true); assert.equal(C.isbnOk("9782070363736"), false);
});

test("compléments envoyés par la page Import : rien n'est écrit dans Zotero avant l'administrateur ; appliqués ou écartés, ils disparaissent", async () => {
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date()); S.backups = { [`zotero-${day}.json.gz`]: "1" };
  const Z = new Map([["AAAAAAAA", { key: "AAAAAAAA", version: 5, itemType: "journalArticle", title: "Un article", DOI: "", volume: "7", issue: "", pages: "" }], ["BBBBBBBB", { key: "BBBBBBBB", version: 1, itemType: "book", title: "Un livre", publisher: "", ISBN: "" }], ["CCCCCCCC", { key: "CCCCCCCC", version: 1, itemType: "book", deleted: 1 }]]);
  let writes = 0;
  global.fetch = async (u, o) => { if (o.method) { writes++; const l = JSON.parse(o.body); l.forEach((x) => Object.assign(Z.get(x.key), x)); return { ok: true, status: 200, json: async () => ({ successful: Object.fromEntries(l.map((x, i) => [i, {}])) }) }; }
    return { ok: true, status: 200, json: async () => new URL(u).searchParams.get("itemKey").split(",").filter((k) => Z.has(k)).map((k) => ({ key: k, data: { ...Z.get(k) } })) }; };
  let ip = 0; const run = async (f, method, body, h) => { const r = await require(F(f)).handler({ httpMethod: method, headers: { host: "x.fr", origin: "https://x.fr", authorization: "Bearer t", "x-nf-client-connection-ip": "9.9.9." + ip++, ...h }, body: body && JSON.stringify(body) }, { clientContext: { user: { email: "a@b.fr" } } }); return { st: r.statusCode, d: JSON.parse(r.body) }; };
  const send = (items, h) => run("suggestions.js", "POST", { from: "CV", items }, h);
  let r = await send([{ key: "AAAAAAAA", set: { DOI: "10.1000/x", volume: "8", pages: "4-9" } }, { key: "BBBBBBBB", set: { publisher: "Éditions Exemple" } }, { key: "CCCCCCCC", set: { publisher: "X" + "Y" } }, { key: "DDDDDDDD", set: { DOI: "10.1000/x" } },
    { key: "BBBBBBBB", set: { DOI: "10.1000/x" } }, { key: "AAAAAAAA", set: { language: "fr" } }, { key: "AAAAAAAA", set: { pages: "<b>" } }, { key: "x", set: { pages: "1" } }]);
  assert.equal(writes, 0); assert.deepEqual(r.d, { saved: 1, ignored: 7 });                                    // dernière demande pour le livre : champ sans objet, ignorée
  r = await send([{ key: "BBBBBBBB", set: { publisher: "Éditions Exemple", ISBN: "9782070363735" } }]); assert.equal(r.d.saved, 1);
  assert.equal((await send([{ key: "AAAAAAAA", set: { pages: "1" } }], { origin: "https://autre.fr" })).st, 403); assert.equal((await send([])).st, 400);
  let g = Object.fromEntries((await run("admin-corrections.js", "GET")).d.suggestions.map((s) => [s.key, s])); assert.deepEqual(g.AAAAAAAA.set, { DOI: "10.1000/x", pages: "4-9" }); assert.equal(g.AAAAAAAA.from, "CV");
  r = await run("admin-corrections.js", "POST", { action: "apply", items: [{ key: "AAAAAAAA", set: { DOI: "10.1000/x" } }, { key: "BBBBBBBB", set: { publisher: "Éditions Exemple", ISBN: "9782070363735" } }] });
  assert.ok(r.d.results.every((x) => x.ok), JSON.stringify(r.d)); assert.equal(writes, 1); assert.equal(Z.get("BBBBBBBB").ISBN, "9782070363735");
  g = (await run("admin-corrections.js", "GET")).d.suggestions; assert.deepEqual(g.map((s) => [s.key, s.set]), [["AAAAAAAA", { pages: "4-9" }]]);
  assert.equal((await run("admin-corrections.js", "POST", { action: "dismiss", key: "AAAAAAAA", fields: ["pages"] })).st, 200); assert.equal((await run("admin-corrections.js", "GET")).d.suggestions.length, 0); assert.equal(Z.get("AAAAAAAA").pages, "");
  assert.equal((await run("admin-corrections.js", "POST", { action: "apply", items: [{ key: "BBBBBBBB", set: { pages: "3" } }] })).d.results[0].ok, false);                    // pages : articles et chapitres seulement
});

test("Crossref : chaque résultat est annoncé dès qu'il est connu, panne et arrêt compris", async () => {
  const items = ["a", "b", "c"].map((key) => it({ key })).concat(it({ key: "d", creators: [] }), it({ key: "e", doi: "10.1000/z" })), seen = [];
  global.fetch = async (u) => { const q = new URL(u).searchParams; if (q.get("filter")) return { ok: true, status: 200, json: async () => ({ message: { items: [{ DOI: "10.1000/z", title: ["Tout autre chose"], type: "journal-article", author: [] }] } }) }; return { ok: false, status: 400 }; };
  const r = await C.identify(items, null, { gap: 0, each: (k, x) => seen.push(k + (x.failed.has(k) ? "!" : x.mismatch.has(k) ? "?" : "")) });
  assert.deepEqual(seen, ["e?", "a!", "b!", "c!", "d"]); assert.equal(r.failed.size, 3);
  seen.length = 0; await C.identify(items, null, { gap: 0, stop: () => true, each: (k) => seen.push(k) }); assert.deepEqual(seen.sort(), ["a", "b", "c", "d", "e"]);
});

test("même colloque : nom, année ; seuls les champs vides, et seulement si les autres notices sont d'accord", () => {
  const c = (name, year, o) => ({ name, year, city: "", country: "", countryName: "", startDate: "", endDate: "", audience: "", peer: "", proceedings: "", ...o });
  const same = (a, b, y) => C.sameConf(c(a, "2020"), c(b, y || "2020"));
  assert.ok(same("31e conférence de l'AIMS", "XXXIe Conférence AIMS")); assert.ok(same("Colloque annuel EURAM", "EURAM Annual Conference")); assert.ok(same("Congrès des IAE Lyon", "Congrès des IAE"  + " de Lyon et journées"));
  assert.ok(!same("AIMS", "AIMS", "2021")); assert.ok(!same("AIMS", "AIMS Innovation")); assert.ok(!same("Colloque", "Congrès")); assert.ok(!same("", "")); assert.ok(!C.sameConf(c("AIMS", ""), c("AIMS", "")));
  const lyon = { city: "Lyon", country: "FR", countryName: "France", startDate: "2020-06-03", peer: "Yes", audience: "International" };
  assert.deepEqual(C.fromSameConf(c("AIMS", "2020", { audience: "National" }), [c("Conférence de l'AIMS", "2020", lyon), c("AIMS", "2019", { city: "Dakar", country: "SN" })]), { city: "Lyon", country: "FR", countryName: "France", startDate: "2020-06-03", peer: "Yes" });
  assert.deepEqual(C.fromSameConf(c("AIMS", "2020"), [c("AIMS", "2020", lyon), c("AIMS", "2020", { ...lyon, city: "Paris", peer: "No" })]), { startDate: "2020-06-03", audience: "International" });      // désaccord : rien
  assert.deepEqual(C.fromSameConf(c("AIMS", "2020", { city: "lyon" }), [c("AIMS", "2020", lyon)]).country, "FR"); assert.equal(C.fromSameConf(c("AIMS", "2020", { city: "Nice" }), [c("AIMS", "2020", lyon)]).country, undefined);
  assert.equal(C.fromSameConf(c("AIMS", "2020", { country: "FR" }), [c("AIMS", "2020", lyon)]).city, "Lyon");
});

test("« Mal lue ? » : la ligne et la correction sont gardées sans rien sur l'expéditeur ; lecture et effacement réservés à l'administrateur", async () => {
  S.lectures = {}; let ip = 0;
  const run = async (f, method, body, h, user) => { const r = await require(F(f)).handler({ httpMethod: method, headers: { host: "x.fr", origin: "https://x.fr", authorization: "Bearer t", "x-nf-client-connection-ip": "7.7.7." + ip++, ...h }, body: body && JSON.stringify(body) }, { clientContext: user === false ? {} : { user: { email: user || "a@b.fr" } } }); return { st: r.statusCode, d: JSON.parse(r.body) }; };
  const line = "Durand M., Un titre <b>mal lu</b>, Revue A, 2020.";
  assert.equal((await run("lectures.js", "POST", { line, read: { title: "Un titre", pirate: "x", pubType: "book" }, fixed: { title: "Un titre mal lu", date: 2020 }, email: "x@y.fr" })).st, 200);
  assert.equal((await run("lectures.js", "POST", { line: "x" })).st, 400); assert.equal((await run("lectures.js", "POST", { line }, { origin: "https://autre.fr" })).st, 403); assert.equal((await run("lectures.js", "GET")).st, 405);
  const raw = Object.values(S.lectures).join(""); assert.ok(!/7\.7\.7|x@y|pirate/.test(raw));
  assert.notEqual((await run("admin-lectures.js", "GET", null, {}, false)).st, 200); assert.notEqual((await run("admin-lectures.js", "GET", null, {}, "z@z.fr")).st, 200);
  let l = (await run("admin-lectures.js", "GET")).d.items; assert.equal(l.length, 1); assert.deepEqual([l[0].line, l[0].read, l[0].fixed], [line, { pubType: "book", title: "Un titre" }, { title: "Un titre mal lu", date: "2020" }]);
  assert.equal((await run("admin-lectures.js", "POST", { action: "delete", ids: ["../x"] })).st, 400); assert.equal((await run("admin-lectures.js", "POST", { action: "delete", ids: [l[0].id] })).d.deleted, 1); assert.deepEqual(S.lectures, {});
  for (let i = 0; i < 205; i++) S.lectures[String(9000000000000 + i) + "-0000000" + (i % 10)] = "{}";
  await run("lectures.js", "POST", { line }); assert.equal(Object.keys(S.lectures).length, 200); assert.ok(Object.keys(S.lectures).some((k) => k.startsWith("8")));
});

test("livres : plusieurs notices de la même œuvre et de la même année sont acceptées, sans l'ISBN ; œuvres ou années différentes : on demande", () => {
  const b = (title, sub, year, isbn, o) => C.fromBook({ source: "BnF", title, sub, year, isbn, publisher: "Éditions Exemple", place: "Paris", authors: [{ family: "Durand", given: "Marie" }], ...o });
  const T = "Le jardinier et le système", S = "les contraintes du potager collectif", cv = it({ itemType: "book", title: T + " : " + S, date: "1977" });
  const r = C.sure(cv, [b(T, S, 1977, ""), b(T, "", 1977, "2-02-004677-9"), b(T, S, 1981, "2-02-005839-4")]);
  assert.ok(r); assert.deepEqual([r.years, r.isbn, r.publisher, r.place], [[1977], "", "Éditions Exemple", "Paris"]);
  assert.equal(C.sure(cv, [b(T, S, 1977, "2-02-004677-9"), b(T, S, 1977, "2-02-005839-4", { publisher: "Autre maison" })]).publisher, "");      // désaccord : rien n'est repris
  assert.equal(C.sure(cv, [b(T, S, 1977, "2-02-004677-9")]).isbn, "2-02-004677-9");      // une seule notice : comme avant
  const court = it({ itemType: "book", title: "Le jardinage", date: "1977" });
  assert.equal(C.sure(court, [b("Le jardinage", "tome 1", 1977, "1"), b("Le jardinage", "tome 2", 1977, "2")]), null);
  assert.equal(C.sure(cv, [b(T, S, 1976, "1"), b(T, S, 1978, "2")]), null);
});

test("livres : un article n'est jamais proposé, les autres éditions le sont, un sous-titre collé au titre n'empêche pas la reconnaissance", () => {
  const who = [{ given: "Marie", family: "Durand" }], b = (title, sub, year, isbn) => C.fromBook({ source: "BnF", title, sub, year, isbn: isbn || "", publisher: "", authors: [{ family: "Durand", given: "Marie" }] });
  const cr = (type, year, title) => C.record({ DOI: "10.1000/x" + year, type, title: [title || "Le phenomene potager"], issued: { "date-parts": [[year]] }, author: who.concat({ given: "X", family: "Critique" }) });
  const cv = it({ itemType: "book", title: "Le phénomène potager", date: "1963" });
  // compte rendu du livre, même titre et mêmes auteurs : ni reconnu, ni proposé
  assert.equal(C.pick(cv, [cr("journal-article", 1963)]), null); assert.deepEqual(C.near(cv, [cr("journal-article", 1963), cr("book-chapter", 1963)]), []);
  assert.deepEqual(C.near(it({ title: "Le phénomène potager", date: "1963" }), [cr("book", 1963)]), []);      // et l'inverse
  // autres éditions : proposées, la plus proche d'abord, jamais reconnues d'office
  const ed = [b("Le Phénomène potager", "essai", 1985), b("Le Phénomène potager", "essai", 1971)];
  assert.equal(C.sure(cv, ed), null); assert.deepEqual(C.near(cv, ed).map((r) => r.years[0]), [1971, 1985]);
  assert.deepEqual(C.near(cv, [b("Le Phénomène viticole", "", 1985)]), []);
  // sous-titre collé au titre
  assert.ok(C.sure(cv, [b("Le Phénomène potager, essai sur les tendances jardinières", "", 1963)])); assert.ok(C.sure(cv, [b("Le Phénomène potager : essai", "", 1964)]));
  assert.equal(C.sure(cv, [b("Le Phénomène potager, tome 2", "", 1963)]), null); assert.equal(C.sure(cv, [b("Le Phénomène potager en ville", "", 1963)]), null);
  assert.equal(C.sure(it({ itemType: "book", title: "Stratégie", date: "1963" }), [b("Stratégie, structure et décision", "", 1963)]), null);      // un seul mot : trop court pour être sûr
});

test("livres : notices de la même année à une coquille près regroupées, titre du CV gardé, imprimeur retiré de l'éditeur", () => {
  const b = (title, year, sub) => C.fromBook({ source: "BnF", title, sub: sub || "", year, isbn: "", publisher: "Éditions Exemple", authors: [{ family: "Durand", given: "Marie" }] }), T = "Le Phénomène potager";
  const cv = it({ itemType: "book", title: "Le phénomène potager", date: "1963" }), S = ", essai sur les tendances jardinières des systèmes d'organisation modernes et sur leurs relations avec le climat";
  const typo = b(T + S.replace("jardinières", "jardinière"), 1963), good = b(T + S, 1963);
  assert.deepEqual(C.sure(cv, [typo, good, b(T, 1963), b(T + S, 1971)]).years, [1963]);
  assert.equal(C.sure(cv, [b(T + S + ", tome 1", 1963), b(T + S + ", tome 2", 1963)]), null); assert.equal(C.sure(cv, [b(T, 1963, "tome I"), b(T, 1963, "tome II")]), null);
  assert.equal(C.sure(cv, [b(T, 1963, "essai sur les légumes"), b(T, 1963, "exercices et corrigés")]), null);      // sous-titres sans rapport : on demande
  assert.ok(C.sameMainTitle(cv.title, typo)); assert.ok(C.sameMainTitle(cv.title, b(T, 1963, "essai"))); assert.ok(!C.sameMainTitle(cv.title, b("Le Phénomène du potager", 1963)));
  const P = require(F("livres.js")).__test.parse, pub = (v) => P(sru([book("mxc:", { url: "", title: T, year: 1963 }).replace("Éditions Exemple", v)]), "BnF")[0].publisher;
  assert.equal(pub("Éditions Exemple (Tours, impr. Untel"), "Éditions Exemple"); assert.equal(pub("Éditions Exemple (Tours, Imprimerie Untel)"), "Éditions Exemple"); assert.equal(pub("Exemple (Groupe Autre)"), "Exemple (Groupe Autre"); assert.equal(pub("Impr. nationale"), "Impr. nationale");
});

test("envois en rafale : une ligne signalée récemment n'est jamais effacée, une proposition n'est jamais remplacée", async () => {
  const TOP = 9999999999999, line = "Durand M., Un titre mal lu, Revue A, 2020."; S.lectures = {}; let ip = 0; const t0 = Date.now();
  const post = async (f, body) => { const r = await require(F(f)).handler({ httpMethod: "POST", headers: { host: "x.fr", origin: "https://x.fr", "x-nf-client-connection-ip": "6.6.6." + ip++ }, body: JSON.stringify(body) }, {}); return { st: r.statusCode, d: JSON.parse(r.body) }; };
  for (let i = 0; i < 200; i++) S.lectures[String(TOP - t0 + 1000 + i) + "-00000000"] = "{}";
  const before = Object.keys(S.lectures).sort(), r = await post("lectures.js", { line }); assert.equal(r.st, 503); assert.match(r.d.message, /pleine/); assert.deepEqual(Object.keys(S.lectures).sort(), before);
  delete S.lectures[before[199]]; const old = String(TOP - Date.now() + 100 * 86400000) + "-00000000"; S.lectures[old] = "{}";
  assert.equal((await post("lectures.js", { line })).st, 200); assert.equal(S.lectures[old], undefined); assert.equal(Object.keys(S.lectures).length, 200);
  S.suggestions = {}; global.fetch = async () => ({ ok: true, status: 200, json: async () => [{ key: "AAAAAAAA", data: { key: "AAAAAAAA", itemType: "journalArticle", DOI: "", pages: "" } }] });
  await post("suggestions.js", { from: "CV", items: [{ key: "AAAAAAAA", set: { DOI: "10.1000/vrai" } }] }); await post("suggestions.js", { from: "CV", items: [{ key: "AAAAAAAA", set: { DOI: "10.1000/faux", pages: "4-9" } }] });
  assert.deepEqual(JSON.parse(S.suggestions.AAAAAAAA).set, { DOI: "10.1000/vrai", pages: "4-9" });
});
