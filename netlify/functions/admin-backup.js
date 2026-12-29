// netlify/functions/admin-backup.js
// Sauvegarde : renvoie TOUTE la bibliothèque Zotero (lecture seule) sous forme de fichier JSON compressé (.json.gz) téléchargeable, comme la sauvegarde de nuit.
// Réservé aux comptes connectés (Netlify Identity) ; n'écrit rien dans Zotero.

const zlib = require("zlib");
const { limiter } = require("./lib/guard");
const { requireUser } = require("./lib/auth");
const { record } = require("./lib/journal");
const { fetchAll, TOO_SLOW } = require("./lib/zotero-all");
const { openStore } = require("./lib/blobstore");
const { backupHealth } = require("./lib/backup-health");

const AUTO_RE = /^zotero-\d{4}-\d{2}-\d{2}\.json\.gz$/;
const tooMany = limiter(60000, 5);        // sauvegarde complète et téléchargements
const tooManyLists = limiter(60000, 30);  // simple liste, demandée à chaque ouverture de l'Admin

const MAX_GZ = 4500000; // les réponses d'une fonction Netlify sont limitées à 6 Mo, soit 4,5 Mo de fichier compressé (envoyé en base64)

const json = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  body: JSON.stringify(body)
});

const file = (name, buf) => ({
  statusCode: 200,
  isBase64Encoded: true,
  headers: { "Content-Type": "application/gzip", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" },
  body: buf.toString("base64")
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
      if (buf.byteLength > MAX_GZ) return json(413, { error: "too_large", message: "Cette sauvegarde est trop volumineuse pour un téléchargement direct : exportez-la depuis Zotero." });
      await record(event, auth, { action: "backup", target: name, detail: qs.lecture ? "lue pour comparaison (page Restaurer)" : "téléchargement d'une sauvegarde automatique" });
      return file("sauvegarde-" + name, Buffer.from(buf));
    }

    // sauvegarde immédiate (lecture complète de la bibliothèque)
    const lib = await fetchAll({ apiKey, libraryType: type, libraryId: id }, { timeout: 10000, budget: 25000 });
    const all = lib.items, libraryVersion = lib.version;

    const gz = zlib.gzipSync(JSON.stringify({
      exportedAt: new Date().toISOString(),
      library: { type, id, version: libraryVersion },
      count: all.length,
      complete: lib.complete,
      items: all
    }));
    if (gz.length > MAX_GZ) {
      return json(413, { error: "too_large", message: "La bibliothèque est trop volumineuse pour une sauvegarde en un seul fichier : exportez-la depuis Zotero (Fichier → Exporter la bibliothèque)." });
    }

    const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date());
    const name = `sauvegarde-zotero-${day}.json.gz`;
    await record(event, auth, { action: "backup", target: name, detail: all.length + " notices" + (lib.complete ? "" : " — INCOMPLÈTE") });
    return file(name, gz);
  } catch (err) {
    console.error("admin-backup :", err && err.message ? err.message : err);
    if (err && err.slow) return json(503, { error: "too_slow", message: TOO_SLOW });
    return json(502, { error: "upstream", message: "Zotero ne répond pas pour le moment : réessayez dans quelques instants." });
  }
};

exports.__test = { backupHealth };
