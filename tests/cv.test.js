// Page Import, « Coller un CV » : lecture de références écrites de façons différentes (personnes et titres inventés), lignes écartées, compléments.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const R = (p) => path.join(__dirname, "..", p);
const C = require(R("assets/cv-parse.js"));
const K = require(R("assets/corrections-core.js"));
const { creatorMatcher } = require(R("assets/collab-core.js"));
const known = (n) => ["durand", "martin"].includes(n);
const one = (l) => { const r = C.parse(l, known); return r.pubs.length === 1 ? r.pubs[0].item : null; };
const names = (i) => i.authors.map((a) => a.firstName + " " + a.lastName).join("; ");
const TITLE = "La décision publique à l’épreuve : un état des lieux ?";

test("articles : mêmes données quelle que soit la présentation", () => {
  const forms = [
    `Durand, M.-L. et Martin, P. (2024). ${TITLE} Revue des organisations, 13(2), 5-20.`,
    `Durand M.-L., Martin P. (2024), « ${TITLE} », Revue des organisations, vol. 13, n° 2, pp. 5-20.`,
    `• Durand, M.-L. & Martin, P. (2024) : ${TITLE} Revue des organisations, 13(2), p. 5–20. (FNEGE 3 ; HCÉRES B)`,
    `[12] Durand M.-L., Martin P., « ${TITLE} », Revue des organisations, vol. 13, n°2, 2024, p. 5-20, https://doi.org/10.1000/abc.`,
    `Durand M.-L., Martin P. ${TITLE} Revue des organisations. 2024;13(2):5-20.`,
    `3. M.-L. Durand, P. Martin, 2024, ${TITLE} Revue des organisations, 13(2), 5-20.`,
  ];
  forms.forEach((f) => { const i = one(f); assert.ok(i, f);
    assert.deepEqual([i.pubType, i.title, i.publication, i.date, i.articleVolume, i.articleIssue, i.articlePages, names(i)], ["journalArticle", TITLE, "Revue des organisations", "2024", "13", "2", "5-20", "M.-L. Durand; P. Martin"], f); });
  assert.equal(one(forms[3]).doi, "10.1000/abc");
  assert.equal(names(one("DURAND Marie-Laure et MARTIN Paul (2020). Un titre assez long. Revue A, 1(1), 2-9.")), "Marie-Laure Durand; Paul Martin");
  assert.equal(names(one("Marie-Laure Durand et Paul Martin (2020). Un titre assez long. Revue A, 1(1), 2-9.")), "Marie-Laure Durand; Paul Martin");
  const a = one("Durand, M.-Ph. (2012). Un titre assez long. Revue A, 253, p. 7–20."); assert.deepEqual([a.articleVolume, a.articleIssue, names(a)], ["", "253", "M.-Ph. Durand"]);
  const s = one("Durand, M. (2024). Un titre assez long. Revue A (à paraître)."); assert.deepEqual([s.pubType, s.publication], ["journalArticle", "Revue A"]);
  assert.equal(one("Durand, M., Martin, P. et al. (2024). Un titre assez long. Revue A, 1(2), 3-4.")._others, true);
});

