// netlify/functions/suggestions.js
// Page Import : compléments proposés pour des notices déjà dans Zotero (« le CV donne le DOI qui manque »). Sans connexion, comme le formulaire.
//   POST { from:"CV", items:[{ key, set:{ DOI, volume, issue, pages, ISSN, ISBN, publisher } }] }   (50 notices au plus)
//   → { saved, ignored }
// Zotero n'est JAMAIS modifié ici : la proposition attend un administrateur dans « Corrections proposées » (magasin Blobs « suggestions »).
// N'est gardé que ce qui vise une notice existante, du bon type, avec des champs encore vides et des valeurs au format attendu.
const { json, limiter, sameSite } = require("./lib/guard");
const { KEY_RE, cleanSet, taken, wrongType, zotero, readItems, suggestions } = require("./lib/corrections");

const MAX = 50, tooMany = limiter(10 * 60 * 1000, 20);
const FIELDS = ["DOI", "volume", "issue", "pages", "ISSN", "ISBN", "publisher"];
const FROM = ["CV", "CSV", "BibTeX", "HAL", "CSV HAL"];

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "method_not_allowed", message: "Méthode non autorisée." });
  if (!sameSite(event, true)) return json(403, { error: "origine_refusee", message: "Requête refusée (origine inconnue)." });
  if (tooMany(event)) return json(429, { error: "rate_limited", message: "Trop de demandes : réessayez dans quelques minutes." });
  let body; try { body = JSON.parse(event.body || "{}"); } catch (_) { body = null; }
  const list = body && Array.isArray(body.items) ? body.items : [];
  if (!list.length || list.length > MAX) return json(400, { error: "bad_request", message: `Entre 1 et ${MAX} notices par envoi.` });
  const want = new Map();
  list.forEach((i) => {
    const key = String((i && i.key) || ""), set = cleanSet(i && i.set);
    if (KEY_RE.test(key) && set && Object.keys(set).every((f) => FIELDS.includes(f))) want.set(key, set);
  });
  const z = zotero(); if (!z) return json(500, { error: "config", message: "Configuration Zotero incomplète côté serveur." });
  try {
    const cur = want.size ? await readItems(z, [...want.keys()]) : new Map(), st = suggestions.open(event), at = new Date().toISOString();
    const from = FROM.includes(body.from) ? body.from : "import"; let saved = 0;
    for (const [key, set] of want) {
      const d = cur.get(key); if (!d || d.deleted || wrongType(set, d.itemType)) continue;
      taken(d, set).forEach((f) => { delete set[f]; });
      if (!Object.keys(set).length) continue;
      const old = await st.get(key, { type: "json" }).catch(() => null);
      // une valeur déjà proposée n'est jamais remplacée par un envoi suivant : l'administrateur tranche d'abord
      const kept = (old && old.set) || {}, fresh = Object.keys(set).filter((f) => !(f in kept)); saved++;
      if (fresh.length) await st.setJSON(key, { at, from, set: { ...set, ...kept } });
    }
    return json(200, { saved, ignored: list.length - saved });
  } catch (e) {
    console.error("suggestions :", e && e.message ? e.message : e);
    return json(502, { error: "upstream", message: "Les compléments n’ont pas pu être enregistrés : réessayez dans quelques instants." });
  }
};
