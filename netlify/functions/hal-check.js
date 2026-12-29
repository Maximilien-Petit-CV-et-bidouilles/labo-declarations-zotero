// netlify/functions/hal-check.js
// Interroge l'API publique de HAL (sans clé) pour savoir ce qui est déjà déposé.
//   GET  ?mode=collection          : notices de la collection du laboratoire
//   GET  ?mode=author&idhal=&orcid=&idref=&nom=<Prénom Nom|ancien nom> : notices HAL d'un chercheur → { via, docs }
//        par idHAL ; à défaut (ou s'il ne donne rien) par ORCID et IdRef, puis par nom complet. Chaque notice porte son origine (by : id | nom).
//   POST {items:[{k,halId,doi,title}]} : recherche de ces publications dans tout HAL
// Conseils de la documentation HAL : 500 à 1000 lignes par réponse, tri sur docid pour paginer,
// caractères spéciaux Solr échappés ; la casse après /search/ distingue collection (MAJUSCULES) et portail.
const API = "https://api.archives-ouvertes.fr/search/";
const COLLECTION = process.env.HAL_COLLECTION || "LAREQUOI";
const FL = "halId_s,uri_s,doiId_s,title_s,producedDateY_i,docType_s,collCode_s,authLastName_s";

const json = (status, body, cache) => ({
  statusCode: status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": cache || "no-store" },
  body: JSON.stringify(body),
});

