// assets/hal-todo-core.js — page « Publications à examiner » : rapprochement HAL ↔ Zotero (sans réseau, testable).
// HalTodo.create(zoteroItems) → { classify(doc) }  ;  doc = { halId, doi, title, year }
// Résultat : { status: 'known'|'probable'|'todo', via?: 'halid'|'doi'|'title'|'similar', item? }
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HalTodo = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const STOP = new Set(['the', 'and', 'les', 'des', 'une', 'dans', 'pour', 'avec', 'sur', 'par', 'that', 'for', 'from', 'with', 'aux', 'est', 'ses', 'entre']);
  const normTitle = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  const normDoi = (d) => String(d || '').trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '').replace(/\s+/g, '');
  const normHal = (h) => String(h || '').trim().toLowerCase().replace(/v\d+$/, '');
  const words = (n) => new Set(n.split(' ').filter((w) => w.length > 2 && !STOP.has(w)));
  const HAL_IN_TEXT = /\b((?:hal|halshs|tel|medihal|inserm|pasteur|cel|dumas|ird|cirad|emse|inria|in2p3)-\d{5,10})(?:v\d+)?\b/gi;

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
      if (n && byTitle.has(n)) return { status: 'known', via: 'title', item: byTitle.get(n) };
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

  return { create, normTitle, normDoi, authorQuery };
});
