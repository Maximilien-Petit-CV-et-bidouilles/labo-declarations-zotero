// netlify/functions/lib/guard.js
// Garde-fous communs aux fonctions ouvertes sans connexion : origine, plafond par adresse IP, réponses.
// Protection de base (mémoire de l'instance), pas absolue.
const text = (status, msg) => ({ statusCode: status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }, body: msg });
const json = (status, obj) => ({ statusCode: status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, body: JSON.stringify(obj) });

// Provenance de la requête. Un navigateur envoie « Origin » (écritures) et/ou « Sec-Fetch-Site » (lectures) ;
// un script qui oublie ces en-têtes est refusé pour les écritures (strict) et toléré pour les lectures.
// Ce n'est pas une barrière absolue (un script peut imiter ces en-têtes) : les vraies protections sont les plafonds par adresse IP
// et le plafond global d'écritures (lib/budget.js).
function sameSite(event, strict) {
  const h = {};
  Object.entries(event.headers || {}).forEach(([k, v]) => { h[k.toLowerCase()] = v; });
  const origin = h.origin || "";
  if (origin) {
    try { return new URL(origin).host === (h["x-forwarded-host"] || h.host || ""); } catch (_) { return false; }
  }
  if (h["sec-fetch-site"]) return h["sec-fetch-site"] === "same-origin" || h["sec-fetch-site"] === "none";
  return !strict;
}

function limiter(windowMs, max) {
  const hits = new Map();
  return (event) => {
    const h = event.headers || {};
    const ip = (h["x-nf-client-connection-ip"] || (h["x-forwarded-for"] || "").split(",")[0] || "?").trim();
    const now = Date.now();
    const list = (hits.get(ip) || []).filter((t) => now - t < windowMs);
    list.push(now);
    hits.set(ip, list);
    if (hits.size > 500) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
    return list.length > max;
  };
}

function zoteroUrl(libType, libId, key) {
  if (!key) return "";
  return libType === "groups" ? `https://www.zotero.org/groups/${libId}/items/${key}` : `https://www.zotero.org/users/${libId}/items/${key}`;
}

module.exports = { text, json, sameSite, limiter, zoteroUrl };
