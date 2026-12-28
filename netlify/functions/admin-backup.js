// netlify/functions/admin-backup.js
// Sauvegarde : renvoie TOUTE la bibliothèque Zotero (lecture seule) sous forme de fichier JSON téléchargeable.
// Réservé aux comptes connectés (Netlify Identity) ; n'écrit rien dans Zotero.

const { limiter } = require("./lib/guard");
const { requireUser } = require("./lib/auth");
const { record } = require("./lib/journal");
const { fetchAll } = require("./lib/zotero-all");
const { openStore } = require("./lib/blobstore");
const { backupHealth } = require("./lib/backup-health");

const AUTO_RE = /^zotero-\d{4}-\d{2}-\d{2}\.json\.gz$/;
const tooMany = limiter(60000, 5);        // sauvegarde complète et téléchargements
const tooManyLists = limiter(60000, 30);  // simple liste, demandée à chaque ouverture de l'Admin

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
    const listOnly = !!((event && event.queryStringParameters) || {}).list;
    if (listOnly ? tooManyLists(event) : tooMany(event)) return json(429, { error: "rate_limited", message: "Trop de requêtes : réessayez dans une minute." });

    const apiKey = process.env.ZOTERO_API_KEY, type = process.env.ZOTERO_LIBRARY_TYPE, id = process.env.ZOTERO_LIBRARY_ID;
    if (!apiKey || !type || !id) return json(500, { error: "config", message: "Configuration Zotero incomplète côté serveur." });

    const qs = (event && event.queryStringParameters) || {};

    // sauvegardes automatiques (backup-auto.mjs) : liste ou téléchargement d'un fichier compressé
    if (qs.list || qs.get) {
      const store = openStore(event, "backups");
      if (qs.list) {
        const { blobs } = await store.list();
        const names = (blobs || []).map((b) => b.key).filter((k) => AUTO_RE.test(k)).sort().reverse();
        return json(200, { backups: names, health: await backupHealth(store, names, Date.now()) });
      }
      const name = String(qs.get);
      if (!AUTO_RE.test(name)) return json(400, { error: "bad_request", message: "Nom de sauvegarde invalide." });
      const buf = await store.get(name, { type: "arrayBuffer" });
      if (!buf) return json(404, { error: "not_found", message: "Cette sauvegarde n'existe plus." });
      if (buf.byteLength > 4500000) return json(413, { error: "too_large", message: "Cette sauvegarde est trop volumineuse pour un téléchargement direct : exportez-la depuis Zotero." });
      await record(event, auth, { action: "backup", target: name, detail: qs.lecture ? "lue pour comparaison (page Restaurer)" : "téléchargement d'une sauvegarde automatique" });
      return {
        statusCode: 200,
        isBase64Encoded: true,
        headers: { "Content-Type": "application/gzip", "Content-Disposition": `attachment; filename="sauvegarde-${name}"`, "Cache-Control": "no-store" },
        body: Buffer.from(buf).toString("base64")
      };
    }

    // sauvegarde immédiate (lecture complète de la bibliothèque)
    const lib = await fetchAll({ apiKey, libraryType: type, libraryId: id }, { timeout: 20000 });
    const all = lib.items, libraryVersion = lib.version;

    const body = JSON.stringify({
      exportedAt: new Date().toISOString(),
      library: { type, id, version: libraryVersion },
      count: all.length,
      complete: lib.complete,
      items: all
    });
    if (Buffer.byteLength(body) > MAX_BYTES) {
      return json(413, { error: "too_large", message: "La bibliothèque est trop volumineuse pour une sauvegarde en un seul fichier : utilisez la sauvegarde automatique compressée (liste « Sauvegardes automatiques »), ou exportez-la depuis Zotero (Fichier → Exporter la bibliothèque)." });
    }

    const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date());
    await record(event, auth, { action: "backup", target: "sauvegarde-zotero-" + day + ".json", detail: all.length + " notices" + (lib.complete ? "" : " — INCOMPLÈTE") });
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

exports.__test = { backupHealth };
