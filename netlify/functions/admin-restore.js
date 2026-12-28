// netlify/functions/admin-restore.js
// Page « Restaurer » : compare une sauvegarde à la bibliothèque et récupère des notices supprimées, après validation par un administrateur.
//   GET                                                     → { library:{ type, id }, items:[…] }   bibliothèque actuelle, corbeille comprise (deleted:1)
//   POST { library, from, items:[données de la sauvegarde] } → { results:[{ key, ok, how?, message? }] }   (20 au plus)
// Garde-fous :
// - rien n'est jamais supprimé ni remplacé : une notice encore présente est laissée intacte ;
// - notice à la corbeille : elle en est sortie, telle qu'elle est (son contenu n'est pas modifié) ;
// - notice disparue : recréée sous la même clé (version 0) ; Zotero refuse l'écriture si la clé existe, donc un envoi répété ne crée pas de doublon ;
// - une sauvegarde d'une autre bibliothèque est refusée ; les collections disparues sont ignorées ;
// - les fichiers (PDF, captures) ne sont pas dans les sauvegardes : leur fiche seule n'est pas recréée.
const { json, limiter, sameSite } = require("./lib/guard");
const { requireUser } = require("./lib/auth");
const { record } = require("./lib/journal");
const { fetchAll } = require("./lib/zotero-all");
const { KEY_RE, zotero, readItems, writeItems } = require("./lib/corrections");

const MAX_ITEMS = 20, MAX_BYTES = 5500000;
const tooMany = limiter(60000, 40);
const DROP = new Set(["key", "version", "deleted", "dateModified", "lastRead", "md5", "mtime", "filename", "parentItem", "itemType", "creators", "tags", "collections", "relations"]);
const str = (v, n) => String(v == null ? "" : v).slice(0, n);

// notice de la sauvegarde → objet à créer, ou null si elle est invalide
function rebuild(d, collections) {
  const o = { key: d.key, version: 0, itemType: d.itemType };
  Object.entries(d).forEach(([f, v]) => { if (!DROP.has(f) && /^[A-Za-z]{2,40}$/.test(f) && typeof v === "string" && v) o[f] = v.slice(0, 200000); });
  if (Array.isArray(d.creators)) o.creators = d.creators.slice(0, 500).map((c) => (c && c.name ? { creatorType: str(c.creatorType, 40), name: str(c.name, 300) } : { creatorType: str(c && c.creatorType, 40), firstName: str(c && c.firstName, 200), lastName: str(c && c.lastName, 200) }));
  o.tags = (Array.isArray(d.tags) ? d.tags : []).slice(0, 300).filter((t) => t && t.tag).map((t) => (t.type === 1 ? { tag: str(t.tag, 250), type: 1 } : { tag: str(t.tag, 250) }));
  o.relations = d.relations && typeof d.relations === "object" && !Array.isArray(d.relations) ? d.relations : {};
  if (d.parentItem) o.parentItem = d.parentItem; else o.collections = (Array.isArray(d.collections) ? d.collections : []).filter((k) => collections.has(k));
  return o;
}

