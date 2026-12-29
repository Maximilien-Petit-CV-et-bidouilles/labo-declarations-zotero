// assets/hal-todo-core.js — page « Publications à examiner » : rapprochement HAL ↔ Zotero (sans réseau, testable).
// HalTodo.create(zoteroItems) → { classify(doc) }  ;  doc = { halId, doi, title, titles (autres langues), year, type }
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

  // type HAL → types Zotero compatibles ; un type inconnu ne contredit rien
  const SAME_TYPE = { ART: ['journalArticle'], COMM: ['conferencePaper'], POSTER: ['conferencePaper'], COUV: ['bookSection'], OUV: ['book'], DOUV: ['book'] };
  const typeOk = (doc, it) => !it.itemType || !SAME_TYPE[doc.type] || SAME_TYPE[doc.type].includes(it.itemType);
  const near = (a, b) => !a || !b || Math.abs(a - b) <= 1;
  const titlesOf = (d) => [...new Set([d && d.title].concat((d && d.titles) || []).map(normTitle).filter(Boolean))];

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
      // la meilleure réponse parmi les titres de la notice
      const RANK = { known: 2, probable: 1, todo: 0 };
      return titlesOf(doc).map((n) => byName(doc, n)).reduce((a, b) => (RANK[b.status] > RANK[a.status] ? b : a), { status: 'todo' });
    }
    function byName(doc, n) {
      if (byTitle.has(n)) {
        // titre passe-partout (« Introduction », « Éditorial ») : ce n'est la même publication que si l'année concorde
        const long = n.length >= 15, all = list.filter((c) => c.n === n).map((c) => c.it).filter((it) => long || !doc.year || !yearOf(it) || yearOf(it) === +doc.year);
        const same = all.find((it) => typeOk(doc, it) && near(+doc.year, yearOf(it)));
        // un article et la communication dont il est tiré ont souvent le même titre : à vérifier, pas « déjà dans Zotero »
        return same ? { status: 'known', via: 'title', item: same } : all.length ? { status: 'probable', via: 'title', item: all[0], differs: typeOk(doc, all[0]) ? 'year' : 'type' } : { status: 'todo' };
      }
      const s = similar(n, words(n)); if (s) return { status: 'probable', via: 'similar', item: s };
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
  // Rapprochées par identifiant HAL, par DOI, ou par titre (même type, un an d'écart au plus). Si un titre n'est que le début de l'autre, il faut aussi un auteur commun et pas deux revues différentes. Deux communications de même titre restent distinctes.
  // → même forme, avec keys (toutes les clés), links [{ src, uri }] ; sans date et seule de son espèce, une référence est laissée de côté.
  // « A. Passant » et « PASSANT Adrien » : tous les mots entiers du nom le plus court sont dans l'autre
  const nameWords = (v) => normTitle(v).split(' ').filter((w) => w.length > 1);
  const samePerson = (a, b) => { const x = nameWords(a), y = nameWords(b), [s, l] = x.length <= y.length ? [x, y] : [y, x]; return s.length > 0 && s.every((w) => l.includes(w)); };
  const kin = (g, d) => (!normTitle(g.venue) || !normTitle(d.venue) || normTitle(g.venue) === normTitle(d.venue))
    && ((d.who || []).some((w) => g.who.includes(w)) || (d.authors || []).some((a) => g.authors.some((b) => samePerson(a, b))));
  function merge(docs) {
    const out = [], byHal = new Map(), byDoi = new Map();
    docs.forEach((d) => {
      const n = normTitle(d.title), mine = titlesOf(d), doi = normDoi(d.doi), hal = normHal(d.hal);
      let g = (hal && byHal.get(hal)) || (doi && byDoi.get(doi));
      if (!g && n.length >= 15 && d.type !== 'COMM') g = out.find((x) => x.type === d.type && near(x.year, d.year) && !(doi && x.doi && x.doi !== doi) && !(hal && x.hal && x.hal !== hal)
        && (mine.some((m) => x.names.includes(m)) || (kin(x, d) && x.names.some((m) => Math.min(m.length, n.length) >= 20 && (m.startsWith(n + ' ') || n.startsWith(m + ' '))))));
      if (!g) { g = { ...d, hal, doi, who: [], keys: [], links: [], names: [], titles: [], authors: d.authors || [] }; out.push(g); }
      (d.who || []).forEach((w) => { if (!g.who.includes(w)) g.who.push(w); });
      if (!g.keys.includes(d.halId)) g.keys.push(d.halId);
      if (!g.links.some((l) => l.src === d.src)) g.links.push({ src: d.src, uri: d.uri });
      mine.forEach((m) => { if (!g.names.includes(m)) g.names.push(m); });
      [d.title].concat(d.titles || []).forEach((t) => { if (t && t !== g.title && !g.titles.includes(t)) g.titles.push(t); });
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
