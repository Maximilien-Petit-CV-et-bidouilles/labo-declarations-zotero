// netlify/functions/public-suivi.js
// JSON public depuis Zotero (sans exposer la clé API côté navigateur)
//
// - Mode "page" si start/limit sont fournis (plus rapide)
// - Mode "all" (par défaut) : récupère tout (pagination interne)
//
// ✅ Optimisation perf : cache HTTP court (60s) pour éviter de re-puller 1500 items à chaque visite
// ✅ Ajout : inclut aussi les items "conferencePaper"

// Garde-fous communs (lib/guard.js) : provenance de la requête et plafond par adresse IP
const { parseTex } = require("./lib/tex");
const { sameSite, limiter } = require("./lib/guard");
const { publicFlags } = require("./lib/dlab");
const { motsDuResume, motsCles } = require("./lib/themes");
const tooMany = limiter(10 * 60 * 1000, 240), PANNE = "Les publications ne peuvent pas être lues pour le moment. Réessayez dans quelques instants.";

exports.handler = async (event) => {
  if (!sameSite(event, event.httpMethod === "POST")) return json(403, { error: "origine_refusee" });
  if (tooMany(event)) return json(429, { error: "rate_limited" });
  try {
    const apiKey = process.env.ZOTERO_API_KEY;
    const libraryType = process.env.ZOTERO_LIBRARY_TYPE; // 'users' ou 'groups'
    const libraryId = process.env.ZOTERO_LIBRARY_ID;

    if (!apiKey || !libraryType || !libraryId) {
      console.error("public-suivi : variables Zotero absentes"); return json(500, { error: "unavailable", message: PANNE });
    }

    const qs = event.queryStringParameters || {};
    const start = qs.start !== undefined ? Math.max(0, parseInt(qs.start, 10) || 0) : null;
    const limit = qs.limit !== undefined ? Math.max(1, Math.min(500, parseInt(qs.limit, 10) || 100)) : null;

    // Mode "page"
    if (Number.isFinite(start) && Number.isFinite(limit)) {
      const { items, hasMore } = await fetchZoteroPage({
        apiKey,
        libraryType,
        libraryId,
        start,
        limit
      });

      const mapped = shape(mapItems(items, libraryType, libraryId), qs);

      return json(200, {
        mode: "page",
        start,
        limit,
        count: mapped.length,
        hasMore,
        items: mapped,
        fetchedAt: new Date().toISOString()
      });
    }

    // Mode "all"
    const all = await fetchAllZoteroItems({ apiKey, libraryType, libraryId });
    const mapped = shape(mapItems(all, libraryType, libraryId), qs);

    return json(200, {
      mode: "all",
      count: mapped.length,
      items: mapped,
      fetchedAt: new Date().toISOString()
    }, qs.fields === "collab" ? 30 : qs.copie === "1" ? 3600 : 0);
  } catch (err) {
    console.error("public-suivi :", err && err.message ? err.message : err); return json(500, { error: "unavailable", message: PANNE });      // jamais le message de Zotero : cette adresse est publique
  }
};

// ---------------- helpers ----------------

function json(statusCode, body, keep) {
  const headers = { "Content-Type": "application/json; charset=utf-8" };
  if (statusCode === 200) {
    // navigateur : 60 s ; cache du CDN Netlify : 30 s (évite de relire toute la bibliothèque Zotero à chaque visite)
    headers["Cache-Control"] = "public, max-age=60";
    // keep (secondes de fraîcheur) : Netlify garde ensuite la réponse 24 h de plus, la sert aussitôt et la renouvelle en arrière-plan.
    // Page Collaborations (?fields=collab), et copie d'attente du Suivi (?copie=1), datée puis remplacée par la demande normale.
    // La demande normale n'en profite pas : une déclaration doit se voir tout de suite dans le Suivi.
    headers["Netlify-CDN-Cache-Control"] = keep ? `public, durable, s-maxage=${keep}, stale-while-revalidate=86400` : "public, s-maxage=30";
  } else {
    headers["Cache-Control"] = "no-store";
  }
  return { statusCode, headers, body: JSON.stringify(body) };
}

const BUDGET = 25000;        // lecture arrêtée au bout de 25 s : la page propose alors de réessayer, au lieu d'attendre la coupure par Netlify
const TYPES_FILTER = "book || bookSection || journalArticle || conferencePaper";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Une page de notices. Seuls les 4 types utiles sont demandés (les pièces jointes et notes sont exclues),
// triés par date d'ajout : l'ordre ne change pas quand une notice est modifiée pendant le chargement.
async function fetchZoteroPage({ apiKey, libraryType, libraryId, start, limit, typed = true, end = Infinity }) {
  const url = new URL(`https://api.zotero.org/${libraryType}/${libraryId}/items`);
  url.searchParams.set("format", "json");
  url.searchParams.set("include", "data");
  url.searchParams.set("start", String(start));
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("sort", "dateAdded");
  url.searchParams.set("direction", "asc");
  if (typed) url.searchParams.set("itemType", TYPES_FILTER);

  let r, text;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (Date.now() >= end) throw new Error("Zotero met trop de temps à répondre");
    r = await fetch(url.toString(), { headers: { "Zotero-API-Key": apiKey, "Zotero-API-Version": "3" }, signal: AbortSignal.timeout(Math.max(1, Math.min(15000, end - Date.now()))) });
    text = await r.text();
    if (r.ok || (r.status !== 429 && r.status < 500)) break;
    const wait = Math.min(5, parseInt(r.headers.get("Retry-After") || r.headers.get("Backoff") || "1", 10) || 1);
    await sleep(wait * 1000);
  }
  if (!r.ok) {
    // filtre de types refusé : on retente une fois sans filtre
    if (typed && r.status === 400) return fetchZoteroPage({ apiKey, libraryType, libraryId, start, limit, typed: false, end });
    throw new Error(`Zotero ${r.status}: ${text.slice(0, 300)}`);
  }

  const items = JSON.parse(text);
  const link = r.headers.get("Link") || "";
  const hasMore = link.includes('rel="next"');
  const total = parseInt(r.headers.get("Total-Results") || "", 10);
  return { items, hasMore, total: Number.isFinite(total) ? total : null, typed };
}

