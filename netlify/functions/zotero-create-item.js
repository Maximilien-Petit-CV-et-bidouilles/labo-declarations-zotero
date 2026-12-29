// netlify/functions/zotero-create-item.js
// Crée une notice dans la bibliothèque Zotero du laboratoire.
//
// Le formulaire reste LIBRE d'accès (pas de connexion exigée). Pour limiter les abus sans compte :
//  - champ piège (honeypot) invisible : un robot le remplit, une personne non ;
//  - requête acceptée seulement depuis le site lui-même (en-tête Origin) ;
//  - plafond d'envois par adresse IP (mémoire de l'instance : protection de base, pas absolue) ;
//  - validation stricte du type, des longueurs et des champs obligatoires ;
//  - jeton d'écriture Zotero : un renvoi accidentel ne crée pas de doublon.
//
// Administrateur connecté : ajout direct. Sans connexion : salle d'attente si elle est allumée (réponse {ok:true, waiting:true}), ajout direct sinon.
//
// Réponse : 200 + JSON {ok:true, key, url} si Zotero a réellement créé la notice ;
// sinon un code d'erreur et un message en français (texte simple, lu tel quel par les pages).
const crypto = require("crypto");
const { text, json, sameSite, limiter, zoteroUrl } = require("./lib/guard");
const { s, TYPES, buildItem } = require("./lib/zotero-item");
const { spend } = require("./lib/budget");
const attente = require("./lib/attente");

const MAX_BODY = 60 * 1024;
const tooMany = limiter(10 * 60 * 1000, 30); // tout un labo derrière la même IP universitaire doit pouvoir déclarer
const MAX_PER_HOUR = 100; // disjoncteur global : au plus 100 notices créées sans connexion par heure, toutes adresses confondues

exports.handler = async (event, context) => {
  try {
    if (event.httpMethod !== "POST") return text(405, "Méthode non autorisée.");
    if (!sameSite(event, true)) return text(403, "Requête refusée (origine inconnue).");
    if ((event.body || "").length > MAX_BODY) return text(413, "Envoi trop volumineux.");

    let p;
    try { p = JSON.parse(event.body || "{}"); } catch (_) { return text(400, "Requête invalide (JSON illisible)."); }
    if (!p || typeof p !== "object") return text(400, "Requête invalide.");

    // Champ piège (nom neutre, invisible pour les personnes). S'il est rempli, on refuse clairement :
    // un robot est arrêté, et une personne dont le navigateur l'aurait rempli automatiquement le sait
    // au lieu de croire que sa déclaration a été enregistrée.
    if (p.hp) return text(400, "Envoi refusé par la protection anti-robots. Rechargez la page et réessayez ; si le problème persiste, contactez l'administrateur.");

    if (tooMany(event)) return text(429, "Trop d'envois en peu de temps. Réessayez dans quelques minutes.");

    const apiKey = process.env.ZOTERO_API_KEY;
    const libType = process.env.ZOTERO_LIBRARY_TYPE; // "users" ou "groups"
    const libId = process.env.ZOTERO_LIBRARY_ID;
    if (!apiKey || !libType || !libId) return text(500, "Configuration Zotero manquante côté serveur.");

    if (!TYPES.includes(p.pubType)) return text(400, "Type de publication inconnu.");

    const way = await attente.gate(event, context); if (way.error) return way.error;

    // même construction que l'import (lib/zotero-item.js) : longueurs, dates, auteurs et champ Extra y sont contrôlés
    const built = buildItem(p);
    if (!built.ok) return text(400, built.error);
    const item = built.item;

    if (!way.auth && !(await spend(event, "create", 1, MAX_PER_HOUR))) return text(429, "Le site a reçu un nombre inhabituel de déclarations en peu de temps. Réessayez dans une heure ou contactez l'administrateur.");

    if (way.wait) {
      try { await attente.put(event, { from: p.pubType === "conferencePaper" ? "Conférence" : "Publication", lot: p.lot, start: p.start }, [item]); }
      catch (e) { console.error("attente :", e && e.message ? e.message : e); return text(503, "Votre déclaration n’a pas pu être enregistrée pour le moment. Réessayez dans un instant."); }
      return json(200, { ok: true, waiting: true });
    }

    const r = await fetch(`https://api.zotero.org/${libType}/${libId}/items`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Zotero-API-Key": apiKey,
        "Zotero-API-Version": "3",
        // jeton fourni par le formulaire : le même jeton ne crée jamais deux notices
        "Zotero-Write-Token": /^[0-9a-f]{32}$/.test(String(p.token || "")) ? p.token : crypto.randomBytes(16).toString("hex"),
      },
      body: JSON.stringify([item]), signal: AbortSignal.timeout(12000) });
    const raw = await r.text();

    // Zotero répond souvent 200 même quand une notice est refusée : on lit le détail.
    let body = null;
    try { body = JSON.parse(raw); } catch (_) {}
    if (r.ok && body && body.successful && body.successful["0"]) {
      const key = body.successful["0"].key || "";
      return json(200, { ok: true, key, url: zoteroUrl(libType, libId, key) });
    }
    if (r.ok && body && body.unchanged && Object.keys(body.unchanged).length) {
      return json(200, { ok: true, key: "", url: "", unchanged: true });
    }
    if (body && body.failed && body.failed["0"]) {
      console.error("Zotero a refusé la notice :", JSON.stringify(body.failed["0"]));
      return text(422, "Zotero a refusé la notice. Vérifiez les champs remplis, puis réessayez ; si le refus persiste, prévenez l'administrateur.");
    }
    console.error("Réponse Zotero inattendue", r.status, raw.slice(0, 300));
    if (r.status === 412) return text(409, "Cette déclaration a déjà été envoyée : vérifiez qu'elle figure dans le Suivi avant de recommencer.");
    if (r.status === 403) return text(502, "Zotero refuse l'écriture (clé sans droit d'écriture ?). Prévenez l'administrateur.");
    if (r.status === 429 || r.status >= 500) return text(503, "Zotero est momentanément indisponible. Réessayez dans un instant.");
    return text(502, "Zotero ne répond pas comme prévu. Réessayez dans quelques instants ; si le problème persiste, prévenez l'administrateur.");
  } catch (e) {
    console.error(e);
    return text(500, "Erreur serveur. Réessayez ou prévenez l'administrateur.");
  }
};
