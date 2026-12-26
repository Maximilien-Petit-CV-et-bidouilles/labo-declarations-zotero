// netlify/functions/sherpa-check.js
// Politique d'un éditeur sur le dépôt en archive ouverte, via l'API v2 de Sherpa Romeo.
//   GET ?issn=1234-5678&title=Titre de la revue
// Nécessite la variable d'environnement SHERPA_API_KEY (clé gratuite : compte sur v2.sherpa.ac.uk).
const BASE = "https://v2.sherpa.ac.uk/cgi/retrieve_by_id";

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
    url: item.id ? "https://v2.sherpa.ac.uk/id/publication/" + item.id : "https://v2.sherpa.ac.uk/romeo/",
    prohibited: policies.some((p) => p.open_access_prohibited === "yes"),
    paths,
  };
}

exports.handler = async (event) => {
  const key = process.env.SHERPA_API_KEY;
  if (!key) return json(503, { error: "no_key" });
  const qs = event.queryStringParameters || {};
  const issn = String(qs.issn || "").trim().toUpperCase();
  const title = String(qs.title || "").trim().slice(0, 200);
  const ids = [];
  if (/^\d{4}-?\d{3}[\dX]$/.test(issn)) ids.push(issn.replace(/^(\d{4})-?/, "$1-"));
  if (title) ids.push(title);
  try {
    for (const id of ids) {
      const url = BASE + "?" + new URLSearchParams({ "item-type": "publication", "api-key": key, format: "Json", identifier: id });
      const r = await fetch(url, { headers: { Accept: "application/json" } });
      if (!r.ok) continue;
      const j = await r.json();
      if (j.items && j.items.length) return json(200, compact(j.items[0]), "public, max-age=86400");
    }
    return json(200, { found: false }, "public, max-age=3600");
  } catch (e) {
    return json(502, { error: "sherpa_unavailable" });
  }
};