// Toute la bibliothèque : les deux premières pages ensemble (sans attendre le total annoncé par la première), puis les suivantes par groupes de 4
async function fetchAllZoteroItems({ apiKey, libraryType, libraryId }) {
  const MAX_ITEMS = 20000;
  const limit = 100;
  const cfg = { apiKey, libraryType, libraryId, end: Date.now() + BUDGET };

  const ahead = fetchZoteroPage({ ...cfg, start: limit, limit });
  ahead.catch(() => {});                                   // son échec ne compte que si cette page est nécessaire
  const first = await fetchZoteroPage({ ...cfg, start: 0, limit });
  let out = first.items || [];
  if (!first.hasMore || !out.length) return out;
  const second = await ahead;
  out = out.concat(second.items || []);
  if (!second.hasMore) return out;

  if (first.total != null) {
    const starts = [];
    for (let s = 2 * limit; s < Math.min(first.total, MAX_ITEMS); s += limit) starts.push(s);
    const pages = new Array(starts.length);
    let next = 0;
    const worker = async () => {
      while (next < starts.length) {
        const i = next++;
        pages[i] = (await fetchZoteroPage({ ...cfg, start: starts[i], limit, typed: first.typed })).items || [];
      }
    };
    await Promise.all([worker, worker, worker, worker].slice(0, starts.length).map((w) => w()));
    pages.forEach((p) => { out = out.concat(p); });
    return out;
  }

  // total inconnu : lecture page après page
  let start = out.length;
  for (let guard = 0; guard < 500 && out.length < MAX_ITEMS; guard++) {
    const { items, hasMore } = await fetchZoteroPage({ ...cfg, start, limit, typed: first.typed });
    if (!items || !items.length) break;
    out = out.concat(items); start += items.length;
    if (!hasMore) break;
  }
  return out;
}

// Identifiant HAL déjà enregistré : ligne « HAL: hal-123 » dans Extra (import HAL),
// bloc [DLAB] hal_id, ou étiquette HALID:hal-123
function extractHalId(d) {
  const extra = String(d.extra || "");
  let m = extra.match(/^\s*HAL\s*:\s*([A-Za-z0-9_-]+)\s*$/m);
  if (!m) m = extra.match(/^\s*hal_id\s*:\s*([A-Za-z0-9_-]+)\s*$/m);
  if (m) return m[1].replace(/v\d+$/i, "");
  const t = (Array.isArray(d.tags) ? d.tags : []).map((x) => (x && x.tag) || "").find((x) => /^HALID:/i.test(x));
  return t ? t.slice(6).trim().replace(/v\d+$/i, "") : "";
}

// ?fields=collab : version allégée (type, titre, date, auteurs) pour la page Collaborations (≈ 5 fois moins lourd)
function shape(items, qs) {
  if (!qs || qs.fields !== "collab") return items;
  return items.map((i) => ({
    itemType: i.itemType,
    title: i.title,
    date: i.date,
    creators: (i.creators || []).map((c) => ({
      creatorType: c.creatorType || "",
      firstName: c.firstName || "",
      lastName: c.lastName || "",
      ...(c.name ? { name: c.name } : {})
    })),
    key: i.key
  }));
}

function mapItems(zoteroWrappedItems, libraryType, libraryId) {
  return (zoteroWrappedItems || [])
    .map((z) => (z && z.data ? z.data : null))
    .filter(Boolean)
    // ✅ Ajout conferencePaper
    .filter(
      (d) =>
        d.itemType === "book" ||
        d.itemType === "bookSection" ||
        d.itemType === "journalArticle" ||
        d.itemType === "conferencePaper"
    )
    .map((d) => ({
      itemType: d.itemType || "",
      title: d.title || "",
      date: d.date || "",

      bookTitle: d.bookTitle || "",
      publicationTitle: d.publicationTitle || "",
      conferenceName: d.conferenceName || "",

      publisher: d.publisher || "",
      place: d.place || "",
      isbn: d.ISBN || "",
      doi: d.DOI || "",
      volume: d.volume || "",
      issue: d.issue || "",
      pages: d.pages || "",

      // pour l'export X2HAL
      issn: d.ISSN || "",
      language: d.language || "",
      url: d.url || "",
      proceedingsTitle: d.proceedingsTitle || "",
      series: d.series || "",
      tags: motsCles(d.tags),

      creators: Array.isArray(d.creators) ? d.creators : [],
      flags: publicFlags(d.extra || ""),
      tex: parseTex(d.extra || ""),
      // résumé : seulement pour les communications (utile à l'export X2HAL, limite le poids de la réponse)
      abstractNote: d.itemType === "conferencePaper" ? String(d.abstractNote || "").slice(0, 3000) : "",
      mots: motsDuResume(d.abstractNote),

      halId: extractHalId(d),
      zoteroUrl: buildZoteroUrl(libraryType, libraryId, d.key),
      key: d.key || ""
    }));
}

function buildZoteroUrl(libraryType, libraryId, itemKey) {
  if (!libraryType || !libraryId || !itemKey) return "";
  if (libraryType === "groups") {
    return `https://www.zotero.org/groups/${libraryId}/items/${itemKey}`;
  }
  if (libraryType === "users") {
    return `https://www.zotero.org/users/${libraryId}/items/${itemKey}`;
  }
  return "";
}
