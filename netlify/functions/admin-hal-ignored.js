// netlify/functions/admin-hal-ignored.js
// Mémoire des publications écartées de la page « Publications à examiner » (stockage Netlify Blobs).
//   GET                                   → { ignored: { "hal-0123": { by, at, reason } } }
//   POST { halId, action: "ignore"|"restore", reason?, label? } → { ok:true }
// Un enregistrement par publication (clé « i/<identifiant> ») : pas de lecture-réécriture d'un fichier commun.
// Réservé aux comptes connectés. Rien n'est écrit dans Zotero.
const { limiter } = require("./lib/guard");
const { requireUser } = require("./lib/auth");
const { record } = require("./lib/journal");
const { openStore } = require("./lib/blobstore");

const tooMany = limiter(60 * 1000, 60);
const ID_RE = /^(?:(?:hal|halshs|tel|medihal|inserm|pasteur|cel|dumas|ird|cirad|emse|inria|in2p3)-\d{5,10}|doi:10\.\d{4,9}\/\S{1,200}|oa:W\d{1,12}|ir:[a-z0-9]{4,16})$/i;
const PREFIX = "i/";
const MAX = 5000;

const json = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  body: JSON.stringify(body),
});
const keyOf = (id) => PREFIX + encodeURIComponent(id.toLowerCase());
const idOf = (key) => decodeURIComponent(key.slice(PREFIX.length));

exports.handler = async (event, context) => {
  try {
    const method = (event && event.httpMethod) || "GET";
    if (method !== "GET" && method !== "POST") return json(405, { error: "method_not_allowed", message: "Méthode non autorisée." });
    const auth = await requireUser(event, context);
    if (auth.error) return auth.error;
    if (tooMany(event)) return json(429, { error: "rate_limited", message: "Trop de requêtes : réessayez dans une minute." });

    let st;
    try { st = openStore(event, "hal-ignored"); } catch (e) {
      console.error("admin-hal-ignored (stockage) :", e && e.message);
      return json(503, { error: "storage", message: "La mémoire des publications écartées n'est pas disponible pour le moment." + (e && e.name ? " (code : " + e.name + ")" : "") });
    }
    const storageDown = (e) => {
      console.error("admin-hal-ignored (stockage) :", e && e.message);
      return json(503, { error: "storage", message: "La mémoire des publications écartées n'est pas disponible pour le moment." + (e && e.name ? " (code : " + e.name + ")" : "") });
    };

    if (method === "GET") {
      try {
        const { blobs } = await st.list({ prefix: PREFIX });
        const keys = (blobs || []).map((b) => b.key).slice(0, MAX);
        const out = {};
        for (let i = 0; i < keys.length; i += 25) {
          const batch = keys.slice(i, i + 25);
          const got = await Promise.all(batch.map((k) => st.get(k, { type: "json" }).catch(() => null)));
          batch.forEach((k, j) => { if (got[j]) out[idOf(k)] = got[j]; });
        }
        return json(200, { ignored: out });
      } catch (e) { return storageDown(e); }
    }

    let body;
    try { body = JSON.parse(event.body || "{}"); } catch (_) { return json(400, { error: "bad_request", message: "Requête illisible." }); }
    const raw = String(body.halId || "").trim();
    const halId = /^(?:doi|oa|ir):/i.test(raw) ? raw : raw.replace(/v\d+$/i, ""); // « doi: », « oa: », « ir: » : publications venues d'OpenAlex ou d'IdRef
    if (!ID_RE.test(halId)) return json(400, { error: "bad_request", message: "Identifiant de publication invalide." });
    if (body.action !== "ignore" && body.action !== "restore") return json(400, { error: "bad_request", message: "Action inconnue." });

    try {
      if (body.action === "ignore") {
        await st.setJSON(keyOf(halId), {
          by: auth.email || "",
          at: new Date().toISOString().slice(0, 10),
          reason: String(body.reason || "").slice(0, 120),
        });
      } else await st.delete(keyOf(halId));
    } catch (e) { return storageDown(e); }
    await record(event, auth, { action: body.action, target: halId.toLowerCase(), label: body.label, detail: body.action === "ignore" ? String(body.reason || "") : "" });
    return json(200, { ok: true });
  } catch (err) {
    console.error("admin-hal-ignored :", err && err.message ? err.message : err);
    return json(502, { error: "upstream", message: "Le stockage ne répond pas pour le moment : réessayez dans quelques instants." });
  }
};
