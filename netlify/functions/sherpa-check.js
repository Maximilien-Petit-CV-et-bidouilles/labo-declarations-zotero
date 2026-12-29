// netlify/functions/sherpa-check.js
// Politique d'un éditeur sur le dépôt en archive ouverte, via l'API Open Policy Finder (Jisc),
// qui a remplacé Sherpa Romeo. Même format de réponse que l'ancienne API v2.
//   GET ?issn=1234-5678&title=Titre de la revue
// Variable d'environnement : OPF_API_KEY (ou SHERPA_API_KEY, ancien nom, accepté). La clé est envoyée
// dans l'en-tête x-api-key.
const BASE = process.env.OPF_API_URL || "https://api.openpolicyfinder.jisc.ac.uk/retrieve_by_id";
const SITE = "https://openpolicyfinder.jisc.ac.uk/";

const json = (status, body, cache) => ({
  statusCode: status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": cache || "no-store" },
  body: JSON.stringify(body),
});

// certains champs sont une chaîne, d'autres un tableau d'objets {name|title, ...}
const text = (v, k) => (typeof v === "string" ? v : Array.isArray(v) ? (typeof v[0] === "string" ? v[0] : v[0]?.[k]) || "" : v?.[k] || "");
const months = (e) => {
  if (!e || !e.amount) return 0;
  const u = String(e.units || "months");
  return Math.ceil(u.startsWith("day") ? e.amount / 30 : u.startsWith("week") ? e.amount / 4.3 : u.startsWith("year") ? e.amount * 12 : e.amount);
};

function compact(item) {
  const policies = Array.isArray(item.publisher_policy) ? item.publisher_policy : [];
  const paths = [];
  policies.forEach((p) => (p.permitted_oa || []).forEach((o) => paths.push({
    versions: o.article_version || [],
    locations: o.location?.location || [],
    embargoMonths: months(o.embargo),
    fee: o.additional_oa_fee === "yes",
    conditions: o.conditions || [],
    licenses: (o.license || []).map((l) => l.license).filter(Boolean),
    prerequisites: o.prerequisites?.prerequisites || [],
  })));
  return {
    found: true,
    title: text(item.title, "title"),
    publisher: text(item.publishers?.[0]?.publisher?.name, "name"),
    url: SITE,
    prohibited: policies.some((p) => p.open_access_prohibited === "yes"),
    paths,
  };
}

// Garde-fous communs (lib/guard.js) : provenance de la requête et plafond par adresse IP
const { sameSite, limiter } = require("./lib/guard");
const tooMany = limiter(10 * 60 * 1000, 120);

exports.handler = async (event) => {
  if (!sameSite(event, event.httpMethod === "POST")) return json(403, { error: "origine_refusee" });
  if (tooMany(event)) return json(429, { error: "rate_limited" });
  const key = process.env.OPF_API_KEY || process.env.SHERPA_API_KEY;
  if (!key) return json(503, { error: "no_key" });
  const qs = event.queryStringParameters || {};
  const issn = String(qs.issn || "").trim().toUpperCase();
  const title = String(qs.title || "").trim().slice(0, 200);
  const ids = [];
  if (/^\d{4}-?\d{3}[\dX]$/.test(issn)) ids.push(issn.replace(/^(\d{4})-?/, "$1-"));
  if (title) ids.push(title);
  let down = 0;
  try {
    for (const id of ids) {
      const url = BASE + "?" + new URLSearchParams({ "item-type": "publication", format: "Json", identifier: id });
      const r = await fetch(url, { headers: { Accept: "application/json", "x-api-key": key }, signal: AbortSignal.timeout(8000) });
      if (r.status === 401 || r.status === 403) return json(502, { error: "bad_key" });
      if (!r.ok) { if (r.status !== 404) down = r.status; continue; }
      const j = await r.json();
      if (j.items && j.items.length) return json(200, compact(j.items[0]), "public, max-age=86400");
    }
    // service en panne ou surchargé : ce n'est pas « revue introuvable », et la réponse n'est pas gardée
    if (down) { console.error("sherpa-check : réponse", down); return json(502, { error: "sherpa_unavailable" }); }
    return json(200, { found: false }, "public, max-age=3600");
  } catch (e) {
    return json(502, { error: "sherpa_unavailable" });
  }
};
