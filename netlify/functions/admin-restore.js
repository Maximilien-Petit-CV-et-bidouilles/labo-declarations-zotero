// netlify/functions/admin-restore.js
// Page « Restaurer » : compare une sauvegarde à la bibliothèque et récupère des notices supprimées, après validation par un administrateur.
//   GET ?start=0                                            → { library:{ type, id }, items:[…], total, version, next }   bibliothèque actuelle, corbeille comprise (deleted:1), un morceau à la fois :
//                                                             la page demande next jusqu'à null, et recommence si version ou total a changé (RestoreCore.readAll)
//   GET ?history=1                                          → { batches:[{ id, at, by, from, items:[{ key, title, fields }], undone }] }   20 dernières remises en état
//   POST { action:"revert", library, from, items:[{ key, version, itemType, set:{ champ: valeur de la sauvegarde } }] } → { id, results }   remet des valeurs (20 notices au plus)
//   POST { action:"undo", id }                              → { results }   annule une remise en état
//   POST { library, from, items:[données de la sauvegarde] } → { results:[{ key, ok, how?, message? }] }   (20 au plus)
// Garde-fous :
// - aucune notice n'est jamais supprimée ; la récupération laisse intacte une notice encore présente ;
// - remise en état : seulement les champs cochés, si la notice est restée telle que l'administrateur l'a vue (même version) ;
//   les valeurs remplacées sont enregistrées AVANT l'écriture (magasin Blobs « restaurations ») ; l'annulation ne touche un champ que s'il contient encore la valeur remise ;
// - notice à la corbeille : elle en est sortie, telle qu'elle est (son contenu n'est pas modifié) ;
// - notice disparue : recréée sous la même clé (version 0) ; Zotero refuse l'écriture si la clé existe, donc un envoi répété ne crée pas de doublon ;
// - une sauvegarde d'une autre bibliothèque est refusée ; les collections disparues sont ignorées ;
// - les fichiers (PDF, captures) ne sont pas dans les sauvegardes : leur fiche seule n'est pas recréée.
const crypto = require("crypto");
const { json, limiter, sameSite } = require("./lib/guard");
const { requireUser } = require("./lib/auth");
const { record } = require("./lib/journal");
const { openStore } = require("./lib/blobstore");
const { fetchPart, TOO_SLOW } = require("./lib/zotero-all");
const { KEY_RE, zotero, readItems, writeItems } = require("./lib/corrections");

const { show, canRevert, LABEL } = require("../../assets/restore-core.js");

const SHOWN = 20, TOP = 9999999999999, ID_RE = /^\d{13}-[0-9a-f]{8}$/;
const MAX_ITEMS = 20, PART = 400, MAX_BYTES = 5000000;      // une réponse de fonction Netlify est limitée à 6 Mo
const CHANGED = "La bibliothèque vient de changer : comparez à nouveau.";
const tooMany = limiter(60000, 40);
const DROP = new Set(["key", "version", "deleted", "dateModified", "lastRead", "md5", "mtime", "filename", "parentItem", "itemType", "creators", "tags", "collections", "relations"]);
const str = (v, n) => String(v == null ? "" : v).slice(0, n);

const creatorsOf = (l) => (Array.isArray(l) ? l : []).slice(0, 500).map((c) => (c && c.name ? { creatorType: str(c.creatorType, 40), name: str(c.name, 300) } : { creatorType: str(c && c.creatorType, 40), firstName: str(c && c.firstName, 200), lastName: str(c && c.lastName, 200) }));
const tagsOf = (l) => (Array.isArray(l) ? l : []).slice(0, 300).filter((t) => t && t.tag).map((t) => (t.type === 1 ? { tag: str(t.tag, 250), type: 1 } : { tag: str(t.tag, 250) }));
// valeur propre pour un champ ; undefined si elle n'a pas la bonne forme
function clean(field, v, collections) {
  if (field === "creators") return v == null || Array.isArray(v) ? creatorsOf(v) : undefined;
  if (field === "tags") return v == null || Array.isArray(v) ? tagsOf(v) : undefined;
  if (field === "collections") return v == null || Array.isArray(v) ? (v || []).filter((k) => collections.has(k)) : undefined;
  return v == null ? "" : typeof v === "string" ? v.slice(0, 200000) : undefined;
}

