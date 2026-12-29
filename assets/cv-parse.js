/* Lecture d'une liste de publications copiée d'un CV ou d'une page web (page Import).
   Fonctions pures : window.CvParse dans le navigateur, module dans les tests.
   Une ligne est une publication si elle commence par des auteurs (et rien d'autre), suivis d'une année et d'un titre.
   Dans le doute, elle est mise de côté : le chercheur peut la rattraper à la main. */
(function (root) {
  'use strict';
  const P = typeof module !== 'undefined' && module.exports ? require('./import-parse.js') : root.ImportParse;

  // ───────────── auteurs ─────────────
  const PART = "(?:(?:[Dd]e(?:\\s[Ll]a)?|[Dd]u|[Dd]es|[Dd]['’]|[Vv]an(?:\\s[Dd]e[rn]?)?|[Vv]on|[Dd]er|[Ll][ae]|[Ee]l|[Aa]l|[Bb]en|[Dd][ia])\\s?)";
  const W = "\\p{Lu}[\\p{L}'’]*(?:-\\p{L}[\\p{L}'’]*)*";
  const FAM = `${PART}?${W}(?:\\s${PART}?${W}){0,3}`, ONE = `${PART}?${W}`;
  const INI = "\\p{Lu}\\p{Ll}?\\.(?:\\s?-?\\s?\\p{Lu}\\p{Ll}?\\.)*", INI0 = "\\p{Lu}(?:-?\\p{Lu}){0,2}(?![\\p{L}.])";
  const CAPS = "\\p{Lu}[\\p{Lu}'’-]+(?:\\s\\p{Lu}[\\p{Lu}'’-]+){0,2}(?!\\p{Ll})", GIV = "\\p{Lu}\\p{Ll}[\\p{Ll}'’]*(?:[-\\s]\\p{Lu}\\p{Ll}[\\p{Ll}'’]*){0,2}";
  const END = "(?=\\s*(?:[,;&(/.:«“\"]|et\\s|and\\s|avec\\s|with\\s|$))";
  const DOT = "(?<=\\.)(?=\\s+[\\p{Lu}\\d])";                      // « Hermel P. Le titre… » : le point du prénom suffit
  const rx = (s, dot) => new RegExp('^' + s + (dot ? `(?:${END}|${DOT})` : END), 'u');
  // [motif, place du nom, place du prénom, sûr]
  const FORMS = [
    [rx(`(${FAM}),\\s*(${INI})`, true), 1, 2, true],            // Bartoli, A.
    [rx(`(${CAPS}),?\\s+(${GIV})`), 1, 2, true],          // BARTOLI Annie
    [rx(`(${GIV})\\s+(${CAPS})`), 2, 1, true],            // Annie BARTOLI
    [rx(`(${INI})\\s*(${FAM})`), 2, 1, true],             // A. Bartoli
    [rx(`(${FAM})\\s+(${INI})`, true), 1, 2, true],             // Bartoli A.
    [rx(`(${FAM}),?\\s+(${INI0})`), 1, 2, true],          // Bartoli A
    [new RegExp(`^(${ONE}),\\s*(${GIV})(?=\\s*(?:;|&|et\\s|and\\s|\\.?$))`, 'u'), 1, 2, false],   // Bartoli, Annie
    [rx(`(${GIV})\\s+(${ONE})`), 2, 1, false],            // Annie Bartoli
  ];
  const SEP = /^(?:[\s,;&/]+|(?:et|and|avec|with)\s+)+/u;
  const ROLE = /^\s*\(?\s*(?:dirs?|eds?|éds?|coords?|sous la direction|directeurs?|editors?|coordinat\p{L}+)\.?\s*\)?\s*[.,:]?/iu;

  // Lit des auteurs au début de t → { authors, others, editors, weak, rest }
  function readAuthors(t) {
    const authors = []; let weak = 0, others = false, editors = false, s = t.trim();
    for (;;) {
      const a = s.replace(SEP, '');
      const al = a.match(/^et\s+al(?:ii)?\b\.?|^al\.\s?|^(?:et\s+)?collab\w*\.?/i); if (al && authors.length) { others = true; s = a.slice(al[0].length); break; }
      const hit = FORMS.map((f) => [a.match(f[0]), f]).find((x) => x[0]);
      if (!hit) break;
      const [m, f] = hit;
      authors.push({ firstName: tidyFirst(m[f[2]]), lastName: tidyLast(m[f[1]]) }); if (!f[3]) weak++;
      s = a.slice(m[0].length);
      const r = s.match(ROLE); if (r && /[([]/.test(r[0])) { editors = true; s = s.slice(r[0].length); }
    }
    return { authors, others, editors, weak, rest: s };
  }
  const title1 = (w) => w.split(/([-\s'’])/).map((x) => (x.length > 1 ? x[0] + x.slice(1).toLowerCase() : x)).join('');
  const tidyLast = (n) => { const t = n.trim(); return /\p{Ll}/u.test(t) ? t : title1(t); };                 // BARTOLI → Bartoli
  const tidyFirst = (n) => n.trim().replace(/\.\s*-\s*/g, '.-').replace(/\.(?=\p{Lu})/gu, '. ').replace(/^(\p{Lu})(?:-(\p{Lu}))?$/u, (x, a, b) => a + '.' + (b ? '-' + b + '.' : ''));
  const onlyAuthors = (h) => /^[\s.,:;–-]*$/.test(h.rest.replace(ROLE, ''));

  // ───────────── petites lectures ─────────────
  const YEAR = '(?:19|20)\\d\\d', RANGE = '\\d+\\s*[-–—]\\s*\\d+';
  const LATER = '(?:à paraître|a paraitre|forthcoming|sous presse|in press|accepté|accepted)';
  const pagesOf = (v) => v.replace(/\s*[-–—]+\s*/g, '-').replace(/^(\d+)-(\d+)$/, (x, a, b) => (b.length < a.length ? a + '-' + a.slice(0, a.length - b.length) + b : x));   // 517-26 → 517-526
  const trimP = (v) => String(v || '').replace(/^[\s,.;:–-]+/, '').replace(/[\s,;:–-]+$/, '').replace(/(^|[^.])\.$/, '$1').trim();
  const NOTE = /\s*[([]([^()[\]]*)[)\]]\s*\.?\s*$/, RANK = /FNEGE|HC[ÉE]RES|CNRS|\bABS\b|\bAJG\b|\brang\b|\bprix\b|\baward\b|\béd\.|\bclass[ée]/i;
  const RANK2 = /[\s,;–-]*(?:revue\s+)?(?:class[ée]e?\s+)?(?:(?:FNEGE|HC[ÉE]RES|CNRS|ABS|AJG|rang)\s*[:=]?\s*(?:[A-D]|[1-4]\*?|EM)\b[\s;,/]*)+\.?\s*$/;
  // Mots d'un lien laissés au bout de la référence (« [lien] », « HAL », « Disponible en ligne ») : retirés seulement si la ligne porte un lien
  const LINKED = /https?:|\b10\.\d{4,9}\/|\bhal(?:shs)?-\d/i;
  const LINKWORD = /(?<=[.,;:)\]\d»”])\s*[([⟨<]?\s*(?:(?:lire|voir|consulter|accéder|accès|disponible|accessible|read|available)\s+)?(?:(?:le|au|the|sur|à|on)\s+)?(?:liens?|links?|hal(?:-?shs)?|pdf|doi|url|cairn(?:\.info)?|en ligne|online|ici|here|texte intégral|full text|en libre accès|libre accès|open access|voir|lire|at|from|à l['’]adresse)\s*[)\]⟩>]?\s*[:.]?$/iu;
  function clean(l) {
    let t = l.replace(/[⟨<([]\s*(?:10\.\d{4,9}\/[^\s⟩>]+|hal(?:shs)?-\d+(?:v\d+)?)\s*[⟩>)\]]\.?/gi, ' ').replace(/\bhal(?:shs)?-\d{5,}(?:v\d+)?/gi, ' ').replace(/(?:https?:\/\/|www\.)\S+/gi, ' ').replace(/\b(?:doi|hal)\s*:?\s*(?:10\.\d{4,9}\/|hal-)\S+/gi, ' ').replace(/\b10\.\d{4,9}\/\S+/g, ' ').replace(/\s+/g, ' ').trim();
    if (LINKED.test(l)) for (let n = 0; n < 3 && LINKWORD.test(t); n++) t = t.replace(LINKWORD, '').trim();
    for (let k, n = 0; n < 4; n++) {
      if ((k = t.match(NOTE)) && RANK.test(k[1])) { t = t.slice(0, k.index).trim(); continue; }
      if ((k = t.match(RANK2))) { t = t.slice(0, k.index).trim(); continue; }
      break;
    }
    return t;
  }
  const MONTHS = { janv: 1, janu: 1, fevr: 2, febr: 2, mars: 3, marc: 3, avri: 4, apri: 4, mai: 5, may: 5, juin: 6, june: 6, juil: 7, july: 7, aout: 8, augu: 8, sept: 9, octo: 10, nove: 11, dece: 12 };
  const month = (w) => MONTHS[P.norm(w).slice(0, 4)] || 0;
  function days(t, year) {
    const m = t.match(/(\d{1,2})(?:er)?(?:\s*(?:-|–|et|au|,|&)\s*(\d{1,2}))?(?:er)?\s+(\p{L}{3,9})\.?(?:,?\s+((?:19|20)\d\d))?/u), n = m && month(m[3]) ? null : t.match(/(\p{L}{3,9})\.?\s+(\d{1,2})(?:\s*(?:-|–|and|&)\s*(\d{1,2}))?(?:,?\s+((?:19|20)\d\d))?/u);
    const [d1, d2, mo, y, at] = m && month(m[3]) ? [m[1], m[2], month(m[3]), m[4], m] : n && month(n[1]) ? [n[2], n[3], month(n[1]), n[4], n] : [];
    if (!mo || !(y || year)) return { start: '', end: '', rest: t };
    const iso = (d) => (d ? P.isoDate(`${y || year}-${mo}-${d}`, true) : '');
    return { start: iso(d1), end: iso(d2), rest: t.replace(at[0], ' ') };
  }

  // ───────────── ce qui suit les auteurs et l'année ─────────────
  const QUOTE = /^\s*(?:«\s*([^»]+?)\s*»|“\s*([^”]+?)\s*”|"\s*([^"]+?)\s*")\s*(?=$|[.,;:(]|in\s|dans\s|\p{Lu})/u;
  const CONF = /\b(?:colloque|congrès|conférence|conference|journées?\s+(?:d['’]études?|de recherche|scientifiques?|doctorales?)|symposium|workshop|séminaire|rencontres|annual meeting|états? généraux|université d['’]été|communication (?:à|au|aux|présentée))\b/iu;
  const OTHER = /thèse de doctorat|\bthèse\b.*(?:université|soutenue)|habilitation à diriger|\bHDR\b|ph\.?\s?d\.?\s+(?:thesis|dissertation)|working paper|document de travail|cahiers? de recherche|rapport (?:de recherche|final|pour|remis|au|d['’])/iu;
  const VOL = [/[,.(]?\s*\b(?:vol(?:ume)?s?\.?|tome)\s*[\dIVXLC]/iu, /[,.(]?\s*(?:\bn[°ºo]s?\.?|\bno\.|\bnuméro|\bissue)\s*\d/iu, /[,.;]?\s*(?<![\p{L}\d])\d{1,4}(?:\s?[-–/]\s?\d{1,4})?\s*\(\s*[^()]{1,14}\s*\)/u,
    new RegExp(`,\\s*\\d{1,4}(?:\\s?[-–/]\\s?\\d{1,4})?\\s*[,:]\\s*(?:pp?\\.?\\s*)?${RANGE}`, 'u'), new RegExp(`,\\s*pp?\\.?\\s*${RANGE}`, 'u')];
  const BREAK = /[.?!…»”]\s+(?=[\p{Lu}«“\d])/gu;
  const volAt = (t) => { const i = VOL.map((r) => t.search(r)).filter((x) => x >= 0); return i.length ? Math.min(...i) : -1; };
  const breaks = (t) => [...t.matchAll(BREAK)].filter((m) => !/(?:^|[\s(])(?:\p{Lu}|vol|no|pp?|dir|eds?|cf|etc|St|Dr)\.$/iu.test(t.slice(0, m.index + 1))).map((m) => [m.index + 1, m.index + m[0].length]);

  function volume(t) {
    const g = (r) => { const m = t.match(r); return m ? m[1].trim() : ''; };
    let vol = g(/(?:vol(?:ume)?s?\.?|tome)\s*(\d+(?:\s?[-–/]\s?\d+)?|[IVXLC]+)\b/iu), iss = g(/(?:n[°ºo]s?\.?|no\.|numéro|issue)\s*(\d+(?:\s?[-–/]\s?\d+)?)/iu);
    const c = t.match(/(\d{1,4}(?:\s?[-–/]\s?\d{1,4})?)\s*\(\s*([^()]{1,14}?)\s*\)/u);
    if (!vol && c && !new RegExp('^' + YEAR + '$').test(c[2])) { vol = c[1]; iss = iss || c[2].replace(/^n[°ºo]\s*/i, ''); }
    if (!vol && !iss) { vol = g(new RegExp(`^[\\s,.]*(\\d{1,4}(?:\\s?[-–/]\\s?\\d{1,4})?)\\s*[,:]\\s*(?:pp?\\.?\\s*)?${RANGE}`, 'u')); if (parseInt(vol, 10) >= 100) { iss = vol; vol = ''; } }      // « RFG, 253, p. 7-20 » : un numéro, pas un volume
    const pg = t.match(new RegExp(`pp?\\.?\\s*(${RANGE})`, 'iu')) || t.match(new RegExp(`[,:]\\s*(${RANGE})\\s*\\.?\\s*$`, 'u'));
    return { volume: pagesOf(vol), issue: pagesOf(iss), pages: pg ? pagesOf(pg[1]) : '' };
  }
  const CITY = /^(?:Paris|Lyon|Londres|London|New York|Cham|Berlin|Bruxelles|Louvain-la-Neuve|Caen|Rennes|Grenoble|Cormelles-le-Royal|Oxford|Cambridge|Genève|Montréal|Québec|Bern|Basel|Singapore|Cheltenham)$/i;
  // « Paris, Dunod » / « Dunod, Paris » / « Éditions EMS » / « Vuibert, 12e édition »
  function publisherOf(t) {
    const ed = t.match(/,?\s*(\d+\s?(?:ère|re|ème|e|nd|rd|th)\s+[ée]d(?:ition|\.)?)/iu);
    const seg = t.replace(ed ? ed[0] : '\u0000', '').split(/\s*[,:]\s*|\.\s+/).map(trimP).filter(Boolean).filter((x) => !/^\d+\s*(?:p|pages)\.?$/i.test(x));
    const place = seg.find((x) => CITY.test(x)) || '';
    return { publisher: seg.filter((x) => x !== place && !/^coll(?:ection|\.)/i.test(x))[0] || '', place, edition: ed ? ed[1] : '' };
  }

  function chapter(title, t) {
    let r = t, pages = '';
    const pg = r.match(new RegExp(`[,.]?\\s*\\(?\\s*pp?\\.?\\s*(${RANGE})\\s*\\)?`, 'iu')); if (pg) { pages = pagesOf(pg[1]); r = r.replace(pg[0], pg.index + pg[0].length >= r.length ? '' : '. '); }
    const ed = readAuthors(r); if (ed.authors.length && (ed.editors || !ed.weak)) r = ed.rest.replace(ROLE, '');
    r = r.replace(/,?\s*(?:sous la direction de|dirigé par|coordonné par|edited by)\s+[^,.]+/iu, '');
    r = trimP(r.replace(/(?:\.\s*){2,}/g, '. '));
    const q = r.match(QUOTE); let book, tail;
    if (q) { book = q[1] || q[2] || q[3]; tail = r.slice(q[0].length); }
    else { const b = breaks(r)[0]; if (b) { book = r.slice(0, b[0]); tail = r.slice(b[1]); } else { const s = r.split(/,\s+/); const keep = Math.max(1, s.length - (s.length > 2 && s.some((x) => CITY.test(trimP(x))) ? 2 : 1)); book = s.slice(0, keep).join(', '); tail = s.slice(keep).join(', '); } }
    return { pubType: 'bookSection', title, bookTitle: trimP(book), pages, ...publisherOf(trimP(tail)) };
  }
  function communication(title, t, year) {
    const d = days(t, year); let seg = d.rest.split(/\s*[,;]\s*|\.\s+|\s*\(|\)\s*/).map(trimP).filter(Boolean).filter((x) => !new RegExp(`^(?:${YEAR}|les?|du|pp?\\.?\\s*${RANGE})$`, 'i').test(x));
    const ci = seg.findIndex((x, i) => i && P.country(x) && x.length > 2), co = ci > 0 ? P.country(seg[ci]) : null;
    const k = Math.max(0, seg.findIndex((x) => CONF.test(x)));
    const city = co ? (ci - 1 > k ? seg[ci - 1] : '') : (seg[k + 1] && /^\p{Lu}[\p{L}'’ -]{2,40}$/u.test(seg[k + 1]) && !/universit|iae|école|institut|school|associat/i.test(seg[k + 1]) ? seg[k + 1] : '');
    const stop = co ? (city ? ci - 1 : ci) : (city ? k + 1 : seg.length);
    return { pubType: 'conferencePaper', title, conferenceName: seg.slice(0, stop).filter((x) => !/^(?:communication|actes)$/i.test(x)).join(', ').replace(/^communication\s+(?:présentée\s+|orale\s+)*(?:à\s+l['’]|à\s+la\s+|à\s+|aux?\s+|lors\s+d\S+\s+)/i, '').slice(0, 300),
      conf: { city, country: co ? co.code : '', countryName: co ? co.name : '', startDate: d.start, endDate: d.end, audience: '', peer: '', invited: '', proceedings: '' } };
  }
  const IN = /(?:^|[.,;:?!…»”]\s*)(?:in|dans)\s*:?\s+(?=[\p{Lu}«“"])/iu;
  const EDS = /\((?:dirs?|eds?|éds?|coords?|sous la dir)[^)]*\)|sous la direction de|edited by|\bdir\.\s*,/iu;
  const chapterLike = (t) => EDS.test(t) || new RegExp(`pp?\\.?\\s*${RANGE}`, 'i').test(t);

  // Rubrique du CV (« Chapitres », « Books »…) → type attendu ; '' pour une rubrique sans rapport ; null si la ligne n'est pas un titre de rubrique
  const HEADS = [[/chapit(?:re|er)s?|contributions? (?:à|a|dans|to) (?:des |d['’]|an? )?(?:ouvrages?|livres?|books?|edited)/iu, 'bookSection'],
    [/communications?|conférences?|conferences?|colloques?|congrès|symposi|proceedings/iu, 'conferencePaper'],
    [/articles?|\brevues?\b|journals?\b|journal papers?/iu, 'journalArticle'], [/ouvrages?|livres?|\bbooks?\b|manuels?|monograph/iu, 'book'],
    [/thèses?|rapports?|reports?|working papers?|documents? de travail|prix|distinctions?|awards?|mandats?|responsabilités?|enseignements?|teaching|activités?|activities|expertises?|formations?|parcours|expérience|valorisation|médias?|presse|encadrement|engagements?|informations?|coordonnées|thèmes?|projets?|autres?|divers|other|miscellaneous/iu, '']];
  function heading(line) {
    const t = line.replace(/^\s*(?:[•●▪*#–—-]+|\d{1,2}(?:\.\d{1,2})*[.)]?|[A-Z][.)]|[IVX]+[.)])\s+/, '').replace(/\s*\(\s*\d+\s*\)\s*$/, '').replace(/\s*:\s*$/, '').trim();
    if (!t || t.length > 90 || /[.;,»”]$|\b(?:19|20)\d\d\b|https?:|@/.test(t) || t.split(/\s+/).length > 12) return null;
    const h = HEADS.find((x) => x[0].test(t)); return h ? h[1] : /\p{Lu}{4}/u.test(t) && t === t.toUpperCase() ? '' : null;      // titre en capitales inconnu : on oublie la rubrique
  }
  // La rubrique tranche quand la ligne est ambiguë ; un volume ou un « in … (dir.) » bien visibles gardent le dessus
  function withHint(b, rest, year, hint) {
    if (!hint || b.pubType === hint || (b.pubType === 'book' && (b.edition || /\d+\s*(?:p\.?|pages)\s*$/i.test(rest)))) return b;
    const strong = VOL.slice(0, 3).some((r) => r.test(rest)), q = rest.match(QUOTE), cut = () => {
      if (q) return [trimP(q[1] || q[2] || q[3]), rest.slice(q[0].length)];
      const k = breaks(rest)[0]; if (k) return [trimP(rest.slice(0, k[0])), rest.slice(k[1])];
      const c = rest.indexOf(', '); return c > 8 ? [trimP(rest.slice(0, c)), rest.slice(c + 2)] : null; };
    if (hint === 'journalArticle') return b.pubType === 'book' && b.publisher && !b.edition ? { pubType: hint, title: b.title, publication: b.publisher } : b;
    if (hint === 'book') return b.pubType === 'journalArticle' && !strong ? { pubType: hint, title: b.title, ...publisherOf(b.publication || '') } : b;
    if (strong || (b.pubType === 'bookSection' && b.bookTitle)) return b;
    const c = cut(); if (!c || !trimP(c[1])) return b;
    return hint === 'bookSection' ? (b.pubType === 'conferencePaper' ? b : chapter(c[0], c[1].replace(/^[\s.,;:]*(?:in|dans)\s*:?\s+/iu, ''))) : communication(c[0], c[1], year);
  }
  function body(rest0, year) {
    const soon = rest0.match(new RegExp(`[\\s,.]*[([]?\\s*${LATER}\\s*[)\\]]?\\s*\\.?\\s*$`, 'i')), b = body1(soon ? rest0.slice(0, soon.index) : rest0, year);
    return soon && b.pubType === 'book' && !b.edition ? { pubType: 'journalArticle', title: b.title, publication: b.publisher } : b;      // « Revue X (à paraître) »
  }
  function body1(rest, year) {
    const q = rest.match(QUOTE);
    if (q) {
      const title = trimP(q[1] || q[2] || q[3]), t = rest.slice(q[0].length).trim();
      const i = t.match(new RegExp('^[\\s.,;:]*(?:in|dans)\\s*:?\\s+(?=[\\p{Lu}«“"])', 'iu')); if (i && (chapterLike(t) || volAt(t) < 0)) return chapter(title, t.slice(i[0].length));
      const v = volAt(t);
      if (CONF.test(v >= 0 ? t.slice(0, v) : t)) return communication(title, t, year);
      if (v >= 0) return { pubType: 'journalArticle', title, publication: trimP(t.slice(0, v)), ...volume(t.slice(v)) };
      const u = trimP(t); return u ? { pubType: 'journalArticle', title, publication: u.split(/,\s+/)[0], volume: '', issue: '', pages: '' } : { pubType: 'journalArticle', title };
    }
    const bk = breaks(rest);
    const ch = [...rest.matchAll(new RegExp(IN.source, 'giu'))].find((m) => m.index > 8 && chapterLike(rest.slice(m.index)) && (/[.?!…»”]/.test(m[0]) || EDS.test(rest.slice(m.index))));
    if (ch) return chapter(trimP(rest.slice(0, ch.index + (/^[?!…»”]/.test(ch[0]) ? 1 : 0))), rest.slice(ch.index + ch[0].length));
    const cf = bk.find(([, e]) => CONF.test(rest.slice(e, e + 90))); if (cf) return communication(trimP(rest.slice(0, cf[0])), rest.slice(cf[1]), year);
    const v = volAt(rest);
    if (v > 0) {
      const b = bk.filter(([, e]) => e < v).pop(), head = rest.slice(0, v);
      if (b) return { pubType: 'journalArticle', title: trimP(rest.slice(0, b[0])), publication: trimP(head.slice(b[1])), ...volume(rest.slice(v)) };
      const c = head.lastIndexOf(', '); if (c > 8) return { pubType: 'journalArticle', title: trimP(head.slice(0, c)), publication: trimP(head.slice(c + 2)), ...volume(rest.slice(v)) };
    }
    const c2 = rest.match(/,\s+/g) && rest.split(/,\s+/).findIndex((x, i) => i && CONF.test(x));
    if (c2 > 0) { const s = rest.split(/,\s+/); return communication(trimP(s.slice(0, c2).join(', ')), s.slice(c2).join(', '), year); }
    // livre : « Titre. Éditeur » ; « Titre, 9e édition. Dunod » ; « Titre, Dunod, Paris »
    const ed = rest.match(/,?\s*\(?(\d+\s?(?:ère|re|ème|e|nd|rd|th)\s+[ée]d(?:ition|\.)?)\)?/iu), edition = ed ? ed[1] : '';
    const r1 = rest.replace(/[\s,;.]*\d+\s*(?:p\.?|pages)\s*$/i, ''), r2 = trimP(ed ? r1.replace(ed[0], '').replace(/([,.])\s*(?=[,.])/g, '') : r1), b = breaks(r2).pop();
    if (b) return { pubType: 'book', title: trimP(r2.slice(0, b[0])), ...publisherOf(r2.slice(b[1])), edition };
    const s = r2.split(/,\s+/); if (s.length > 1) { const n = CITY.test(trimP(s[s.length - 1])) || (s.length > 2 && CITY.test(trimP(s[s.length - 2]))) ? 2 : 1; const k = Math.max(1, s.length - n); return { pubType: 'book', title: trimP(s.slice(0, k).join(', ')), ...publisherOf(s.slice(k).join(', ')), edition }; }
    return { pubType: 'book', title: r2, publisher: '', edition };
  }

  // ───────────── une ligne ─────────────
  // known(nom de famille normalisé) : vrai si la personne est connue du laboratoire (lève le doute sur « Prénom Nom » sans majuscules)
  function parseLine(line0, known, hint) {
    const line = line0.slice(0, 2000);
    const raw = line.replace(/^\s*(?:[•●▪◦‣*–—-]|\[\d{1,3}\]|\d{1,3}[.)])\s+/, '').trim(), t = clean(raw);
    const no = (why) => ({ ok: false, text: raw, why });
    const sure = /\b10\.\d{4,9}\/|\bhal(?:shs)?-\d{5}/i.test(line);      // un DOI ou un identifiant HAL : c'est une publication, même avec « Prénom Nom » (citation copiée depuis HAL)
    const good = (h, need) => h.authors.length && onlyAuthors(h) && (!h.weak || need || hint || sure || (known && h.authors.some((a) => known(P.norm(a.lastName)))));
    const make = (h, year, rest) => {
      if (OTHER.test(rest)) return no('Thèse, HDR, rapport ou document de travail : type non géré');
      const b = withHint(body(rest.trim(), year), rest.trim(), year, hint); if (!b.title || b.title.length < 4) return no('Titre introuvable');
      const doi = ((line.match(/10\.\d{4,9}\/[^\s"<>⟨⟩]+/) || [''])[0]).replace(/[.,;)\]]+$/, '');
      const it = Object.assign({ pubType: 'journalArticle', title: '', authors: h.authors, date: year, language: '', abstract: '', tags: [], doi, halId: P.parseHalId(line), publisher: '', place: '', pages: '', isbn: '', issn: '',
        publication: '', articleVolume: '', articleIssue: '', articlePages: '', bookTitle: '', series: '', volume: '', edition: '', conferenceName: '', conf: null, _badDates: [], _others: h.others, _raw: raw }, b);
      if (it.pubType === 'journalArticle') { it.articleVolume = b.volume || ''; it.articleIssue = b.issue || ''; it.articlePages = b.pages || ''; }
      delete it.issue; const isbn = raw.match(/\b97[89][-\s]?(?:\d[-\s]?){9}\d\b/); if (isbn) it.isbn = isbn[0];
      return { ok: true, item: P.finish(it) };
    };
    // 1. Auteurs (2025). Titre…
    let m = t.match(new RegExp(`^(.{2,1500}?)\\s*,?\\s*[([]\\s*(?:(${YEAR})[a-z]?|(${LATER}))\\s*(?:,[^)\\]]*)?[)\\]]\\s*[.,:]?\\s*(.+)$`, 'iu'));
    const m1 = m;
    if (m) { const h = readAuthors(m[1]); if (good(h, QUOTE.test(m[4]))) return make(h, m[2] || '', m[4]); }
    // 2. Auteurs, « Titre », … 2025
    m = t.match(/^(.{2,1500}?)[,:]?\s*(?=[«“"])(.+)$/u);
    if (m) {
      const h = readAuthors(m[1]), q = m[2].match(QUOTE);
      if (q && good(h, true)) {
        const after = m[2].slice(q[0].length), ys = [...after.matchAll(new RegExp(`(?<![\\d–/-])${YEAR}(?![\\d–/-])`, 'g'))], y = ys.pop();
        const later = after.match(new RegExp(LATER, 'i'));
        if (y || later) return make(h, y ? y[0] : '', q[0] + (y && !days(after, '').start ? after.slice(0, y.index).replace(/[\s,(]+$/, '') + after.slice(y.index + 4).replace(/^\s*\)/, '') : after));
      }
    }
    // 3. Auteurs, 2025, Titre…
    m = t.match(new RegExp(`^(.{2,1500}?)(?:\\s*,|(?<=\\.))\\s*(${YEAR})[a-z]?\\s*[,.:]\\s*(.+)$`, 'u'));
    if (m) { const h = readAuthors(m[1]); if (good(h, false)) return make(h, m[2], m[3]); }
    // 4. Auteurs. Titre. Revue, 2018, 30(4)… ou Auteurs, Titre, Éditeur, 2025 : la dernière année isolée
    const h4 = readAuthors(t);
    if (h4.authors.length && (!h4.weak || sure) && /^\s*[,.:]?\s*(?:\p{Lu}|\d)/u.test(h4.rest)) {
      const y = [...h4.rest.matchAll(new RegExp(`(?<![\\d–/-])${YEAR}(?![\\d–/-])`, 'g'))].pop();
      if (y && y.index > 12) return make(h4, y[0], trimP(h4.rest.slice(0, y.index).replace(/[\s,;(]+$/, '')) + h4.rest.slice(y.index + 4).replace(/^\s*\)/, '').replace(/^\s*[;:]\s*/, ', '));
    }
    // auteurs plausibles, mais écrits « Prénom Nom » et inconnus du laboratoire : on demande
    const h5 = m1 && readAuthors(m1[1]); if (h5 && h5.authors.length && onlyAuthors(h5) && !/\b(?:award|prize|prix|best|member|membre|direct\p{L}+|responsable|président)/iu.test(m1[1])) return no('Auteurs à confirmer');
    return no('');
  }

  // Lignes du texte ; une référence coupée par le copier-coller d'un PDF est recollée si elle s'arrête en plein milieu
  // Une ligne coupée est recollée à la suivante, sauf si celle-ci commence une autre référence : auteurs et année, alors que la précédente a déjà les siens
  const HANGING = /(?:[,;:&(«“/-]|(?:^|\s)(?:in|dans|et|and|avec|with|de|du|des|la|le|les|of|the|à|aux?|sur|pour|par|dir\.?|eds?\.?))$/iu, BULLET = /^(?:[•●▪*–—-]|\[\d+\]|\d+[.)])\s*/;
  function lines(text) {
    const dated = new RegExp(`\\b${YEAR}\\b`), other = (prev, s) => dated.test(prev) && !HANGING.test(prev) && dated.test(s) && readAuthors(s.replace(BULLET, '')).authors.length > 0;
    const out = []; let open = false;
    String(text || '').replace(/\r\n?/g, '\n').replace(/[\u00a0\u202f\u2009]/g, ' ').replace(/\u00ad/g, '').split('\n').forEach((l) => {
      const s = l.replace(/\s+/g, ' ').trim(); if (!s) { open = false; return; }
      if (open && out.length && !/[.)»”\d]$/.test(out[out.length - 1]) && !/^(?:[•●▪*–—-]|\[\d|\d{1,3}[.)])\s/.test(s) && !other(out[out.length - 1], s)) out[out.length - 1] += (/\p{Ll}-$/u.test(out[out.length - 1]) ? '' : ' ') + s;
      else { out.push(s); open = readAuthors(s.replace(BULLET, '')).authors.length > 0; }
    });
    return out;
  }
  // → { pubs:[{ ok, item, line }], skipped:[{ text, why, line, maybe }] } ; maybe = commence par des auteurs et porte une année, mais n'a pas été comprise
  function parse(text, known) {
    const pubs = [], skipped = []; let hint = '';
    lines(text).forEach((l, i) => { const h = heading(l); if (h !== null) hint = h; const r = parseLine(l, known, hint); if (r.ok) { r.item._src = 'Ligne ' + (i + 1); pubs.push({ ...r, line: i + 1 }); } else skipped.push({ ...r, line: i + 1, maybe: !!r.why || (r.text.length >= 40 && new RegExp(`\\b${YEAR}\\b`).test(r.text) && ((h) => h.authors.length > 0 && !h.weak)(readAuthors(r.text))) }); });
    return { pubs, skipped };
  }
  // ───────────── liens cachés d'un collage (Word, page web) ─────────────
  // DOI ou identifiant HAL contenu dans l'adresse d'un lien, sinon ''
  function linkId(href) {
    let u = String(href || ''); for (let i = 0; i < 2; i++) { try { u = decodeURIComponent(u); } catch (_) { break; } }      // y compris derrière un lien protégé d'Outlook
    const hal = /(?:hal\.|archives-ouvertes)/i.test(u) && P.parseHalId(u); if (hal) return 'https://hal.science/' + hal;
    const m = u.match(/(?:doi\.org\/|\/doi\/(?:full\/|abs\/|pdf\/|epdf\/|book\/|epub\/)?|[?&]doi=)(10\.\d{4,9}\/[^\s"'<>?#&]+)/i);
    return m ? 'https://doi.org/' + m[1].replace(/(?:\/(?:full|abstract|pdf|html))?[.,;)/]*$/i, '') : '';
  }
  // marked : [{ text, links:[adresse] }] lignes du collage « riche » ; → texte brut où chaque lien est ajouté au bout de sa ligne
  function addLinks(plain, marked) {
    const out = plain.split('\n'), keys = out.map((l) => P.norm(l)); let from = 0, n = 0;
    marked.forEach((m) => {
      const ids = [...new Set(m.links.map(linkId).filter(Boolean))]; if (!ids.length) return;
      const k = P.norm(m.text); let at = -1;
      if (k.length >= 12) at = keys.findIndex((x, i) => i >= from && x && (x.includes(k) || (x.length >= 25 && k.includes(x))));
      else { const i = keys.findIndex((x, j) => j >= from && x === k); for (let j = i; j >= 0; j--) if (keys[j] && keys[j].length > 25) { at = j; break; } }      // « HAL », « Lien » seuls sur leur ligne : la publication au-dessus
      if (at < 0) return; from = k.length >= 12 ? at : from;
      ids.forEach((id) => { const bare = id.replace(/^https:\/\/(?:doi\.org|hal\.science)\//, ''); if (!out[at].toLowerCase().includes(bare.toLowerCase())) { out[at] = out[at].trimEnd() + ' ' + id; n++; } });
    });
    return { text: out.join('\n'), added: n };
  }

  // repères pour pdf-read.js : le texte commence par des auteurs ; c'est un titre de rubrique
  const hooks = { starts: (t) => readAuthors(t.replace(BULLET, '')).authors.length > 0, heading: (t) => heading(t) !== null };

  const api = { hooks, parse, parseLine, readAuthors, lines, heading, linkId, addLinks };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CvParse = api;
})(typeof window !== 'undefined' ? window : globalThis);
