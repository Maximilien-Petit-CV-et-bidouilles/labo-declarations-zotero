// netlify/functions/admin-journal.js
// Lecture seule du journal des actions du back-office.
//   GET [?limit=50][&after=<clé>][&who=<e-mail>][&action=status|ignore|restore|backup][&from=AAAA-MM-JJ][&to=AAAA-MM-JJ]
//   → { events:[…], next: <clé>|null }   (plus récents d'abord ; « next » sert de paramètre « after » pour la suite)
// Réservé aux comptes connectés. La consultation n'est pas elle-même consignée.
const { limiter } = require("./lib/guard");
const { requireUser } = require("./lib/auth");
const { list, ACTIONS, KEY_RE } = require("./lib/journal");

const tooMany = limiter(60 * 1000, 60);
const json = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  body: JSON.stringify(body),
});
const DAY = /^\d{4}-\d{2}-\d{2}$/;

exports.handler = async (event, context) => {
  try {
    if (((event && event.httpMethod) || "GET") !== "GET") return json(405, { error: "method_not_allowed", message: "Méthode non autorisée." });
    const auth = await requireUser(event, context);
    if (auth.error) return auth.error;
    if (tooMany(event)) return json(429, { error: "rate_limited", message: "Trop de requêtes : réessayez dans une minute." });

    const qs = (event && event.queryStringParameters) || {};
    const limit = Math.min(100, Math.max(1, parseInt(qs.limit, 10) || 50));
    if (qs.after && !KEY_RE.test(String(qs.after))) return json(400, { error: "bad_request", message: "Repère de page invalide." });
    if (qs.action && !ACTIONS.includes(String(qs.action))) return json(400, { error: "bad_request", message: "Type d'action inconnu." });
    for (const k of ["from", "to"]) if (qs[k] && !DAY.test(String(qs[k]))) return json(400, { error: "bad_request", message: "Date invalide (AAAA-MM-JJ)." });

    let res;
    try {
      res = await list(event, {
        limit, after: qs.after ? String(qs.after) : "", action: qs.action ? String(qs.action) : "",
        who: String(qs.who || "").trim().toLowerCase().slice(0, 80), from: String(qs.from || ""), to: String(qs.to || ""),
      });
    } catch (e) {
      console.error("admin-journal (stockage) :", e && e.message);
      return json(503, { error: "storage", message: "Le journal n'est pas disponible pour le moment." + (e && e.name ? " (code : " + e.name + ")" : "") });
    }
    return json(200, res);
  } catch (err) {
    console.error("admin-journal :", err && err.message ? err.message : err);
    return json(502, { error: "upstream", message: "Le stockage ne répond pas pour le moment : réessayez dans quelques instants." });
  }
};
