// netlify/functions/lectures.js
// Page Import, « Mal lue ? » : garde une ligne de CV mal comprise, ce qui en a été lu et la correction saisie, pour améliorer la lecture (assets/cv-parse.js).
//   POST { line, read:{…}|null, fixed:{…} } → { ok:true }
// Sans connexion, comme l'import. Ni nom ni adresse de l'expéditeur ne sont gardés ; Zotero n'est pas touché.
// 200 lignes au plus (magasin Blobs « lectures ») : une fois plein, seules les lignes de plus de 90 jours laissent leur place ; l'administrateur les lit et les efface en bas de la page Journal (admin-lectures.js).
const crypto = require("crypto");
const { json, limiter, sameSite } = require("./lib/guard");
const { openStore } = require("./lib/blobstore");

const TOP = 9999999999999, KEEP = 200, OLD = 90 * 86400000, tooMany = limiter(10 * 60 * 1000, 30);
const FIELDS = ["pubType", "title", "authors", "publication", "bookTitle", "conferenceName", "date", "articleVolume", "articleIssue", "articlePages", "pages", "publisher", "city", "country", "startDate", "audience", "peer", "invited", "proceedings", "doi"];
const cut = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
const clean = (o) => (o && typeof o === "object" ? Object.fromEntries(FIELDS.map((f) => [f, cut(o[f], 500)]).filter((e) => e[1])) : null);

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "method_not_allowed", message: "Méthode non autorisée." });
  if (!sameSite(event, true)) return json(403, { error: "origine_refusee", message: "Requête refusée (origine inconnue)." });
  if (tooMany(event)) return json(429, { error: "rate_limited", message: "Trop d’envois : réessayez dans quelques minutes." });
  let b; try { b = JSON.parse(event.body || "{}"); } catch (_) { b = null; }
  const line = cut(b && b.line, 1200); if (line.length < 10) return json(400, { error: "bad_request", message: "Ligne vide." });
  try {
    // plein : une ligne récente n'est jamais effacée par un nouvel envoi, c'est le nouvel envoi qui est refusé
    const st = openStore(event, "lectures"), keys = ((await st.list()).blobs || []).map((x) => x.key).sort(), extra = keys.slice(KEEP - 1);
    const old = extra.filter((k) => TOP - Number(k.slice(0, 13)) < Date.now() - OLD);
    if (old.length < extra.length) return json(503, { error: "full", message: "La liste des lignes signalées est pleine. Prévenez l’administrateur du site." });
    await st.setJSON(String(TOP - Date.now()).padStart(13, "0") + "-" + crypto.randomBytes(4).toString("hex"), { at: new Date().toISOString(), line, read: clean(b.read), fixed: clean(b.fixed) || {} });
    await Promise.all(old.slice(0, 20).map((k) => st.delete(k))).catch(() => {});
    return json(200, { ok: true });
  } catch (e) {
    console.error("lectures :", e && e.message ? e.message : e);
    return json(502, { error: "storage", message: "Envoi impossible pour le moment : réessayez plus tard." });
  }
};
