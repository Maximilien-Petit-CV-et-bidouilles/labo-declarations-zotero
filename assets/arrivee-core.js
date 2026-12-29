/* Collage d'une liste « Nom ; année d'arrivée » (tableur, courriel) : retrouve chaque personne dans la liste des chercheurs.
   Une ligne douteuse (nom inconnu, aucune année ou plusieurs, deux années différentes pour une personne) est rendue telle quelle, jamais devinée. */
(function (root) {
  'use strict';
  const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}]+/gu, ' ').trim();
  const key = (v) => norm(v).split(' ').sort().join(' ');      // « Martin Alice » comme « Alice Martin »
  const DATE = /(?:\b\d{1,2}[/.-])?(?:\b\d{1,2}[/.-])?\b((?:19|20)\d\d)\b/g;

  // → { found: [{ index, year }], rejected: [ligne] }
  function parse(text, list) {
    const who = new Map();
    (list || []).forEach((c, i) => [c.nom].concat(c.variantes || []).forEach((n) => { const k = key(n); who.set(k, who.has(k) && who.get(k) !== i ? -1 : i); }));
    const got = new Map(), rejected = [];
    String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).forEach((line, n) => {
      const years = [...line.matchAll(DATE)];
      if (n === 0 && !years.length && /arriv|ann[ée]e|date/i.test(line)) return;      // ligne de titres
      if (years.length !== 1) { rejected.push(line); return; }
      const name = line.slice(0, years[0].index).split(/[;\t,:]/).join(' ')
        .replace(/\b(?:depuis|janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)\s*$/i, '');
      const i = who.get(key(name));
      if (i === undefined || i < 0) { rejected.push(line); return; }
      if (!got.has(i)) got.set(i, []);
      got.get(i).push({ year: years[0][1], line });
    });
    const found = [];
    for (const [index, all] of got) {
      if (all.every((x) => x.year === all[0].year)) found.push({ index, year: all[0].year }); else rejected.push(...all.map((x) => x.line));
    }
    return { found, rejected };
  }
  // Où se place une publication par rapport à la présence de ses auteurs du laboratoire. Un indice à vérifier, jamais une exclusion.
  // Il suffit d'un auteur présent, ou d'arrivée inconnue, pour ne rien signaler. → '' | 'annee' | 'avant' | 'apres'
  function status(year, members) {
    const y = +year;
    if (!y || !members || !members.length) return '';
    const each = members.map((c) => (c.arrivee && y < +c.arrivee ? 'avant' : c.depart && y > +c.depart ? 'apres' : c.arrivee && y === +c.arrivee ? 'annee' : ''));
    return ['', 'annee', 'avant', 'apres'].find((s) => each.includes(s));
  }
  const LABELS = { avant: 'avant l’arrivée', annee: 'année d’arrivée, à vérifier', apres: 'après le départ' };

  // Membres du laboratoire parmi des auteurs (texte ou créateurs Zotero) et des noms déjà rapprochés par identifiant
  function finder(CollabCore, list) {
    const match = CollabCore.creatorMatcher(list);
    return (authors, names) => {
      const ids = new Set();
      (authors || []).forEach((a) => { const i = match(typeof a === 'string' ? { name: a } : a); if (i >= 0) ids.add(i); });
      (names || []).forEach((n) => { const i = list.findIndex((c) => c.nom === n); if (i >= 0) ids.add(i); });
      return [...ids].map((i) => list[i]);
    };
  }
  const api = { parse, status, finder, LABELS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Arrivee = api;
})(typeof self !== 'undefined' ? self : this);
