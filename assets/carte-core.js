/* Carte des communications : trouver le pays dans le champ « lieu » de Zotero (« Ville, Pays »), puis compter par pays.
   Fonctions pures, testables hors navigateur. Nécessite assets/pays.js (noms français des pays). */
(function (root) {
  'use strict';
  const Pays = root.PaysCore || require('./pays.js');
  const norm = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  // écritures courantes absentes des noms officiels
  const ALIAS = { usa: 'US', 'u s a': 'US', us: 'US', 'etats unis d amerique': 'US', uk: 'GB', 'u k': 'GB', angleterre: 'GB', ecosse: 'GB', 'pays de galles': 'GB', 'irlande du nord': 'GB',
    'grande bretagne': 'GB', hollande: 'NL', 'republique tcheque': 'CZ', 'czech republic': 'CZ', russia: 'RU', 'coree': 'KR', uae: 'AE', 'viet nam': 'VN', turkiye: 'TR', birmanie: 'MM' };

  let NAMES = null, LABEL = null;
  function names() {
    if (NAMES) return NAMES;
    NAMES = new Map(); LABEL = new Map();
    let en = null;
    try { en = new Intl.DisplayNames(['en'], { type: 'region' }); } catch (_) { en = null; }
    Pays.list().forEach(({ c, n }) => {
      LABEL.set(c, n.replace(/'/g, '’'));
      if (en) NAMES.set(norm(en.of(c)), c);
      NAMES.set(norm(n), c);
    });
    Object.keys(ALIAS).forEach((k) => NAMES.set(k, ALIAS[k]));
    return NAMES;
  }

  // code du pays, ou '' ; le pays est ce qui suit la dernière virgule (ou le lieu entier : « France »)
  function countryOf(place) {
    const parts = String(place || '').replace(/\([^)]*\)/g, ' ').split(/[,;]/).map(norm).filter(Boolean);
    return (parts.length && names().get(parts[parts.length - 1])) || '';
  }
  const label = (code) => { names(); return LABEL.get(code) || code; };

  // items : notices affichées par le Suivi. → { countries: [{ code, name, items }], unplaced, total }
  function summarize(items) {
    const by = new Map();
    let unplaced = 0, total = 0;
    items.forEach((it) => {
      if (it.itemType !== 'conferencePaper') return;
      total++;
      const c = countryOf(it.place);
      if (!c) { unplaced++; return; }
      if (!by.has(c)) by.set(c, []);
      by.get(c).push(it);
    });
    const countries = [...by].map(([code, list]) => ({ code, name: label(code), items: list }))
      .sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name, 'fr'));
    return { countries, unplaced, total };
  }

  const api = { countryOf, label, summarize };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CarteCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
