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
// Réponse : 200 + JSON {ok:true, key, url} si Zotero a réellement créé la notice ;
// sinon un code d'erreur et un message en français (texte simple, lu tel quel par les pages).
const crypto = require("crypto");
const { text, json, sameSite, limiter, zoteroUrl } = require("./lib/guard");
const { s, sanitizeExtra } = require("./lib/zotero-item");
const { spend } = require("./lib/budget");

const TYPES = ["book", "bookSection", "journalArticle", "conferencePaper"];
const MAX_BODY = 60 * 1024;
const tooMany = limiter(10 * 60 * 1000, 30); // tout un labo derrière la même IP universitaire doit pouvoir déclarer
const MAX_PER_HOUR = 100; // disjoncteur global : au plus 100 notices créées par heure, toutes adresses confondues

exports.handler = async (event) => {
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
    if (p.hp) return text(400, "Envoi refusé par la protection anti-robots. Rechargez la page et réessayez ; si le problème persiste, contactez l'administrateur.");

    if (tooMany(event)) return text(429, "Trop d'envois en peu de temps. Réessayez dans quelques minutes.");

    const apiKey = process.env.ZOTERO_API_KEY;
    const libType = process.env.ZOTERO_LIBRARY_TYPE; // "users" ou "groups"
    const libId = process.env.ZOTERO_LIBRARY_ID;
    if (!apiKey || !libType || !libId) return text(500, "Configuration Zotero manquante côté serveur.");

    if (!TYPES.includes(p.pubType)) return text(400, "Type de publication inconnu.");

    const title = s(p.title, 500);
    if (!title) return text(400, "Le titre est obligatoire.");

    const rawAuthors = Array.isArray(p.authors) ? p.authors.slice(0, 100) : [];
    const creators = rawAuthors
      .map((a) => ({ creatorType: "author", firstName: s(a && a.firstName, 100), lastName: s(a && a.lastName, 100) }))
      .filter((a) => a.firstName || a.lastName);
    if (!creators.some((a) => a.lastName)) return text(400, "Au moins un auteur avec un nom est obligatoire.");

    const tags = (Array.isArray(p.tags) ? p.tags : []).slice(0, 30).map((t) => s(t, 100)).filter(Boolean).map((tag) => ({ tag }));
    const common = {
      title,
      creators,
      date: s(p.date, 40),
      language: s(p.language, 20),
      abstractNote: s(p.abstract, 5000),
      extra: sanitizeExtra(s(p.extra, 20000), 4000),
      tags,
    };

    let item;
    if (p.pubType === "book") {
      item = { itemType: "book", ...common, publisher: s(p.publisher, 200), place: s(p.place, 200), ISBN: s(p.isbn, 40) };
    } else if (p.pubType === "bookSection") {
      item = {
        itemType: "bookSection", ...common,
        bookTitle: s(p.bookTitle, 500), series: s(p.series, 200), seriesNumber: s(p.seriesNumber, 40),
        volume: s(p.volume, 40), edition: s(p.edition, 100), publisher: s(p.publisher, 200), place: s(p.place, 200),
        pages: s(p.pages, 60), ISBN: s(p.isbn, 40),
      };
    } else if (p.pubType === "journalArticle") {
      item = {
        itemType: "journalArticle", ...common,
        publicationTitle: s(p.publication, 300), volume: s(p.articleVolume, 40), issue: s(p.articleIssue, 40),
        pages: s(p.articlePages, 60), DOI: s(p.doi, 200), ISSN: s(p.issn, 20), publisher: s(p.publisher, 200), place: s(p.place, 200),
      };
    } else {
      item = { itemType: "conferencePaper", ...common, conferenceName: s(p.conferenceName, 300), proceedingsTitle: s(p.proceedingsTitle, 300), publisher: s(p.publisher, 200), place: s(p.place, 200), pages: s(p.pages, 60) };
    }

    if (!(await spend(event, "create", 1, MAX_PER_HOUR))) return text(429, "Le site a reçu un nombre inhabituel de déclarations en peu de temps. Réessayez dans une heure ou contactez l'administrateur.");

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
      return text(422, "Zotero a refusé la notice : " + s(body.failed["0"].message || "motif inconnu", 200));
    }
    console.error("Réponse Zotero inattendue", r.status, raw.slice(0, 300));
    if (r.status === 403) return text(502, "Zotero refuse l'écriture (clé sans droit d'écriture ?). Prévenez l'administrateur.");
    if (r.status === 429 || r.status >= 500) return text(503, "Zotero est momentanément indisponible. Réessayez dans un instant.");
    return text(502, "Réponse inattendue de Zotero (code " + r.status + ").");
  } catch (e) {
    console.error(e);
    return text(500, "Erreur serveur. Réessayez ou prévenez l'administrateur.");
  }
};