test("livres, chapitres, communications", () => {
  let i = one("Durand, M. et Martin, P. (2023). Stratégie. Éditions du Pont, 12e édition."); assert.deepEqual([i.pubType, i.title, i.publisher, i.edition], ["book", "Stratégie", "Éditions du Pont", "12e édition"]);
  i = one("Durand M. (2015), Gérer sans compter, 4e édition, Dunod, Paris."); assert.deepEqual([i.pubType, i.title, i.publisher, i.place], ["book", "Gérer sans compter", "Dunod", "Paris"]);
  i = one("Durand M., Gérer sans compter, Dunod, 2019, 230 p."); assert.deepEqual([i.title, i.publisher, i.date], ["Gérer sans compter", "Dunod", "2019"]);
  i = one("Durand M. (2014), « Un chapitre », in Petit J. et Grand P. (dir.), Encyclopédie de tout, Paris, Dunod, pp. 120-135."); assert.deepEqual([i.pubType, i.title, i.bookTitle, i.pages, i.publisher], ["bookSection", "Un chapitre", "Encyclopédie de tout", "120-135", "Dunod"]);
  i = one("Durand, M. (2021). Entrepreneurial motives. In J. Smith & A. Doe (Eds.), Handbook of Everything (pp. 45-67). Routledge."); assert.deepEqual([i.pubType, i.bookTitle, i.pages, i.publisher], ["bookSection", "Handbook of Everything", "45-67", "Routledge"]);
  i = one("Durand M. (2024), « Gouverner autrement », 13e colloque de l’Association, Paris, France, 5-7 juin 2024."); assert.deepEqual([i.pubType, i.conferenceName, i.conf.city, i.conf.country, i.conf.startDate, i.conf.endDate], ["conferencePaper", "13e colloque de l’Association", "Paris", "FR", "2024-06-05", "2024-06-07"]);
  i = one("Durand, M. (2023). Why do people quit? EURAM Annual Conference, Dublin, Ireland, June 14-16, 2023."); assert.deepEqual([i.pubType, i.title, i.conf.city, i.conf.country, i.conf.startDate], ["conferencePaper", "Why do people quit?", "Dublin", "IE", "2023-06-14"]);
});

test("page entière : le reste est écarté, une référence coupée par un PDF est recollée, le doute est montré", () => {
  const r = C.parse(["Aller au contenu", "M. PAUL MARTIN", "paul.martin@exemple.fr", "Responsable du Master Management (2010-2020)", "Prix du meilleur article (2015), Revue A", "Best Book Award (2015) — Gérer, Éditions du Pont.",
    "Member, Board of Directors, Société X (2012-2020).", "Le Média (2015–2021): 150+ articles and chronicles.", "Durand M. (1989), Un sujet ancien, Thèse de doctorat, Université Paris X.", "",
    "Durand M., Martin P. (2022). Une référence coupée par le copier-coller d'un", "fichier PDF sur deux lignes. Revue Y, 8(2), 100-", "120.", "", "Jean Inconnu et Lucie Personne (2016). Deux auteurs inconnus. Revue Z, 1(1), 1-2."].join("\n"), known);
  assert.equal(r.pubs.length, 1); assert.equal(r.pubs[0].item.title, "Une référence coupée par le copier-coller d'un fichier PDF sur deux lignes"); assert.equal(r.pubs[0].item.articlePages, "100-120");
  assert.deepEqual(r.skipped.filter((x) => x.maybe).map((x) => x.why.slice(0, 10)), ["Thèse, HDR", "Auteurs à "]);
  assert.equal(C.parse("", known).pubs.length, 0);
  const t = Date.now(); C.parse(("Durand, M., ".repeat(3000) + "x").slice(0, 20000) + "\n" + "A".repeat(50000), known); assert.ok(Date.now() - t < 3000, "texte piégé lu en temps raisonnable");
});

test("compléments : le CV garde la priorité, seuls les vides et les prénoms abrégés changent", () => {
  const people = [{ nom: "Paul Martin" }], it = one("Durand, M.-Ph. et Martin, P. (2010). Un titre assez long. Revue A, 203, p. 15-24.");
  const added = K.enrich(it, { doi: "10.1000/x", journal: "Revue A bis", volume: "36", issue: "203", pages: "15-24", issn: "0338-4551", authors: [{ given: "Marie-Philippine", family: "Durand" }] }, people, creatorMatcher(people));
  assert.deepEqual([it.doi, it.publication, it.articleVolume, it.articleIssue, it.issn, names(it)], ["10.1000/x", "Revue A", "36", "203", "0338-4551", "Marie-Philippine Durand; Paul Martin"]);
  assert.deepEqual(added, ["DOI", "ISSN", "volume", "prénoms"]);
});
