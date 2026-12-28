/* Références d'un chercheur d'après IdRef (Abes, Licence Ouverte 2.0) : https://www.idref.fr/services/references/<ppn>.json
   Fonctions pures, partagées par le serveur (admin-idref) et la page « Publications à examiner ».
   Réponse d'IdRef : { sudoc: { result: { role: [{ unimarcCode, marc21Code, roleName, count, doc: [{ citation, referentiel, id, URI, URL }] }] } } }
   Un élément seul arrive comme objet, pas comme liste. */
(function (root) {
  'use strict';
  const PPN = /^\d{8}[\dX]$/;
  const MINE = { '070': 'auteur', '340': 'éditeur scientifique', '651': 'directeur de publication' };   // rôles qui font une publication du chercheur
  const list = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);
  const cut = (v, n) => String(v == null ? '' : v).slice(0, n);
  const ppnOf = (c) => { const m = String((c && c.idref) || '').toUpperCase().match(/(?:^|\/)(\d{8}[\dX])(?:\/|$)/); return m ? m[1] : ''; };
  const url = (ppn) => 'https://www.idref.fr/services/references/' + ppn + '.json';

  // → [{ code, name, docs: [{ citation, referentiel, id, URI, URL }] }] ; null si la réponse n'a pas la forme attendue
  function roles(json) {
    const res = json && json.sudoc && json.sudoc.result; if (!res || typeof res !== 'object') return null;
    return list(res.role).filter((r) => r && typeof r === 'object').map((r) => ({ code: cut(r.unimarcCode, 5), name: cut(r.roleName, 80),
      docs: list(r.doc).filter((d) => d && typeof d === 'object').map((d) => ({ citation: cut(d.citation, 600), referentiel: cut(d.referentiel, 30).toLowerCase(), id: cut(d.id, 200), URI: cut(d.URI, 300), URL: cut(d.URL, 300) })) }));
  }
  const lastYear = (t) => { const y = (String(t).replace(/<[^>]*>/g, ' ').match(/\b(?:19|20)\d\d\b/g) || []).map(Number).filter((n) => n <= new Date().getFullYear() + 1); return y.length ? Math.max(...y) : 0; };

  // Bilan d'une réponse, pour le test : nombre par rôle et par source, et deux exemples récents par source
  function summary(json, from) {
    const all = roles(json); if (!all) return null;
    const sources = {}, samples = [], seen = {}; let mine = 0, recent = 0;
    const docs = all.filter((r) => MINE[r.code]).flatMap((r) => r.docs.map((d) => ({ role: r.code, ...d })));
    docs.sort((a, b) => lastYear(b.citation) - lastYear(a.citation)).forEach((d) => {
      mine++; sources[d.referentiel] = (sources[d.referentiel] || 0) + 1; if (lastYear(d.citation) >= from) recent++;
      if ((seen[d.referentiel] = (seen[d.referentiel] || 0) + 1) <= 2) samples.push(d);
    });
    return { roles: all.map((r) => ({ code: r.code, name: r.name, n: r.docs.length })), mine, recent, sources, samples };
  }

  const api = { PPN, MINE, ppnOf, url, roles, lastYear, summary };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.IdrefCore = api;
})(typeof self !== 'undefined' ? self : this);
