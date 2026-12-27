// netlify/functions/theses.js
// Thèses du laboratoire, d'après l'API publique de theses.fr (Abes, Licence Ouverte 2.0, sans clé). Lecture seule, page publique « Thèses ».
//   GET → { theses:[{ id, title, year, start, status, author, directors:[{ ppn, nom, prenom }], etab, school, lab, labName }], known, total, complete }
// Deux recherches réunies : thèses dirigées par un chercheur de la liste (par IdRef, donc sans homonymes), et thèses rattachées au LAREQUOI.
// Réponse gardée un jour par le réseau de Netlify : un IdRef ajouté dans l'Admin se voit donc le lendemain.
const { sameSite, limiter } = require("./lib/guard");
const { publicList } = require("./lib/chercheurs");

const API = "https://theses.fr/api/v1/theses/recherche/";
const LAB_PPN = "06991298X";                         // IdRef du LAREQUOI (« Laboratoire de recherche en management », Guyancourt)
const PAGE = 500, MAX_PAGES = 6, PPN = /^\d{8}[\dX]$/;
const tooMany = limiter(10 * 60 * 1000, 60);
const json = (statusCode, body, cached) => ({
  statusCode,
  headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": cached ? "public, max-age=600" : "no-store" },
    cached ? { "Netlify-CDN-Cache-Control": "public, max-age=86400, stale-while-revalidate=604800", "Netlify-Vary": "query=v" } : {}),
  body: JSON.stringify(body),
});

const cut = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
const yearOf = (d) => +((String(d || "").match(/(?:^|\/)((?:19|20)\d{2})(?:$|-)/) || [0, 0])[1]) || 0;      // « 04/09/2026 » ou « 2026-09-04 »
const bare = (v) => cut(String(v || "").replace(/\s*\([^()]*\)\s*$/, ""), 200);                              // sans « (Guyancourt, Yvelines ; 1998-…) »
const isLab = (p) => p.ppn === LAB_PPN || /larequoi/i.test(p.nom || "");

function compact(t) {
  const id = String((t && t.id) || "");
  if (!/^(s\d{1,9}|\d{4}[0-9A-Z]{8})$/.test(id) || !["soutenue", "enCours"].includes(t.status)) return null;
  const done = t.status === "soutenue";
  const labs = (t.partenairesDeRecherche || []).filter((p) => p && (p.type === "Laboratoire" || isLab(p)));
  const a = (t.auteurs || [])[0] || {};
  return {
    id, title: cut(t.titrePrincipal, 600).replace(/(^|\s)([ldnsjcmt]|qu)['’] (?=\S)/gi, "$1$2’"),   // « L' intégration »
    status: done ? "soutenue" : "enCours",
    year: done ? yearOf(t.dateSoutenance) : 0, start: yearOf(t.datePremiereInscriptionDoctorat),
    author: { nom: cut(a.nom, 100), prenom: cut(a.prenom, 100) },
    directors: (t.directeurs || []).filter((d) => d && d.nom).slice(0, 6).map((d) => ({ ppn: PPN.test(d.ppn || "") ? d.ppn : "", nom: cut(d.nom, 100), prenom: cut(d.prenom, 100) })),
    etab: bare(t.etabSoutenanceN), school: bare(((t.ecolesDoctorale || [])[0] || {}).nom),
    lab: labs.some(isLab) ? "oui" : labs.length ? "autre" : "",                                              // vide : theses.fr ne le dit pas (thèses anciennes)
    labName: labs.some(isLab) ? "" : bare((labs[0] || {}).nom),
  };
}

async function search(q) {
  const out = []; let total = 0;
  for (let p = 0; p < MAX_PAGES; p++) {
    const r = await fetch(API + "?" + new URLSearchParams({ q, debut: String(p * PAGE), nombre: String(PAGE), tri: "dateDesc" }), {
      headers: { Accept: "application/json", "User-Agent": "labo-declarations-zotero (LAREQUOI, UVSQ)" }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error("theses.fr " + r.status);
    const d = await r.json(), l = Array.isArray(d.theses) ? d.theses : [];
    total = Number(d.totalHits) || 0; out.push(...l);
    if (!l.length || out.length >= total) return { list: out, full: out.length >= total };
  }
  return { list: out, full: false };
}

exports.handler = async (event) => {
  if (event.httpMethod && event.httpMethod !== "GET") return json(405, { error: "method_not_allowed" });
  if (!sameSite(event)) return json(403, { error: "origine_refusee" });
  if (tooMany(event)) return json(429, { error: "rate_limited" });
  try {
    const { list } = await publicList(event);
    const ppns = [...new Set(list.map((c) => (String(c.idref || "").match(/idref\.fr\/(\d{8}[\dX])(?:\D|$)/i) || [])[1]).filter(Boolean))];
    const jobs = [];
    for (let i = 0; i < ppns.length; i += 60) jobs.push(search(`directeursPpn:(${ppns.slice(i, i + 60).join(" OR ")})`));
    let partial = false;                               // le rattachement au laboratoire est un complément : sans lui, la réponse reste utile
    jobs.push(search(`partenairesRecherchePpn:(${LAB_PPN}) OR partenairesRechercheN:(LAREQUOI)`).catch((e) => { partial = true; console.error("theses (laboratoire) :", e.message); return { list: [], full: false }; }));
    const got = await Promise.all(jobs);
    const mine = new Set(ppns), by = new Map();
    got.flatMap((g) => g.list).map(compact).filter(Boolean)
      .filter((t) => t.lab === "oui" || t.directors.some((d) => mine.has(d.ppn)))                             // écarte ce qu'une recherche trop large aurait ramené
      .forEach((t) => by.set(t.id, t));
    const complete = !partial && got.every((g) => g.full);
    return json(200, { source: "theses.fr (Abes), Licence Ouverte 2.0", theses: [...by.values()], known: ppns.length, total: list.length, complete }, complete);
  } catch (e) {
    console.error("theses :", e && e.message ? e.message : e);
    return json(502, { error: "theses_unavailable" });
  }
};

exports.__test = { compact };
