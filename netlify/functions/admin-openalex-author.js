// netlify/functions/admin-openalex-author.js
// Lecture seule : publications d'un chercheur d'après OpenAlex, retrouvées par son ORCID (pour « Publications à examiner »).
//   GET ?orcid=0000-0003-0015-1354 [&from=2022][&to=2023]
//   → { total, truncated, docs:[{ key, doi, title, year, type, authors, venue }] }
// Réservé aux comptes connectés. L'ORCID doit avoir sa forme stricte : rien n'est inséré tel quel dans la requête.
// Pas de recherche par nom (trop d'homonymes). Types gardés : articles, livres, chapitres (communications si la source est un colloque).
const { limiter } = require("./lib/guard");
const { requireUser } = require("./lib/auth");

const API = "https://api.openalex.org/works";
const MAILTO = String(process.env.OPENALEX_MAILTO || "").trim();   // adresse de contact facultative (« polite pool » d'OpenAlex), à définir dans Netlify
// Clé facultative (quota plus large), à définir dans Netlify. Envoyée en en-tête, jamais dans l'adresse : elle n'apparaît ni dans les journaux ni dans les réponses.
const apiKey = () => String(process.env.OPENALEX_API_KEY || "").trim();
function ask(url, key) {
  return fetch(url, { headers: { Accept: "application/json", ...(key ? { Authorization: "Bearer " + key } : {}) }, signal: AbortSignal.timeout(12000) });
}
const tooMany = limiter(60 * 1000, 60);
const ORCID_RE = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;
const MAX = 200;

const json = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  body: JSON.stringify(body),
});

function mapType(w) {
  const t = String(w.type || "");
  const src = w.primary_location && w.primary_location.source;
  if (t === "book-chapter") return "COUV";
  if (t === "book") return "OUV";
  if (t === "article" || t === "review") return src && src.type === "conference" ? "COMM" : "ART";
  return "";
}

function slim(w) {
  const type = mapType(w);
  if (!type) return null;
  const doi = String(w.doi || "").toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "");
  const id = String(w.id || "").replace(/^https?:\/\/openalex\.org\//, "");
  const title = String(w.title || w.display_name || "").trim();
  if (!title || (!doi && !/^W\d{1,12}$/.test(id))) return null;
  const src = w.primary_location && w.primary_location.source;
  return {
    key: doi ? "doi:" + doi : "oa:" + id,
    doi,
    title,
    year: w.publication_year || null,
    type,
    authors: (w.authorships || []).map((a) => a && a.author && a.author.display_name).filter(Boolean).map(String).slice(0, 40),
    venue: String((src && src.display_name) || ""),
  };
}

exports.handler = async (event, context) => {
  try {
    if (((event && event.httpMethod) || "GET") !== "GET") return json(405, { error: "method_not_allowed", message: "Méthode non autorisée." });
    const auth = await requireUser(event, context);
    if (auth.error) return auth.error;
    if (tooMany(event)) return json(429, { error: "rate_limited", message: "Trop de requêtes : réessayez dans une minute." });

    const qs = (event && event.queryStringParameters) || {};
    const orcid = String(qs.orcid || "").trim().toUpperCase();
    if (!ORCID_RE.test(orcid)) return json(400, { error: "bad_request", message: "ORCID invalide." });
    const from = /^(19|20)\d{2}$/.test(String(qs.from || "")) ? String(qs.from) : String(new Date().getFullYear() - 5);

    const to = /^(19|20)\d{2}$/.test(String(qs.to || "")) ? `,to_publication_date:${qs.to}-12-31` : "";

    const params = new URLSearchParams({
      filter: `author.orcid:https://orcid.org/${orcid},from_publication_date:${from}-01-01${to},type:article|book|book-chapter|review`,
      "per-page": String(MAX),
      sort: "publication_year:desc",
      select: "id,doi,title,display_name,publication_year,type,authorships,primary_location",
    });
    if (MAILTO) params.set("mailto", MAILTO);
    // pagination : jusqu'à PAGES pages de MAX résultats ; au-delà, la réponse est marquée « tronquée »
    const PAGES = 3, seen = new Set(), docs = [];
    let total = 0, key = apiKey();
    for (let page = 1; page <= PAGES; page++) {
      params.set("page", String(page));
      const url = API + "?" + params.toString();
      let r = await ask(url, key);
      // clé refusée (mal copiée, remplacée) : on continue sans elle plutôt que de bloquer la page
      if (key && (r.status === 401 || r.status === 403)) {
        console.error("admin-openalex-author : clé OPENALEX_API_KEY refusée (" + r.status + "), recherche faite sans clé");
        key = "";
        r = await ask(url, key);
      }
      if (!r.ok) throw new Error("OpenAlex " + r.status);
      const j = await r.json();
      const res = (j && j.results) || [];
      total = (j && j.meta && j.meta.count) || total || res.length;
      res.map(slim).filter((d) => d && !seen.has(d.key) && seen.add(d.key)).forEach((d) => docs.push(d));
      if (page * MAX >= total || !res.length) break;
    }
    return json(200, { total, truncated: total > PAGES * MAX, docs });
  } catch (err) {
    console.error("admin-openalex-author :", err && err.message ? err.message : err);
    return json(502, { error: "upstream", message: "OpenAlex ne répond pas pour le moment : réessayez dans quelques instants." });
  }
};