async function collectionKeys(z) {
  const r = await fetch(z.url.replace(/\/items$/, "/collections?format=versions"), { headers: z.headers, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw Object.assign(new Error("collections " + r.status), { status: r.status });
  return new Set(Object.keys(await r.json()));
}

exports.handler = async (event, context) => {
  try {
    const method = event.httpMethod || "GET";
    if (method !== "GET" && method !== "POST") return json(405, { error: "method_not_allowed", message: "Méthode non autorisée." });
    const auth = await requireUser(event, context);
    if (auth.error) return auth.error;
    if (method === "POST" && !sameSite(event, true)) return json(403, { error: "origine_refusee", message: "Requête refusée (origine inconnue)." });
    if (tooMany(event)) return json(429, { error: "rate_limited", message: "Trop de requêtes : patientez une minute." });
    const z = zotero();
    if (!z) return json(500, { error: "config", message: "Configuration Zotero incomplète côté serveur." });
    const library = { type: process.env.ZOTERO_LIBRARY_TYPE, id: String(process.env.ZOTERO_LIBRARY_ID) };

    if (method === "GET") {
      const r = await fetchAll({ apiKey: process.env.ZOTERO_API_KEY, libraryType: library.type, libraryId: library.id }, { timeout: 8000, trashed: true });
      // liste incomplète : des notices sembleraient supprimées à tort
      if (!r.complete) return json(503, { error: "incomplete", message: "La bibliothèque n'a pas pu être lue en entier : la comparaison serait fausse. Réessayez dans un instant." });
      const out = { library, items: r.items.map((i) => i.data || i) };
      if (Buffer.byteLength(JSON.stringify(out)) > MAX_BYTES) return json(413, { error: "too_large", message: "La bibliothèque est trop volumineuse pour être comparée ici." });
      return json(200, out);
    }

    let b; try { b = JSON.parse(event.body || "{}"); } catch (_) { b = null; }
    const list = b && Array.isArray(b.items) ? b.items : [];
    if (!b || !b.library || String(b.library.id) !== library.id || b.library.type !== library.type) return json(409, { error: "other_library", message: "Cette sauvegarde vient d'une autre bibliothèque Zotero : rien n'a été écrit." });
    const keys = new Set(list.map((d) => d && d.key));
    if (!list.length || list.length > MAX_ITEMS || keys.size !== list.length || !list.every((d) => d && KEY_RE.test(d.key) && /^[A-Za-z]{3,40}$/.test(d.itemType || "") && (!d.parentItem || KEY_RE.test(d.parentItem))))
      return json(400, { error: "bad_request", message: `Sélection invalide (entre 1 et ${MAX_ITEMS} notices par envoi).` });

    const parents = [...new Set(list.map((d) => d.parentItem).filter((k) => k && !keys.has(k)))];
    const [cur, collections] = await Promise.all([readItems(z, [...keys, ...parents], true), collectionKeys(z)]);
    const res = new Map(), objs = [], how = new Map();
    // une notice avant ses pièces jointes, comme Zotero le demande
    [...list].sort((a, c) => (a.parentItem ? 1 : 0) - (c.parentItem ? 1 : 0)).forEach((d) => {
      const now = cur.get(d.key), no = (message) => res.set(d.key, { ok: false, message });
      if (now && !now.deleted) return no("Déjà présente dans Zotero : laissée intacte.");
      if (now) { objs.push({ key: d.key, version: now.version, deleted: 0 }); how.set(d.key, "corbeille"); return; }
      if (d.itemType === "attachment" && /^imported/.test(d.linkMode || "")) return no("Le fichier n'est pas dans la sauvegarde.");
      if (d.parentItem && !(objs.some((o) => o.key === d.parentItem) || (cur.get(d.parentItem) && !cur.get(d.parentItem).deleted))) return no("Sa notice n'est plus dans Zotero : récupérez-la d'abord.");
      objs.push(rebuild(d, collections)); how.set(d.key, "recréée");
    });
    (await writeItems(z, objs)).forEach((v, k) => res.set(k, v.ok ? { ok: true, how: how.get(k) } : v));
    const done = objs.filter((o) => res.get(o.key).ok).map((o) => o.key), n = (w) => done.filter((k) => how.get(k) === w).length;
    if (done.length) await record(event, auth, { action: "restauration", target: done.join(" "), label: done.length + " élément(s) récupéré(s)", detail: `sauvegarde : ${str(b.from, 60)} ; sortis de la corbeille : ${n("corbeille")} ; recréés : ${n("recréée")}` });
    return json(200, { results: [...res].map(([key, v]) => ({ key, ...v })) });
  } catch (err) {
    console.error("admin-restore :", err && err.message ? err.message : err);
    if (err && err.status === 429) return json(429, { error: "rate_limited", message: "Zotero est surchargé : réessayez dans quelques secondes." });
    if (err && (err.status === 401 || err.status === 403)) return json(502, { error: "zotero_forbidden", message: "Zotero refuse l'accès : la clé API du serveur doit être vérifiée." });
    return json(502, { error: "upstream", message: "L'échange avec Zotero a été interrompu. Comparez à nouveau : la page montrera l'état réel." });
  }
};
exports.__test = { rebuild };
