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
  const o = await C.openalex(items); assert.equal(n, 6); assert.deepEqual([...o.recs.keys()], ["0", "2"]); assert.deepEqual([...o.close.keys()], ["1"]); assert.equal(o.failed.size, 4);
  const p = await C.openalex(items, null, { stop: () => true }); assert.equal(p.failed.size, 7); assert.equal(n, 6);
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
