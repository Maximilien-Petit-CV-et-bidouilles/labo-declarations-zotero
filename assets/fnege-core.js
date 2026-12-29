/* Rapprochement des articles avec le classement FNEGE des revues (fonctions pures, testables hors navigateur).
   Principe : une notice « article de revue » est rapprochée d'une revue de la liste
   1) par ISSN (papier ou électronique, plusieurs ISSN possibles dans le champ) ;
   2) à défaut, par le titre de la revue (accents, majuscules, ponctuation, « The/Le/La/Les » initial ignorés).
   Si un ISSN correspond à plusieurs revues de la liste, le titre départage ; sinon le résultat est « à vérifier ».
   Seuls les articles de revue sont classés : les autres types n'ont pas de rang (code null). */
(function (root) {
  'use strict';

  const EDITIONS = ['2019', '2022', '2025'];
  const ORDER = ['1*', '1', '2', '3', '4', 'EM', 'NC'];

  const normTitle = (v) => {
    let t = String(v || '')
      .replace(/\([^)]*\)/g, ' ')                       // « (formerly …) »
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/&(amp;)?/g, ' and ').replace(/\bet\b/g, 'and')      // « Communication & management » = « Communication et management »
      .replace(/[^a-z0-9@ ]/g, ' ').replace(/\s+/g, ' ').trim();
    t = t.replace(/^(the|le|la|les|l|el|die|der|das) /, '');
    return t;
  };

  const issnList = (v) => {
    const out = [];
    const re = /\b(\d{4})\s?-?\s?(\d{3}[\dXx])\b/g;
    let m;
    while ((m = re.exec(String(v || '')))) out.push((m[1] + '-' + m[2]).toUpperCase());
    return out;
  };

  function create(data) {
    const journals = (data && data.journals) || [];
    const byIssn = new Map(), byTitle = new Map();
    journals.forEach((j, idx) => {
      (j.i || []).forEach((i) => { if (!byIssn.has(i)) byIssn.set(i, []); byIssn.get(i).push(idx); });
      const k = normTitle(j.t);
      const filled = (x) => (journals[x].r || []).filter(Boolean).length;
      if (k && (!byTitle.has(k) || filled(idx) > filled(byTitle.get(k)))) byTitle.set(k, idx);
    });

    // item : { itemType, issn, publicationTitle }  →  { kind, journal }
    // kind : 'na' (pas un article), 'issn', 'title', 'ambiguous', 'none'
    function match(item) {
      if (!item || item.itemType !== 'journalArticle') return { kind: 'na', journal: null };
      const titleKey = normTitle(item.publicationTitle);
      const cands = new Set();
      issnList(item.issn).forEach((i) => (byIssn.get(i) || []).forEach((x) => cands.add(x)));
      if (cands.size === 1) return { kind: 'issn', journal: journals[[...cands][0]] };
      if (cands.size > 1) {
        const all = [...cands];
        // doublons dans la liste : compatibles si, édition par édition, les rangs renseignés sont identiques
        const compatible = (idxs) => [0, 1, 2].every((e) => new Set(idxs.map((x) => String((journals[x].r || [])[e] || '')).filter(Boolean)).size <= 1);
        const fullest = (idxs) => idxs.slice().sort((p, q) => (journals[q].r || []).filter(Boolean).length - (journals[p].r || []).filter(Boolean).length)[0];
        const same = all.filter((x) => normTitle(journals[x].t) === titleKey);
        if (same.length >= 1 && compatible(same)) return { kind: 'issn', journal: journals[fullest(same)] };
        if (compatible(all)) return { kind: 'issn', journal: journals[fullest(all)] };
        return { kind: 'ambiguous', journal: null, options: [...cands].map((x) => journals[x].t) };
      }
      if (titleKey && byTitle.has(titleKey)) return { kind: 'title', journal: journals[byTitle.get(titleKey)] };
      return { kind: 'none', journal: null };
    }

    // mode : 'latest' (édition 2025) ou 'year' (édition en vigueur à la date de publication)
    // retour : null (sans objet) | { code, edition, kind, journal } ; code ∈ '1*','1','2','3','4','EM','NC','AMB'
    function rank(m, year, mode) {
      if (!m || m.kind === 'na') return null;
      if (m.kind === 'ambiguous') return { code: 'AMB', edition: null, kind: m.kind, journal: null, options: m.options };
      let ed = 2;
      if (mode === 'year') {
        const y = parseInt(year, 10);
        if (Number.isFinite(y)) ed = y <= 2021 ? 0 : y <= 2024 ? 1 : 2;
      }
      if (!m.journal) return { code: 'NC', edition: EDITIONS[ed], kind: m.kind, journal: null };
      const raw = String((m.journal.r || [])[ed] || '').trim().toUpperCase();
      return { code: ORDER.includes(raw) ? raw : 'NC', edition: EDITIONS[ed], kind: m.kind, journal: m.journal };
    }

    return { match, rank, size: journals.length };
  }

  const api = { create, normTitle, issnList, ORDER, EDITIONS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FnegeCore = api;
})(typeof self !== 'undefined' ? self : this);
