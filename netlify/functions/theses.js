// netlify/functions/theses.js
// Thèses du laboratoire, d'après l'API publique de theses.fr (Abes, Licence Ouverte 2.0, sans clé). Lecture seule, page publique « Thèses ».
//   GET → { at, stale, theses:[{ id, title, year, start, status, author, directors:[{ ppn, nom, prenom }], etab, school, lab, labName }], known, total, complete }
// Deux recherches réunies : thèses dirigées par un chercheur de la liste (par IdRef, donc sans homonymes), et thèses rattachées au LAREQUOI.
// La liste gardée (lib/theses.js, renouvelée chaque nuit par theses-auto.mjs) répond tout de suite. theses.fr n'est interrogé ici que si elle manque,
// date de plus de 36 heures, ou si les IdRef ont changé dans l'Admin ; s'il ne répond pas, la liste gardée est servie avec sa date (stale).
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
  const ppns = T.ppnsOf(list);
  const send = (d, stale, cdn) => json(200, { source: "theses.fr (Abes), Licence Ouverte 2.0", at: d.at, stale, theses: d.theses, known: d.ppns.length, total: list.length, complete: d.complete }, cdn);
  if (T.sameList(kept, ppns) && T.ageOf(kept) < MAX_AGE) return send(kept, false, 600);
  try {
    const fresh = await T.collect(list, kept ? [4000] : [3500, 5000]);       // moins de 10 s en tout : au-delà, Netlify peut couper la fonction
    if (await T.keep(event, fresh, kept)) return send(fresh, false, 600);
    if (!kept) return send(fresh, false, 0);
    console.error("theses : réponse incomplète ou trop courte, liste gardée servie");
  } catch (e) {
    console.error("theses :", e && e.message ? e.message : e);
    if (!kept) return json(502, { error: "theses_unavailable" });
  }
  return send(kept, true, 300);
};

exports.__test = { compact: T.compact };
