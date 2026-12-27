// netlify/functions/lib/theses.js
// Thèses du laboratoire : lecture de theses.fr (Abes, Licence Ouverte 2.0) et dernière bonne liste gardée dans Blobs (magasin « theses »).
// theses.fr laisse parfois une demande sans réponse : la page publique lit donc la liste gardée, et n'attend theses.fr que si elle manque ou date trop.
// Utilisé par theses.js (page publique) et theses-auto.mjs (mise à jour de nuit).
const { openStore } = require("./blobstore");

const API = "https://theses.fr/api/v1/theses/recherche/";
const LAB_PPN = "06991298X";                         // IdRef du LAREQUOI (« Laboratoire de recherche en management », Guyancourt)
const KEY = "latest", HOUR = 3600 * 1000;
const PAGE = 500, MAX_PAGES = 6, PPN = /^\d{8}[\dX]$/;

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

// waits : délais des essais successifs (ms). Une réponse normale arrive en une à deux secondes ; au-delà, on redemande plutôt que d'attendre une demande restée sans réponse.
async function ask(q, p, waits) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(API + "?" + new URLSearchParams({ q, debut: String(p * PAGE), nombre: String(PAGE), tri: "dateDesc" }), {
        headers: { Accept: "application/json", "User-Agent": "labo-declarations-zotero (LAREQUOI, UVSQ)" }, signal: AbortSignal.timeout(waits[i]) });
      if (!r.ok) throw new Error("theses.fr " + r.status);
      return await r.json();
    } catch (e) { if (i + 1 >= waits.length) throw e; }
  }
}
async function search(q, waits) {
  const out = []; let total = 0;
  for (let p = 0; p < MAX_PAGES; p++) {
    const d = await ask(q, p, waits), l = Array.isArray(d.theses) ? d.theses : [];
    total = Number(d.totalHits) || 0; out.push(...l);
    if (!l.length || out.length >= total) return { list: out, full: out.length >= total };
  }
  return { list: out, full: false };
}

const ppnsOf = (list) => [...new Set(list.map((c) => (String(c.idref || "").match(/idref\.fr\/(\d{8}[\dX])(?:\D|$)/i) || [])[1]).filter(Boolean))];

// Interroge theses.fr. → { at, ppns, theses, complete } ; erreur si la recherche principale échoue.
async function collect(list, waits) {
  const ppns = ppnsOf(list), jobs = [];
  for (let i = 0; i < ppns.length; i += 60) jobs.push(search(`directeursPpn:(${ppns.slice(i, i + 60).join(" OR ")})`, waits));
  let partial = false;                                 // le rattachement au laboratoire est un complément : sans lui, la réponse reste utile
  jobs.push(search(`partenairesRecherchePpn:(${LAB_PPN}) OR partenairesRechercheN:(LAREQUOI)`, waits).catch((e) => { partial = true; console.error("theses (laboratoire) :", e.message); return { list: [], full: false }; }));
  const got = await Promise.all(jobs), mine = new Set(ppns), by = new Map();
  got.flatMap((g) => g.list).map(compact).filter(Boolean)
    .filter((t) => t.lab === "oui" || t.directors.some((d) => mine.has(d.ppn)))                               // écarte ce qu'une recherche trop large aurait ramené
    .forEach((t) => by.set(t.id, t));
  return { at: new Date().toISOString(), ppns, theses: [...by.values()], complete: !partial && got.every((g) => g.full) };
}

const sameList = (kept, ppns) => !!kept && kept.ppns.length === ppns.length && kept.ppns.every((p) => ppns.includes(p));
const ageOf = (kept) => (kept ? Date.now() - Date.parse(kept.at) : Infinity);

async function read(event) {
  try { const k = await openStore(event, "theses").get(KEY, { type: "json" }); return k && Array.isArray(k.theses) && k.theses.length && Array.isArray(k.ppns) && Date.parse(k.at) ? k : null; }
  catch (e) { console.error("theses : copie illisible :", e && e.message ? e.message : e); return null; }
}
// Garde une nouvelle liste, sauf si elle est moins sûre que l'ancienne : incomplète, vide, ou amputée de moitié alors que les chercheurs n'ont pas changé.
async function keep(event, fresh, kept) {
  if (!fresh.complete || !fresh.theses.length || (sameList(kept, fresh.ppns) && fresh.theses.length < kept.theses.length / 2)) return false;
  try { await openStore(event, "theses").setJSON(KEY, fresh); } catch (e) { console.error("theses : copie non gardée :", e && e.message ? e.message : e); }
  return true;
}

module.exports = { compact, collect, read, keep, ppnsOf, sameList, ageOf, HOUR };
