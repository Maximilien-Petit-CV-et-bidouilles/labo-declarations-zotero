// netlify/functions/admin-presse.js
// Back-office de la page Presse, réservé aux administrateurs (lib/auth.js).
// GET : fiches enregistrées. POST { slug, themes, refus, masque, seen } : enregistre une fiche ; 409 si quelqu'un l'a modifiée entre-temps.
const { json, limiter } = require("./lib/guard");
const { requireUser } = require("./lib/auth");
const { record } = require("./lib/journal");
const P = require("./lib/presse");

const tooMany = limiter(60000, 60);

exports.handler = async (event, context) => {
  try {
    if (event.httpMethod !== "GET" && event.httpMethod !== "POST") return json(405, { error: "method_not_allowed", message: "Méthode non autorisée." });
    const auth = await requireUser(event, context);
    if (auth.error) return auth.error;
    if (tooMany(event)) return json(429, { error: "rate_limited", message: "Trop de requêtes : patientez une minute." });
    if (event.httpMethod === "GET") return json(200, { fiches: await P.readAll(event) });

    let body;
    try { body = JSON.parse(event.body || "{}") || {}; } catch (_) { return json(400, { error: "bad_request", message: "Requête illisible." }); }
    const who = P.base(String(body.slug || ""));
    if (!who) return json(404, { error: "not_found", message: "Chercheur introuvable." });
    const v = P.validate(body);
    if (!v.ok) return json(422, { error: "invalid", message: v.message });
    const r = await P.save(event, auth, who.slug, v.fiche, body.seen);
    if (!r.ok) return json(409, { error: "conflict", message: "Cette fiche a été modifiée entre-temps. Rechargez la page avant de continuer." });
    await record(event, auth, { action: "presse", target: who.slug, label: who.nom, detail: r.summary });
    return json(200, { ok: true, fiche: r.rec });
  } catch (e) {
    console.error("admin-presse :", e && e.message ? e.message : e);
    return json(500, { error: "server", message: "Erreur du serveur : réessayez dans un instant." });
  }
};
