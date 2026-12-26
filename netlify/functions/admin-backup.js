// netlify/functions/admin-backup.js
// Sauvegarde : renvoie TOUTE la bibliothèque Zotero (lecture seule) sous forme de fichier JSON téléchargeable.
// Réservé aux comptes connectés (Netlify Identity) ; n'écrit rien dans Zotero.

const { limiter } = require("./lib/guard");
const { requireUser } = require("./lib/auth");
const { record } = require("./lib/journal");
const tooMany = limiter(60000, 5);

const MAX_BYTES = 5500000; // les réponses d'une fonction Netlify sont limitées à ~6 Mo

const json = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  body: JSON.stringify(body)
});

exports.handler = async (event, context) => {
  try {
    const method = (event && event.httpMethod) || "GET";
    if (method !== "GET") return json(405, { error: "method_not_allowed", message: "Méthode non autorisée." });

    const auth = await requireUser(event, context);
    if (auth.error) return auth.error;
    if (tooMany(event)) return json(429, { error: "rate_limited", message: "Trop de requêtes : réessayez dans une minute." });

    const apiKey = process.env.ZOTERO_API_KEY, type = process.env.ZOTERO_LIBRARY_TYPE, id = process.env.ZOTERO_LIBRARY_ID;
    if (!apiKey || !type || !id) return json(500, { error: "config", message: "Configuration Zotero incomplète côté serveur." });

    const all = [];
    let start = 0, libraryVersion = null;
    for (let guard = 0; guard < 300; guard++) {
      const url = `https://api.zotero.org/${type}/${id}/items?format=json&include=data&limit=100&start=${start}&sort=dateAdded&direction=asc`;
      const r = await fetch(url, { headers: { "Zotero-API-Key": apiKey, "Zotero-API-Version": "3" }, signal: AbortSignal.timeout(20000) });
      const text = await r.text();
      if (!r.ok) throw new Error(`Zotero ${r.status}: ${text.slice(0, 200)}`);
      const page = JSON.parse(text);
      if (libraryVersion == null) libraryVersion = r.headers.get("Last-Modified-Version");
      if (!page.length) break;
      all.push(...page);
      start += page.length;
      if (!(r.headers.get("Link") || "").includes('rel="next"')) break;
    }

    const body = JSON.stringify({
      exportedAt: new Date().toISOString(),
      library: { type, id, version: libraryVersion },
      count: all.length,
      items: all
    });
    if (Buffer.byteLength(body) > MAX_BYTES) {
      return json(413, { error: "too_large", message: "La bibliothèque est trop volumineuse pour une sauvegarde en un seul fichier : exportez-la depuis Zotero (Fichier → Exporter la bibliothèque)." });
    }

    const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date());
    await record(event, auth, { action: "backup", target: "sauvegarde-zotero-" + day + ".json", detail: all.length + " notices" });
    return {
      statusCode: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="sauvegarde-zotero-${day}.json"`,
        "Cache-Control": "no-store"
      },
      body
    };
  } catch (err) {
    console.error("admin-backup :", err && err.message ? err.message : err);
    return json(502, { error: "upstream", message: "Zotero ne répond pas pour le moment : réessayez dans quelques instants." });
  }
};
