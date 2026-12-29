// netlify/functions/admin-chercheurs.js
// Back-office : gestion de la liste des chercheurs du laboratoire.
// - réservé aux administrateurs (lib/auth.js, variable ADMIN_EMAILS) ;
// - GET : version courante (ou liste de secours), historique des versions ;
// - POST { action: "check" | "save" | "init" | "restore", base, … } : enregistre une nouvelle version (validée), jamais d'écrasement silencieux :
//   si une autre version a été enregistrée entre-temps, la réponse est un conflit (409) ;
// - chaque enregistrement est écrit dans le journal des actions.

const { json, limiter } = require("./lib/guard");
const { requireUser } = require("./lib/auth");
const { record } = require("./lib/journal");
const C = require("./lib/chercheurs");

const tooMany = limiter(60000, 60);

exports.handler = async (event, context) => {
  try {
    if (event.httpMethod !== "GET" && event.httpMethod !== "POST") return json(405, { error: "method_not_allowed", message: "Méthode non autorisée." });
    const auth = await requireUser(event, context);
    if (auth.error) return auth.error;
    if (tooMany(event)) return json(429, { error: "rate_limited", message: "Trop de requêtes : patientez une minute." });

    if (event.httpMethod === "GET") {
      const [cur, hist] = await Promise.all([C.getCurrent(event), C.history(event, C.KEEP_VERSIONS)]);
      return json(200, {
        current: cur ? { key: cur.key, at: cur.at, by: cur.by, note: cur.note, summary: cur.summary } : null,
        list: cur ? cur.list : C.SEED,
        fromBackup: !cur,                       // true : aucune version enregistrée, on affiche la liste de secours
        history: hist,
      });
    }

    let body;
    try { body = JSON.parse(event.body || "{}"); } catch (_) { return json(400, { error: "bad_request", message: "Requête illisible." }); }
    const action = String((body && body.action) || "");
    const base = body.base ? String(body.base) : null;
    if (base !== null && !C.KEY_RE.test(base)) return json(400, { error: "bad_request", message: "Version de départ invalide." });

    // vérification sans écriture : renvoie la liste normalisée ou la liste des erreurs
    if (action === "check") {
      const r = C.validateList(body.list);
      return r.ok ? json(200, { ok: true, list: r.list }) : json(422, { error: "invalid", message: "Des fiches sont invalides.", errors: r.errors });
    }

    let list, note, label;
    if (action === "init") {
      list = C.SEED; note = "Initialisation à partir de la liste du site"; label = "initialisation";
    } else if (action === "restore") {
      const v = await C.getVersion(event, body.key);
      if (!v) return json(404, { error: "not_found", message: "Version introuvable." });
      const r = C.validateList(v.list);
      if (!r.ok) return json(422, { error: "invalid", message: "Cette version n'est plus valide.", errors: r.errors });
      list = r.list; note = "Restauration de la version du " + String(v.at || "").slice(0, 10); label = "restauration";
    } else if (action === "save") {
      const r = C.validateList(body.list);
      if (!r.ok) return json(422, { error: "invalid", message: "Des fiches sont invalides.", errors: r.errors });
      list = r.list; note = body.note; label = "modification";
    } else return json(400, { error: "bad_request", message: "Action inconnue." });

    const res = await C.saveVersion(event, auth, list, { base, note });
    if (!res.ok) {
      return json(409, {
        error: "conflict", message: "La liste a été modifiée entre-temps par quelqu'un d'autre. Rechargez-la avant de continuer.",
        current: res.current ? { key: res.current.key, at: res.current.at, by: res.current.by, summary: res.current.summary } : null,
      });
    }
    await record(event, auth, { action: "chercheurs", target: res.version.key, label, detail: res.version.summary });
    return json(200, { ok: true, version: { key: res.version.key, at: res.version.at, by: res.version.by, note: res.version.note, summary: res.version.summary }, list });
  } catch (e) {
    console.error("admin-chercheurs :", e && e.message ? e.message : e);
    return json(500, { error: "server", message: "Erreur du serveur : réessayez dans un instant." });
  }
};