const first = (v) => (Array.isArray(v) ? v[0] : v) || "";
// l'adresse d'une notice HAL n'est relayée que si c'est un lien https vers HAL (jamais une chaîne arbitraire)
const safeUri = (v) => {
  try { const u = new URL(String(v || "")); return u.protocol === "https:" && /(^|\.)(hal\.science|archives-ouvertes\.fr|ccsd\.cnrs\.fr|hal\.[a-z0-9-]+\.fr|theses\.hal\.science)$/.test(u.hostname) && !/[\s"'<>]/.test(u.href) ? u.href : ""; } catch (_) { return ""; }
};
const safeYear = (v) => { const n = Number.parseInt(first(v), 10); return Number.isInteger(n) && n > 1000 && n < 3000 ? n : null; };
// autres titres de la notice (français, anglais…) : Zotero n'en a qu'un, pas toujours le premier de HAL
const others = (v) => [...new Set([].concat(v || []).map(String))].slice(1, 6);
const slim = (d) => ({
  id: d.halId_s || "",
  uri: safeUri(d.uri_s),
  doi: String(first(d.doiId_s)).toLowerCase(),
  title: first(d.title_s), ...(others(d.title_s).length ? { titles: others(d.title_s) } : {}),
  year: safeYear(d.producedDateY_i),
  type: d.docType_s || "",
  authors: [].concat(d.authLastName_s || []).map((x) => String(x)).slice(0, 40),
  inColl: [].concat(d.collCode_s || []).some((c) => String(c).toUpperCase() === COLLECTION.toUpperCase()),
});

async function query(path, params, shape = slim) {
  const url = API + path + "?" + new URLSearchParams({ wt: "json", fl: FL, ...params });
  const r = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Error("HAL " + r.status);
  const j = await r.json();
  return { docs: (j.response?.docs || []).map(shape), total: j.response?.numFound || 0 };
}

async function paged(path, q) {
  const rows = 500, all = [];
  for (let start = 0; start < 20000; start += rows) {
    const { docs, total } = await query(path, { q, rows: String(rows), start: String(start), sort: "docid asc" });
    all.push(...docs);
    if (start + rows >= total) break;
  }
  return all;
}

// à l'intérieur de guillemets, seuls " et \ sont à neutraliser
const esc = (s) => String(s).replace(/[\\"]/g, " ");
const idN = (s) => String(s || "").trim().replace(/v\d+$/i, "");

// ── Notices d'un chercheur ──
const words = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length > 1);
const sameName = (a, b) => { const x = words(a).sort().join(" "); return !!x && x === words(b).sort().join(" "); };      // « M. Petit » n'est pas « Maximilien Petit » ; « Marie A. Durand » est « Marie Durand »
const full = (d) => ({ ...slim(d), full: [].concat(d.authFullName_s || []).map(String).slice(0, 60) });
const byAuthor = (q) => query("", { q, fl: FL + ",authFullName_s", rows: "500", sort: "producedDateY_i desc" }, full).then((r) => r.docs.filter((d) => d.id));
async function author({ idhal, orcid, idref, names }) {
  if (idhal) { const docs = await byAuthor('authIdHal_s:"' + idhal + '"'); if (docs.length || (!orcid && !idref && !names.length)) return { via: "idhal", docs: docs.map((d) => ({ ...d, by: "id" })) }; }
  const ext = [orcid && `authORCIDIdExt_s:("${orcid}" OR "https://orcid.org/${orcid}")`, idref && `authIdRefIdExt_s:("${idref}" OR "https://www.idref.fr/${idref}")`].filter(Boolean);
  // un identifiant que HAL ne connaît pas, ou refuse, ne doit pas empêcher la recherche par nom ; le nom, lui, doit aboutir
  const [ids, found] = await Promise.all([Promise.all(ext.map((q) => byAuthor(q).catch((e) => { console.error("hal-check (identifiant) :", e && e.message); return []; }))),
    Promise.all(names.map((n) => byAuthor('authFullName_t:"' + esc(n) + '"').then((l) => l.filter((d) => d.full.some((f) => sameName(f, n))))))]);
  const out = new Map(); ids.flat().forEach((d) => out.set(d.id, { ...d, by: "id" })); found.flat().forEach((d) => { if (!out.has(d.id)) out.set(d.id, { ...d, by: "nom" }); });
  const docs = [...out.values()].sort((a, b) => (b.year || 0) - (a.year || 0)); return { via: docs.some((d) => d.by === "id") ? "identifiant" : "nom", docs };
}

async function lookup(items) {
  const out = {};
  const set = (it, doc, via) => { out[it.k] = { ...doc, via }; };

  // 1. identifiant HAL déjà connu
  const withId = items.filter((i) => idN(i.halId));
  for (let i = 0; i < withId.length; i += 20) {
    const chunk = withId.slice(i, i + 20);
    const { docs } = await query("", { q: "halId_s:(" + chunk.map((c) => '"' + esc(idN(c.halId)) + '"').join(" OR ") + ")", rows: "100" });
    const by = new Map(docs.map((d) => [d.id.toLowerCase(), d]));
    chunk.forEach((c) => { const d = by.get(idN(c.halId).toLowerCase()); if (d) set(c, d, "id"); });
  }
  // 2. DOI
  const withDoi = items.filter((i) => !out[i.k] && i.doi);
  for (let i = 0; i < withDoi.length; i += 20) {
    const chunk = withDoi.slice(i, i + 20);
    const { docs } = await query("", { q: "doiId_s:(" + chunk.map((c) => '"' + esc(c.doi) + '"').join(" OR ") + ")", rows: "100" });
    const by = new Map(docs.map((d) => [d.doi, d]));
    chunk.forEach((c) => { const d = by.get(c.doi); if (d) set(c, d, "doi"); });
  }
  // 3. titre : début du titre en phrase, avec une tolérance de proximité (syntaxe "..."~2 de la documentation)
  const todo = items.filter((i) => !out[i.k] && i.title);
  for (let i = 0; i < todo.length; i += 5) {
    await Promise.all(todo.slice(i, i + 5).map(async (it) => {
      const phrase = esc(it.title).split(/\s+/).slice(0, 10).join(" ");
      try {
        const { docs } = await query("", { q: 'title_t:"' + phrase + '"~2', rows: "10" });
        if (docs.length) out[it.k] = { via: "title", candidates: docs };
      } catch (e) { out[it.k] = { via: "error" }; }   // HAL n'a pas répondu : on le signale (le client affichera « non vérifiée », jamais « à déposer »)
    }));
  }
  return out;
}

// Garde-fous communs (lib/guard.js) : provenance de la requête et plafond par adresse IP
const { sameSite, limiter } = require("./lib/guard");
const tooMany = limiter(10 * 60 * 1000, 240);

exports.handler = async (event) => {
  if (!sameSite(event, event.httpMethod === "POST")) return json(403, { error: "origine_refusee" });
  if (tooMany(event)) return json(429, { error: "rate_limited" });
  try {
    if (event.httpMethod === "POST") {
      const items = (JSON.parse(event.body || "{}").items || []).slice(0, 60).map((i) => ({
        k: String(i.k || ""), halId: String(i.halId || ""), doi: String(i.doi || "").toLowerCase().trim(), title: String(i.title || ""),
      }));
      return json(200, { matches: await lookup(items) });
    }
    const qs = event.queryStringParameters || {};
    if (qs.mode === "author") {
      const get = (k, re) => { const v = String(qs[k] || "").trim(); return !v ? "" : re.test(v) ? v : null; };
      const o = { idhal: get("idhal", /^[A-Za-z0-9._-]{2,80}$/), orcid: get("orcid", /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/), idref: get("idref", /^\d{8}[\dX]$/) };
      if (Object.values(o).includes(null)) return json(400, { error: "identifiant invalide" });
      o.names = String(qs.nom || "").split("|").map((n) => n.trim()).filter((n) => /^[\p{L}\p{M} .'’-]{4,80}$/u.test(n) && words(n).length >= 2).slice(0, 5);
      if (!o.idhal && !o.orcid && !o.idref && !o.names.length) return json(400, { error: "chercheur inconnu" });
      return json(200, await author(o), "public, max-age=300");
    }
    return json(200, { docs: await paged(COLLECTION + "/", "*:*") }, "public, max-age=300");
  } catch (e) {
    return json(502, { error: "HAL indisponible" });
  }
};
