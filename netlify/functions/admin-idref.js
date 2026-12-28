// netlify/functions/admin-idref.js
// Test de la liaison avec IdRef (page « Publications à examiner ») : le serveur de Netlify obtient-il une réponse, en combien de temps, et sous quelle forme ? Lecture seule.
//   GET ?ppn=101290969 [&from=2024]  → { ms, bytes, roles, mine, recent, sources, samples }   (voir assets/idref-core.js)
// Réservé aux administrateurs. Une panne d'IdRef est décrite (délai dépassé, refus, réponse inattendue), pas seulement signalée.
const { limiter } = require("./lib/guard");
const { requireUser } = require("./lib/auth");
const I = require("../../assets/idref-core.js");

const tooMany = limiter(60 * 1000, 30), WAIT = 8000;
const json = (statusCode, body) => ({ statusCode, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, body: JSON.stringify(body) });

exports.handler = async (event, context) => {
  if (((event && event.httpMethod) || "GET") !== "GET") return json(405, { error: "method_not_allowed", message: "Méthode non autorisée." });
  const auth = await requireUser(event, context);
  if (auth.error) return auth.error;
  if (tooMany(event)) return json(429, { error: "rate_limited", message: "Trop de requêtes : réessayez dans une minute." });
  const qs = (event && event.queryStringParameters) || {}, ppn = String(qs.ppn || "").trim().toUpperCase();
  if (!I.PPN.test(ppn)) return json(400, { error: "bad_request", message: "Identifiant IdRef invalide." });
  const from = /^(19|20)\d{2}$/.test(String(qs.from || "")) ? +qs.from : 2024, t0 = Date.now(), ms = () => Date.now() - t0;
  const down = (why) => { console.error("admin-idref :", why); return json(502, { error: "upstream", message: why, ms: ms() }); };
  try {
    const r = await fetch(I.url(ppn), { headers: { Accept: "application/json", "User-Agent": "labo-declarations-zotero (LAREQUOI, UVSQ)" }, signal: AbortSignal.timeout(WAIT) });
    if (!r.ok) return down("IdRef a répondu par une erreur " + r.status + ".");
    const text = await r.text(); let data = null;
    try { data = I.summary(JSON.parse(text), from); } catch (_) { /* pas du JSON : décrit ci-dessous */ }
    if (!data) return down("IdRef a répondu, mais sous une forme inattendue (" + String(r.headers.get("content-type") || "type inconnu").slice(0, 60) + ").");
    return json(200, { ms: ms(), bytes: text.length, ...data });
  } catch (e) {
    return down(e && e.name === "TimeoutError" ? "IdRef n’a pas répondu en " + WAIT / 1000 + " secondes." : "Connexion à IdRef impossible.");
  }
};
