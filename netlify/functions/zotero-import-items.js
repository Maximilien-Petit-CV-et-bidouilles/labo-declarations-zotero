// netlify/functions/zotero-import-items.js
// Import par lot : reçoit jusqu'à 20 notices (déjà vérifiées par la page d'import) et les crée dans Zotero.
//   POST { items: [ {pubType,title,authors,date,...,extra} ], token: <32 hex>, hp: "" }
//   → 200 { results: [ {ok:true,key,url} | {ok:true,waiting:true} | {ok:false,error} ... ], created, waiting, failed }
//   uids (facultatif) : un repère de 32 hexa par notice, le même à chaque nouvel essai (voir lib/zotero-create.js)
//   lot, start, ranks (facultatifs) : même import, rang de la première notice ou de chacune (voir lib/attente.js)
//
// Administrateur connecté : ajout direct. Sans connexion : salle d'attente si elle est allumée, ajout direct sinon.
//
// Page ouverte sans connexion (choix du laboratoire) : mêmes garde-fous que la déclaration
// (origine du site, plafond par IP, champ piège, validation stricte) + plafond de notices par envoi
// et clé Zotero fixée d'avance (un renvoi ne crée pas de doublon). Le plafond de l'heure ne concerne pas un administrateur connecté.
const { buildItem } = require("./lib/zotero-item");
const { spend } = require("./lib/budget");
const { text, json, sameSite, limiter, zoteroUrl } = require("./lib/guard");
const attente = require("./lib/attente");
const { zotero } = require("./lib/corrections");
const { createItems } = require("./lib/zotero-create");

const MAX_ITEMS = 20, HEX = /^[0-9a-f]{32}$/;
const MAX_BODY = 400 * 1024;
const MAX_PER_HOUR = 600; // disjoncteur global : au plus 600 notices importées sans connexion par heure, toutes adresses confondues
const tooMany = limiter(10 * 60 * 1000, 60); // 60 envois de 20 notices au plus par 10 min et par IP (un fichier de 500 notices = 25 envois)

exports.handler = async (event, context) => {
  try {
    if (event.httpMethod !== "POST") return text(405, "Méthode non autorisée.");
    if (!sameSite(event, true)) return text(403, "Requête refusée (origine inconnue).");
    if ((event.body || "").length > MAX_BODY) return text(413, "Envoi trop volumineux : réduisez la taille du paquet.");
    let p;
    try { p = JSON.parse(event.body || "{}"); } catch (_) { return text(400, "Requête invalide (JSON illisible)."); }
    if (!p || typeof p !== "object") return text(400, "Requête invalide.");
    if (p.hp) return text(400, "Envoi refusé par la protection anti-robots.");
    if (tooMany(event)) return text(429, "Trop d'envois en peu de temps. Patientez quelques minutes puis reprenez : les notices déjà créées ne seront pas recréées si vous relancez la vérification des doublons.");

    const apiKey = process.env.ZOTERO_API_KEY, libType = process.env.ZOTERO_LIBRARY_TYPE, libId = process.env.ZOTERO_LIBRARY_ID;
    if (!apiKey || !libType || !libId) return text(500, "Configuration Zotero manquante côté serveur.");

    const list = Array.isArray(p.items) ? p.items : [];
    if (!list.length) return text(400, "Aucune notice à importer.");
    if (list.length > MAX_ITEMS) return text(400, `Trop de notices dans un envoi (${MAX_ITEMS} au plus).`);

    const way = await attente.gate(event, context); if (way.error) return way.error;

    // validation locale : seules les notices valides partent chez Zotero
    const results = new Array(list.length);
    const toSend = [], map = [];
    list.forEach((raw, i) => {
      const b = buildItem(raw, { clipAbstract: true });
      if (!b.ok) { results[i] = { ok: false, error: b.error }; return; }
      map.push(i); toSend.push(b.item);
    });

    if (toSend.length) {
      if (!way.auth && !(await spend(event, "import", toSend.length, MAX_PER_HOUR))) return text(429, "Le site a reçu un nombre inhabituel d'imports en peu de temps. Réessayez dans une heure ou contactez l'administrateur.");
      if (way.wait) {
        try { await attente.put(event, { from: "Import", lot: p.lot, start: p.start, ranks: Array.isArray(p.ranks) ? map.map((i) => p.ranks[i]) : null }, toSend); }
        catch (e) { console.error("attente :", e && e.message ? e.message : e); return text(503, "Vos notices n’ont pas pu être enregistrées pour le moment. Réessayez dans un instant."); }
        map.forEach((i) => { results[i] = { ok: true, waiting: true }; });
        return json(200, { results, created: 0, waiting: toSend.length, failed: results.length - toSend.length });
      }
      // repère propre à chaque notice, gardé par la page d'un essai à l'autre : même repère, même clé Zotero, donc jamais deux notices
      const token = HEX.test(String(p.token || "")) ? p.token : require("crypto").randomBytes(16).toString("hex"), uids = Array.isArray(p.uids) ? p.uids : [];
      let made;
      try { made = await createItems(zotero(), map.map((i) => (HEX.test(String(uids[i])) ? uids[i] : `${token}:${i}`)), toSend); }
      catch (e) {
        console.error("import :", e && e.message ? e.message : e);
        if (e && e.status === 403) return text(502, "Zotero refuse l'écriture (clé sans droit d'écriture ?). Prévenez l'administrateur.");
        return text(503, "Zotero n’a pas répondu à temps. Réessayez dans un instant : une notice déjà créée ne le sera pas deux fois.");
      }
      made.forEach((m, j) => { results[map[j]] = m.ok ? { ok: true, key: m.key, url: zoteroUrl(libType, libId, m.key), ...(m.existing ? { existing: true } : {}) } : { ok: false, error: m.error }; });
    }
    const created = results.filter((x) => x && x.ok).length;
    return json(200, { results, created, failed: results.length - created });
  } catch (e) {
    console.error(e);
    return text(500, "Erreur serveur. Réessayez ou prévenez l'administrateur.");
  }
};
