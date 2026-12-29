// Saisies trop longues, dates impossibles, import BibTeX, dates anglaises, alerte de sauvegarde. Aucun appel réseau.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const R = (p) => path.join(__dirname, "..", p);
const P = require(R("assets/import-parse.js"));
const Z = require(R("netlify/functions/lib/zotero-item.js"));
const base = { pubType: "journalArticle", title: "Un titre", authors: [{ firstName: "Jean", lastName: "Dupont" }], date: "2024-06-15" };

test("serveur : une valeur trop longue est refusée avec un message, jamais coupée", () => {
  assert.equal(Z.buildItem(base).ok, true);
  assert.equal(Z.buildItem({ ...base, title: "x".repeat(500) }).item.title.length, 500);
  assert.match(Z.buildItem({ ...base, title: "x".repeat(501) }).error, /Titre trop long/);
  assert.match(Z.buildItem({ ...base, abstract: "x".repeat(10001) }).error, /Résumé trop long/);
  assert.match(Z.buildItem({ ...base, authors: Array(201).fill(base.authors[0]) }).error, /Trop d'auteurs/);
  assert.equal(Z.buildItem({ ...base, authors: Array(150).fill(base.authors[0]) }).item.creators.length, 150);
  assert.equal(Z.buildItem({ ...base, abstract: "x".repeat(12000) }, { clipAbstract: true }).item.abstractNote.length, 10000);
});

test("serveur : dates impossibles refusées, autres écritures acceptées", () => {
  for (const d of ["2025-02-30", "2024-13", "2023-02-29", "2024-04-31", "2024-00-10"]) assert.match(Z.buildItem({ ...base, date: d }).error || "", /Date impossible/, d);
  for (const d of ["2024", "2024-06", "2024-02-29", "juin 2024", "", undefined]) assert.equal(Z.buildItem({ ...base, date: d }).ok, true, String(d));
});

test("limites : l'import et le serveur ont les mêmes", () => assert.deepEqual(P.LIMITS, Z.LIMITS));

const bib = (t) => P.fromBibtex(P.readBibtex(t)[0]).item;
test("import BibTeX : « and others » n'est pas un auteur et est signalé", () => {
  const it = bib("@article{a, title={T}, author={Dupont, Jean and Müller, Hans and others}, journal={R}, year={2024}}");
  assert.deepEqual(it.authors.map((a) => a.lastName), ["Dupont", "Müller"]);
  assert.ok(it._check.missing.some((m) => /others/.test(m)));
  assert.deepEqual(P.parseAuthors("Jean Others and Paul Martin", "and").map((a) => a.lastName), ["Others", "Martin"]);
});

test("import : date impossible bloquée, date correcte acceptée", () => {
  const row = (o) => P.fromTemplateRow({ _line: 2, type: "communication", titre: "T", auteurs: "Dupont, Jean", ...o }).item;
  assert.match(row({ date: "2025-02-30" })._check.blocked.join(), /2025-02-30/);
  assert.match(row({ date: "2025", date_debut: "31/04/2025" })._check.blocked.join(), /31\/04\/2025/);
  assert.deepEqual(row({ date: "15/06/2025" })._check.blocked, []);
  assert.deepEqual(row({ date: "juin 2025" })._check.blocked, []);
  assert.match(bib("@article{a, title={T}, author={Dupont, Jean}, date={2024-02-31}, journal={R}}")._check.blocked.join(), /2024-02-31/);
});

test("import : titre trop long bloqué, résumé trop long annoncé", () => {
  const c = P.check({ title: "x".repeat(600), abstract: "y".repeat(10001), authors: [{ lastName: "A" }], date: "2024", pubType: "journalArticle", publication: "R" });
  assert.match(c.blocked.join(), /titre trop long/); assert.match(c.missing.join(), /résumé trop long/);
});

test("dates anglaises : June et July reconnus (contrôle qualité)", () => {
  const QC = require(R("controle-qualite.js"));
  const conf = (date) => QC.check([{ key: "k", itemType: "conferencePaper", title: "T", date, creators: [{ creatorType: "author", firstName: "Jean", lastName: "Dupont" }] }]).flatMap((r) => r.codes.map((c) => c.code));
  for (const d of ["12 June 2025", "July 3, 2025", "12 juin 2025", "3 juillet 2025", "12 Jun 2025"]) assert.ok(!conf(d).includes("confdate"), d);
  assert.ok(conf("2025").includes("confdate"));
});

test("sauvegarde : état « ok », « en retard », « incomplète », « aucune »", async () => {
  const { backupHealth } = require(R("netlify/functions/lib/backup-health.js"));
  const st = (complete) => ({ async getMetadata() { return complete === undefined ? null : { metadata: { complete } }; } });
  const at = (iso) => Date.parse(iso), n = (d) => [`zotero-${d}.json.gz`];
  assert.equal((await backupHealth(st(true), [], at("2026-12-27T12:00:00Z"))).state, "none");
  assert.equal((await backupHealth(st(true), n("2026-12-27"), at("2026-12-27T12:00:00Z"))).state, "ok");
  assert.equal((await backupHealth(st(true), n("2026-12-26"), at("2026-12-27T12:00:00Z"))).state, "late");
  assert.equal((await backupHealth(st(true), n("2026-12-26"), at("2026-12-27T01:00:00Z"))).state, "ok", "avant la sauvegarde de la nuit");
  assert.equal((await backupHealth(st(true), n("2026-07-14"), at("2026-07-15T02:35:00Z"))).state, "ok", "heure d'été, juste après 02 h 30 UTC");
  assert.equal((await backupHealth(st(false), n("2026-12-27"), at("2026-12-27T12:00:00Z"))).state, "incomplete");
  assert.equal((await backupHealth(st(undefined), n("2026-12-27"), at("2026-12-27T12:00:00Z"))).state, "ok", "anciennes sauvegardes sans information");
});

test("champs trop longs : refusés avec un message sur le serveur, bloqués à l'import, jamais coupés", () => {
  const book = { ...base, pubType: "book", publisher: "Presses imaginaires", isbn: "978-2-07-036373-5" }, L = Z.LIMITS;
  const cases = [["publisher", /^Éditeur trop long/], ["isbn", /^ISBN trop long/], ["place", /^Lieu trop long/], ["series", /^Série trop longue/], ["edition", /^Édition trop longue/], ["pages", /^Pages trop longues/], ["date", /^Date trop longue/]];
  for (const [f, m] of cases) {
    assert.equal(Z.buildItem({ ...book, [f]: "x".repeat(L[f]) }).ok, true, f); assert.match(Z.buildItem({ ...book, [f]: "x".repeat(L[f] + 1) }).error, m);
    assert.match(P.check({ ...book, [f]: "x".repeat(L[f] + 1) }).blocked.join(), new RegExp(m.source.slice(1), "i"));
  }
  const isbns = Array(5).fill("978-2-07-036373-5").join(" "); assert.equal(Z.buildItem({ ...book, isbn: isbns }).item.ISBN, isbns);      // plusieurs ISBN : gardés entiers
  assert.match(Z.buildItem({ ...base, authors: [{ lastName: "x".repeat(201) }] }).error, /Nom d’auteur trop long/);
  assert.equal(Z.buildItem({ ...base, bookTitle: "x".repeat(900) }).ok, true);                                                          // champ d'un autre type : ignoré
});
test("mots-clés : aucun perdu sans le dire", () => {
  const many = (n) => Array.from({ length: n }, (_, i) => "mot " + i);
  assert.equal(Z.buildItem({ ...base, tags: many(100) }).item.tags.length, 100); assert.match(Z.buildItem({ ...base, tags: many(101) }).error, /Trop de mots-clés/);
  assert.match(Z.buildItem({ ...base, tags: ["x".repeat(251)] }).error, /Mot-clé trop long/);
  assert.equal(Z.buildItem({ ...base, tags: many(101) }, { clipAbstract: true }).item.tags.length, 100); assert.match(P.check({ ...base, tags: many(101) }).missing.join(), /mots-clés trop nombreux/);
});
