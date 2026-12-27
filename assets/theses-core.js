/* Page « Thèses » : rapprochement avec la liste des chercheurs, filtres et chiffres (fonctions pures, testables hors navigateur). */
(function (root) {
  'use strict';
  const CC = typeof module !== 'undefined' && module.exports ? require('./collab-core.js') : root.CollabCore;
  const ppnOf = (c) => (String(c.idref || '').match(/idref\.fr\/(\d{8}[\dX])(?:\D|$)/i) || [])[1] || '';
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
  const api = { ppnOf, label, yearOf, attach, members, filter, stats };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ThesesCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
