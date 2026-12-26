// netlify/functions/admin-hal-ignored.js
// Mémoire des publications HAL écartées de la page « Publications à examiner » (stockage Netlify Blobs).
//   GET                                   → { ignored: { "hal-0123": { by, at, reason } } }
//   POST { halId, action: "ignore"|"restore", reason? } → { ok:true }
// Réservé aux comptes connectés. Rien n'est écrit dans Zotero.
const { limiter } = require("./lib/guard");
const { requireUser } = require("./lib/auth");
const { record } = require("./lib/journal");

const tooMany = limiter(60 * 1000, 60);
const ID_RE = /^(?:(?:hal|halshs|tel|medihal|inserm|pasteur|cel|dumas|ird|cirad|emse|inria|in2p3)-\d{5,10}|doi:10\.\d{4,9}\/\S{1,200}|oa:W\d{1,12})$/i;
const KEY = "ignored.json";

const json = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  body: JSON.stringify(body),
});

function store(event) {
  const blobs = require("@netlify/blobs");
  if (event && event.blobs && blobs.connectLambda) blobs.connectLambda(event);
  return blobs.getStore({ name: "hal-ignored", consistency: "strong" });
}

exports.handler = async (event, context) => {
  try {
    const method = (event && event.httpMethod) || "GET";
    if (method !== "GET" && method !== "POST") return json(405, { error: "method_not_allowed", message: "Méthode non autorisée." });
    const auth = await requireUser(event, context);
    if (auth.error) return auth.error;
    if (tooMany(event)) return json(429, { error: "rate_limited", message: "Trop de requêtes : réessayez dans une minute." });

    let st;
    try { st = store(event); } catch (e) {
      console.error("admin-hal-ignored (stockage) :", e && e.message);
      return json(503, { error: "storage", message: "La mémoire des publications écartées n'est pas disponible pour le moment." });
    }
    const read = async () => { const v = await st.get(KEY, { type: "json" }); return v && typeof v === "object" ? v : {}; };

    if (method === "GET") return json(200, { ignored: await read() });

    let body;
    try { body = JSON.parse(event.body || "{}"); } catch (_) { return json(400, { error: "bad_request", message: "Requête illisible." }); }
    const raw = String(body.halId || "").trim();
    const halId = /^(?:doi|oa):/i.test(raw) ? raw : raw.replace(/v\d+$/i, ""); // « doi: » et « oa: » : clés des publications venues d'OpenAlex
    if (!ID_RE.test(halId)) return json(400, { error: "bad_request", message: "Identifiant de publication invalide." });
    if (body.action !== "ignore" && body.action !== "restore") return json(400, { error: "bad_request", message: "Action inconnue." });

    const cur = await read();
    if (body.action === "ignore") {
      cur[halId.toLowerCase()] = {
        by: String(auth.email || "").slice(0, 120),
        at: new Date().toISOString().slice(0, 10),
        reason: String(body.reason || "").slice(0, 120),
      };
    } else delete cur[halId.toLowerCase()];
    if (Object.keys(cur).length > 5000) return json(413, { error: "too_large", message: "Trop de publications écartées : contactez l'administrateur du site." });
    await st.setJSON(KEY, cur);
    await record(event, auth, { action: body.action, target: halId.toLowerCase(), label: body.label, detail: body.action === "ignore" ? String(body.reason || "") : "" });
    return json(200, { ok: true });
  } catch (err) {
    console.error("admin-hal-ignored :", err && err.message ? err.message : err);
    return json(502, { error: "upstream", message: "Le stockage ne répond pas pour le moment : réessayez dans quelques instants." });
  }
};
