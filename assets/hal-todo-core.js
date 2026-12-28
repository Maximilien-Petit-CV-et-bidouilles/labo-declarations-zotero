// assets/hal-todo-core.js — page « Publications à examiner » : rapprochement HAL ↔ Zotero (sans réseau, testable).
// HalTodo.create(zoteroItems) → { classify(doc) }  ;  doc = { halId, doi, title, year }
// Résultat : { status: 'known'|'probable'|'todo', via?: 'halid'|'doi'|'title'|'similar', item? }
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HalTodo = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const STOP = new Set(['the', 'and', 'les', 'des', 'une', 'dans', 'pour', 'avec', 'sur', 'par', 'that', 'for', 'from', 'with', 'aux', 'est', 'ses', 'entre']);
  const normTitle = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().replace(/^(?:chapitre|chapter) \d+ (?=\S)/, '');
  const normDoi = (d) => String(d || '').trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '').replace(/\s+/g, '');
  const normHal = (h) => String(h || '').trim().toLowerCase().replace(/v\d+$/, '');
  const words = (n) => new Set(n.split(' ').filter((w) => w.length > 2 && !STOP.has(w)));
  const HAL_IN_TEXT = /\b((?:hal|halshs|tel|medihal|inserm|pasteur|cel|dumas|ird|cirad|emse|inria|in2p3)-\d{5,10})(?:v\d+)?\b/gi;

  const yearOf = (it) => +((String((it && it.date) || '').match(/\b(?:19|20)\d\d\b/) || [0])[0]);

  function halIdsOf(item) {
    const out = new Set();
    const f = (item && item.flags) || {};
    if (f.hal_id) String(f.hal_id).replace(HAL_IN_TEXT, (_, id) => { out.add(normHal(id)); return _; });
    String((item && item.extra) || '').replace(HAL_IN_TEXT, (_, id) => { out.add(normHal(id)); return _; });
    return out;
  }

  function create(items) {
    const byHal = new Map(), byDoi = new Map(), byTitle = new Map(), list = [];
    (items || []).forEach((it) => {
      if (!it) return;
      halIdsOf(it).forEach((id) => { if (!byHal.has(id)) byHal.set(id, it); });
      const d = normDoi(it.doi); if (d && !byDoi.has(d)) byDoi.set(d, it);
      const n = normTitle(it.title); if (!n) return;
      if (!byTitle.has(n)) byTitle.set(n, it);
      list.push({ it, n, w: words(n) });
    });

    function similar(n, w) {
      let best = null, bestScore = 0;
      for (const c of list) {
        let score = 0;
        const short = n.length < c.n.length ? n : c.n, long = n.length < c.n.length ? c.n : n;
        if (short.length >= 25 && long.startsWith(short)) score = 0.9;
        else if (w.size >= 3 && c.w.size >= 3) {
          let inter = 0; w.forEach((x) => { if (c.w.has(x)) inter++; });
          score = inter / (w.size + c.w.size - inter);
        }
        if (score > bestScore) { bestScore = score; best = c.it; }
      }
      return bestScore >= 0.8 ? best : null;
    }

    function classify(doc) {
      const id = normHal(doc && doc.halId); if (id && byHal.has(id)) return { status: 'known', via: 'halid', item: byHal.get(id) };
      const d = normDoi(doc && doc.doi); if (d && byDoi.has(d)) return { status: 'known', via: 'doi', item: byDoi.get(d) };
      const n = normTitle(doc && doc.title);
      if (n && byTitle.has(n)) {
        // titre passe-partout (« Introduction », « Éditorial ») : ce n'est la même publication que si l'année concorde
        const same = n.length >= 15 ? byTitle.get(n) : list.filter((c) => c.n === n).map((c) => c.it).find((it) => !doc.year || !yearOf(it) || yearOf(it) === +doc.year);
        return same ? { status: 'known', via: 'title', item: same } : { status: 'todo' };
      }
      if (n) { const s = similar(n, words(n)); if (s) return { status: 'probable', via: 'similar', item: s }; }
      return { status: 'todo' };
    }
    return { classify, size: list.length };
  }

  // identifiant HAL du chercheur → { field, value } pour la fonction serveur (ou null)
  function authorQuery(c) {
    const slug = String((c && c.idhal) || '').trim().replace(/^.*\//, '');
    if (/^[a-z0-9][a-z0-9-]{1,80}$/i.test(slug)) return { field: 'authIdHal_s', value: slug };
    const url = String((c && c.hal) || '');
    let m = url.match(/authIdPerson_i\/(\d{1,10})(?:[/?#]|$)/); if (m) return { field: 'authIdPerson_i', value: m[1] };
    m = url.match(/authIdFormPerson_s\/(\d{1,10}-\d{1,3})(?:[/?#]|$)/); if (m) return { field: 'authIdFormPerson_s', value: m[1] };
    return null;
  }

  // Une même publication trouvée dans plusieurs bases → une seule ligne.
  // docs : [{ halId (clé), hal, doi, uri, title, year, type, authors, venue, inColl, src, who }], de la source la plus sûre à la moins sûre.
  // Rapprochées par identifiant HAL, par DOI, ou par titre (même type, un an d'écart au plus). Deux communications de même titre restent distinctes.
  // → même forme, avec keys (toutes les clés), links [{ src, uri }] ; sans date et seule de son espèce, une référence est laissée de côté.
  function merge(docs) {
    const out = [], byHal = new Map(), byDoi = new Map();
    const near = (a, b) => !a || !b || Math.abs(a - b) <= 1;
    docs.forEach((d) => {
      const n = normTitle(d.title), doi = normDoi(d.doi), hal = normHal(d.hal);
      let g = (hal && byHal.get(hal)) || (doi && byDoi.get(doi));
      if (!g && n.length >= 15 && d.type !== 'COMM') g = out.find((x) => x.type === d.type && near(x.year, d.year) && !(doi && x.doi && x.doi !== doi) && !(hal && x.hal && x.hal !== hal)
        && x.names.some((m) => m === n || (Math.min(m.length, n.length) >= 20 && (m.startsWith(n + ' ') || n.startsWith(m + ' ')))));
      if (!g) { g = { ...d, hal, doi, who: [], keys: [], links: [], names: [], authors: d.authors || [] }; out.push(g); }
      (d.who || []).forEach((w) => { if (!g.who.includes(w)) g.who.push(w); });
      if (!g.keys.includes(d.halId)) g.keys.push(d.halId);
      if (!g.links.some((l) => l.src === d.src)) g.links.push({ src: d.src, uri: d.uri });
      if (n && !g.names.includes(n)) g.names.push(n);
      if (!g.hal) g.hal = hal; if (!g.doi) g.doi = doi; if (!g.year) g.year = d.year; if (!g.venue) g.venue = d.venue || ''; if (!g.type) g.type = d.type;
      if (!(g.people || []).length && (d.people || []).length) g.people = d.people;
      ['place', 'publisher', 'pages', 'issue', 'isbn'].forEach((f) => { if (!g[f] && d[f]) g[f] = d[f]; });
      if ((d.authors || []).length > g.authors.length) g.authors = d.authors;
      g.inColl = g.inColl || !!d.inColl;
      if (g.hal) byHal.set(g.hal, g); if (g.doi) byDoi.set(g.doi, g);
    });
    return out.filter((g) => g.year && g.type).map(({ names, ...g }) => g);
  }

  return { create, merge, normTitle, normDoi, authorQuery };
});
