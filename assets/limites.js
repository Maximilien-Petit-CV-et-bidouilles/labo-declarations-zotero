// assets/limites.js — longueurs acceptées pour chaque champ d'une notice, les mêmes dans les formulaires, à l'import et sur le serveur.
// Une valeur trop longue est refusée avec un message, jamais coupée en silence. Clés : noms des champs envoyés par les formulaires.
(function (root) {
  'use strict';

  const LIMITS = {
    title: 500, abstract: 10000, authors: 200, name: 200, tags: 100, tag: 250, date: 40, language: 20,
    publisher: 300, place: 300, isbn: 200, series: 300, seriesNumber: 60, volume: 60, edition: 150, pages: 100, bookTitle: 500,
    publication: 300, articleVolume: 60, articleIssue: 60, articlePages: 100, doi: 250, issn: 60, conferenceName: 500, proceedingsTitle: 500,
  };
  // nom affiché et accord de « trop long »
  const LABEL = {
    title: ['Titre', ''], date: ['Date', 'ue'], language: ['Langue', 'ue'], publisher: ['Éditeur', ''], place: ['Lieu', ''], isbn: ['ISBN', ''],
    series: ['Série', 'ue'], seriesNumber: ['Numéro de série', ''], volume: ['Volume', ''], edition: ['Édition', 'ue'], pages: ['Pages', 'ues'],
    bookTitle: ['Titre de l’ouvrage', ''], publication: ['Revue', 'ue'], articleVolume: ['Volume', ''], articleIssue: ['Numéro', ''], articlePages: ['Pages', 'ues'],
    doi: ['DOI', ''], issn: ['ISSN', ''], conferenceName: ['Nom de la manifestation', ''], proceedingsTitle: ['Titre des actes', ''],
  };
  const COMMON = ['title', 'date', 'language'], BOOK = ['publisher', 'place', 'isbn', 'series', 'seriesNumber', 'volume', 'edition', 'pages'];
  const FIELDS = {
    book: [...COMMON, ...BOOK], bookSection: [...COMMON, 'bookTitle', ...BOOK],
    journalArticle: [...COMMON, 'publication', 'articleVolume', 'articleIssue', 'articlePages', 'doi', 'issn', 'publisher', 'place'],
    conferencePaper: [...COMMON, 'conferenceName', 'proceedingsTitle', 'publisher', 'place', 'pages', 'doi'],
  };
  const len = (v) => String(v == null ? '' : v).trim().length;
  const n = (x) => String(x).replace(/\B(?=(\d{3})+$)/g, '\u202f');

  // Champs trop longs d'une notice, pour son type seulement : [{ field, label, max, length, msg }]
  function tooLong(p) {
    const out = (FIELDS[p.pubType] || COMMON).filter((f) => len(p[f]) > LIMITS[f])
      .map((f) => ({ field: f, label: LABEL[f][0] + ' trop long' + LABEL[f][1], max: LIMITS[f], length: len(p[f]) }));
    if ((Array.isArray(p.authors) ? p.authors : []).some((a) => a && (len(a.firstName) > LIMITS.name || len(a.lastName) > LIMITS.name))) out.push({ field: 'authors', label: 'Nom d’auteur trop long', max: LIMITS.name });
    out.forEach((x) => { x.msg = `${x.label}\u00a0: ${x.length ? n(x.length) + '\u00a0caractères, ' : ''}${n(x.max)}${x.length ? '' : '\u00a0caractères'} au plus.`; });
    return out;
  }
  // Mots-clés : message, ou ''
  function tagsError(tags) {
    const l = Array.isArray(tags) ? tags : [];
    if (l.length > LIMITS.tags) return `Trop de mots-clés\u00a0: ${l.length}, ${LIMITS.tags} au plus.`;
    const long = l.find((t) => len(t) > LIMITS.tag);
    return long ? `Mot-clé trop long\u00a0: «\u00a0${String(long).trim().slice(0, 40).toWellFormed()}…\u00a0», ${LIMITS.tag}\u00a0caractères au plus. Séparez les mots-clés par des points-virgules.` : '';
  }

  const api = { LIMITS, tooLong, tagsError };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Limites = api;
})(typeof window !== 'undefined' ? window : globalThis);
