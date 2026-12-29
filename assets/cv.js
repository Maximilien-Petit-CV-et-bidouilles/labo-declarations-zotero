/* assets/cv.js — page « Générer un CV »
   - chercheur choisi dans la liste du laboratoire (chercheurs.js) ou saisi à la main ;
   - publications lues dans Zotero (fonction public-suivi), filtrées sur le nom ;
   - textes en texte simple (jamais de HTML), enregistrés automatiquement dans le navigateur ;
   - export : impression PDF du navigateur, ou Word (.docx) construit à partir des mêmes données. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c]));
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const isHttps = (u) => /^https:\/\//i.test(String(u || ''));
  const LS = 'cv.v4';
  const OLD_MD = 'cv.mdblocks.v3', OLD_INLINE = 'cv.inline.v3';
  // Mots du CV dans les deux langues. L'ordre des rubriques est celui de SECTIONS.
  const SECTIONS = ['presentation', 'titles', 'degrees', 'publications', 'theses', 'teaching'];
  const GROUPS = ['journalArticle', 'book', 'edited', 'bookSection', 'conferencePaper'];
  const WORDS = {
    fr: {
      presentation: 'Présentation', titles: 'Titres et fonctions', degrees: 'Principaux diplômes', publications: 'Productions principales en recherche', theses: 'Direction de thèses', teaching: 'Investissement pédagogique et diffusion de la connaissance',
      journalArticle: 'Articles', book: 'Ouvrages', edited: 'Directions d’ouvrages', bookSection: 'Chapitres d’ouvrages', conferencePaper: 'Communications',
      done: 'Thèses soutenues', open: 'Thèses en cours', with: 'Codirection avec ', and: ' et ', since: 'depuis ', dir: ['(dir.)', '(dir.)'], in: 'Dans : ', also: 'Également paru ', lang: { fr: 'en français', en: 'en anglais', es: 'en espagnol' }, page: 'p. ', pages: 'p. ', amp: ' et ', paper: 'Communication', phd: 'Thèse de doctorat', phdOpen: 'Thèse de doctorat en cours', inBook: 'Dans ', issue: 'n° ', colon: ' : ',
      months: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
    },
    en: {
      presentation: 'Profile', titles: 'Positions', degrees: 'Education', publications: 'Main research outputs', theses: 'PhD supervision', teaching: 'Teaching and outreach',
      journalArticle: 'Journal articles', book: 'Books', edited: 'Edited books', bookSection: 'Book chapters', conferencePaper: 'Conference papers',
      done: 'Completed theses', open: 'Ongoing theses', with: 'Co-supervised with ', and: ' and ', since: 'since ', dir: ['(Ed.)', '(Eds.)'], in: 'In ', also: 'Also published ', lang: { fr: 'in French', en: 'in English', es: 'in Spanish' }, page: 'p. ', pages: 'pp. ', amp: ' & ', paper: 'Conference paper', phd: 'Doctoral dissertation', phdOpen: 'Doctoral dissertation in progress', inBook: 'In ', issue: 'no. ', colon: ': ',
      months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    },
  };
  const W = () => WORDS[state.lang] || WORDS.fr;

  // ───────────── état et enregistrement automatique ─────────────
  const state = { who: '', whoOther: '', people: null, showIds: true, yearMin: '', yearMax: '', sort: 'date_desc', types: ['journalArticle', 'book', 'bookSection', 'conferencePaper'], authorLimit: 0, withEditor: false, lang: 'fr', group: 'type', oneName: true, withTheses: true, merge: true, refStyle: 'lab', apart: {}, excluded: {} };
  const TEXT_KEYS = ['presentation', 'titles', 'degrees', 'teaching'];
  // Nom affiché, contact et textes : une fiche par personne. La saisie libre (« __other ») n'a qu'une fiche.
  const blank = () => ({ name: '', nameManual: false, contact: '', texts: {}, textsEn: {} });
  const filled = (f) => !!f && !!(String(f.contact || '').trim() || [f.texts, f.textsEn].some((t) => Object.values(t || {}).some((v) => String(v || '').trim())));
  function me() { if (!state.people) state.people = {}; return state.people[state.who] || (state.people[state.who] = blank()); }
  const texts = () => (state.lang === 'en' ? me().textsEn : me().texts);
  let ITEMS = null, loadError = '', THESES = null, thesesState = '';      // thesesState : '' | 'loading' | 'ko'

  function loadState() {
    try {
      const raw = localStorage.getItem(LS);
      if (raw) {
        const old = JSON.parse(raw); Object.assign(state, old);
        // avant : un seul jeu de textes pour tout le monde ; il revient à la personne choisie à ce moment-là
        if (!old.people) state.people = { [state.who]: { name: old.nameManual ? old.name || '' : '', nameManual: !!old.nameManual, contact: old.contact || '', texts: old.texts || {}, textsEn: old.textsEn || {} } };
        ['name', 'nameManual', 'contact', 'texts', 'textsEn'].forEach((k) => delete state[k]);
        return;
      }
      // reprise de l'ancienne version (textes Markdown et nom/contact)
      const md = JSON.parse(localStorage.getItem(OLD_MD) || 'null'), inl = JSON.parse(localStorage.getItem(OLD_INLINE) || 'null');
      if (md) TEXT_KEYS.forEach((k) => { if (typeof md['cv.' + k] === 'string') me().texts[k] = md['cv.' + k]; });
      if (inl) { if (typeof inl.name === 'string' && inl.name !== 'Nom Prénom') { me().name = inl.name; me().nameManual = true; } if (typeof inl.contact === 'string' && !/^Email ·/.test(inl.contact)) me().contact = inl.contact; }
    } catch (_) { /* navigateur sans stockage : on travaille en mémoire */ }
  }
  let saveTimer = null;
  function flush() { clearTimeout(saveTimer); try { localStorage.setItem(LS, JSON.stringify(state)); } catch (_) {} }
  function save() { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 300); }
  // fermeture ou rechargement de la page : on enregistre sans attendre
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

  // ───────────── chercheurs ─────────────
  const LAB = (typeof CHERCHEURS !== 'undefined' ? CHERCHEURS : []).filter((c) => c.nom).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  const whoSel = $('who');
  LAB.forEach((c) => whoSel.insertAdjacentHTML('beforeend', `<option value="${esc(c.nom)}">${esc(c.nom)}${c.actif === false ? ' (ancien membre)' : ''}</option>`));
  whoSel.insertAdjacentHTML('beforeend', '<option value="__other">Autre personne (saisie libre)</option>');

  const currentName = () => (state.who === '__other' ? state.whoOther : state.who).trim();
  const shownName = () => String((me().nameManual && me().name) || currentName());
  const currentRecord = () => LAB.find((c) => c.nom === state.who) || null;

  // Reconnaissance des auteurs : algorithme unique du site (assets/collab-core.js), qui écarte les signatures ambiguës entre homonymes
  const matcher = (fullName) => CollabCore.forResearcher(LAB, fullName);

  // ───────────── données de publications ─────────────
  const year = (it) => { const m = String(it.date || '').match(/\b(19|20)\d\d\b/); return m ? +m[0] : 0; };
  const fullDate = (s) => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m && W().months[+m[2] - 1] ? `${+m[3]} ${W().months[+m[2] - 1]} ${m[1]}` : ''; };
  const creatorName = (c) => [c.lastName, c.firstName].map((x) => String(x || '').trim()).filter(Boolean).join(' ') || String(c.name || '').trim();

  // Une seule écriture du nom : la signature la plus fréquente dans Zotero (à égalité, la plus complète), de préférence celle qui correspond au nom de la liste.
  // Une particule restée au bout du prénom rejoint le nom : « Fictif, Jean Aït » → « Aït Fictif Jean ».
  const PARTICLE = /^(.+?)\s+((?:aït|ait|ben|bel|el|al|de|du|des|la|le|von|van|der|den|di|da|dos|philip)(?:\s+(?:de|la|le|der|den|du))*)$/i;
  function whole(c) {
    let first = String(c.firstName || '').trim(), last = String(c.lastName || '').trim(), m;
    while (last && (m = first.match(PARTICLE))) { first = m[1]; last = m[2] + ' ' + last; }
    // nom composé coupé en deux dans Zotero (« Fictif, Zoé Morel » pour « Zoé Morel-Fictif ») : la liste du laboratoire fait foi
    const t = currentName().split(/\s+/), tail = t.pop() || '';
    if (t.length && norm(tail).endsWith(' ' + norm(last)) && norm(first + ' ' + last) === norm(currentName())) return { firstName: t.join(' '), lastName: tail };
    return { firstName: first, lastName: last };
  }
  let formFor = null, form = null;
  function myForm() {
    const name = currentName(); if (!ITEMS || !name) return null;
    if (formFor && formFor[0] === name && formFor[1] === ITEMS) return form;
    const isMe = matcher(name), n = new Map(), marks = (t) => (t.normalize('NFD').match(/[\u0300-\u036f]/g) || []).length;
    ITEMS.forEach((it) => (it.creators || []).forEach((c) => { if (!c.lastName || !c.firstName || !isMe(c)) return; const w = whole(c), k = creatorName(w), e = n.get(k) || { w, k, n: 0, full: norm(w.firstName + ' ' + w.lastName) === norm(name) }; e.n++; n.set(k, e); }));
    const best = [...n.values()].sort((a, b) => (b.full - a.full) || (b.n - a.n) || (marks(b.k) - marks(a.k)) || (b.k.length - a.k.length))[0];
    formFor = [name, ITEMS]; form = best ? { w: best.w, label: best.k, others: [...n.values()].filter((e) => e !== best).map((e) => e.k) } : null; return form;
  }

  function myPublications() {
    if (!ITEMS) return [];
    const name = currentName(); if (!name) return [];
    const isMe = matcher(name);
    const minY = parseInt(state.yearMin, 10), maxY = parseInt(state.yearMax, 10);
    const out = [];
    ITEMS.forEach((it) => {
      if (!state.types.includes(it.itemType)) return;
      const cs = Array.isArray(it.creators) ? it.creators : [];
      const asAuthor = cs.some((c) => ['author', 'presenter'].includes(c.creatorType) && isMe(c));
      const asEditor = !asAuthor && state.withEditor && it.itemType === 'book' && cs.some((c) => c.creatorType === 'editor' && isMe(c));
      if (!asAuthor && !asEditor) return;
      const y = year(it);
      if (y && ((Number.isFinite(minY) && y < minY) || (Number.isFinite(maxY) && y > maxY))) return;
      out.push({ it, role: asAuthor ? 'author' : 'editor', isMe });
    });
    out.sort((a, b) => {
      if (state.sort === 'title_asc') return String(a.it.title || '').localeCompare(String(b.it.title || ''), 'fr', { sensitivity: 'base' });
      const d = (year(b.it) - year(a.it)) || QC.isoDay(b.it.date).localeCompare(QC.isoDay(a.it.date)) || String(b.it.date || '').localeCompare(String(a.it.date || ''));      // l'année d'abord : « 10/2025 » ou « 2025-10 »
      return state.sort === 'date_asc' ? -d : d;
    });
    return out;
  }

  // ───────────── traductions d'un même article ─────────────
  // La détection du Contrôle (mêmes auteurs, revue et année, langues différentes) est large ; ici, il faut aussi les mêmes pages, ou une page absente, et une seule version par langue.
  const pagesKey = (it) => String(it.pages || '').replace(/[^0-9a-z]+/gi, '-').toLowerCase();
  // deux DOI différents : deux publications, sauf mêmes pages de la même revue (chaque version peut avoir son DOI)
  const twoDois = (a, b) => { const x = CollabCore.doiClean(a.doi), y = CollabCore.doiClean(b.doi); return !!x && !!y && x.toLowerCase() !== y.toLowerCase() && !(pagesKey(a) && pagesKey(a) === pagesKey(b)); };
  function clusters(pubs) {
    const T = QC.translations(pubs.filter((p) => p.role === 'author').map((p) => p.it)), seen = new Set(), out = [];
    pubs.forEach((p) => {
      if (seen.has(p.it)) return;
      const all = T.has(p.it) ? [{ it: p.it, lang: QC.titleLang(p.it.title) }].concat(T.get(p.it)).filter((x) => x.lang && !seen.has(x.it) && !twoDois(x.it, p.it)) : [], once = (l) => l.length > 1 && new Set(l.map((x) => x.lang)).size === l.length;
      const same = all.filter((x) => pagesKey(x.it) === pagesKey(p.it)), loose = all.filter((x) => !pagesKey(x.it) || pagesKey(x.it) === pagesKey(p.it));
      const l = !all.some((x) => x.it === p.it) ? [] : pagesKey(p.it) && loose.length === all.length && once(loose) ? loose : once(same) ? same : [];
      if (!l.length || l.some((x) => l.some((y) => twoDois(x.it, y.it)))) { seen.add(p.it); return; }
      l.forEach((x) => seen.add(x.it)); out.push(l);
    });
    return out;
  }
  // Lignes du CV : une par publication, ou une par groupe de traductions. La version citée est celle qui a un DOI, sinon celle dans la langue du CV.
  function lines() {
    const pubs = myPublications(); if (!state.merge) return pubs.map((p) => ({ ...p, keys: [p.it.key] }));
    const apart = new Set(state.apart[currentName()] || []), by = new Map(pubs.map((p) => [p.it, p])), role = new Map();
    clusters(pubs).forEach((l) => {
      const main = [...l].sort((a, b) => (!!CollabCore.doiClean(b.it.doi) - !!CollabCore.doiClean(a.it.doi)) || ((b.lang === state.lang) - (a.lang === state.lang)))[0], keys = l.map((x) => x.it.key), split = keys.some((k) => apart.has(k));
      l.forEach((x) => role.set(x.it, split ? { group: x === main ? keys : null } : x === main ? { also: ['fr', 'en', 'es'].filter((g) => l.some((y) => y !== main && y.lang === g)), keys, merged: true } : { hidden: true }));
    });
    return pubs.filter((p) => !(role.get(p.it) || {}).hidden).map((p) => ({ keys: [p.it.key], ...by.get(p.it), ...role.get(p.it) }));
  }
  const alsoText = (p) => { const l = (p.also || []).map((g) => W().lang[g]); return l.length ? W().also + (l.length > 1 ? l.slice(0, -1).join(', ') + W().and : '') + l[l.length - 1] + '. ' : ''; };

  // ───────────── citation : suite de morceaux {t, i, b, href} ─────────────
  const citation = (p) => (state.refStyle === 'apa' ? apa(p) : labStyle(p));
  function labStyle(p) {
    const it = p.it, R = [], add = (t, o) => { if (t) R.push(Object.assign({ t: String(t) }, o || {})); };
    const wanted = p.role === 'editor' ? ['editor'] : ['author', 'presenter'];
    const cs = (it.creators || []).filter((c) => wanted.includes(c.creatorType));
    const lim = +state.authorLimit || 0;
    let shown = cs, cut = false;
    if (lim && cs.length > lim) {
      cut = true; shown = cs.slice(0, lim);
      if (!shown.some(p.isMe)) { const me = cs.find(p.isMe); if (me) shown = cs.slice(0, lim - 1).concat([me]); }
    }
    const mine = state.oneName && myForm();
    shown.forEach((c, k) => { const me = p.isMe(c); if (k) add(', '); add(me && mine ? mine.label : creatorName(c), me ? { b: true } : null); });
    if (cut) add(' et al.');
    if (p.role === 'editor') add(' ' + W().dir[cs.length > 1 ? 1 : 0]);
    const y = year(it); add(y ? ` (${y}). ` : '. ');
    const T = String(it.title || '').trim();
    const sep = (s) => (/[.?!]$/.test(s) ? ' ' : '. ');
    if (it.itemType === 'book') add(T + sep(T), { i: true }); else add(T + sep(T));
    const bits = (arr) => arr.filter(Boolean).join(', ');
    const tex = it.tex || {};
    if (it.itemType === 'journalArticle') {
      const s = bits([null, it.volume && 'vol. ' + it.volume, it.issue && W().issue + it.issue, it.pages && 'pp. ' + it.pages]);
      if (it.publicationTitle) { add(it.publicationTitle, { i: true }); add(s ? ', ' + s + '. ' : '. '); } else if (s) add(s + '. ');
    } else if (it.itemType === 'book') {
      const s = bits([it.place, it.publisher, it.isbn && 'ISBN ' + it.isbn]); if (s) add(s + '. ');
    } else if (it.itemType === 'bookSection') {
      if (it.bookTitle) { add(W().in); add(it.bookTitle, { i: true }); add(', '); }
      const s = bits([it.place, it.publisher, it.pages && 'pp. ' + it.pages]); if (s) add(s + '. '); else if (it.bookTitle) { R[R.length - 1].t = '. '; }
    } else if (it.itemType === 'conferencePaper') {
      const when = fullDate(tex['x-conferencestartdate']) || fullDate(it.date);
      if (it.conferenceName) { add(it.conferenceName, { i: true }); add(', '); }
      const s = bits([it.place, when, it.pages && 'pp. ' + it.pages]); if (s) add(s + '. ');
      else if (it.conferenceName) R[R.length - 1].t = '. ';
    }
    add(alsoText(p));
    if (CollabCore.doiClean(it.doi)) { add('DOI' + W().colon); add(CollabCore.doiClean(it.doi), { href: CollabCore.doiUrl(it.doi) }); add('. '); }
    if (it.halId) { add('HAL' + W().colon); add(it.halId, { href: 'https://hal.science/' + it.halId }); add('.'); }
    if (R.length) R[R.length - 1].t = R[R.length - 1].t.replace(/\s+$/, '');
    return R;
  }
  // ───────────── thèses dirigées ─────────────
  const thKey = (t) => 't:' + t.id;
  function myTheses() {
    const rec = currentRecord(); if (!THESES || !rec || !state.withTheses) return [];
    const i = CHERCHEURS.indexOf(rec), min = parseInt(state.yearMin, 10), max = parseInt(state.yearMax, 10);
    return THESES.filter((t) => ThesesCore.members(t).includes(i) && (t.status !== 'soutenue' || !t.year || !((Number.isFinite(min) && t.year < min) || (Number.isFinite(max) && t.year > max))))
      .sort((a, b) => (state.sort === 'date_asc' ? -1 : 1) * (ThesesCore.yearOf(b) - ThesesCore.yearOf(a)) || a.author.nom.localeCompare(b.author.nom, 'fr')).map((t) => ({ t, i }));
  }
  function thesisLine({ t, i }) {
    const y = ThesesCore.yearOf(t), when = y ? ` (${t.status === 'soutenue' ? '' : W().since}${y}). ` : '. ', T = t.title || '', others = t.directors.filter((d) => d.who !== i).map((d) => ThesesCore.label(d));
    if (state.refStyle === 'apa') {
      const R = [{ t: apaName({ lastName: t.author.nom, firstName: t.author.prenom }) + (y ? ` (${t.status === 'soutenue' ? '' : W().since}${y}). ` : '. ') }, { t: T, i: true, href: 'https://theses.fr/' + t.id }, { t: ` [${t.status === 'soutenue' ? W().phd : W().phdOpen}${t.etab ? ', ' + t.etab[0].toUpperCase() + t.etab.slice(1) : ''}].` }];
      if (others.length) R.push({ t: ' ' + W().with + (others.length > 1 ? others.slice(0, -1).join(', ') + W().and : '') + others[others.length - 1] + '.' });
      return R;
    }
    const R = [{ t: [t.author.nom, t.author.prenom].filter(Boolean).join(' ') + when }, { t: T, i: true, href: 'https://theses.fr/' + t.id }, { t: /[.?!]$/.test(T) ? ' ' : '. ' }];
    if (t.etab) R.push({ t: t.etab[0].toUpperCase() + t.etab.slice(1) + '. ' });
    if (others.length) R.push({ t: W().with + (others.length > 1 ? others.slice(0, -1).join(', ') + W().and : '') + others[others.length - 1] + '.' });
    R[R.length - 1].t = R[R.length - 1].t.replace(/\s+$/, ''); return R;
  }
  let thesesRun = null;
  function loadTheses() {
    if (THESES || thesesRun || thesesState === 'ko' || !currentRecord() || !state.withTheses) return thesesRun;
    thesesState = 'loading';
    thesesRun = ThesesCore.read(CHERCHEURS).then((d) => { THESES = d ? ThesesCore.attach(d.theses || [], CHERCHEURS) : null; thesesState = d ? '' : 'ko'; }).catch((e) => { console.error(e); thesesState = 'ko'; }).then(() => { thesesRun = null; refresh(); });
    return thesesRun;
  }

  // ── APA, 7e édition. En français : « et », « p. », « dir. », selon l'usage francophone.
  const initials = (first) => String(first || '').trim().split(/\s+/).filter(Boolean).map((w) => w.split('-').filter(Boolean).map((x) => x[0].toUpperCase() + '.').join('-')).join(' ');
  function apaName(c, isMe) {
    if (!c.lastName) return creatorName(c);
    const mine = isMe && state.oneName && myForm(), w = mine ? mine.w : whole(c), i = initials(w.firstName); return w.lastName + (i ? ', ' + i : '');
  }
  const comma = (n) => (state.lang === 'en' && n > 1 ? ',' : '');      // en anglais : virgule avant « & »
  function apa(p) {
    const it = p.it, R = [], add = (t, o) => { if (t) R.push(Object.assign({ t: String(t) }, o || {})); }, X = W(), en = state.lang === 'en';
    const cs = (it.creators || []).filter((c) => (p.role === 'editor' ? ['editor'] : ['author', 'presenter']).includes(c.creatorType)), lim = +state.authorLimit || 0;
    let l = cs, tail = '', gap = false;
    if (lim && cs.length > lim) { l = cs.slice(0, lim); if (!l.some(p.isMe)) { const x = cs.find(p.isMe); if (x) l = cs.slice(0, lim - 1).concat([x]); } tail = ', et al.'; }
    else if (cs.length > 20) { l = cs.slice(0, 19).concat(cs.slice(-1)); gap = true; }
    l.forEach((c, k) => { const mine = p.isMe(c); if (k) add(gap && k === 19 ? ', … ' : k === l.length - 1 && !tail ? comma(l.length) + X.amp : ', '); add(apaName(c, mine), mine ? { b: true } : null); });
    add(tail); if (p.role === 'editor') add(' ' + X.dir[cs.length > 1 ? 1 : 0]);
    const y = year(it), tex = it.tex || {}, T = String(it.title || '').trim(), stop = (t) => (/[.?!]$/.test(t) ? ' ' : '. ');
    const day = it.itemType === 'conferencePaper' ? (tex['x-conferencestartdate'] || it.date || '').match(/^\d{4}-(\d{2})-(\d{2})/) : null, mo = day && X.months[+day[1] - 1];
    add(`${R.length ? ' ' : ''}(${y || (en ? 'n.d.' : 's. d.')}${mo ? ', ' + (en ? `${mo} ${+day[2]}` : `${+day[2]} ${mo}`) : ''}). `);
    const pg = String(it.pages || '').trim().replace(/\s*[-–—]+\s*/g, '–').replace(/^(\w+)–\1$/, '$1'), span = pg && (/[–,]/.test(pg) ? X.pages : X.page) + pg;
    if (it.itemType === 'journalArticle') {
      add(T + stop(T));
      if (it.publicationTitle) { add(it.publicationTitle, { i: true }); if (it.volume) { add(', '); add(it.volume, { i: true }); } if (it.issue) add((it.volume ? '' : ', ') + `(${it.issue})`); add((pg ? ', ' + pg : '') + '. '); }
    } else if (it.itemType === 'book') { add(T, { i: true }); add(stop(T)); if (it.publisher) add(it.publisher + '. ');
    } else if (it.itemType === 'bookSection') {
      add(T + stop(T));
      if (it.bookTitle) {
        const ed = (it.creators || []).filter((c) => c.creatorType === 'editor').map((c) => (c.lastName ? [initials(whole(c).firstName), whole(c).lastName].filter(Boolean).join(' ') : creatorName(c)));
        add(X.inBook + (ed.length ? (ed.length > 1 ? ed.slice(0, -1).join(', ') + (ed.length > 2 ? comma(3) : '') + X.amp : '') + ed[ed.length - 1] + ' ' + X.dir[ed.length > 1 ? 1 : 0] + ', ' : '')); add(it.bookTitle, { i: true }); add(span ? ` (${span}). ` : '. ');
      }
      if (it.publisher) add(it.publisher + '. ');
    } else { add(T, { i: true }); add(` [${X.paper}]. `); const w = [it.conferenceName, it.place].filter(Boolean).join(', '); if (w) add(w + '. '); }
    add(alsoText(p));
    if (CollabCore.doiClean(it.doi)) add('https://doi.org/' + CollabCore.doiClean(it.doi), { href: CollabCore.doiUrl(it.doi) });
    else if (it.halId) add('https://hal.science/' + it.halId, { href: 'https://hal.science/' + it.halId });
    if (R.length) R[R.length - 1].t = R[R.length - 1].t.replace(/\s+$/, '');
    return R;
  }
  const runsHtml = (R) => R.map((r) => {
    let h = esc(r.t);
    if (r.href && isHttps(r.href)) h = `<a href="${esc(r.href)}" target="_blank" rel="noopener">${h}</a>`;
    if (r.i) h = `<i>${h}</i>`; if (r.b) h = `<b>${h}</b>`; return h;
  }).join('');

  // ───────────── textes simples → blocs ─────────────
  function textBlocks(txt) {
    const out = []; let para = [];
    const flush = () => { if (para.length) { out.push({ k: 'p', t: para.join(' ') }); para = []; } };
    String(txt || '').split(/\r?\n/).forEach((ln) => {
      const li = ln.match(/^\s*[-*•]\s+(.*)$/);
      if (li) { flush(); out.push({ k: 'li', t: li[1].trim() }); } else if (!ln.trim()) flush(); else para.push(ln.trim());
    });
    flush(); return out;
  }

  // ───────────── identifiants ─────────────
  function idLinks() {
    const rec = currentRecord(); if (!rec || !state.showIds) return [];
    return [['IdRef', 'idref'], ['ORCID', 'orcid'], ['IdHAL', 'idhal'], ['HAL', 'hal'], ['Google Scholar', 'scholar'], ['Cairn', 'cairn']].filter(([, k]) => isHttps(rec[k])).map(([l, k]) => ({ label: l, url: rec[k] }));
  }

  // ───────────── contenu, commun à l'aperçu et au fichier Word ─────────────
  const dropped = () => new Set(state.excluded[currentName()] || []);
  const groupOf = (p) => (p.role === 'editor' ? 'edited' : p.it.itemType);
  // [[titre ou '', publications]] dans l'ordre des rubriques
  function grouped(pubs) {
    if (state.group === 'none') return pubs.length ? [['', pubs]] : [];
    return GROUPS.map((g) => [W()[g], pubs.filter((p) => groupOf(p) === g)]).filter((g) => g[1].length);
  }
  // [{ key, title, blocks:[{ k:'h'|'p'|'li'|'n', runs }] }] ; « n » : élément numéroté dans l'aperçu
  function content() {
    const ex = dropped(), out = [], h = (t) => ({ k: 'h', runs: [{ t }] });
    SECTIONS.forEach((key) => {
      let blocks;
      if (key === 'publications') blocks = grouped(lines().filter((p) => p.keys.some((k) => !ex.has(k)))).flatMap(([t, l]) => (t ? [h(t)] : []).concat(l.map((p) => ({ k: 'n', runs: citation(p) }))));
      else if (key === 'theses') { const l = myTheses().filter((x) => !ex.has(thKey(x.t))); blocks = [['done', 'soutenue'], ['open', 'enCours']].flatMap(([w, s]) => { const m = l.filter((x) => x.t.status === s); return m.length ? [h(W()[w])].concat(m.map((x) => ({ k: 'n', runs: thesisLine(x) }))) : []; }); }
      else blocks = textBlocks(texts()[key]).map((b) => ({ k: b.k, runs: [{ t: b.t }] }));
      if (blocks.length || key === 'publications') out.push({ key, title: W()[key], blocks });
    });
    return out;
  }

  // ───────────── affichage ─────────────
  function blocksHtml(bl) {
    let h = '', list = '';
    const to = (t) => { if (list !== t) { h += (list ? `</${list}>` : '') + (t ? `<${t}>` : ''); list = t; } };
    bl.forEach((b) => { if (b.k === 'h') { to(''); h += `<h4>${runsHtml(b.runs)}</h4>`; } else if (b.k === 'p') { to(''); h += `<p>${runsHtml(b.runs)}</p>`; } else { to(b.k === 'n' ? 'ol' : 'ul'); h += `<li>${runsHtml(b.runs)}</li>`; } });
    to(''); return h;
  }
  function renderCv() {
    const name = shownName().trim(), ids = idLinks();
    let h = `<h2 class="cv-name">${esc(name || 'Nom Prénom')}</h2>`;
    if (me().contact.trim()) h += `<p class="cv-contact">${esc(me().contact.trim())}</p>`;
    if (ids.length) h += '<p class="cv-ids">' + ids.map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.label)}</a>`).join(' · ') + '</p>';
    content().forEach((s) => { h += `<h3>${esc(s.title)}</h3>` + (s.blocks.length ? blocksHtml(s.blocks) : `<p class="empty" lang="fr">${currentName() ? 'Aucune publication sélectionnée.' : 'Choisissez un chercheur pour charger ses publications.'}</p>`); });
    $('cv').innerHTML = h; $('cv').lang = state.lang;
    const f = myForm(); $('name-hint').hidden = !f || !state.oneName; if (f) $('name-hint').textContent = `Nom utilisé : « ${f.label} »` + (f.others.length ? `. Autres écritures dans Zotero : ${f.others.map((x) => `« ${x} »`).join(', ')}.` : '.');
  }

  const pick = (id, key, off, runs, extra) => `<li class="${off ? 'off' : ''}"><input type="checkbox" id="${id}" data-key="${esc(key)}" ${off ? '' : 'checked'}><label for="${id}" style="margin:0;font-weight:400">${runsHtml(runs)}</label>${extra || ''}</li>`;
  function renderTheses() {
    const rec = currentRecord(), l = myTheses(), ex = dropped(), st = $('th-status'); $('thBox').hidden = !rec;
    st.className = 'status' + (thesesState === 'ko' ? ' err' : '');
    if (!state.withTheses || !rec) st.textContent = '';
    else if (thesesState === 'loading') st.textContent = 'Chargement des thèses…';
    else if (thesesState === 'ko') st.innerHTML = 'theses.fr ne répond pas pour le moment : le CV est affiché sans les thèses. <button type="button" class="btn-secondary" id="th-retry">Réessayer</button>';
    else st.textContent = !THESES ? '' : l.length ? `${l.filter((x) => !ex.has(thKey(x.t))).length} thèse(s) sur ${l.length} retenue(s) dans le CV.` : ThesesCore.ppnOf(rec) ? 'Aucune thèse trouvée pour ce nom avec ces années.' : 'Aucune thèse trouvée : ce chercheur n’a pas d’IdRef dans la liste du laboratoire.';
    $('thSel').hidden = !l.length; $('thSel').innerHTML = l.map((x, i) => pick('t' + i, thKey(x.t), ex.has(thKey(x.t)), thesisLine(x))).join('');
  }

  function renderPubs() {
    const ul = $('pubSel'), st = $('pub-status');
    $('pub-reload').hidden = !loadError;
    if (loadError) { st.className = 'status err'; st.textContent = loadError; ul.hidden = true; return; }
    if (!currentName()) { st.className = 'status'; st.textContent = 'Choisissez un chercheur.'; ul.hidden = true; return; }
    if (!ITEMS) { st.className = 'status'; st.textContent = 'Chargement des publications…'; ul.hidden = true; return; }
    const mine = lines(), ex = dropped(), off = (p) => p.keys.every((k) => ex.has(k)), short = (p) => esc(String(p.it.title || '').slice(0, 80));
    const extra = (p) => (p.merged ? `<button type="button" data-split="${esc(p.it.key)}" aria-label="Séparer les traductions : ${short(p)}">Séparer</button>` : p.group ? `<button type="button" data-join="${esc(p.group.join(' '))}" aria-label="Regrouper les traductions : ${short(p)}">Regrouper</button>` : '');
    const on = mine.filter((p) => !off(p)).length;
    st.className = 'status ' + (mine.length ? 'ok' : '');
    st.textContent = mine.length ? `${on} publication(s) sur ${mine.length} retenue(s) dans le CV.` : 'Aucune publication trouvée pour ce nom avec ces filtres.';
    ul.hidden = !mine.length;
    let n = 0; ul.innerHTML = grouped(mine).map(([t, l]) => (t ? `<li class="grp">${esc(t)} (${l.length})</li>` : '') + l.map((p) => pick('p' + n++, p.keys.join(' '), off(p), citation(p), extra(p))).join('')).join('');
  }
  function refresh() { loadTheses(); renderPubs(); renderTheses(); renderCv(); }

  // ───────────── chargement Zotero ─────────────
  async function loadItems() {
    loadError = ''; ITEMS = null; refresh();
    try {
      const r = await fetch('/.netlify/functions/public-suivi');
      if (!r.ok) throw new Error('erreur ' + r.status);
      const d = await r.json();
      if (!Array.isArray(d.items)) throw new Error('réponse inattendue');
      ITEMS = d.items;
    } catch (e) { loadError = 'Impossible de charger les publications (' + (e && e.message ? e.message : e) + ').'; }
    refresh();
  }

  // ───────────── champs ─────────────
  function toForm() {
    whoSel.value = [...whoSel.options].some((o) => o.value === state.who) ? state.who : '';
    if (whoSel.value !== state.who) state.who = '';
    $('whoOtherWrap').hidden = state.who !== '__other';
    $('whoOther').value = state.whoOther; $('cvName').value = shownName(); $('cvContact').value = me().contact; $('showIds').checked = !!state.showIds;
    $('yearMin').value = state.yearMin; $('yearMax').value = state.yearMax; $('sortMode').value = state.sort; $('authorLimit').value = String(state.authorLimit || 0); $('withEditor').checked = !!state.withEditor;
    document.querySelectorAll('input[name=type]').forEach((i) => { i.checked = state.types.includes(i.value); });
    TEXT_KEYS.forEach((k) => { $('t-' + k).value = texts()[k] || ''; });
    $('lang').value = state.lang === 'en' ? 'en' : 'fr'; $('lang-hint').hidden = state.lang !== 'en'; $('group').value = state.group; $('oneName').checked = !!state.oneName; $('merge').checked = !!state.merge; $('refStyle').value = state.refStyle === 'apa' ? 'apa' : 'lab'; $('withTheses').checked = !!state.withTheses;
  }

  whoSel.addEventListener('change', () => {
    // textes écrits avant d'avoir choisi un nom : ils suivent la première personne choisie, si elle n'a encore rien
    const before = state.who === '' ? me() : null; state.who = whoSel.value;
    if (before && state.who && filled(before) && !filled(state.people[state.who])) { state.people[state.who] = before; delete state.people['']; }
    $('txt-status').textContent = ''; save(); toForm(); refresh();
  });
  $('whoOther').addEventListener('input', () => { state.whoOther = $('whoOther').value; $('cvName').value = shownName(); save(); refresh(); });
  $('cvName').addEventListener('input', () => { const f = me(); f.name = $('cvName').value; f.nameManual = f.name.trim() !== '' && f.name.trim() !== currentName(); save(); renderCv(); });
  $('cvContact').addEventListener('input', () => { me().contact = $('cvContact').value; save(); renderCv(); });
  $('showIds').addEventListener('change', () => { state.showIds = $('showIds').checked; save(); renderCv(); });
  ['yearMin', 'yearMax'].forEach((id) => $(id).addEventListener('input', () => { state[id] = $(id).value.trim(); save(); refresh(); }));
  $('sortMode').addEventListener('change', () => { state.sort = $('sortMode').value; save(); refresh(); });
  $('authorLimit').addEventListener('change', () => { state.authorLimit = +$('authorLimit').value || 0; save(); refresh(); });
  $('lang').addEventListener('change', () => { state.lang = $('lang').value; save(); toForm(); refresh(); });
  $('merge').addEventListener('change', () => { state.merge = $('merge').checked; save(); refresh(); });
  $('refStyle').addEventListener('change', () => { state.refStyle = $('refStyle').value; save(); refresh(); });
  $('group').addEventListener('change', () => { state.group = $('group').value; save(); refresh(); });
  $('oneName').addEventListener('change', () => { state.oneName = $('oneName').checked; save(); refresh(); });
  $('withTheses').addEventListener('change', () => { state.withTheses = $('withTheses').checked; save(); refresh(); });
  $('th-status').addEventListener('click', (e) => { if (e.target.id === 'th-retry') { thesesState = ''; refresh(); } });
  $('withEditor').addEventListener('change', () => { state.withEditor = $('withEditor').checked; save(); refresh(); });
  document.querySelectorAll('input[name=type]').forEach((i) => i.addEventListener('change', () => { state.types = [...document.querySelectorAll('input[name=type]:checked')].map((x) => x.value); save(); refresh(); }));
  TEXT_KEYS.forEach((k) => $('t-' + k).addEventListener('input', () => { texts()[k] = $('t-' + k).value; save(); renderCv(); }));
  $('pub-reload').addEventListener('click', loadItems);

  const toggle = (e) => {
    const key = e.target.dataset && e.target.dataset.key; if (!key) return;
    const n = currentName(), set = new Set(state.excluded[n] || []);
    key.split(' ').forEach((k) => { if (e.target.checked) set.delete(k); else set.add(k); });
    state.excluded[n] = [...set]; save(); refresh();
  };
  $('pubSel').addEventListener('change', toggle);
  $('pubSel').addEventListener('click', (e) => {
    const { split, join } = e.target.dataset || {}; if (!split && !join) return;
    const n = currentName(), l = new Set(state.apart[n] || []); if (split) l.add(split); else join.split(' ').forEach((k) => l.delete(k));
    state.apart[n] = [...l]; save(); refresh();
    const b = split ? [...document.querySelectorAll('#pubSel [data-join]')].find((x) => x.dataset.join.split(' ').includes(split)) : [...document.querySelectorAll('#pubSel [data-split]')].find((x) => join.split(' ').includes(x.dataset.split)); if (b) b.focus({ preventScroll: true });
  }); $('thSel').addEventListener('change', toggle);
  const keptTheses = () => [...dropped()].filter((k) => k.startsWith('t:'));      // ces deux boutons ne touchent pas aux thèses
  $('pub-all').addEventListener('click', () => { state.excluded[currentName()] = keptTheses(); save(); refresh(); });
  $('pub-none').addEventListener('click', () => { state.excluded[currentName()] = keptTheses().concat(myPublications().map((p) => p.it.key)); save(); refresh(); });

  // ───────────── fichier de textes ─────────────
  function download(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
  const fileBase = () => (norm(shownName()).replace(/ /g, '-') || 'cv');
  $('txt-save').addEventListener('click', () => {
    download('textes-cv-' + fileBase() + '.json', new Blob([JSON.stringify({ cv: 'larequoi', who: currentName(), texts: me().texts, textsEn: me().textsEn, name: shownName(), contact: me().contact }, null, 2)], { type: 'application/json' }));
    $('txt-status').className = 'status ok'; $('txt-status').textContent = 'Fichier enregistré.';
  });
  $('txt-clear').addEventListener('click', () => {
    if (!filled(me())) { $('txt-status').className = 'status'; $('txt-status').textContent = 'Il n’y a rien à vider.'; return; }
    if (!window.confirm(`Vider le contact et les textes${currentName() ? ' de ' + currentName() : ''}, en français et en anglais ? Enregistrez-les d’abord dans un fichier si vous voulez les garder.`)) return;
    state.people[state.who] = blank(); save(); toForm(); renderCv(); $('txt-status').className = 'status ok'; $('txt-status').textContent = 'Textes vidés.';
  });
  $('txt-load').addEventListener('click', () => $('txt-file').click());
  $('txt-file').addEventListener('change', async () => {
    const f = $('txt-file').files[0]; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!d || d.cv !== 'larequoi' || typeof d.texts !== 'object') throw new Error('fichier non reconnu');
      if (d.who && currentName() && norm(d.who) !== norm(currentName()) && !window.confirm(`Ce fichier contient les textes de ${d.who}. Les charger pour ${currentName()} ?`)) { $('txt-file').value = ''; return; }
      TEXT_KEYS.forEach((k) => { me().texts[k] = typeof d.texts[k] === 'string' ? d.texts[k] : ''; const en = d.textsEn && d.textsEn[k]; if (typeof en === 'string') me().textsEn[k] = en; });
      if (typeof d.name === 'string' && d.name) { me().name = d.name; me().nameManual = d.name.trim() !== currentName(); }
      if (typeof d.contact === 'string') me().contact = d.contact;
      save(); toForm(); renderCv();
      $('txt-status').className = 'status ok'; $('txt-status').textContent = 'Textes chargés.';
    } catch (e) { $('txt-status').className = 'status err'; $('txt-status').textContent = 'Fichier illisible : ' + e.message; }
    $('txt-file').value = '';
  });

  // ───────────── impression / Word ─────────────
  $('print').addEventListener('click', () => {
    const old = document.title; document.title = 'CV ' + (shownName() || '');
    const back = () => { document.title = old; window.removeEventListener('afterprint', back); };
    window.addEventListener('afterprint', back); window.print();
  });

  function loadDocx() {
    if (window.docx) return Promise.resolve();
    return new Promise((ok, ko) => { const s = document.createElement('script'); s.src = '/assets/vendor/docx-8.5.0.umd.js'; s.onload = ok; s.onerror = () => ko(new Error('bibliothèque Word introuvable')); document.head.append(s); });
  }
  $('export-docx').addEventListener('click', async () => {
    const st = $('exp-status'); st.className = 'status'; st.textContent = 'Préparation du fichier Word…';
    try {
      if (thesesRun) await thesesRun;
      await loadDocx();
      const { Document, Packer, Paragraph, TextRun, HeadingLevel, ExternalHyperlink } = window.docx;
      const kids = [], name = (shownName() || 'CV').trim();
      const toRuns = (R) => R.map((r) => (r.href && isHttps(r.href)
        ? new ExternalHyperlink({ link: r.href, children: [new TextRun({ text: r.t, italics: !!r.i, bold: !!r.b, color: '1F4E9A', underline: {} })] })
        : new TextRun({ text: r.t, italics: !!r.i, bold: !!r.b })));
      kids.push(new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: name })] }));
      if (me().contact.trim()) kids.push(new Paragraph({ children: [new TextRun({ text: me().contact.trim() })] }));
      const ids = idLinks();
      if (ids.length) { const ch = []; ids.forEach((x, k) => { if (k) ch.push(new TextRun({ text: ' · ' })); ch.push(new ExternalHyperlink({ link: x.url, children: [new TextRun({ text: x.label, color: '1F4E9A', underline: {} })] })); }); kids.push(new Paragraph({ children: ch, spacing: { after: 120 } })); }
      content().filter((x) => x.blocks.length).forEach((x) => {
        kids.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: x.title })], spacing: { before: 240, after: 120 } }));
        x.blocks.forEach((b) => kids.push(b.k === 'h' ? new Paragraph({ heading: HeadingLevel.HEADING_3, children: toRuns(b.runs), spacing: { before: 160, after: 80 }, keepNext: true })
          : new Paragraph({ children: toRuns(b.runs), bullet: b.k === 'p' ? undefined : { level: 0 }, spacing: { after: 100 } })));
      });
      const blob = await Packer.toBlob(new Document({ title: 'CV ' + name, styles: { default: { document: { run: { language: { value: state.lang === 'en' ? 'en-GB' : 'fr-FR' } } } } }, sections: [{ children: kids }] }));
      download('cv-' + fileBase() + (state.lang === 'en' ? '-en' : '') + '.docx', blob);
      st.className = 'status ok'; st.textContent = 'Fichier Word généré.';
    } catch (e) { st.className = 'status err'; st.textContent = 'Export Word impossible : ' + (e && e.message ? e.message : e); }
  });

  // ───────────── démarrage ─────────────
  loadState(); toForm(); refresh();
  loadItems();
})();
