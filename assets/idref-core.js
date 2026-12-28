/* Publications d'un chercheur d'après IdRef (Abes, Licence Ouverte 2.0) : https://www.idref.fr/services/references/<ppn>.json
   IdRef réunit HAL, Cairn, Sudoc, Érudit, OpenEdition… Fonctions pures, testables hors navigateur (page « Publications à examiner »).
   C'est le navigateur qui interroge IdRef : ses serveurs ne répondent pas à ceux de Netlify (comme theses.fr). Un appel par seconde au plus.
   Réponse : { sudoc: { result: { role: [{ unimarcCode, roleName, doc: [{ citation, referentiel, id, URI, URL }] }] } } } ; un élément seul arrive comme objet.
   Une référence est une phrase, dont la forme dépend de la base (voir READ) ; pour HAL, l'identifiant suffit : la notice est lue dans HAL. */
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

  const clean = (t) => String(t || '').replace(/<[^>]*>/g, ' ').replace(/[\s\u00a0\u202f]+/g, ' ').trim();
  const endYear = (t) => { const m = clean(t).match(/((?:19|20)\d\d)\s*\]?\s*\.?$/); return m ? +m[1] : 0; };
  const bare = (t) => clean(t).replace(/\s*\.+$/, '').replace(/^([LlDd])' /, "$1'").replace(/\s+:\s+/g, ' : ').trim();

  // « NOM Prénom, NOM Prénom L.. Titre. … » → [auteurs, suite]. Un point après une initiale (« W. Gregory ») ne finit pas la liste des auteurs.
  function names(text) {
    const s = clean(text), re = /\s*(\.{1,2})\s+/g; let m;
    if (/^\.\s/.test(s)) return [[], s.replace(/^\.\s+/, '')];
    while ((m = re.exec(s))) {
      const left = s.slice(0, m.index), rest = s.slice(re.lastIndex);
      if (!rest || /^\(?(?:19|20)\d\d\)?\.?$/.test(rest)) break;
      if (m[1] === '.' && /(?:^|[\s-])\p{Lu}$/u.test(left)) {
        const next = rest.match(/^([^,.]*)([,.])(.*)$/), more = next && next[1].trim().split(' ').length <= 2;
        if (more && (next[2] === ',' || !/^\s*(?:(?:19|20)\d\d)?\s*\.?\s*$/.test(next[3]))) continue;      // « W. Gregory, … » : prénom
      }
      const l = left.split(/\s*,\s*/).filter(Boolean);
      return l.every((a) => a.split(' ').length <= 7) ? [l.map(person), rest] : [[], s];
    }
    return [[], s];
  }
  // « SZOSTAK Bérangère L. » → « Szostak Bérangère L. »
  const person = (a) => a.trim().split(' ').map((w) => (w.length > 1 && w === w.toUpperCase() && !/\./.test(w) ? w.toLowerCase().replace(/(^|[-'’])(\p{L})/gu, (x, b, c) => b + c.toUpperCase()) : w)).join(' ');

  function cairn(d) {
    const c = clean(d.citation), path = d.URL.replace(/[?#].*$/, '');
    let m = c.match(/^(.*?),?\s*«\s*(.+)\s*»,?\s*dans\s*:\s*(.+)$/);
    const year = (t) => { const y = t.match(/,\s*((?:19|20)\d\d)(?=\s*[,.]|\s*$)/g); return y ? +y[y.length - 1].replace(/\D/g, '') : 0; };
    if (m) { const y = year(m[3]), book = names(m[3])[1].replace(/,\s*(?:19|20)\d\d(?:,.*|\.?)$/, ''), cut2 = book.lastIndexOf('. '); return { type: 'COUV', authors: names(m[1] + '. x y z')[0], title: m[2], venue: cut2 > 0 ? book.slice(0, cut2) : book, year: y }; }
    m = c.match(/^(.*?)\.?\s*«\s*(.+)\s*»\s*\.?\s*(.+)$/);
    if (m && /\/(?:revue|magazine|numero)-/.test(path)) return { type: 'ART', authors: names(m[1] + '. x y z')[0], title: m[2], venue: m[3].replace(/,\s*(?:19|20)\d\d\b.*$/, ''), year: year(m[3]) || lastYear(m[3]) };
    if (/-page-\d+/.test(path) || /\/(?:revue|magazine|numero)-/.test(path)) return null;
    const [authors, rest] = names(c), body = rest.replace(/,\s*(?:19|20)\d\d\.?$/, ''), k = body.lastIndexOf('. ');
    return { type: 'OUV', authors, title: k > 0 ? body.slice(0, k) : body, venue: k > 0 ? (body.slice(k + 2).split(/\s*,\s*/)[1] || '') : '', year: endYear(c) };
  }
  function sudoc(d) {
    const p = String(d.citation).replace(/\s+/g, ' ').split(' / '), last = p[p.length - 1];
    if (p.length < 2 || (p.length > 2 && /^\s*,/.test(last)) || /\bthèse\b/i.test(last)) return null;            // sans éditeur : une thèse
    return { type: 'OUV', authors: [], title: p[0], venue: clean(last.replace(/^[^:]*:\s*/, '').replace(/\s*,\s*(?:DL|cop\.|impr\.|\[|©)?\s*(?:19|20)\d\d.*$/i, '')), year: lastYear(last) };
  }
  function article(d) {      // Érudit, OpenEdition, Persée : « Auteurs. Titre. année. »
    const y = endYear(d.citation), [authors, rest] = names(d.citation);
    return { type: 'ART', authors, title: rest.replace(/\s*\.?\s*\(?(?:19|20)\d\d\)?\s*\.?\s*$/, ''), venue: '', year: y };
  }
  // scienceplus ne donne qu'un titre et un DOI : sert à compléter une publication trouvée ailleurs
  const doiOnly = (d) => { const m = d.URL.match(/^https?:\/\/doi\.org\/(10\.\d{4,9}\/[^\s#?]+)/i); return m ? { type: '', authors: [], title: d.citation, venue: '', year: 0, doi: m[1].toLowerCase() } : null; };
  const READ = { cairn, sudoc, erudit: article, openedition: article, persee: article, scienceplus: doiOnly };
  const NAME = { cairn: 'Cairn', sudoc: 'Sudoc', erudit: 'Érudit', openedition: 'OpenEdition', persee: 'Persée', scienceplus: 'DOI' };
  const hash = (t) => { let a = 5381, b = 52711; for (const ch of t) { const n = ch.codePointAt(0); a = ((a * 33) ^ n) >>> 0; b = ((b * 33) ^ n) >>> 0; } return a.toString(36) + b.toString(36); };

  // → { hal: [identifiants], docs: [{ halId, uri, doi, title, year, type, authors, venue, src }], aside: n } ; null si la réponse n'a pas la forme attendue
  // aside : thèses, articles grand public, catalogues étrangers (copies de fiches, homonymes fréquents) et références illisibles
  function docs(json, from) {
    const all = roles(json); if (!all) return null;
    const hal = new Set(), out = new Map(); let aside = 0;
    all.filter((r) => MINE[r.code]).forEach((r) => r.docs.forEach((d) => {
      if (d.referentiel === 'hal') { const id = d.id.toLowerCase().replace(/v\d+$/, ''), y = lastYear(d.citation); if (/^[a-z0-9]+-\d{5,10}$/.test(id) && (!y || y >= from)) hal.add(id); return; }
      const read = READ[d.referentiel]; if (!read) { aside++; return; }
      const uri = d.URL.replace(/^http:/, 'https:').replace(/#id$/, '').replace(/\?lang=\w+$/, ''); let x = null;
      try { x = read(d); } catch (e) { console.error(e); }
      const title = x ? bare(x.title) : '';
      if (!x || title.length < 3 || (!x.year && !x.doi)) { aside++; return; }
      if (x.year && x.year < from) return;
      const key = x.doi ? 'doi:' + x.doi : 'ir:' + hash(d.referentiel + uri);
      if (!out.has(key)) out.set(key, { halId: key, uri, doi: x.doi || '', title, year: x.year || null, type: x.type, authors: x.authors, venue: bare(x.venue), inColl: false, src: NAME[d.referentiel] });
    }));
    return { hal: [...hal], docs: [...out.values()], aside };
  }

  const api = { PPN, MINE, ppnOf, url, roles, names, docs };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.IdrefCore = api;
})(typeof self !== 'undefined' ? self : this);
