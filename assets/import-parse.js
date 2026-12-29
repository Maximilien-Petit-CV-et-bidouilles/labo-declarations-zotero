// assets/import-parse.js — lecture des fichiers d'import (CSV, BibTeX) et mise au modèle de notice du laboratoire.
// Fonctions pures, utilisables dans le navigateur (window.ImportParse) et dans Node (tests).
(function (root) {
  'use strict';

  const FOLD = { 'ł': 'l', 'ø': 'o', 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'ı': 'i' };   // mêmes règles que assets/collab-core.js
  const norm = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[łøßæœđðþı]/g, (c) => FOLD[c]).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const PARTICLES = new Set(['de', 'du', 'des', 'del', 'della', 'di', 'da', 'dos', 'van', 'von', 'der', 'den', 'la', 'le', 'el', 'al', 'bin', 'ben', "d'", 'ter', 'ten']);

  // ───────────── noms ─────────────
  function splitName(full) {
    const t = String(full || '').trim().replace(/\s+/g, ' ').split(' ');
    if (t.length === 1) return { firstName: '', lastName: t[0] };
    let i = t.length - 1;
    while (i > 1 && PARTICLES.has(t[i - 1].toLowerCase())) i--;
    return { firstName: t.slice(0, i).join(' '), lastName: t.slice(i).join(' ') };
  }
  // « Dupont, Jean ; Martin, Paul » ou « Jean Dupont and Paul Martin » (BibTeX : séparateur « and »)
  function parseAuthors(text, sep) {
    const t = String(text || '').trim();
    if (!t) return [];
    const parts = (sep === 'and' ? t.split(/\s+and\s+/i) : t.split(/\s*;\s*|\n/)).map((p) => p.trim()).filter(Boolean);
    // « and others » / « et al. » : liste abrégée, pas un auteur
    return parts.filter((p) => !/^(others|et\s+al\.?)$/i.test(p)).map((p) => {
      if (p.includes(',')) { const [ln, ...fn] = p.split(','); return { firstName: fn.join(',').trim(), lastName: ln.trim() }; }
      return splitName(p);
    }).filter((a) => a.lastName || a.firstName);
  }

  // Plusieurs auteurs lus comme un seul, faute de séparateur : « Dupont Jean, Martin Paul » (CSV) ou « Dupont, Jean, Martin, Paul »
  function mixedAuthors(text, sep) {
    const parts = String(text || '').split(sep === 'and' ? /\s+and\s+/i : /;|\n/).map((p) => p.trim()).filter(Boolean);
    return parts.some((p) => {
      const l = p.split(',').map((x) => x.trim()).filter((x) => x && !/^(jr|sr|i{1,3}|iv)\.?$/i.test(x)), two = (x) => x.split(/\s+/).length > 1;
      if (l.length > 2) return true;
      if (sep === 'and') return false;
      return /\s(et|and|&)\s/i.test(p) || (l.length === 2 && l.every(two) && !PARTICLES.has(l[0].split(/\s+/)[0].toLowerCase()));
    });
  }

  // ───────────── pays ─────────────
  const ISO = ('AF ZA AL DZ DE AD AO AG SA AR AM AU AT AZ BS BH BD BB BE BZ BJ BT BY MM BO BA BW BR BN BG BF BI KH CM CA CV CL CN CY CO KM CG CD KR KP CR CI HR CU DK DJ DM EG AE EC ER ES EE SZ US ET FJ FI FR GA GM GE GH GR GD GT GN GW GQ GY HT HN HU IN ID IQ IR IE IS IL IT JM JP JO KZ KE KG KI KW LA LS LV LB LR LY LI LT LU MK MG MY MW MV ML MT MA MH MU MR MX FM MD MC MN ME MZ NA NR NP NI NE NG NO NZ OM UG UZ PK PW PS PA PG PY NL PE PH PL PT QA CF DO CZ RO GB RU RW KN LC VC WS SM ST SN RS SC SL SG SK SI SB SO SD SS LK SE CH SR SY TJ TW TZ TD TH TL TG TO TT TN TM TR TV UA UY VU VA VE VN YE ZM ZW HK MO ' +
    'GP MQ GF RE YT NC PF PM WF BL MF PR GU VI AS MP AW AI BM KY FK FO GI GL GG JE IM MS PN SH TC VG CW SX BQ AX NU NF CK TK').split(' ');
  const NAME_FIX = { MM: 'Myanmar', CD: 'République démocratique du Congo', CG: 'Congo', PS: 'Palestine', HK: 'Hong Kong', MO: 'Macao', VA: 'Vatican', CZ: 'Tchéquie', TL: 'Timor-Leste' };
  const EXTRA_ALIASES = { 'etats unis': 'US', usa: 'US', 'u s a': 'US', 'royaume uni': 'GB', uk: 'GB', 'grande bretagne': 'GB', angleterre: 'GB', 'republique tcheque': 'CZ', czechia: 'CZ', 'coree du sud': 'KR', russie: 'RU', 'cote d ivoire': 'CI', 'ivory coast': 'CI', birmanie: 'MM', 'pays bas': 'NL', holland: 'NL', hollande: 'NL', suisse: 'CH', allemagne: 'DE' };
  let COUNTRY_INDEX = null;
  function countryIndex() {
    if (COUNTRY_INDEX) return COUNTRY_INDEX;
    const idx = new Map(), names = {};
    ['fr', 'en'].forEach((lang) => {
      let dn = null; try { dn = new Intl.DisplayNames([lang], { type: 'region' }); } catch (_) { /* navigateur ancien */ }
      ISO.forEach((c) => {
        let n = lang === 'fr' && NAME_FIX[c] ? NAME_FIX[c] : ''; if (!n && dn) { try { n = dn.of(c) || ''; } catch (_) { n = ''; } }
        n = String(n).replace(/\s*\(.*?\)\s*/g, ' ').replace(/’/g, "'").replace(/\s+/g, ' ').trim();
        if (n && n !== c) { idx.set(norm(n), c); if (lang === 'fr') names[c] = n; }
      });
    });
    ISO.forEach((c) => idx.set(norm(c), c));
    Object.keys(EXTRA_ALIASES).forEach((k) => idx.set(k, EXTRA_ALIASES[k]));
    COUNTRY_INDEX = { idx, names };
    return COUNTRY_INDEX;
  }
  // « France », « france », « FR », « Germany » → { code:'FR', name:'France' } ; inconnu → null
  function country(raw) {
    const t = String(raw || '').trim(); if (!t) return null;
    const { idx, names } = countryIndex();
    const c = idx.get(norm(t));
    return c ? { code: c, name: names[c] || t } : null;
  }

  // ───────────── dates & booléens ─────────────
  function isoDate(raw, wantFull) {
    const v = String(raw || '').trim(); let y, m, d, x;
    if ((x = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) { y = +x[1]; m = +x[2]; d = +x[3]; }
    else if ((x = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) { d = +x[1]; m = +x[2]; y = +x[3]; }
    else if (!wantFull && (x = v.match(/^(\d{4})-(\d{1,2})$/))) { y = +x[1]; m = +x[2]; }
    else if (!wantFull && (x = v.match(/^(\d{4})$/))) { y = +x[1]; }
    else if (!wantFull && (x = v.match(/^(\d{1,2})\/(\d{4})$/))) { m = +x[1]; y = +x[2]; }
    else return '';
    if (y < 1000 || y > new Date().getFullYear() + 2) return '';
    if (m !== undefined && (m < 1 || m > 12)) return '';
    if (d !== undefined) { const t = new Date(y, m - 1, d); if (t.getMonth() !== m - 1 || t.getDate() !== d) return ''; }
    const p = (n) => String(n).padStart(2, '0');
    return String(y) + (m ? '-' + p(m) + (d ? '-' + p(d) : '') : '');
  }
  // date chiffrée (2025-02-30, 31/04/2024, 2024-13…) qui ne correspond à aucun jour ou mois réel
  const impossibleDate = (raw) => { const v = String(raw || '').trim(); return /^(\d{4}-\d{1,2}(-\d{1,2})?|\d{1,2}\/\d{1,2}\/\d{4}|\d{1,2}\/\d{4})$/.test(v) && !isoDate(v, false); };
  const YN = { yes: 'Yes', oui: 'Yes', y: 'Yes', o: 'Yes', true: 'Yes', 1: 'Yes', vrai: 'Yes', no: 'No', non: 'No', n: 'No', false: 'No', 0: 'No', faux: 'No' };
  const yn = (v) => YN[norm(v)] || '';
  const AUD = { international: 'International', internationale: 'International', national: 'National', nationale: 'National', 'not set': 'Not set', 'non specifiee': 'Not set', 'non specifie': 'Not set' };
  const audience = (v) => AUD[norm(v)] || '';

  // ───────────── CSV ─────────────
  // Détecte le séparateur (; , tabulation), gère les guillemets, le BOM et les retours à la ligne dans les cellules.
  // Un guillemet non refermé avale les lignes suivantes : elles sont comptées (lost), et la ligne fautive est marquée (_broken : nombre de lignes avalées).
  function parseCSV(text) {
    let t = String(text || '').replace(/^\uFEFF/, '');
    if (!t.trim()) return { headers: [], rows: [], lost: 0 };
    const head = t.split(/\r?\n/, 1)[0];
    const counts = { ';': (head.match(/;/g) || []).length, ',': (head.match(/,/g) || []).length, '\t': (head.match(/\t/g) || []).length };
    const sep = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    const rows = []; let row = [], cell = '', q = false, from = 0; const raw = new Map(), end = (i) => { row.push(cell); raw.set(row, t.slice(from, i)); rows.push(row); row = []; cell = ''; };
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) {
        if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
      } else if (c === '"') q = true;
      else if (c === sep) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; end(i); from = i + 1; }
      else cell += c;
    }
    const open = q; if (cell !== '' || row.length) end(t.length);
    const nonEmpty = rows.filter((r) => r.some((c) => String(c).trim() !== ''));
    if (!nonEmpty.length) return { headers: [], rows: [], lost: 0 };
    const headers = nonEmpty[0].map((h) => norm(h).replace(/ /g, '_'));
    // dans une cellule sur plusieurs lignes, une ligne qui a autant de colonnes que le tableau, ou qui commence par un type de notice, est une notice avalée (une ligne au bon nombre de colonnes est normale)
    const eaten = (r) => raw.get(r).split(/\r\n|\n|\r/).slice(1).filter((l) => { const n = l.split(sep).length - 1; return n >= 3 && (CSV_TYPES[norm(l.split(sep)[0]).replace(/ /g, '')] || (n >= headers.length - 1 && r.length !== headers.length)); }).length;
    let lost = 0; const last = rows[rows.length - 1];
    const out = nonEmpty.slice(1).map((r, k) => { const o = { _line: k + 2 }, n = eaten(r); lost += n; if (n || (open && r === last)) o._broken = n; headers.forEach((h, i) => { if (h) o[h] = String(r[i] == null ? '' : r[i]).trim(); }); return o; });
    return { headers, rows: out, lost };
  }

  // ───────────── LaTeX → texte ─────────────
  const ACC = {
    "'": { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', y: 'ý', c: 'ć', n: 'ń', s: 'ś', z: 'ź', A: 'Á', E: 'É', I: 'Í', O: 'Ó', U: 'Ú', Y: 'Ý', C: 'Ć', N: 'Ń', S: 'Ś', Z: 'Ź' },
    '`': { a: 'à', e: 'è', i: 'ì', o: 'ò', u: 'ù', A: 'À', E: 'È', I: 'Ì', O: 'Ò', U: 'Ù' },
    '^': { a: 'â', e: 'ê', i: 'î', o: 'ô', u: 'û', A: 'Â', E: 'Ê', I: 'Î', O: 'Ô', U: 'Û' },
    '"': { a: 'ä', e: 'ë', i: 'ï', o: 'ö', u: 'ü', y: 'ÿ', A: 'Ä', E: 'Ë', I: 'Ï', O: 'Ö', U: 'Ü' },
    '~': { a: 'ã', n: 'ñ', o: 'õ', A: 'Ã', N: 'Ñ', O: 'Õ' },
    c: { c: 'ç', C: 'Ç', s: 'ş', S: 'Ş' },
    v: { c: 'č', s: 'š', z: 'ž', r: 'ř', e: 'ě', C: 'Č', S: 'Š', Z: 'Ž', R: 'Ř' },
    '.': { z: 'ż', Z: 'Ż' }, u: { g: 'ğ', G: 'Ğ' }, H: { o: 'ő', u: 'ű', O: 'Ő', U: 'Ű' },
  };
  function latex(s) {
    let t = String(s == null ? '' : s);
    t = t.replace(/\\([`'^"~.])\s*\{?\\?([A-Za-z])\}?/g, (m, a, ch) => (ACC[a] && ACC[a][ch === 'i' ? 'i' : ch]) || ch);
    t = t.replace(/\\([cvuH])\s*\{\s*\\?([A-Za-z])\s*\}/g, (m, a, ch) => (ACC[a] && ACC[a][ch]) || ch);
    t = t.replace(/\\([cvuH])\s+([A-Za-z])/g, (m, a, ch) => (ACC[a] && ACC[a][ch]) || ch);
    const SP = { '\\ss': 'ß', '\\ae': 'æ', '\\AE': 'Æ', '\\oe': 'œ', '\\OE': 'Œ', '\\o': 'ø', '\\O': 'Ø', '\\aa': 'å', '\\AA': 'Å', '\\l': 'ł', '\\L': 'Ł', '\\i': 'ı' };
    t = t.replace(/\\(ss|ae|AE|oe|OE|aa|AA|o|O|l|L|i)(?![A-Za-z])\s?/g, (m, k) => SP['\\' + k]);
    t = t.replace(/\\([&%$#_{}])/g, '$1').replace(/\\textendash|--/g, '–').replace(/~/g, ' ').replace(/\\textasciitilde\{\}/g, '~');
    t = t.replace(/\\[A-Za-z]+\s?/g, '').replace(/[{}]/g, '');
    return t.replace(/\s+/g, ' ').trim();
  }

  // ───────────── BibTeX ─────────────
  // Retourne [{ type, key, fields:{nom:valeur}, line, broken }] ; broken : une accolade manque, l'entrée a avalé ce nombre d'entrées suivantes (0 : aucune)
  const NEXT_ENTRY = /^[ \t]*@(?:article|book|booklet|inbook|incollection|inproceedings|conference|proceedings|manual|mastersthesis|phdthesis|thesis|techreport|report|online|unpublished|misc)\s*[{(]/gim;
  function readBibtex(text) {
    const src = String(text || '').replace(/^\uFEFF/, '');
    const out = []; const re = /@([A-Za-z]+)\s*[{(]/g; let m;
    while ((m = re.exec(src))) {
      const type = m[1].toLowerCase();
      let i = re.lastIndex; const open = src[i - 1]; const close = open === '(' ? ')' : '}';
      // contenu jusqu'à l'accolade fermante correspondante
      let depth = 1, j = i, inQ = false;
      for (; j < src.length && depth > 0; j++) {
        const c = src[j];
        if (c === '\\') { j++; continue; }
        if (c === open && !inQ) depth++; else if (c === close && !inQ) depth--;
      }
      const body = src.slice(i, j - 1); re.lastIndex = j;
      if (['comment', 'string', 'preamble'].includes(type)) continue;
      const comma = body.indexOf(',');
      const key = comma < 0 ? body.trim() : body.slice(0, comma).trim();
      const fields = {}; let rest = comma < 0 ? '' : body.slice(comma + 1);
      const fre = /([A-Za-z][A-Za-z0-9_:-]*)\s*=\s*/g; let fm;
      while ((fm = fre.exec(rest))) {
        let k = fre.lastIndex, val = '';
        const c = rest[k];
        if (c === '{') { let d = 1, e = k + 1; for (; e < rest.length && d > 0; e++) { if (rest[e] === '\\') { e++; continue; } if (rest[e] === '{') d++; else if (rest[e] === '}') d--; } val = rest.slice(k + 1, e - 1); fre.lastIndex = e; }
        else if (c === '"') { let e = k + 1; for (; e < rest.length; e++) { if (rest[e] === '\\') { e++; continue; } if (rest[e] === '"') break; } val = rest.slice(k + 1, e); fre.lastIndex = e + 1; }
        else { const e = rest.slice(k).search(/[,\s}]/); const len = e < 0 ? rest.length - k : e; val = rest.slice(k, k + len); fre.lastIndex = k + len; }
        fields[fm[1].toLowerCase()] = val.trim();
      }
      const eaten = (body.match(NEXT_ENTRY) || []).length, broken = eaten || depth > 0 ? { broken: eaten } : {};
      out.push({ type, key, fields, ...broken, line: src.slice(0, m.index).split('\n').length });
    }
    return out;
  }

  const BIB_TYPES = { article: 'journalArticle', book: 'book', incollection: 'bookSection', inbook: 'bookSection', inproceedings: 'conferencePaper', conference: 'conferencePaper' };
  const LANGS = { francais: 'fr', french: 'fr', anglais: 'en', english: 'en', espagnol: 'es', spanish: 'es', allemand: 'de', german: 'de', italien: 'it', italian: 'it', portugais: 'pt', portuguese: 'pt' };
  function lang(v) {
    const l = String(v || '').trim(); if (!l) return '';
    if (/^[a-z]{2}([-_][A-Za-z]{2})?$/.test(l)) return l.slice(0, 2).toLowerCase();
    return LANGS[norm(l)] || '';
  }
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  // Entrée BibTeX → modèle de notice. conf : champs spécifiques aux communications (null sinon)
  const after = (n) => (n ? (n > 1 ? ' : les ' + n + ' notices suivantes n’ont pas été lues' : ' : la notice suivante n’a pas été lue') : '');
  function fromBibtex(e) {
    if (e.broken != null) return { ok: false, line: e.line, label: e.key || '@' + e.type, reason: 'Accolade manquante dans cette entrée (ligne ' + e.line + ')' + after(e.broken) + '.' };
    const f = {}; Object.keys(e.fields).forEach((k) => { f[k] = latex(e.fields[k]); });
    const pubType = BIB_TYPES[e.type];
    if (!pubType) return { ok: false, line: e.line, label: e.key || '@' + e.type, reason: 'Type BibTeX non géré (@' + e.type + ').' };
    const year = (f.year || f.date || '').match(/(19|20)\d\d/); let date = year ? year[0] : '';
    const mo = MONTHS[String(f.month || '').toLowerCase().slice(0, 3)] || (/^\d{1,2}$/.test(f.month || '') ? +f.month : 0);
    if (date && mo >= 1 && mo <= 12) { date += '-' + String(mo).padStart(2, '0'); if (/^\d{1,2}$/.test(f.day || '')) date += '-' + String(+f.day).padStart(2, '0'); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(f.date || '')) date = f.date;
    const badDates = [date, f['x-conferencestartdate'], f['x-conferenceenddate']].filter(impossibleDate);
    const kw = (f.keywords || '').split(/[;,]/).map((k) => k.trim()).filter(Boolean);
    const it = {
      pubType, title: f.title || '', authors: parseAuthors(e.fields.author || e.fields.editor || '', 'and').map((a) => ({ firstName: latex(a.firstName), lastName: latex(a.lastName) })),
      date, language: lang(f['x-language'] || f.language || f.langid), abstract: f.abstract || '', tags: [...new Set(kw)].slice(0, 30),
      doi: String(f.doi || '').replace(/^https?:\/\/(dx\.)?doi\.org\//i, ''), halId: parseHalId(f['hal_id'] || f.halid || f.url || ''),
      publisher: f.publisher || '', place: '', pages: (f.pages || '').replace(/\s*[-–—]+\s*/g, '-'), isbn: f.isbn || '', issn: f.issn || '',
      publication: '', articleVolume: '', articleIssue: '', articlePages: '', bookTitle: '', series: f.series || '', volume: f.volume || '', edition: f.edition || '',
      conferenceName: '', conf: null, _badDates: badDates, _mixed: mixedAuthors(e.fields.author || e.fields.editor, 'and') ? '« and »' : '', _others: /\band\s+others\s*$/i.test(e.fields.author || e.fields.editor || ''), _src: 'Entrée ' + (e.key || '?') + ' (ligne ' + e.line + ')',
    };
    if (pubType === 'journalArticle') { it.publication = f.journal || f.journaltitle || ''; it.articleVolume = f.volume || ''; it.articleIssue = f.number || f.issue || ''; it.articlePages = it.pages; it.place = f.address || ''; }
    else if (pubType === 'bookSection') { it.bookTitle = f.booktitle || ''; it.place = f.address || ''; }
    else if (pubType === 'book') { it.place = f.address || ''; }
    else {
      it.conferenceName = f.booktitle || f.eventtitle || f.conference || '';
      const parts = String(f.address || '').split(',').map((x) => x.trim()).filter(Boolean);
      const city = f['x-city'] || f['x-town'] || (parts.length >= 2 ? parts.slice(0, -1).join(' ') : parts[0] || '');
      const co = country(f['x-country'] || (parts.length >= 2 ? parts[parts.length - 1] : ''));
      it.conf = {
        city, country: co ? co.code : '', countryName: co ? co.name : (parts.length >= 2 ? parts[parts.length - 1] : ''),
        startDate: isoDate(f['x-conferencestartdate'] || '', true) || (/^\d{4}-\d{2}-\d{2}$/.test(date) ? date : ''),
        endDate: isoDate(f['x-conferenceenddate'] || '', true), audience: audience(f['x-audience']),
        peer: yn(f['x-peerreviewing']), invited: yn(f['x-invitedcommunication']), proceedings: yn(f['x-proceedings']),
      };
    }
    return { ok: true, item: finish(it), line: e.line };
  }

  // ───────────── CSV modèle du laboratoire ─────────────
  const TEMPLATE_HEADERS = ['type', 'titre', 'auteurs', 'date', 'revue_ouvrage_ou_manifestation', 'volume', 'numero', 'pages', 'editeur', 'lieu', 'doi', 'issn', 'isbn', 'langue', 'resume', 'mots_cles', 'hal_id', 'ville', 'pays', 'date_debut', 'date_fin', 'public', 'comite_lecture', 'invitee', 'actes'];
  const TEMPLATE_SAMPLE = [
    ['article', 'Titre de l’article', 'Dupont, Marie; Martin, Paul', '2024-06-15', 'Nom de la revue', '12', '3', '123-145', '', '', '10.1000/exemple', '1234-5678', '', 'fr', '', 'gestion; innovation', '', '', '', '', '', '', '', '', ''],
    ['communication', 'Titre de la communication', 'Dupont, Marie', '2025-06-12', 'Nom du colloque', '', '', '', '', '', '', '', '', 'fr', '', 'gestion', '', 'Lyon', 'France', '2025-06-12', '2025-06-14', 'International', 'oui', 'non', 'oui'],
  ];
  function templateCSV() {
    const q = (c) => /[;"\n]/.test(c) ? '"' + String(c).replace(/"/g, '""') + '"' : c;
    return '\uFEFF' + [TEMPLATE_HEADERS].concat(TEMPLATE_SAMPLE).map((r) => r.map(q).join(';')).join('\r\n') + '\r\n';
  }
  const CSV_TYPES = { article: 'journalArticle', revue: 'journalArticle', journalarticle: 'journalArticle', livre: 'book', ouvrage: 'book', book: 'book', chapitre: 'bookSection', booksection: 'bookSection', communication: 'conferencePaper', conference: 'conferencePaper', conferencepaper: 'conferencePaper', colloque: 'conferencePaper' };

  function fromTemplateRow(r) {
    const pubType = CSV_TYPES[norm(r.type).replace(/ /g, '')];
    const label = r.titre || r.title || '(sans titre)';
    if (r._broken != null) return { ok: false, line: r._line, label: label.split('\n')[0].slice(0, 120), reason: 'Guillemet non refermé dans la ligne ' + r._line + after(r._broken) + '.' };
    if (!pubType) return { ok: false, line: r._line, label, reason: 'Type inconnu : « ' + (r.type || '') + ' » (attendu : article, livre, chapitre, communication).' };
    const venue = r.revue_ouvrage_ou_manifestation || '';
    const kw = (r.mots_cles || '').split(/[;,]/).map((k) => k.trim()).filter(Boolean);
    const it = {
      pubType, title: r.titre || r.title || '', authors: parseAuthors(r.auteurs || r.authors || ''), date: isoDate(r.date, false) || r.date || '',
      language: lang(r.langue), abstract: r.resume || '', tags: [...new Set(kw)].slice(0, 30), doi: String(r.doi || '').replace(/^https?:\/\/(dx\.)?doi\.org\//i, ''), halId: parseHalId(r.hal_id || ''),
      publisher: r.editeur || '', place: r.lieu || '', pages: (r.pages || '').replace(/\s*[-–—]+\s*/g, '-'), isbn: r.isbn || '', issn: r.issn || '',
      publication: '', articleVolume: '', articleIssue: '', articlePages: '', bookTitle: '', series: '', volume: r.volume || '', edition: '',
      conferenceName: '', conf: null, _mixed: mixedAuthors(r.auteurs || r.authors) ? 'un point-virgule' : '', _badDates: [r.date, r.date_debut, r.date_fin].filter(impossibleDate), _src: 'Ligne ' + r._line,
    };
    if (pubType === 'journalArticle') { it.publication = venue; it.articleVolume = r.volume || ''; it.articleIssue = r.numero || ''; it.articlePages = it.pages; }
    else if (pubType === 'bookSection') it.bookTitle = venue;
    else if (pubType === 'conferencePaper') {
      it.conferenceName = venue;
      const co = country(r.pays);
      const start = isoDate(r.date_debut, true) || (/^\d{4}-\d{2}-\d{2}$/.test(it.date) ? it.date : '');
      it.conf = { city: r.ville || '', country: co ? co.code : '', countryName: co ? co.name : r.pays || '', startDate: start, endDate: isoDate(r.date_fin, true), audience: audience(r.public), peer: yn(r.comite_lecture), invited: yn(r.invitee), proceedings: yn(r.actes) };
    }
    return { ok: true, item: finish(it), line: r._line };
  }

  function parseHalId(raw) {
    const m = String(raw || '').match(/\b((?:hal|halshs|tel|medihal|inserm|pasteur|cel|dumas|ird|cirad|emse|inria|in2p3)-\d{5,10})(?:v\d+)?\b/i);
    return m ? m[1].toLowerCase() : '';
  }

  // ───────────── contrôle des champs ─────────────
  // Renvoie { fatal, missing, blocked } : fatal = champ obligatoire absent ; blocked = valeur refusée ; missing = à compléter (import possible)
  // Mêmes limites que les formulaires et le serveur (assets/limites.js)
  const { LIMITS, tooLong, tagsError } = typeof module !== 'undefined' && module.exports ? require('./limites.js') : root.Limites;
  function check(it) {
    const fatal = [], missing = [];
    if (!String(it.title || '').trim()) fatal.push('titre');
    if (!(it.authors || []).some((a) => a.lastName)) fatal.push('auteur');
    // une valeur trop longue ou une date impossible n'est jamais coupée ni corrigée en silence
    const blocked = (it._badDates || []).map((d) => 'date impossible (« ' + d + ' »)');
    tooLong(it).forEach((x) => blocked.push(x.label.replace(/^(?!ISBN|ISSN|DOI)./, (c) => c.toLowerCase()) + ' (' + x.max + ' caractères au plus)'));
    if ((it.authors || []).length > LIMITS.authors) blocked.push('trop d’auteurs (' + LIMITS.authors + ' au plus)');
    if (String(it.abstract || '').length > LIMITS.abstract) missing.push('résumé trop long (il sera coupé à ' + LIMITS.abstract.toLocaleString('fr-FR') + ' caractères)');
    if (tagsError(it.tags)) missing.push('mots-clés trop nombreux ou trop longs (' + LIMITS.tags + ' gardés au plus, coupés à ' + LIMITS.tag + ' caractères)');
    if (it._others) missing.push('liste d’auteurs (le fichier indique « and others »)');
    if (it._mixed) missing.push('auteurs (plusieurs noms semblent lus comme un seul : séparez-les par ' + it._mixed + ' dans le fichier)');
    if (!it.date) missing.push('date');
    if (it.pubType === 'journalArticle' && !it.publication) missing.push('revue');
    if (it.pubType === 'bookSection' && !it.bookTitle) missing.push('titre de l’ouvrage');
    if ((it.pubType === 'book' || it.pubType === 'bookSection') && !it.publisher) missing.push('éditeur');
    if (it.pubType === 'conferencePaper') {
      const c = it.conf || {};
      if (!it.conferenceName) missing.push('nom de la manifestation');
      if (!c.city) missing.push('ville');
      if (!c.country) missing.push('pays');
      if (!c.startDate) missing.push('date de début (jour exact)');
      if (!it.language) missing.push('langue');
      if (!c.audience) missing.push('public');
      if (!c.peer) missing.push('comité de lecture');
      if (!c.invited) missing.push('communication invitée');
      if (!c.proceedings) missing.push('actes');
    }
    return { fatal, missing, blocked };
  }
  function finish(it) { it._check = check(it); return it; }

  // ───────────── notice → envoi (modèle du formulaire de déclaration + Extra) ─────────────
  // batch : { declarant, optHal, optComms, axes:[], source }
  function toPayload(it, batch) {
    const lines = [];
    if (it.halId) lines.push('HAL: ' + it.halId);
    lines.push('Declarant: ' + batch.declarant);
    if (batch.source) lines.push('Import: ' + batch.source);
    let extra = lines.join('\n') + '\n\n[DLAB]\nhal_create: ' + batch.optHal + '\ncomms_publish: ' + batch.optComms + '\naxes: ' + (batch.axes && batch.axes.length ? batch.axes.join(',') : 'none') + '\n[/DLAB]';
    const p = {
      pubType: it.pubType, title: it.title, authors: it.authors, date: it.date, language: it.language, abstract: it.abstract, tags: it.tags,
      publisher: it.publisher, place: it.place, pages: it.pages, isbn: it.isbn, issn: it.issn, doi: it.doi,
      publication: it.publication, articleVolume: it.articleVolume, articleIssue: it.articleIssue, articlePages: it.articlePages,
      bookTitle: it.bookTitle, series: it.series, volume: it.volume, edition: it.edition,
    };
    if (it.pubType === 'conferencePaper') {
      const c = it.conf || {};
      p.conferenceName = it.conferenceName; p.proceedingsTitle = it.conferenceName;
      p.place = [c.city, c.countryName].filter(Boolean).join(', ') || it.place;
      p.date = c.startDate || it.date;
      const tex = [['tex.x-conferencestartdate', c.startDate], ['tex.x-conferenceenddate', c.endDate], ['tex.x-audience', c.audience], ['tex.x-peerreviewing', c.peer],
        ['tex.x-invitedcommunication', c.invited], ['tex.x-proceedings', c.proceedings], ['tex.x-country', c.country], ['tex.x-language', it.language]]
        .filter(([, v]) => v).map(([k, v]) => k + ': ' + v);
      if (tex.length) extra += '\n\n' + tex.join('\n');
    }
    p.extra = extra;
    return p;
  }

  const api = { LIMITS, norm, splitName, parseAuthors, mixedAuthors, country, isoDate, parseCSV, latex, readBibtex, fromBibtex, fromTemplateRow, templateCSV, TEMPLATE_HEADERS, parseHalId, check, finish, toPayload };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ImportParse = api;
})(typeof window !== 'undefined' ? window : globalThis);
