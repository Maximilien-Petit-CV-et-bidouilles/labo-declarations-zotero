// netlify/functions/admin-hal-author.js
// Lecture seule : publications HAL d'un chercheur (pour la page « Publications à examiner »).
//   GET ?field=authIdPerson_i|authIdFormPerson_s|authIdHal_s &value=<identifiant> [&from=2020][&to=2023]
//   GET ?ids=hal-1,hal-2 (60 au plus)  : notices données par IdRef
//   → { total, docs:[{ halId, uri, doi, title, year, titles, type, authors, venue, inColl }] }
// Réservé aux comptes connectés. Seuls trois champs HAL et des valeurs de forme stricte sont acceptés :
// rien n'est inséré tel quel dans la requête envoyée à HAL.
const { limiter } = require("./lib/guard");
const { requireUser } = require("./lib/auth");

const API = "https://api.archives-ouvertes.fr/search/";
const COLLECTION = process.env.HAL_COLLECTION || "LAREQUOI";
const tooMany = limiter(60 * 1000, 60);

const RULES = {
  authIdPerson_i: /^\d{1,10}$/,
  authIdFormPerson_s: /^\d{1,10}-\d{1,3}$/,
  authIdHal_s: /^[a-z0-9][a-z0-9-]{1,80}$/i,
};
const FL = "halId_s,uri_s,doiId_s,title_s,producedDateY_i,docType_s,authFullName_s,journalTitle_s,bookTitle_s,conferenceTitle_s,collCode_s";

const json = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  body: JSON.stringify(body),
});
const first = (v) => (Array.isArray(v) ? v[0] : v) || "";

const safeUri = (v) => {
  try { const u = new URL(String(v || "")); return u.protocol === "https:" && /(^|\.)(hal\.science|archives-ouvertes\.fr|ccsd\.cnrs\.fr|hal\.[a-z0-9-]+\.fr|theses\.hal\.science)$/.test(u.hostname) && !/[\s"'<>]/.test(u.href) ? u.href : ""; } catch (_) { return ""; }
};
const safeYear = (v) => { const n = Number.parseInt(Array.isArray(v) ? v[0] : v, 10); return Number.isInteger(n) && n > 1000 && n < 3000 ? n : null; };
function slim(d) {
  return {
    halId: String(d.halId_s || ""),
    uri: safeUri(d.uri_s),
    doi: String(first(d.doiId_s)).toLowerCase(),
    title: String(first(d.title_s)), titles: [...new Set([].concat(d.title_s || []).map(String))].slice(1, 6),      // titles : autres langues
    year: safeYear(d.producedDateY_i),
    type: String(d.docType_s || ""),
    authors: [].concat(d.authFullName_s || []).map(String).slice(0, 40),
    venue: String(first(d.journalTitle_s) || first(d.bookTitle_s) || first(d.conferenceTitle_s)),
    inColl: [].concat(d.collCode_s || []).some((c) => String(c).toUpperCase() === COLLECTION.toUpperCase()),
  };
}

exports.handler = async (event, context) => {
  try {
    if (((event && event.httpMethod) || "GET") !== "GET") return json(405, { error: "method_not_allowed", message: "Méthode non autorisée." });
    const auth = await requireUser(event, context);
    if (auth.error) return auth.error;
    if (tooMany(event)) return json(429, { error: "rate_limited", message: "Trop de requêtes : réessayez dans une minute." });

    const qs = (event && event.queryStringParameters) || {};
    const ids = String(qs.ids || "").split(",").filter(Boolean);
    if (ids.length) {
      if (ids.length > 60 || !ids.every((i) => /^[a-z0-9]{2,12}-\d{5,10}$/i.test(i))) return json(400, { error: "bad_request", message: "Identifiants HAL invalides." });
      const p = new URLSearchParams({ q: `halId_s:(${ids.map((i) => `"${i.toLowerCase()}"`).join(" OR ")})`, wt: "json", fl: FL, rows: "60" });
      p.append("fq", "docType_s:(ART OR COMM OR COUV OR OUV)");
      const r = await fetch(API + "?" + p.toString(), { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(9000) });
      if (!r.ok) throw new Error("HAL " + r.status);
      const docs = (((await r.json()).response || {}).docs || []).map(slim).filter((d) => d.halId && d.title);
      return json(200, { total: docs.length, truncated: false, docs });
    }
    const field = String(qs.field || ""), value = String(qs.value || "").trim();
    if (!Object.prototype.hasOwnProperty.call(RULES, field) || !RULES[field].test(value)) {
      return json(400, { error: "bad_request", message: "Identifiant HAL du chercheur invalide." });
    }
    const from = /^(19|20)\d{2}$/.test(String(qs.from || "")) ? String(qs.from) : String(new Date().getFullYear() - 5);

    const to = /^(19|20)\d{2}$/.test(String(qs.to || "")) ? String(qs.to) : "*";

    const q = field === "authIdPerson_i" ? `${field}:${value}` : `${field}:"${value}"`;
    const params = new URLSearchParams({
      q, wt: "json", fl: FL, rows: "300", sort: "producedDateY_i desc",
      fq: `producedDateY_i:[${from} TO ${to}]`,
    });
    params.append("fq", "docType_s:(ART OR COMM OR COUV OR OUV)");
    // pagination : jusqu'à PAGES pages de 300 ; au-delà, la réponse est marquée « tronquée »
    const PAGES = 3, ROWS = 300;
    let all = [], total = 0;
    for (let page = 0; page < PAGES; page++) {
      params.set("start", String(page * ROWS));
      const r = await fetch(API + "?" + params.toString(), { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12000) });
      if (!r.ok) throw new Error("HAL " + r.status);
      const j = await r.json();
      const part = (j.response && j.response.docs) || [];
      total = (j.response && j.response.numFound) || 0;
      all = all.concat(part);
      if ((page + 1) * ROWS >= total || !part.length) break;
    }
    const docs = all.map(slim).filter((d) => d.halId && d.title);
    return json(200, { total, truncated: total > PAGES * ROWS, docs });
  } catch (err) {
    console.error("admin-hal-author :", err && err.message ? err.message : err);
    return json(502, { error: "upstream", message: "HAL ne répond pas pour le moment : réessayez dans quelques instants." });
  }
};
