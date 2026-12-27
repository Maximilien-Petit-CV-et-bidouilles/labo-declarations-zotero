// netlify/functions/admin-lectures.js
// Lignes de CV signalées depuis la page Import (« Mal lue ? »). Réservé aux comptes connectés.
//   GET                                                    → { items:[{ id, at, line, read, fixed }] }   (plus récentes d'abord, 200 au plus)
//   POST { action:"delete", ids:[…] }   → { deleted }
const { json, limiter, sameSite } = require("./lib/guard");
const { requireUser } = require("./lib/auth");
const { openStore } = require("./lib/blobstore");

const ID_RE = /^\d{13}-[0-9a-f]{8}$/, MAX = 200, tooMany = limiter(60 * 1000, 30);

exports.handler = async (event, context) => {
  try {
    const method = event.httpMethod || "GET";
    if (method !== "GET" && method !== "POST") return json(405, { error: "method_not_allowed", message: "Méthode non autorisée." });
    const auth = await requireUser(event, context); if (auth.error) return auth.error;
    if (method === "POST" && !sameSite(event, true)) return json(403, { error: "origine_refusee", message: "Requête refusée (origine inconnue)." });
    if (tooMany(event)) return json(429, { error: "rate_limited", message: "Trop de requêtes : patientez une minute." });
    const st = openStore(event, "lectures");
    if (method === "GET") {
      const ids = ((await st.list()).blobs || []).map((b) => b.key).filter((k) => ID_RE.test(k)).sort().slice(0, MAX);
      const got = await Promise.all(ids.map((id) => st.get(id, { type: "json" }).then((v) => (v ? { id, ...v } : null)).catch(() => null)));
      return json(200, { items: got.filter(Boolean) });
    }
    let b; try { b = JSON.parse(event.body || "{}"); } catch (_) { b = null; }
    const ids = b && b.action === "delete" && Array.isArray(b.ids) ? b.ids.map(String) : [];
    if (!ids.length || ids.length > MAX || !ids.every((i) => ID_RE.test(i))) return json(400, { error: "bad_request", message: "Demande invalide." });
    await Promise.all(ids.map((id) => st.delete(id)));
    return json(200, { deleted: ids.length });
  } catch (e) {
    console.error("admin-lectures :", e && e.message ? e.message : e);
    return json(502, { error: "upstream", message: "Le stockage ne répond pas pour le moment : réessayez dans quelques instants." });
  }
};
