// netlify/functions/check-doublon.js
// Cherche dans la bibliothèque Zotero du laboratoire les notices qui ressemblent à une publication
// en cours de déclaration.   GET ?doi=10.xxxx/yyy&title=Titre complet[&type=conferencePaper]
// (type : facultatif, limite la recherche à un type de notice ; sinon tous les types sauf pièces jointes)
//   POST { items:[{ title, doi }] } (500 au plus, page Import) → { waiting:[vrai|faux…] } : déjà envoyée, en attente de validation ? Zotero n'est pas interrogé.
// Les notices de la salle d'attente (lib/attente.js) sont ajoutées aux réponses avec waiting:true, sans clé ni nom de déclarant.
// Ne renvoie que : clé, titre, DOI, année, type. La comparaison fine des titres est faite par la page.
const json = (status, obj) => ({ statusCode: status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, body: JSON.stringify(obj) });

const STOP = new Set(["the", "and", "les", "des", "une", "dans", "pour", "avec", "sur", "par", "that", "for", "from", "with", "aux", "est", "son", "ses", "and"]);
const words = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !STOP.has(w));

async function zq(base, headers, params) {
  const r = await fetch(base + "?" + new URLSearchParams({ format: "json", limit: "15", itemType: "-attachment", ...params }), { headers, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error("zotero " + r.status);
  return r.json();
}

// Garde-fous communs (lib/guard.js) : provenance de la requête et plafond par adresse IP
const { sameSite, limiter } = require("./lib/guard");
const attente = require("./lib/attente");
const tooMany = limiter(10 * 60 * 1000, 120);
const cut = (v, n) => String(v == null ? "" : v).trim().slice(0, n);

exports.handler = async (event) => {
  if (!sameSite(event, event.httpMethod === "POST")) return json(403, { error: "origine_refusee" });
  if (tooMany(event)) return json(429, { error: "rate_limited" });
  if (event.httpMethod === "POST") {
    let b; try { b = JSON.parse(event.body || "{}"); } catch (_) { b = null; }
    const l = b && Array.isArray(b.items) ? b.items : []; if (!l.length || l.length > 500) return json(400, { error: "bad_request" });
    try { return json(200, { waiting: (await attente.similar(event, l.map((x) => ({ title: cut(x && x.title, 500), doi: cut(x && x.doi, 200) })))).map((x) => x.length > 0) }); }
    catch (e) { console.error("check-doublon (attente) :", e && e.message); return json(502, { error: "unavailable" }); }
  }
  const apiKey = process.env.ZOTERO_API_KEY, libType = process.env.ZOTERO_LIBRARY_TYPE, libId = process.env.ZOTERO_LIBRARY_ID;
  if (!apiKey || !libType || !libId) return json(500, { error: "config" });
  const qs = event.queryStringParameters || {};
  const doi = String(qs.doi || "").trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "").slice(0, 200);
  const title = String(qs.title || "").trim().slice(0, 500);
  const type = ["conferencePaper", "journalArticle", "book", "bookSection"].includes(qs.type) ? qs.type : "";
  const base = `https://api.zotero.org/${libType}/${libId}/items`;
  const headers = { "Zotero-API-Key": apiKey, "Zotero-API-Version": "3" };
  const found = new Map();
  const zurl = (k) => (libType === "groups" ? `https://www.zotero.org/groups/${libId}/items/${k}` : `https://www.zotero.org/users/${libId}/items/${k}`);
  const add = (list) => (list || []).forEach((it) => {
    const d = it.data || {};
    if (!d.key || !d.title) return;
    found.set(d.key, { key: d.key, title: d.title, doi: String(d.DOI || "").toLowerCase(), year: (String(d.date || "").match(/(19|20)\d\d/) || [""])[0], type: d.itemType, url: zurl(d.key) });
  });
  try {
    const jobs = [];
    const only = type ? { itemType: type } : {};
    if (/^10\.\d{4,9}\//.test(doi)) jobs.push(zq(base, headers, { q: doi, qmode: "everything", ...only }).then(add));
    const w = words(title).slice(0, 5);
    if (w.length >= 2) jobs.push(zq(base, headers, { q: w.join(" "), qmode: "titleCreatorYear", ...only }).then(add));
    // salle d'attente illisible : la recherche dans Zotero suffit
    const queued = attente.similar(event, [{ title, doi, type }]).then((x) => x[0], (e) => { console.error("check-doublon (attente) :", e && e.message); return []; });
    await Promise.all(jobs);
    return json(200, { items: [...found.values()].slice(0, 30).concat((await queued).map((x) => ({ key: "", url: "", waiting: true, ...x }))), doiSearched: /^10\.\d{4,9}\//.test(doi) });
  } catch (e) {
    return json(502, { error: "zotero_unavailable" });
  }
};
