/* Page « Thèses » : rapprochement avec la liste des chercheurs, filtres et chiffres (fonctions pures, testables hors navigateur) ;
   lecture de theses.fr (Abes, Licence Ouverte 2.0), par le navigateur du visiteur ou par la mise à jour de nuit. */
(function (root) {
  'use strict';
  const CC = typeof module !== 'undefined' && module.exports ? require('./collab-core.js') : root.CollabCore;
  const ppnOf = (c) => (String(c.idref || '').match(/idref\.fr\/(\d{8}[\dX])(?:\D|$)/i) || [])[1] || '';
  // ── Lecture de theses.fr ──
  const API = "https://theses.fr/api/v1/theses/recherche/";
  const LAB_PPN = "06991298X";                         // IdRef du LAREQUOI (« Laboratoire de recherche en management », Guyancourt)
  const PAGE = 500, MAX_PAGES = 6, PPN = /^\d{8}[\dX]$/;

  const cut = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
  const yearIn = (d) => +((String(d || "").match(/(?:^|\/)((?:19|20)\d{2})(?:$|-)/) || [0, 0])[1]) || 0;      // « 04/09/2026 » ou « 2026-09-04 »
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
      year: done ? yearIn(t.dateSoutenance) : 0, start: yearIn(t.datePremiereInscriptionDoctorat),
      author: { nom: cut(a.nom, 100), prenom: cut(a.prenom, 100) },
      directors: (t.directeurs || []).filter((d) => d && d.nom).slice(0, 6).map((d) => ({ ppn: PPN.test(d.ppn || "") ? d.ppn : "", nom: cut(d.nom, 100), prenom: cut(d.prenom, 100) })),
      etab: bare(t.etabSoutenanceN), school: bare(((t.ecolesDoctorale || [])[0] || {}).nom),
      lab: labs.some(isLab) ? "oui" : labs.length ? "autre" : "",                                              // vide : theses.fr ne le dit pas (thèses anciennes)
      labName: labs.some(isLab) ? "" : bare((labs[0] || {}).nom),
    };
  }

  // waits : délais des essais successifs (ms). Une réponse normale arrive en une à deux secondes ; au-delà, on redemande plutôt que d'attendre une demande restée sans réponse.
  async function ask(q, p, waits, headers) {
    for (let i = 0; ; i++) {
      try {
        const r = await fetch(API + "?" + new URLSearchParams({ q, debut: String(p * PAGE), nombre: String(PAGE), tri: "dateDesc" }), {
          headers: { Accept: "application/json", ...headers }, signal: AbortSignal.timeout(waits[i]) });
        if (!r.ok) throw new Error("theses.fr " + r.status);
        return await r.json();
      } catch (e) { if (i + 1 >= waits.length) throw e; }
    }
  }
  async function search(q, waits, headers) {
    const out = []; let total = 0;
    for (let p = 0; p < MAX_PAGES; p++) {
      const d = await ask(q, p, waits, headers), l = Array.isArray(d.theses) ? d.theses : [];
      total = Number(d.totalHits) || 0; out.push(...l);
      if (!l.length || out.length >= total) return { list: out, full: out.length >= total };
    }
    return { list: out, full: false };
  }

  const ppnsOf = (list) => [...new Set(list.map(ppnOf).filter(Boolean))];

  // Interroge theses.fr (les navigateurs y sont autorisés par l'Abes ; headers : serveur seulement). → { at, ppns, theses, complete } ; erreur si la recherche principale échoue.
  async function collect(list, waits, headers) {
    const ppns = ppnsOf(list), jobs = [];
    for (let i = 0; i < ppns.length; i += 60) jobs.push(search(`directeursPpn:(${ppns.slice(i, i + 60).join(" OR ")})`, waits, headers));
    let partial = false;                                 // le rattachement au laboratoire est un complément : sans lui, la réponse reste utile
    jobs.push(search(`partenairesRecherchePpn:(${LAB_PPN}) OR partenairesRechercheN:(LAREQUOI)`, waits, headers).catch((e) => { partial = true; console.error("theses (laboratoire) :", e.message); return { list: [], full: false }; }));
    const got = await Promise.all(jobs), mine = new Set(ppns), by = new Map();
    got.flatMap((g) => g.list).map(compact).filter(Boolean)
      .filter((t) => t.lab === "oui" || t.directors.some((d) => mine.has(d.ppn)))                               // écarte ce qu'une recherche trop large aurait ramené
      .forEach((t) => by.set(t.id, t));
    return { at: new Date().toISOString(), ppns, theses: [...by.values()], complete: !partial && got.every((g) => g.full) };
  }

  // Navigateur : liste gardée par le site si elle est récente ; sinon theses.fr, interrogé par ce navigateur ; à défaut, la dernière liste gardée. null si rien ne répond.
  async function read(list) {
    let kept = null, live = null;
    try { const r = await fetch('/.netlify/functions/theses'); if (r.ok) { const k = await r.json(); if (Array.isArray(k.theses)) kept = k; } } catch (e) { /* liste gardée illisible : theses.fr */ }
    if (kept && !kept.stale) return kept;
    try { live = await collect(list, [12000, 12000]); } catch (e) { console.error('theses.fr :', e && e.message); }
    if (live && (live.theses.length || !kept) && (live.complete || !kept)) return { ...live, live: true, known: live.ppns.length, total: list.length };
    return kept;
  }

  // ── Rapprochement, filtres et chiffres ──
  const label = (p) => [p.prenom, p.nom].filter(Boolean).join(' ');
  // année de soutenance, ou d'inscription pour une thèse en cours
  const yearOf = (t) => (t.status === 'soutenue' ? t.year : t.start) || 0;

  // Ajoute à chaque directeur l'indice du chercheur reconnu (who) : par IdRef ; sans IdRef, par le nom complet seulement
  function attach(theses, researchers) {
    const by = new Map(); researchers.forEach((c, i) => { const p = ppnOf(c); if (p) by.set(p, i); });
    const match = CC.creatorMatcher(researchers);
    return theses.map((t) => ({ ...t, directors: t.directors.map((d) => {
      const i = d.ppn ? (by.has(d.ppn) ? by.get(d.ppn) : -1) : (String(d.prenom).replace(/\./g, '').length > 1 ? match({ firstName: d.prenom, lastName: d.nom }) : -1);
      return { ...d, who: i };
    }) }));
  }
  const members = (t) => [...new Set(t.directors.map((d) => d.who).filter((i) => i >= 0))];

  // f : { status, who, lab, etab, from, to, q } ; valeur vide = pas de filtre
  function filter(theses, f) {
    const q = CC.norm(f.q).split(' ').filter(Boolean);
    return theses.filter((t) => {
      const y = yearOf(t);
      if (f.status && t.status !== f.status) return false;
      if (f.who !== '' && f.who != null && !members(t).includes(+f.who)) return false;
      if (f.lab && (t.lab || 'inconnu') !== f.lab) return false;
      if (f.etab && t.etab !== f.etab) return false;
      if (f.from && !(y >= +f.from)) return false;
      if (f.to && !(y && y <= +f.to)) return false;
      if (q.length) { const h = CC.norm([t.title, label(t.author), ...t.directors.map(label)].join(' ')); if (!q.every((w) => h.includes(w))) return false; }
      return true;
    }).sort((a, b) => yearOf(b) - yearOf(a) || a.author.nom.localeCompare(b.author.nom, 'fr'));
  }
  function stats(theses) {
    const done = theses.filter((t) => t.status === 'soutenue'), n = new Map();
    done.forEach((t) => { if (t.year) n.set(t.year, (n.get(t.year) || 0) + 1); });
    const ys = [...n.keys()], perYear = [];
    if (ys.length) for (let y = Math.min(...ys); y <= Math.max(...ys); y++) perYear.push([y, n.get(y) || 0]);      // années vides comprises
    return { done: done.length, open: theses.length - done.length, joint: theses.filter((t) => members(t).length > 1).length, perYear };
  }
  const api = { ppnOf, ppnsOf, compact, collect, read, label, yearOf, attach, members, filter, stats };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ThesesCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
