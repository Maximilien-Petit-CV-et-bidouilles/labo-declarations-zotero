// netlify/functions/revues-mirabel.js
// Informations sur des revues, d'après l'API publique de Mir@bel (https://reseau-mirabel.info/api, Licence Ouverte, sans clé). Lecture seule.
//   GET ?issn=1234-5678,…  (100 au plus)   ou   ?titres=Nom A|Nom B  (20 au plus, pour les revues sans ISSN connu)
//   → { journals: [ { id, title, sigle, from, to, publishers, peer, url, issns:[{n,status,support}], access:[{name,url,from,to,free,embargo}], next } ] }
// Une revue absente de Mir@bel n'apparaît pas : ce n'est pas une erreur. Réponse gardée 7 jours par le réseau de Netlify.
const { sameSite, limiter } = require("./lib/guard");
const { issnOk, sameName } = require("../../assets/revues-core.js");

const API = "https://reseau-mirabel.info/api";
const tooMany = limiter(10 * 60 * 1000, 60);
const json = (statusCode, body, cached) => ({
  statusCode,
  headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": cached ? "public, max-age=3600" : "no-store" },
    cached ? { "Netlify-CDN-Cache-Control": "public, max-age=604800, stale-while-revalidate=604800", "Netlify-Vary": "query=issn|titres" } : {}),
  body: JSON.stringify(body),
});

const cut = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
const web = (v) => (/^https?:\/\//i.test(String(v || "")) ? cut(v, 500) : "");
const year = (v) => +((String(v || "").match(/^(\d{4})/) || [0, 0])[1]) || 0;

async function get(path, params) {
  const r = await fetch(API + path + "?" + new URLSearchParams(params), { headers: { Accept: "application/json", "User-Agent": "labo-declarations-zotero (LAREQUOI, UVSQ)" }, signal: AbortSignal.timeout(7000) });
  if (r.status === 400 || r.status === 404) return null;            // critère refusé ou rien trouvé
  if (!r.ok) throw new Error("Mir@bel " + r.status);
  const d = await r.json();
  return Array.isArray(d) ? d : [];
}
// Un seul ISSN refusé ne doit pas faire perdre tout le lot : on coupe le lot en deux jusqu'à l'isoler (profondeur bornée)
async function byIssn(path, list, depth) {
  if (!list.length) return [];
  const d = await get(path, { issn: list.join(",") });
  if (d) return d;
  if (list.length === 1 || (depth || 0) >= 4) return [];
  const mid = Math.ceil(list.length / 2);
  const two = await Promise.all([byIssn(path, list.slice(0, mid), (depth || 0) + 1), byIssn(path, list.slice(mid), (depth || 0) + 1)]);
  return two.flat();
}

function compact(t, access, next) {
  const ev = t.evaluation_par_pairs || {};
  return {
    id: t.id, title: cut([t.prefixe, t.titre].filter(Boolean).join(""), 300), sigle: cut(t.sigle, 60), from: year(t.datedebut), to: year(t.datefin),
    publishers: (Array.isArray(t.editeurs) ? t.editeurs : []).slice(0, 5).map((e) => cut(e, 150)),
    peer: ev.statut === true ? ((ev.evaluation || []).includes("OuiDoubleAveugle") ? "double" : (ev.evaluation || []).includes("OuiSimpleAveugle") ? "simple" : "oui") : ev.statut === false ? "non" : "",
    url: web(t.url_revue_mirabel),
    issns: (Array.isArray(t.issns) ? t.issns : []).filter((i) => i && issnOk(i.issn)).map((i) => ({ n: String(i.issn).toUpperCase(), status: cut(i.statut, 30), support: cut(i.support, 20) })),
    access: access.filter((a) => a.titreid === t.id && a.contenu === "Intégral")
      .map((a) => ({ name: cut(a.ressource, 100), url: web(a.url), from: year(a.datedebut), to: year(a.datefin), free: a.diffusion === "libre", embargo: cut(a.embargoinfo, 20) })),
    next: next ? { title: cut(next.titre, 300), issns: (next.issns || []).map((i) => i && i.issn).filter(issnOk) } : null,
  };
}

exports.handler = async (event) => {
  if (event.httpMethod && event.httpMethod !== "GET") return json(405, { error: "method_not_allowed" });
  if (!sameSite(event)) return json(403, { error: "origine_refusee" });
  if (tooMany(event)) return json(429, { error: "rate_limited" });
  const qs = event.queryStringParameters || {};
  const issns = [...new Set(String(qs.issn || "").toUpperCase().split(",").map((s) => s.trim()).filter((s) => /^\d{4}-\d{3}[\dX]$/.test(s) && issnOk(s)))].slice(0, 100);
  // « % » est un joker chez Mir@bel : retiré de la saisie
  const titres = [...new Set(String(qs.titres || "").split("|").map((s) => s.replace(/%/g, " ").replace(/\s+/g, " ").trim().slice(0, 120)).filter((s) => s.length >= 4))].slice(0, 20);
  if (!issns.length && !titres.length) return json(400, { error: "bad_request" });
  try {
    let titles = await byIssn("/titres", issns);
    for (let i = 0; i < titres.length; i += 5) {
      const got = await Promise.all(titres.slice(i, i + 5).map(async (t) => {
        const exact = ((await get("/titres", { titre: t })) || []).filter((x) => sameName(t, x.titre, x.sigle));
        if (exact.length) return exact;
        // la ponctuation varie d'une base à l'autre (« Hermès, La Revue » / « Hermès. La Revue ») : remplacée par un joker
        const wide = t.length >= 8 ? ((await get("/titres", { titre: "%" + t.replace(/[^\p{L}\p{N}]+/gu, "%") + "%" })) || []).filter((x) => sameName(t, x.titre, x.sigle)) : [];
        return new Set(wide.map((x) => x.revueid)).size === 1 ? wide : [];   // plusieurs revues possibles : on ne devine pas
      }));
      titles = titles.concat(got.flat());
    }
    titles = [...new Map(titles.filter((t) => t && t.id).map((t) => [t.id, t])).values()];
    const all = [...new Set(titles.flatMap((t) => (t.issns || []).map((i) => i && i.issn).filter(issnOk)))];
    const nextIds = [...new Set(titles.map((t) => t.obsoletepar).filter(Number.isInteger))].slice(0, 100);
    // compléments facultatifs : sans eux, la réponse reste utile (mais elle n'est alors pas gardée en mémoire)
    let partial = false; const soft = (p) => p.catch((e) => { partial = true; console.error("revues-mirabel :", e.message); return []; });
    const [access, nexts] = await Promise.all([
      soft(all.length <= 100 ? byIssn("/acces/titres", all) : Promise.all([byIssn("/acces/titres", all.slice(0, 100)), byIssn("/acces/titres", all.slice(100, 200)), byIssn("/acces/titres", all.slice(200, 300))]).then((x) => x.flat())),
      soft(nextIds.length ? get("/titres", { id: nextIds.join(",") }).then((d) => d || []) : Promise.resolve([])),
    ]);
    const nextBy = new Map(nexts.map((n) => [n.id, n]));
    return json(200, { source: "Mir@bel, Licence Ouverte", journals: titles.map((t) => compact(t, access, nextBy.get(t.obsoletepar))) }, !partial);
  } catch (e) {
    console.error("revues-mirabel :", e && e.message ? e.message : e);
    return json(502, { error: "mirabel_unavailable" });
  }
};
