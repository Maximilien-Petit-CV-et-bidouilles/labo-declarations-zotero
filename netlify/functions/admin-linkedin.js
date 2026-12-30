// netlify/functions/admin-linkedin.js
// Choix des posts LinkedIn, réservé aux administrateurs (lib/auth.js).
// GET : posts enregistrés. POST { lien, titre } : ajoute (ou change le titre). POST { retirer: <urn> } : retire.
const { json, limiter } = require("./lib/guard");
const { requireUser } = require("./lib/auth");
const { record } = require("./lib/journal");
const L = require("./lib/linkedin");
const { parse } = require("../../assets/linkedin-core.js");

const tooMany = limiter(60000, 60);

exports.handler = async (event, context) => {
  try {
    if (event.httpMethod !== "GET" && event.httpMethod !== "POST") return json(405, { error: "method_not_allowed", message: "Méthode non autorisée." });
    const auth = await requireUser(event, context);
    if (auth.error) return auth.error;
    if (tooMany(event)) return json(429, { error: "rate_limited", message: "Trop de requêtes : patientez une minute." });
    if (event.httpMethod === "GET") return json(200, { posts: await L.readAll(event) });

    let body;
    try { body = JSON.parse(event.body || "{}") || {}; } catch (_) { return json(400, { error: "bad_request", message: "Requête illisible." }); }
    const st = L.store(event);

    if (body.retirer !== undefined) {
      const p = parse(body.retirer);
      if (!p) return json(404, { error: "not_found", message: "Post introuvable." });
      const old = await st.get("p/" + p.id, { type: "json" });
      await st.delete("p/" + p.id);
      await record(event, auth, { action: "linkedin", target: p.urn, label: (old && old.titre) || "", detail: "retiré" });
      return json(200, { ok: true });
    }

    const v = L.validate(body);
    if (!v.ok) return json(422, { error: "invalid", message: v.message });
    const post = v.post;
    await st.setJSON("p/" + post.id, post);
    await record(event, auth, { action: "linkedin", target: post.urn, label: post.titre, detail: "ajouté" });
    return json(200, { ok: true, post });
  } catch (e) {
    console.error("admin-linkedin :", e && e.message ? e.message : e);
    return json(500, { error: "server", message: "Erreur du serveur : réessayez dans un instant." });
  }
};
