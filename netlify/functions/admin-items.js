// netlify/functions/admin-items.js
// Admin: récupère TOUS les items Zotero (pagination côté serveur)
//
// ✅ Ajout : inclure aussi "conferencePaper" (en plus de book/bookSection/journalArticle)

const { limiter } = require("./lib/guard");
const { requireUser } = require("./lib/auth");
const { fetchAll, TOO_SLOW } = require("./lib/zotero-all");
const { parseFlags } = require("./lib/dlab");
const { parseTex } = require("./lib/tex");
const { motsDuResume, motsCles } = require("./lib/themes");
const tooMany = limiter(60000, 30);

exports.handler = async (event, context) => {
  try {
    const method = (event && event.httpMethod) || "GET";
    if (method !== "GET" && method !== "HEAD") return json(405, { error: "method_not_allowed", message: "Méthode non autorisée." });

    // lecture réservée aux comptes connectés (Netlify Identity) : le champ Extra contient les déclarants
    const auth = await requireUser(event, context);
    if (auth.error) return auth.error;
    if (tooMany(event)) return json(429, { error: "rate_limited", message: "Trop de requêtes : réessayez dans une minute." });

    const apiKey = process.env.ZOTERO_API_KEY;
    const libraryType = process.env.ZOTERO_LIBRARY_TYPE; // 'users' ou 'groups'
    const libraryId = process.env.ZOTERO_LIBRARY_ID;

    if (!apiKey || !libraryType || !libraryId) {
      return json(500, { error: "config", message: "Configuration Zotero incomplète côté serveur." });
    }

    // seuls les 4 types de publications sont utiles ici : on ne lit ni pièces jointes ni notes (lecture plus courte)
    const all = await fetchAll({ apiKey, libraryType, libraryId }, { itemType: "book || bookSection || journalArticle || conferencePaper", timeout: 10000, budget: 20000 });
    const items = mapItems(all.items, libraryType, libraryId);

    return json(200, {
      count: items.length,
      complete: all.complete,
      items,
      fetchedAt: new Date().toISOString()
    });
  } catch (err) {
    console.error("admin-items :", err && err.message ? err.message : err);
    if (err && err.slow) return json(503, { error: "too_slow", message: TOO_SLOW });
    return json(502, { error: "upstream", message: "Zotero ne répond pas pour le moment : réessayez dans quelques instants." });
  }
};

// ---------------- helpers ----------------

function json(statusCode, body) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    },
    body: JSON.stringify(body)
  };
}

function mapItems(zoteroWrappedItems, libraryType, libraryId) {
  return (zoteroWrappedItems || [])
    .map((z) => (z && z.data ? z.data : null))
    .filter(Boolean)
    // ✅ Ajout conferencePaper
    .filter(
      (d) =>
        d.itemType === "book" ||
        d.itemType === "bookSection" ||
        d.itemType === "journalArticle" ||
        d.itemType === "conferencePaper"
    )
    .map((d) => ({
      key: d.key || "",
      itemType: d.itemType || "",
      title: d.title || "",
      date: d.date || "",

      bookTitle: d.bookTitle || "",
      publicationTitle: d.publicationTitle || "",
      conferenceName: d.conferenceName || "",

      publisher: d.publisher || "",
      place: d.place || "",
      isbn: d.ISBN || "",
      doi: d.DOI || "",
      volume: d.volume || "",
      issue: d.issue || "",
      pages: d.pages || "",

      // pour la page « Corrections proposées »
      issn: d.ISSN || "",
      language: d.language || "",
      tex: parseTex(d.extra || ""),

      creators: Array.isArray(d.creators) ? d.creators : [],
      extra: d.extra || "",
      flags: parseFlags(d.extra || ""),

      // repérage DDRS et axes : mêmes indices que la page Suivi
      tags: motsCles(d.tags),
      mots: motsDuResume(d.abstractNote),

      zoteroUrl: buildZoteroUrl(libraryType, libraryId, d.key)
    }));
}

function buildZoteroUrl(libraryType, libraryId, itemKey) {
  if (!libraryType || !libraryId || !itemKey) return "";
  if (libraryType === "groups") {
    return `https://www.zotero.org/groups/${libraryId}/items/${itemKey}`;
  }
  if (libraryType === "users") {
    return `https://www.zotero.org/users/${libraryId}/items/${itemKey}`;
  }
  return "";
}
