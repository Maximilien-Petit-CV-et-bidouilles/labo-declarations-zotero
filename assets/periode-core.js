/* Deux périodes dans la même base Zotero, d'après l'année de publication :
   « Évaluation » : depuis START, notices à soigner pour la prochaine évaluation ; « Archives » : avant START, collectées sans exigence de détail.
   Une notice sans année reste dans « Évaluation » : elle ne doit pas échapper au contrôle. Pour changer la limite, modifier START ici seulement. */
(function (root) {
  'use strict';
  const START = 2024;
  const yearOf = (it) => +((String((it && (it.date || it.year)) || '').match(/(?:19|20)\d\d/) || [0])[0]);
  const isArchive = (it) => { const y = yearOf(it); return y > 0 && y < START; };
  const OPTIONS = [['eval', `Évaluation (depuis ${START})`], ['arch', `Archives (avant ${START})`]];
  const html = () => OPTIONS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  // v : '' ou 'all' (tout), 'eval', 'arch', ou une année
  const match = (it, v) => (!v || v === 'all' ? true : v === 'arch' ? isArchive(it) : v === 'eval' ? !isArchive(it) : String(yearOf(it) || '') === String(v));
  const api = { START, yearOf, isArchive, OPTIONS, html, match };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Periode = api;
})(typeof self !== 'undefined' ? self : this);
