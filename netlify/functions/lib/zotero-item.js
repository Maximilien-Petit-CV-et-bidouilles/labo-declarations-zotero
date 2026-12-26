// netlify/functions/lib/zotero-item.js
// Validation et mise en forme d'une notice (même modèle que le formulaire de déclaration) → objet Zotero.
// Module partagé : un sous-dossier sans index.js n'est pas déployé comme fonction.

const TYPES = ["book", "bookSection", "journalArticle", "conferencePaper"];

// chaîne nettoyée et plafonnée
const s = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);

// p : { pubType, title, authors:[{firstName,lastName}], date, language, abstract, tags[], extra, ... }
// Retourne { ok:true, item } ou { ok:false, error }
function buildItem(p) {
  if (!p || typeof p !== "object") return { ok: false, error: "Notice illisible." };
  if (!TYPES.includes(p.pubType)) return { ok: false, error: "Type de publication non géré." };
  const title = s(p.title, 500);
  if (!title) return { ok: false, error: "Titre manquant." };
  const creators = (Array.isArray(p.authors) ? p.authors.slice(0, 100) : [])
    .map((a) => ({ creatorType: "author", firstName: s(a && a.firstName, 100), lastName: s(a && a.lastName, 100) }))
    .filter((a) => a.firstName || a.lastName);
  if (!creators.some((a) => a.lastName)) return { ok: false, error: "Aucun auteur avec un nom." };
  const tags = (Array.isArray(p.tags) ? p.tags : []).slice(0, 30).map((t) => s(t, 100)).filter(Boolean).map((tag) => ({ tag }));
  const common = {
    title, creators, tags,
    date: s(p.date, 40), language: s(p.language, 20),
    abstractNote: s(p.abstract, 5000), extra: s(p.extra, 4000),
  };
  let item;
  if (p.pubType === "book") {
    item = { itemType: "book", ...common, publisher: s(p.publisher, 200), place: s(p.place, 200), ISBN: s(p.isbn, 40), series: s(p.series, 200), seriesNumber: s(p.seriesNumber, 40), volume: s(p.volume, 40), edition: s(p.edition, 100), pages: s(p.pages, 60) };
  } else if (p.pubType === "bookSection") {
    item = {
      itemType: "bookSection", ...common,
      bookTitle: s(p.bookTitle, 500), series: s(p.series, 200), seriesNumber: s(p.seriesNumber, 40),
      volume: s(p.volume, 40), edition: s(p.edition, 100), publisher: s(p.publisher, 200), place: s(p.place, 200),
      pages: s(p.pages, 60), ISBN: s(p.isbn, 40),
    };
  } else if (p.pubType === "journalArticle") {
    item = {
      itemType: "journalArticle", ...common,
      publicationTitle: s(p.publication, 300), volume: s(p.articleVolume, 40), issue: s(p.articleIssue, 40),
      pages: s(p.articlePages, 60), DOI: s(p.doi, 200), ISSN: s(p.issn, 20), publisher: s(p.publisher, 200), place: s(p.place, 200),
    };
  } else {
    item = { itemType: "conferencePaper", ...common, conferenceName: s(p.conferenceName, 300), proceedingsTitle: s(p.proceedingsTitle, 300), publisher: s(p.publisher, 200), place: s(p.place, 200), pages: s(p.pages, 60), DOI: s(p.doi, 200) };
  }
  return { ok: true, item };
}

module.exports = { TYPES, s, buildItem };