// notice de la sauvegarde → objet à créer, ou null si elle est invalide
function rebuild(d, collections) {
  const o = { key: d.key, version: 0, itemType: d.itemType };
  Object.entries(d).forEach(([f, v]) => { if (!DROP.has(f) && /^[A-Za-z]{2,40}$/.test(f) && typeof v === "string" && v) o[f] = v.slice(0, 200000); });
  if (Array.isArray(d.creators)) o.creators = creatorsOf(d.creators);
  o.tags = tagsOf(d.tags);
  o.relations = d.relations && typeof d.relations === "object" && !Array.isArray(d.relations) ? d.relations : {};
  if (d.parentItem) o.parentItem = d.parentItem; else o.collections = (Array.isArray(d.collections) ? d.collections : []).filter((k) => collections.has(k));
  return o;
}

async function collectionKeys(z) {
  const r = await fetch(z.url.replace(/\/items$/, "/collections?format=versions"), { headers: z.headers, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw Object.assign(new Error("collections " + r.status), { status: r.status });
  return new Set(Object.keys(await r.json()));
}

async function history(st) {
  const { blobs } = await st.list(), all = (blobs || []).map((b) => b.key), undone = new Set(all.filter((k) => k.startsWith("u/")).map((k) => k.slice(2)));
  const ids = all.filter((k) => k.startsWith("b/")).map((k) => k.slice(2)).filter((k) => ID_RE.test(k)).sort().slice(0, SHOWN);
  const got = await Promise.all(ids.map(async (id) => {
    const [b, r] = await Promise.all([st.get("b/" + id, { type: "json" }).catch(() => null), st.get("r/" + id, { type: "json" }).catch(() => null)]);
    if (!b) return null;
    const items = b.items.filter((i) => !(r && Array.isArray(r.ok)) || r.ok.includes(i.key)).map((i) => ({ key: i.key, title: i.title, fields: Object.keys(i.set).map((f) => LABEL[f] || f) }));
    return items.length ? { id, at: b.at, by: b.by, from: b.from, items, undone: undone.has(id) } : null;
  }));
  return got.filter(Boolean);
}
const answer = (res, more) => json(200, { ...more, results: [...res].map(([key, v]) => ({ key, ...v })) });
const GONE = "Introuvable ou à la corbeille.";

// remet les champs cochés à leur valeur de la sauvegarde
async function revert(event, auth, z, b, list) {
  if (!list.every((i) => i && Number.isInteger(i.version) && i.set && typeof i.set === "object" && !Array.isArray(i.set) && Object.keys(i.set).length && Object.keys(i.set).length <= 60 && Object.keys(i.set).every(canRevert)))
    return json(400, { error: "bad_request", message: "Sélection invalide : comparez à nouveau." });
  const [cur, collections] = await Promise.all([readItems(z, list.map((i) => i.key), true), collectionKeys(z)]);
  const res = new Map(), objs = [], items = [];
  list.forEach((i) => {
    const d = cur.get(i.key), no = (message) => res.set(i.key, { ok: false, message });
    if (!d || d.deleted) return no(GONE);
    if (d.version !== i.version) return no("Modifiée depuis la comparaison : laissée intacte.");
    if (d.itemType !== i.itemType) return no("Le type de la notice a changé : laissée intacte.");
    const set = {}, before = {};
    for (const [f, v] of Object.entries(i.set)) { const c = clean(f, v, collections); if (c === undefined) return no("Valeur illisible dans la sauvegarde."); set[f] = c; before[f] = d[f] === undefined ? clean(f, null, collections) : d[f]; }
    if (!Object.keys(set).some((f) => show(f, set[f]) !== show(f, before[f]))) return no("Rien à remettre : la valeur est déjà la même (ou sa collection n'existe plus).");
    objs.push({ key: i.key, version: d.version, ...set }); items.push({ key: i.key, title: str(set.title || d.title, 200), set, before });
  });
  let id = null;
  if (objs.length) {
    const st = openStore(event, "restaurations");
    id = String(TOP - Date.now()).padStart(13, "0") + "-" + crypto.randomBytes(4).toString("hex");
    await st.setJSON("b/" + id, { at: new Date().toISOString(), by: auth.email, from: str(b.from, 60), items });      // sans trace possible, pas d'écriture
    (await writeItems(z, objs)).forEach((v, k) => res.set(k, v));
    const ok = items.filter((i) => res.get(i.key).ok);
    await st.setJSON("r/" + id, { ok: ok.map((i) => i.key) }).catch((e) => console.error("admin-restore (résultat) :", e && e.message));
    if (ok.length) await record(event, auth, { action: "restauration", target: ok.map((i) => i.key).join(" "), label: ok.length + " notice(s) remise(s) en état", detail: `${str(b.from, 60)} ; ` + [...new Set(ok.flatMap((i) => Object.keys(i.set)))].map((f) => LABEL[f] || f).join(", ") });
    if (!ok.length) id = null;
  }
  return answer(res, { id });
}

async function undo(event, auth, z, b) {
  const id = String(b.id || ""); if (!ID_RE.test(id)) return json(400, { error: "bad_request", message: "Remise en état inconnue." });
  const st = openStore(event, "restaurations"), [lot, r] = await Promise.all([st.get("b/" + id, { type: "json" }), st.get("r/" + id, { type: "json" }).catch(() => null)]);
  if (!lot) return json(404, { error: "not_found", message: "Cette remise en état n'est pas encore disponible : réessayez dans une minute." });
  const items = lot.items.filter((i) => !(r && Array.isArray(r.ok)) || r.ok.includes(i.key)), cur = await readItems(z, items.map((i) => i.key), true), res = new Map(), objs = [], kept = new Set();
  items.forEach((i) => {
    const d = cur.get(i.key); if (!d || d.deleted) { res.set(i.key, { ok: false, message: GONE }); return; }
    const fields = Object.keys(i.set), back = fields.filter((f) => show(f, d[f]) === show(f, i.set[f]));
    if (!back.length) { res.set(i.key, { ok: false, message: "Valeurs changées depuis : laissée intacte." }); return; }
    if (back.length < fields.length) kept.add(i.key);
    objs.push({ key: i.key, version: d.version, ...Object.fromEntries(back.map((f) => [f, i.before[f]])) });
  });
  (await writeItems(z, objs)).forEach((v, k) => res.set(k, v.ok && kept.has(k) ? { ok: true, message: "Certains champs, changés depuis, ont été laissés." } : v));
  const n = objs.filter((o) => res.get(o.key).ok).length;
  if (![...res.values()].some((v) => !v.ok && /entre-temps|Refusée/.test(v.message))) await st.setJSON("u/" + id, { at: new Date().toISOString(), by: auth.email }).catch((e) => console.error("admin-restore (annulation) :", e && e.message));
  if (n) await record(event, auth, { action: "restauration", target: objs.map((o) => o.key).join(" "), label: n + " remise(s) en état annulée(s)", detail: "lot du " + String(lot.at).slice(0, 10) });
  return answer(res);
}

exports.handler = async (event, context) => {
  try {
    const method = event.httpMethod || "GET";
    if (method !== "GET" && method !== "POST") return json(405, { error: "method_not_allowed", message: "Méthode non autorisée." });
    const auth = await requireUser(event, context);
    if (auth.error) return auth.error;
    if (method === "POST" && !sameSite(event, true)) return json(403, { error: "origine_refusee", message: "Requête refusée (origine inconnue)." });
    if (tooMany(event)) return json(429, { error: "rate_limited", message: "Trop de requêtes : patientez une minute." });
    const z = zotero();
    if (!z) return json(500, { error: "config", message: "Configuration Zotero incomplète côté serveur." });
    const library = { type: process.env.ZOTERO_LIBRARY_TYPE, id: String(process.env.ZOTERO_LIBRARY_ID) };

    if (method === "GET" && (event.queryStringParameters || {}).history) return json(200, { batches: await history(openStore(event, "restaurations")) });
    if (method === "GET") {
      const at = String((event.queryStringParameters || {}).start ?? "");
      if (!/^\d{1,6}$/.test(at)) return json(400, { error: "old_page", message: "Cette page a été mise à jour : rechargez-la, puis comparez à nouveau." });      // page ouverte avant la lecture par morceaux
      const start = +at, r = await fetchPart({ apiKey: process.env.ZOTERO_API_KEY, libraryType: library.type, libraryId: library.id }, start, PART, { timeout: 8000, budget: 20000, trashed: true });
      if (r.version === null) return json(409, { error: "changed", message: CHANGED });
      // morceau trop lourd (longs résumés) : on en renvoie moins, la suite commence plus tôt
      let items = r.items.map((i) => i.data || i), next = r.next;
      while (items.length > 1 && Buffer.byteLength(JSON.stringify(items)) > MAX_BYTES) { items = items.slice(0, Math.ceil(items.length / 2)); next = start + items.length; }
      return json(200, { library, items, total: r.total, version: r.version, next });
    }

    let b; try { b = JSON.parse(event.body || "{}"); } catch (_) { b = null; }
    if (b && b.action === "undo") return await undo(event, auth, z, b);
    if (b && b.action && b.action !== "revert") return json(400, { error: "bad_request", message: "Action inconnue." });
    const list = b && Array.isArray(b.items) ? b.items : [];
    if (!b || !b.library || String(b.library.id) !== library.id || b.library.type !== library.type) return json(409, { error: "other_library", message: "Cette sauvegarde vient d'une autre bibliothèque Zotero : rien n'a été écrit." });
    const keys = new Set(list.map((d) => d && d.key));
    if (!list.length || list.length > MAX_ITEMS || keys.size !== list.length || !list.every((d) => d && KEY_RE.test(d.key) && /^[A-Za-z]{3,40}$/.test(d.itemType || "") && (!d.parentItem || KEY_RE.test(d.parentItem))))
      return json(400, { error: "bad_request", message: `Sélection invalide (entre 1 et ${MAX_ITEMS} notices par envoi).` });

    if (b.action === "revert") return await revert(event, auth, z, b, list);

    const parents = [...new Set(list.map((d) => d.parentItem).filter((k) => k && !keys.has(k)))];
    const [cur, collections] = await Promise.all([readItems(z, [...keys, ...parents], true), collectionKeys(z)]);
    const res = new Map(), objs = [], how = new Map();
    // une notice avant ses pièces jointes, comme Zotero le demande
    [...list].sort((a, c) => (a.parentItem ? 1 : 0) - (c.parentItem ? 1 : 0)).forEach((d) => {
      const now = cur.get(d.key), no = (message) => res.set(d.key, { ok: false, message });
      if (now && !now.deleted) return no("Déjà présente dans Zotero : laissée intacte.");
      if (now) { objs.push({ key: d.key, version: now.version, deleted: 0 }); how.set(d.key, "corbeille"); return; }
      if (d.itemType === "attachment" && /^imported/.test(d.linkMode || "")) return no("Le fichier n'est pas dans la sauvegarde.");
      if (d.parentItem && !(objs.some((o) => o.key === d.parentItem) || (cur.get(d.parentItem) && !cur.get(d.parentItem).deleted))) return no("Sa notice n'est plus dans Zotero : récupérez-la d'abord.");
      objs.push(rebuild(d, collections)); how.set(d.key, "recréée");
    });
    (await writeItems(z, objs)).forEach((v, k) => res.set(k, v.ok ? { ok: true, how: how.get(k) } : v));
    const done = objs.filter((o) => res.get(o.key).ok).map((o) => o.key), n = (w) => done.filter((k) => how.get(k) === w).length;
    if (done.length) await record(event, auth, { action: "restauration", target: done.join(" "), label: done.length + " élément(s) récupéré(s)", detail: `sauvegarde : ${str(b.from, 60)} ; sortis de la corbeille : ${n("corbeille")} ; recréés : ${n("recréée")}` });
    return answer(res);
  } catch (err) {
    console.error("admin-restore :", err && err.message ? err.message : err);
    if (err && err.slow) return json(503, { error: "too_slow", message: TOO_SLOW });
    if (err && err.status === 429) return json(429, { error: "rate_limited", message: "Zotero est surchargé : réessayez dans quelques secondes." });
    if (err && (err.status === 401 || err.status === 403)) return json(502, { error: "zotero_forbidden", message: "Zotero refuse l'accès : la clé API du serveur doit être vérifiée." });
    return json(502, { error: "upstream", message: "L'échange avec Zotero a été interrompu. Comparez à nouveau : la page montrera l'état réel." });
  }
};
exports.__test = { rebuild };
