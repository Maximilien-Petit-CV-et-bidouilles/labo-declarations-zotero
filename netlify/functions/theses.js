// netlify/functions/theses.js
// Dernière bonne liste des thèses du laboratoire (theses.fr), renouvelée la nuit par theses-auto.mjs. Lecture seule, page publique « Thèses ».
//   GET → { at, stale, theses:[{ id, title, year, start, status, author, directors:[{ ppn, nom, prenom }], etab, school, lab, labName }], known, total, complete }
//         { theses:null } si aucune liste n'est gardée
// theses.fr n'est pas interrogé ici : il laisse souvent sans réponse les serveurs de Netlify, et le visiteur attendait pour rien.
// Liste absente, vieille de plus de 36 heures ou IdRef modifiés dans l'Admin (stale) : le navigateur interroge theses.fr lui-même (assets/theses-core.js).
const { sameSite, limiter } = require("./lib/guard");
const { publicList } = require("./lib/chercheurs");
const T = require("./lib/theses");

const MAX_AGE = 36 * T.HOUR;
const tooMany = limiter(10 * 60 * 1000, 60);
const json = (statusCode, body, cdn) => ({
  statusCode,
  headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": cdn ? "public, max-age=60" : "no-store" },
    cdn ? { "Netlify-CDN-Cache-Control": `public, max-age=${cdn}`, "Netlify-Vary": "query=v" } : {}),
  body: JSON.stringify(body),
});

exports.handler = async (event) => {
  if (event.httpMethod && event.httpMethod !== "GET") return json(405, { error: "method_not_allowed" });
  if (!sameSite(event)) return json(403, { error: "origine_refusee" });
  if (tooMany(event)) return json(429, { error: "rate_limited" });
  const [{ list }, kept] = await Promise.all([publicList(event), T.read(event)]);
  if (!kept) return json(200, { theses: null });
  const stale = !T.sameList(kept, T.ppnsOf(list)) || T.ageOf(kept) >= MAX_AGE;
  return json(200, { source: "theses.fr (Abes), Licence Ouverte 2.0", at: kept.at, stale, theses: kept.theses, known: kept.ppns.length, total: list.length, complete: kept.complete }, stale ? 0 : 600);
};
