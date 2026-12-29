// assets/import.js — page « Import par lot » (import.html)
// Charger (CV collé / CSV / BibTeX / identifiants HAL) → aperçu avec doublons → import par paquets → rapport.
(function () {
  'use strict';
  const P = window.ImportParse;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
  const MAX_ROWS = 500, CHUNK = 20;
  const TYPE_LABEL = { journalArticle: 'Article', book: 'Livre', bookSection: 'Chapitre', conferencePaper: 'Communication' };
  const randomToken = () => { const a = new Uint8Array(16); crypto.getRandomValues(a); return [...a].map((b) => b.toString(16).padStart(2, '0')).join(''); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const safe = { get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} } };

  let rows = [];      // { n, item, ok, reason, label, status, detail, dupLink, selected, result }
  let sourceLabel = '';
  let busy = false;
  let dupFailed = false;
  let QUEUED = new Set();      // titres déjà envoyés, en attente de validation
  let LIB = [];         // notices de Zotero, pour les doublons
  let skipped = [];     // lignes d'un CV qui ne sont pas des publications
  let skipSearch = false;
  const DRAFT = 'larequoi.import.cv', DRAFT_DAYS = 30;      // relecture en cours, gardée dans ce navigateur
  const PICKED = 'larequoi.selection', FROM_LIST = 'Sélection';      // publications choisies dans « Publications à examiner » (admin-hal.html)
  const byLine = () => sourceLabel === 'CV' || sourceLabel === FROM_LIST;      // lignes cherchées une à une, que l'on peut relire

  function say(id, msg, kind) { const el = $(id); el.textContent = msg || ''; el.className = 'status' + (kind ? ' ' + kind : ''); }

  // ───────────── réglages ─────────────
  const LAB = (typeof CHERCHEURS !== 'undefined' ? CHERCHEURS : []).filter((c) => c.actif !== false).map((c) => c.nom).filter(Boolean).sort((a, b) => a.localeCompare(b, 'fr'));
  const decl = $('declarant');
  LAB.forEach((n) => decl.insertAdjacentHTML('beforeend', `<option value="${esc(n)}">${esc(n)}</option>`));
  decl.insertAdjacentHTML('beforeend', '<option value="__other">Autre personne (hors liste)</option>');
  decl.addEventListener('change', () => { $('declarantOtherWrap').hidden = decl.value !== '__other'; if (decl.value && decl.value !== '__other') safe.set('larequoi.declarant', decl.value); clearErr('declarant'); });
  const saved = safe.get('larequoi.declarant'); if (saved && LAB.includes(saved)) decl.value = saved;
  LabSession.linkedName(decl, LAB);
  document.querySelectorAll('.check input').forEach((i) => i.addEventListener('change', () => i.closest('.check').classList.toggle('is-checked', i.checked)));
  ['optHal', 'optComms', 'declarantOther'].forEach((id) => $(id).addEventListener('input', () => clearErr(id)));

  function errSlot(id) { let s = document.getElementById('err-' + id); if (s) return s; const l = $(id).closest('label'); s = document.createElement('span'); s.id = 'err-' + id; s.className = 'field-error'; s.setAttribute('role', 'alert'); l.appendChild(s); return s; }
  function clearErr(id) { const s = document.getElementById('err-' + id); if (s) s.textContent = ''; $(id).removeAttribute('aria-invalid'); }
  function batchSettings() {
    const errs = [];
    if (!decl.value) errs.push(['declarant', 'Indiquez qui importe.']);
    if (decl.value === '__other' && !$('declarantOther').value.trim()) errs.push(['declarantOther', 'Indiquez votre nom.']);
    if (!$('optHal').value) errs.push(['optHal', 'Répondez à cette question.']);
    if (!$('optComms').value) errs.push(['optComms', 'Répondez à cette question.']);
    ['declarant', 'declarantOther', 'optHal', 'optComms'].forEach(clearErr);
    errs.forEach(([id, msg]) => { errSlot(id).textContent = msg; $(id).setAttribute('aria-invalid', 'true'); });
    if (errs.length) { $('card-settings').scrollIntoView({ behavior: 'smooth', block: 'center' }); $(errs[0][0]).focus({ preventScroll: true }); return null; }
    return {
      declarant: decl.value === '__other' ? $('declarantOther').value.trim() : decl.value, optHal: $('optHal').value, optComms: $('optComms').value,
      axes: [...document.querySelectorAll('.check input:checked')].map((i) => i.value),
      source: sourceLabel + ' ' + new Date().toISOString().slice(0, 10),
    };
  }

  // ───────────── chargement ─────────────
  function detect(text) {
    const t = text.replace(/^\uFEFF/, '').trim();
    if (!t) return 'empty';
    if (/^(%[^\n]*\n\s*)*@\w+\s*[{(]/.test(t) || /(^|\n)\s*@(article|book|inproceedings|incollection|inbook|conference|misc|phdthesis)\s*[{(]/i.test(t)) return 'bibtex';
    const lines = t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.every((l) => P.parseHalId(l) && l.replace(P.parseHalId(l), '').replace(/v\d+/i, '').trim() === '')) return 'halids';
    return 'csv';
  }

  // sélection de « Publications à examiner » : la zone « Coller un CV » laisse la place ; un bouton la rouvre
  const LOAD_TITLE = $('h-load').textContent;
  function listMode(on) { $('card-load').classList.toggle('from-list', on); $('list-other').hidden = !on; $('desc-cv').hidden = on; $('h-load').textContent = on ? 'Votre sélection' : LOAD_TITLE; }
  $('list-other-go').addEventListener('click', () => { listMode(false); $('paste').focus(); });

  // force : 'cv' pour un document Word, qui n'est jamais un tableau CSV ; picked : sélection de « Publications à examiner »
  async function analyse(text, filename, force, picked) {
    if (busy) return;
    busy = true; $('analyse').disabled = true; listMode(!!picked);
    say('load-status', ''); say('go-status', '');
    ['card-settings', 'card-preview', 'card-go', 'card-report'].forEach((id) => ($(id).hidden = true));
    rows = []; skipped = []; editing = -1; owner = null; $('cv-skipped').hidden = true; $('card-bilan').hidden = true; say('cv-more-status', '');
    try {
      const kind = picked ? 'picked' : force || detect(text);
      if (kind === 'empty') { say('load-status', 'Le contenu est vide.', 'err'); return; }
      let built, lost = 0;
      if (picked) { sourceLabel = FROM_LIST; built = await fromSelection(picked); }
      else if (kind === 'bibtex') { sourceLabel = 'BibTeX'; const l = P.readBibtex(text); lost = l.reduce((n, e) => n + (e.broken || 0), 0); built = l.map((e) => P.fromBibtex(e)); }
      else if (kind === 'halids') { sourceLabel = 'HAL'; built = await fromHal(text.split(/\r?\n/).map((l) => P.parseHalId(l)).filter(Boolean)); }
      else {
        const csv = force ? { headers: [], rows: [] } : P.parseCSV(text), read = (label) => { sourceLabel = label; lost = csv.lost; };
        if (csv.headers.includes('halid_s')) { read('CSV HAL'); built = await fromHal(csv.rows.map((r) => P.parseHalId(r.halid_s)).filter(Boolean)); }
        else if (csv.headers.includes('titre') || csv.headers.includes('title')) { read('CSV'); built = csv.rows.map((r) => P.fromTemplateRow(r)); }
        else if ((built = await fromCv(text))) sourceLabel = 'CV';
        else if (force) { say('load-status', `Aucune publication trouvée${filename ? ' dans ' + filename : ''}. Chaque paragraphe doit commencer par les auteurs, suivis de l’année et du titre.`, 'err'); return; }
        else { say('load-status', 'Contenu non reconnu : il faut une liste de publications (auteurs, année, titre), un fichier BibTeX, le CSV du laboratoire (colonnes « type » et « titre ») ou un export HAL (colonne halId_s). Le modèle CSV est téléchargeable ci-dessus.', 'err'); return; }
      }
      if (sourceLabel === 'CV' && !built.length) { say('load-status', 'Aucune publication sûre dans ce texte. Chaque ligne doit commencer par les auteurs, suivis de l’année et du titre.', 'err'); return; }
      if (!built || !built.length) { say('load-status', 'Aucune notice trouvée dans ce contenu.', 'err'); return; }
      if (built.length > MAX_ROWS) { say('load-status', `Fichier trop long : ${built.length} notices (${MAX_ROWS} au plus). Découpez-le en plusieurs fichiers.`, 'err'); return; }
      rows = built.map((b, i) => ({ n: i + 1, ok: b.ok, item: b.item || null, reason: b.reason || '', cv: b.cv || null, label: b.label || (b.item && b.item.title) || '', src: b.item ? b.item._src : '', status: '', detail: '', dupLink: '', selected: false, result: null }));
      renderSkipped();
      $('file-lost').hidden = !lost; $('file-lost').textContent = lost ? `${many(lost, 'notice du fichier n’a pas été lue', 'notices du fichier n’ont pas été lues')}. ${sourceLabel === 'BibTeX' ? 'Une accolade' : 'Un guillemet'} manque dans le fichier${sourceLabel === 'CSV HAL' ? '' : ' : le tableau indique où'}. Corrigez-le, puis chargez-le de nouveau.` : '';
      if (byLine()) {
        say('load-status', picked ? `${rows.length > 1 ? `Complément de vos ${rows.length} publications` : 'Complément de votre publication'} : le tableau ci-dessous se remplit.` : `${many(rows.length, 'publication lue', 'publications lues')} : recherche en cours, le tableau ci-dessous se remplit.`);
        ['card-settings', 'card-preview', 'card-go'].forEach((id) => ($(id).hidden = false)); await searchCv();
      } else { $('cv-search').hidden = true; libReady = true; say('load-status', 'Vérification des doublons dans Zotero…'); await dedupe(); }
      say('load-status', sourceLabel === 'CV' ? `${many(rows.length, 'publication lue', 'publications lues')}${filename ? ' dans ' + filename : ''}, ${many(skipped.length, 'ligne écartée', 'lignes écartées')}.` : picked ? `${many(rows.length, 'publication reçue', 'publications reçues')} de « Publications à examiner ». Vérifiez l’aperçu, puis importez.` : `${rows.length} notice(s) lues${filename ? ' dans ' + filename : ''}${lost ? `, ${lost} non lue(s) : voir l’aperçu` : ''}.`, lost ? 'err' : 'ok');
      renderPreview(); if (byLine()) saveDraft();
      ['card-settings', 'card-preview', 'card-go'].forEach((id) => ($(id).hidden = false)); renderBilan();
      if (!byLine()) $('card-preview').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      console.error(e);
      say('load-status', 'Impossible de lire ce contenu : ' + (e && e.message ? e.message : e), 'err');
    } finally { busy = false; $('analyse').disabled = false; if (rows.length) updateCounts(); else listMode(false); }
  }

  function fromHalItem(x) {
    const it = x.item; it._src = x.halId;
    if (it.pubType === 'conferencePaper') { const c = it.conf || {}, k = P.country(c.country); it.conf = { ...c, country: k ? k.code : '', countryName: k ? k.name : '' }; }
    else { it.conf = null; it.conferenceName = ''; }
    return P.finish(it);
  }
  // Sélection venue de « Publications à examiner » : notices HAL lues dans HAL ; les autres partent de ce que la base trouvée en dit, puis sont cherchées comme celles d'un CV.
  async function fromSelection(list) {
    const TYPES = { ART: 'journalArticle', COMM: 'conferencePaper', COUV: 'bookSection', OUV: 'book' }, ids = [...new Set(list.map((d) => P.parseHalId(d.hal)).filter(Boolean))], hal = new Map();
    for (let i = 0; i < ids.length; i += 20) {
      say('load-status', `Lecture des métadonnées HAL… ${Math.min(i + 20, ids.length)}/${ids.length}`);
      try {
        const r = await fetch('/.netlify/functions/hal-notices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: ids.slice(i, i + 20) }) });
        if (r.ok) (await r.json()).items.forEach((x) => { if (x.ok) hal.set(x.halId, x); });
      } catch (e) { console.error(e); }       // HAL muet : on garde ce que l'on sait déjà
      if (i + 20 < ids.length) await sleep(250);
    }
    return list.map((d) => {
      const id = P.parseHalId(d.hal), got = id && hal.get(id), cv = freshCv(), type = TYPES[d.type] || 'journalArticle', art = type === 'journalArticle';
      if (got) { cv.found = 'HAL'; cv.url = halPage(id); }
      const names = (d.people || []).length ? d.people.map((a) => ({ firstName: String(a.firstName || ''), lastName: String(a.lastName || '') })) : (d.authors || []).map((a) => P.splitName(a));
      const it = got ? fromHalItem(got) : { pubType: type, title: String(d.title || ''), authors: names.filter((a) => a.lastName), date: String(d.year || ''), language: '', abstract: '', tags: [], doi: '', halId: id, publisher: '', place: '', pages: '', isbn: '', issn: '',
        publication: art ? d.venue || '' : '', articleVolume: '', articleIssue: art ? d.issue || '' : '', articlePages: '', bookTitle: type === 'bookSection' ? d.venue || '' : '', series: '', volume: '', edition: '', conferenceName: type === 'conferencePaper' ? d.venue || '' : '',
        conf: type === 'conferencePaper' ? { city: '', country: '', countryName: '', startDate: '', endDate: '', audience: '', peer: '', invited: '', proceedings: '' } : null, _badDates: [], _others: false };
      // champs vides complétés par ce que les autres bases en disaient
      if (!it.doi && d.doi) it.doi = CollabCore.doiClean(d.doi);
      if (!it.pages && d.pages) { it.pages = d.pages; if (art) it.articlePages = d.pages; }
      if (!art && type !== 'conferencePaper') ['publisher', 'place', 'isbn'].forEach((f) => { if (!it[f] && d[f]) it[f] = d[f]; });
      it._src = (d.srcs || []).join(', ') || 'Sélection'; it._raw = [names.map((a) => [a.lastName, a.firstName].filter(Boolean).join(' ')).join(', '), d.title, d.venue, d.year].filter(Boolean).join('. ');
      cv.base = (d.srcs || []).find((s) => s !== 'OpenAlex' && s !== 'DOI') || ''; it._cv = cv; it._read = formOf(P.finish(it));
      return { ok: true, item: it, cv };
    });
  }

  async function fromHal(ids) {
    const uniq = [...new Set(ids)];
    if (!uniq.length) throw new Error('aucun identifiant HAL trouvé.');
    const out = [];
    for (let i = 0; i < uniq.length; i += 20) {
      say('load-status', `Lecture des métadonnées HAL… ${Math.min(i + 20, uniq.length)}/${uniq.length}`);
      const part = uniq.slice(i, i + 20);
      const r = await fetch('/.netlify/functions/hal-notices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: part }) });
      if (!r.ok) throw new Error((await r.text()).slice(0, 200) || 'HTTP ' + r.status);
      (await r.json()).items.forEach((x) => {
        if (x.ok) out.push({ ok: true, item: fromHalItem(x) });
        else out.push({ ok: false, label: x.halId, reason: x.reason });
      });
      if (i + 20 < uniq.length) await sleep(250);
    }
    return out;
  }

  // ───────────── CV collé ─────────────
  // Lecture du texte (assets/cv-parse.js), puis recherche dans HAL et Crossref pour confirmer et compléter chaque publication.
  const PEOPLE = typeof CHERCHEURS !== 'undefined' ? CHERCHEURS : [];
  const NAMES = new Set(PEOPLE.flatMap((c) => [c.nom].concat(c.variantes || [])).flatMap((n) => P.norm(n).split(' ')).filter((w) => w.length > 2));
  const known = (last) => last.split(' ').every((w) => NAMES.has(w) || w.length < 3);
  const asZotero = (it, key) => ({ key, itemType: it.pubType, title: it.title, date: it.date, doi: it.doi, halId: it.halId, publicationTitle: it.publication || it.bookTitle, creators: it.authors.map((a) => ({ ...a, creatorType: 'author' })) });
  const halPage = (id) => (id ? 'https://hal.science/' + encodeURIComponent(id) : '');
  const ADDED = { titre: 'title', DOI: 'doi', revue: 'publication', volume: 'articleVolume', numéro: 'articleIssue', pages: 'articlePages', éditeur: 'publisher', ouvrage: 'bookTitle', prénoms: 'authors', auteurs: 'authors' };
  const wasAdded = (x, f) => !!x.cv && x.cv.added.some((l) => ADDED[l] === f || (l === 'pages' && f === 'pages'));
  // asked / down : services interrogés avec succès / sans réponse ; cands : publications proches, à confirmer (« Est-ce celle-ci ? »)
  const IN = (s) => ({ BnF: 'le catalogue de la BnF', Sudoc: 'le Sudoc' }[s] || s), many = (n, one, more) => n + ' ' + (n > 1 ? more : one);
  const yearIn = (v) => (String(v || '').match(/(19|20)\d\d/) || [''])[0];
  // livre trouvé d'une autre année que celle du CV : sans doute une autre édition, son ISBN n'est pas repris
  const otherEdition = (it, c) => it.pubType === 'book' && !!c.rec && !!yearIn(it.date) && !!c.rec.years.length && !c.rec.years.includes(+yearIn(it.date));
  const freshCv = () => ({ found: '', added: [], url: '', cands: [], asked: [], down: [], reviewed: false, badDoi: '' });

  async function fromCv(text) {
    const cv = CvParse.parse(text, known);
    if (!cv.pubs.length && !cv.skipped.some((x) => x.maybe)) return null;
    skipped = cv.skipped;
    return cv.pubs.map(({ item }) => { item._cv = freshCv(); item._read = formOf(item); return { ok: true, item: P.finish(item), cv: item._cv }; });
  }

  async function searchHal(part, match) {
    const r = await fetch('/.netlify/functions/hal-check', { method: 'POST', body: JSON.stringify({ items: part.map((it, k) => ({ k: String(k), halId: it.halId, doi: it.doi, title: it.title })) }) });
    if (!r.ok) throw new Error('hal');
    const m = (await r.json()).matches || {}, ids = new Map();
    part.forEach((it, k) => {
      const h = m[k], v = it._cv; if (h && h.via === 'error') { v.down.push('HAL'); return; }
      v.asked.push('HAL'); if (!h) return;
      const z = asZotero(it, String(k)), judged = (h.candidates || [h]).map((d) => [HalStatus.judge(z, d), d]);
      const sure = judged.find((x) => x[0] === 'sure'), prob = judged.find((x) => x[0] === 'prob');
      if (sure) { it.halId = HalStatus.idN(sure[1].id); it._cv.found = 'HAL'; it._cv.url = sure[1].uri || halPage(it.halId); ids.set(it.halId, it); }
      else if (h.via === 'id' && !prob) { it._cv.badDoi = it.halId; it.halId = ''; }
      else if (prob && (it.pubType === 'book') === /^D?OUV/.test(prob[1].type || (it.pubType === 'book' ? 'OUV' : ''))) { const d = prob[1], id = HalStatus.idN(d.id); it._cv.cands.push({ source: 'HAL', halId: id, title: d.title, who: (d.authors || []).slice(0, 6).join(', '), info: String(d.year || ''), url: d.uri || halPage(id) }); }
    });
    if (!ids.size) return;
    (await halRecords([...ids.keys()])).forEach((rec, id) => { const it = ids.get(id); if (it) it._cv.added = CorrectionsCore.enrich(it, rec, PEOPLE, match); });
  }
  // compléments (auteurs, ISSN, résumé…) de notices HAL → Map(identifiant → notice) ; vide si HAL ne répond pas : la publication reste reconnue
  async function halRecords(list) {
    const out = new Map(), q = await fetch('/.netlify/functions/hal-notices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: list }) }).catch(() => null);
    if (!q || !q.ok) return out;
    (await q.json()).items.forEach((x) => {
      if (!x.ok) return; const h = x.item;
      out.set(HalStatus.idN(x.halId), { doi: h.doi, issn: h.issn, isbn: h.isbn, journal: h.publication || h.bookTitle, publisher: h.publisher, volume: h.articleVolume, issue: h.articleIssue, pages: h.articlePages || h.pages,
        abstract: h.abstract, language: h.language, tags: h.tags, authors: (h.authors || []).map((a) => ({ given: a.firstName, family: a.lastName })) });
    });
    return out;
  }
  // notice proche (forme de CorrectionsCore.record) → ce que l'on montre à l'écran, avec de quoi compléter la ligne
  const candOf = (rec, source) => ({ source: rec.source || source, rec, title: rec.title, who: rec.authors.slice(0, 6).map((a) => [a.family, a.given].filter(Boolean).join(' ')).join(', ') + (rec.authors.length > 6 ? ' et al.' : ''),
    info: [rec.journal || rec.publisher, rec.volume && 'vol. ' + rec.volume, rec.issue && 'n° ' + rec.issue, rec.pages && 'p. ' + rec.pages, rec.years[0]].filter(Boolean).join(', '), url: rec.doi ? CollabCore.doiUrl(rec.doi) : rec.url || '' });
  const found = (it, rec, source, match) => { const v = it._cv; v.found = rec.source || source; v.url = rec.doi ? CollabCore.doiUrl(rec.doi) : rec.url || ''; v.added = CorrectionsCore.enrich(it, rec, PEOPLE, match); v.cands = []; };
  // Recherche d'un CV, ligne par ligne : le tableau est déjà affiché et se remplit au fil des réponses.
  // HAL d'abord ; puis, en même temps, OpenAlex (articles, chapitres), BnF et Sudoc (livres), Crossref pour les DOI du CV (par paquets) ;
  // enfin Crossref par titre, plus lent (une recherche par seconde), seulement pour ce qui reste.
  async function search(items) {
    const match = CollabCore.creatorMatcher(PEOPLE), later = Number, quota = {}, once = (l, s) => { if (!l.includes(s)) l.push(s); };
    const done = (it) => { if (!it._cv.pending) return; it._cv.pending = false; settle(it, match); tick(); };
    const open = (f) => items.filter((it) => it._cv.pending && !it._cv.found && f(it)), art = (it) => it.pubType === 'journalArticle' || it.pubType === 'bookSection', book = (it) => it.pubType === 'book' && it.authors.length > 0;
    const add = (it, list, source) => list.forEach((x) => { const same = (c) => c.rec && ((c.rec.doi && c.rec.doi.toLowerCase() === x.doi.toLowerCase()) || (P.norm(c.title) === P.norm(x.title) && c.rec.years[0] === x.years[0])); if (it._cv.cands.length < 3 && !it._cv.cands.some(same)) it._cv.cands.push(candOf(x, source)); });
    const outcome = (it, r, key, source) => {
      const v = it._cv; if (r.failed.has(key)) { if (!skipSearch) once(v.down, source); return; }
      once(v.asked, source); const rec = r.recs.get(key);
      if (rec) { found(it, rec, source, match); done(it); } else if (r.mismatch && r.mismatch.has(key)) { v.badDoi = it.doi; it.doi = ''; } else add(it, r.close.get(key) || [], source);
    };
    const crossref = (list) => CorrectionsCore.identify(list.map((it, k) => asZotero(it, String(k))), null, { stop: () => skipSearch, gap: window.CROSSREF_GAP, each: (key, r) => outcome(list[later(key)], r, key, 'Crossref') });
    const openalex = (list) => CorrectionsCore.openalex(list.map((it, k) => asZotero(it, String(k))), null, { stop: () => skipSearch, quota, each: (key, r) => outcome(list[later(key)], r, key, 'OpenAlex') });
    async function books(list) {
      for (let i = 0; i < list.length && !skipSearch; i += 8) {
        const part = list.slice(i, i + 8); let d = null;
        try { const r = await fetch('/.netlify/functions/livres', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: part.map((it, k) => ({ k: String(k), title: CorrectionsCore.lead(it.title), author: it.authors[0].lastName })) }) }); if (r.ok) d = await r.json(); } catch (_) { /* sans réponse */ }
        part.forEach((it, k) => {
          const v = it._cv, down = d ? d.down || [] : ['BnF', 'Sudoc'], z = asZotero(it, String(k)), recs = ((d && d.books && d.books[k]) || []).map(CorrectionsCore.fromBook);
          ['BnF', 'Sudoc'].forEach((s) => once(down.includes(s) ? v.down : v.asked, s));
          const rec = CorrectionsCore.sure(z, recs);
          if (rec) { found(it, rec, 'BnF', match); done(it); } else add(it, CorrectionsCore.near(z, recs), 'BnF');
        });
      }
    }
    skipSearch = false;
    items.filter((it) => it._cv.found).forEach(done); items = items.filter((it) => !it._cv.found);
    stage('Recherche dans HAL…');
    for (let i = 0; i < items.length && !skipSearch; i += 20) {
      const part = items.slice(i, i + 20);
      try { await searchHal(part, match); } catch (_) { part.forEach((it) => { if (!it._cv.asked.includes('HAL')) once(it._cv.down, 'HAL'); }); }
      part.forEach((it) => { if (it._cv.found || it.pubType === 'conferencePaper') done(it); });      // communications : HAL seulement
    }
    stage('Recherche dans OpenAlex, la BnF et le Sudoc…');
    const doi = open((it) => !!it.doi);
    await Promise.all([crossref(doi), openalex(open((it) => art(it) && !it.doi)), books(open((it) => book(it) && !it.doi))]);
    const back = doi.filter((it) => !it._cv.found); await Promise.all([openalex(back.filter(art)), books(back.filter(book))]);
    const rest = open((it) => !it.doi || !it._cv.asked.includes('Crossref'));
    if (rest.length && !skipSearch) stage(`Recherche dans Crossref pour ${many(rest.length, 'publication restante', 'publications restantes')}…`);
    let k = 0; await CorrectionsCore.identify(rest.map((it, n) => asZotero(it, String(n))), null, { stop: () => skipSearch, gap: window.CROSSREF_GAP, each: (key, r) => { const it = rest[later(key)]; outcome(it, r, key, 'Crossref'); done(it); k++; } });
    // introuvable ailleurs, mais donnée par une base de bibliothèque (Cairn, Sudoc…) : cette base fait foi
    items.forEach((it) => { const v = it._cv; if (!v.found && v.base && !v.cands.length) { v.found = v.base; v.asked = v.asked.length ? v.asked : [v.base]; } });
    items.forEach(done);
  }
  // Dernières retouches d'une ligne dont la recherche est finie : prénoms des membres du laboratoire, langue, contrôle
  function settle(it, match) {
    if (CorrectionsCore.enrich(it, { authors: [] }, PEOPLE, match).length && !it._cv.added.includes('prénoms')) it._cv.added.push('prénoms');
    if (!it.language) it.language = QC.titleLang(it.title);
    P.finish(it);
  }
  let searching = false, libReady = true, tickT = 0;
  const stage = (t) => { $('cv-search-text').textContent = t; };
  // au plus cinq affichages par seconde
  function tick() { if (!tickT) tickT = setTimeout(() => { tickT = 0; if (!searching) return; judgeRows(); renderPreview(); $('cv-search-bar').value = rows.filter((x) => !x.cv.pending).length; }, 200); }
  async function searchCv() {
    searching = true; libReady = false; LIB = []; dupFailed = false; rows.forEach((x) => { x.cv.pending = true; });      // une notice déjà lue dans HAL n'est pas cherchée ailleurs
    $('cv-search').hidden = false; $('cv-search').classList.remove('is-done'); $('cv-search-bar').max = rows.length; $('cv-search-bar').value = 0;
    judgeRows(); renderPreview(); $('card-preview').scrollIntoView({ behavior: 'smooth', block: 'start' });
    const lib = dedupe().then(() => { libReady = true; tick(); });
    try { await search(rows.map((x) => x.item)); if (!libReady) stage('Vérification des doublons dans Zotero…'); await lib; }
    finally { searching = false; libReady = true; rows.forEach((x) => { x.cv.pending = false; }); $('cv-search').classList.add('is-done'); }
    shareConf(rows); judgeRows();
    const n = (s) => rows.filter((x) => x.status === s).length;
    stage((sourceLabel === FROM_LIST ? (skipSearch ? 'Complément arrêté' : 'Complément terminé') : skipSearch ? 'Recherche arrêtée' : 'Recherche terminée') + ` : ${many(n('ok') + n('warn'), 'prête', 'prêtes')}, ${n('read')} à relire.`);
  }
  $('cv-skip').addEventListener('click', () => { skipSearch = true; stage('Arrêt de la recherche…'); });

  // État d'une ligne de CV, après le contrôle des doublons : seules les publications confirmées ou relues sont cochées
  function cvState(x) {
    if (!x.cv || !['ok', 'warn'].includes(x.status)) return;
    if (x.cv.pending || !libReady) { x.status = 'wait'; x.selected = false; x.detail = 'Recherche en cours…'; return; }
    const v = x.cv, base = x.status === 'warn' ? x.detail : '', sh = (v.shared || []).filter((f) => SHARED[f]).map((f) => SHARED[f]), again = sh.length ? `Repris du même colloque : ${sh.join(', ')}.` : '', bad = v.badDoi ? `L’identifiant du CV (${v.badDoi}) mène à une autre publication : il a été retiré.` : '';
    if (v.ignored) { x.status = 'skip'; x.selected = false; x.detail = 'Mise de côté.'; return; }
    if (v.found || v.reviewed) { x.detail = [v.reviewed ? 'Relue.' : `${v.confirmed ? 'Confirmée avec' : 'Reconnue dans'} ${IN(v.found)}.`, v.added.length && !v.reviewed ? 'Ajouté : ' + v.added.join(', ') + '.' : '', v.reviewed ? '' : again, bad, base].filter(Boolean).join(' '); return; }
    x.status = 'read'; x.selected = false;
    const c = v.cands[0], and = (l) => l.join(', ').replace(/, ([^,]+)$/, ' et $1');
    x.detail = [c ? `Proche dans ${IN(c.source)} : « ${String(c.title).slice(0, 90)} »${otherEdition(x.item, c) ? ` (${c.rec.years[0]}, peut-être une autre édition)` : ''}. Est-ce celle-ci ?` : !v.asked.length ? 'Recherche non faite ou sans réponse.' : `Non trouvée dans ${and(v.asked.map(IN))}.`, !c && v.asked.length && v.down.length ? `Sans réponse : ${and(v.down)}.` : '', again, bad, c ? '' : 'Relisez avant de cocher.', base].filter(Boolean).join(' ');
  }

  function renderSkipped() {
    const item = (x) => `<li>${esc(x.text.slice(0, 220))}${x.why ? ` <span class="t-sub">(${esc(x.why)})</span>` : ''} <button type="button" class="linkbtn" data-add="${x.line}" aria-label="Ajouter cette ligne : ${esc(x.text.slice(0, 80))}">Ajouter</button></li>`;
    const maybe = skipped.filter((x) => x.maybe), other = skipped.filter((x) => !x.maybe), box = $('cv-skipped');
    box.hidden = !skipped.length;
    box.innerHTML = (maybe.length ? `<p><b>À regarder :</b> ces lignes ressemblent à des publications, mais n’ont pas été comprises.</p><ul>${maybe.map(item).join('')}</ul>` : '')
      + (other.length ? `<details><summary>${other.length} autre(s) ligne(s) écartée(s) (menus, mandats, prix…)</summary><ul>${other.map(item).join('')}</ul></details>` : '');
  }
  $('cv-skipped').addEventListener('click', (e) => {
    const n = e.target.dataset && e.target.dataset.add; if (!n || busy) return;
    const x = skipped.find((y) => y.line === +n), a = CvParse.readAuthors(x.text), y = x.text.match(/(19|20)\d\d/), rest = a.rest.replace(/^[\s,.:;)(]+/, '');
    skipped = skipped.filter((z) => z !== x);
    const it = P.finish({ pubType: 'journalArticle', title: (rest.length > 8 ? rest : x.text).slice(0, 490), authors: a.authors, date: y ? y[0] : '', language: '', abstract: '', tags: [], doi: '', halId: '', publisher: '', place: '', pages: '', isbn: '', issn: '', publication: '', articleVolume: '', articleIssue: '', articlePages: '',
      bookTitle: '', series: '', volume: '', edition: '', conferenceName: '', conf: null, _badDates: [], _others: false, _src: 'Ligne ' + x.line, _raw: x.text });
    rows.push({ n: rows.length + 1, ok: true, item: it, reason: '', cv: freshCv(), label: it.title, src: it._src, status: '', detail: '', dupLink: '', selected: false, result: null });
    rejudge(null); renderSkipped(); openEdit(rows.length - 1); saveDraft();
  });

  // Correction d'une ligne : ce que le chercheur valide est considéré comme relu
  const YN = [['', '—'], ['Yes', 'Oui'], ['No', 'Non']], AUD = [['', '—'], ['International', 'International'], ['National', 'National'], ['Not set', 'Non spécifié']];
  const VENUE = { journalArticle: ['publication', 'Revue'], bookSection: ['bookTitle', 'Titre de l’ouvrage'], conferencePaper: ['conferenceName', 'Conférence'] };
  function fieldsOf(it) {
    const c = it.conf || {}, t = it.pubType, v = VENUE[t], out = [['title', 'Titre', it.title, 1], ['authors', 'Auteurs (Nom, Prénom ; Nom, Prénom)', it.authors.map((a) => [a.lastName, a.firstName].filter(Boolean).join(', ')).join(' ; '), 1]];
    if (v) out.push([v[0], v[1], it[v[0]], 1]);
    out.push(['date', 'Année', it.date]);
    if (t === 'journalArticle') out.push(['articleVolume', 'Volume', it.articleVolume], ['articleIssue', 'Numéro', it.articleIssue], ['articlePages', 'Pages', it.articlePages]);
    if (t === 'bookSection') out.push(['pages', 'Pages', it.pages]);
    if (t === 'book' || t === 'bookSection') out.push(['publisher', 'Éditeur', it.publisher]);
    if (t === 'conferencePaper') out.push(['city', 'Ville', c.city], ['country', 'Pays', c.countryName], ['startDate', 'Début (AAAA-MM-JJ)', c.startDate], ['audience', 'Public', c.audience, 0, AUD], ['peer', 'Comité de lecture', c.peer, 0, YN], ['invited', 'Communication invitée', c.invited, 0, YN], ['proceedings', 'Publiée dans des actes', c.proceedings, 0, YN]);
    out.push(['doi', 'DOI', it.doi]); return out;
  }
  // valeurs du formulaire d'une ligne ; gardées telles que lues au départ (_read), pour « Mal lue ? »
  const formOf = (it) => ({ pubType: it.pubType, ...Object.fromEntries(fieldsOf(it).filter((f) => f[2]).map(([f, , v]) => [f, String(v)])) });
  const LANGS = [['', '—'], ['fr', 'Français'], ['en', 'Anglais'], ['es', 'Espagnol']];
  function editHtml(i) {
    const left = rows.filter((x, k) => x.status === 'read' && k !== i).length;
    const it = rows[i].item, lg = LANGS.concat(it.language && !LANGS.some((l) => l[0] === it.language) ? [[it.language, it.language]] : []);
    const opts = (l, cur) => l.map(([v, t]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(t)}</option>`).join('');
    const v = rows[i].cv, c = rows[i].status === 'read' ? v.cands[0] : null, more = left ? ', suivante' : '';
    const ask = !c ? '' : `<div class="cand" role="group" aria-label="Publication proche trouvée dans ${esc(IN(c.source))}"><p><b>Est-ce celle-ci ?</b> Trouvée dans ${esc(IN(c.source))}${v.cands.length > 1 ? ` (${v.cands.length} propositions)` : ''}.</p>
      <p class="t-title">${esc(c.title)}</p><p class="t-sub">${esc([c.who, c.info].filter(Boolean).join(' · '))}${/^https:\/\//.test(c.url || '') ? ` <a href="${esc(c.url)}" target="_blank" rel="noopener">Voir la notice</a>` : ''}</p>${otherEdition(it, c) ? `<p class="status warn">L’année diffère de celle du CV (${esc(yearIn(it.date))}) : c’est peut-être une autre édition. Son ISBN et son DOI ne seront pas repris.</p>` : ''}
      <div class="row"><button type="button" class="btn-primary" data-yes="${i}">Oui, compléter${more}</button><button type="button" class="btn-secondary" data-no="${i}">Non</button></div></div>`;
    return `<tr class="edit-row" id="edit-${i}"><td colspan="6"><p class="t-sub">${sourceLabel === FROM_LIST ? 'Référence trouvée' : 'Texte du CV'} : ${esc(it._raw)}</p>${ask}${rows[i].status === 'err' ? `<p class="status err" role="alert">${esc(rows[i].detail)}</p>` : ''}<div class="edit-grid">
      <label><span>Type</span><select data-e="pubType">${opts(Object.entries(TYPE_LABEL), it.pubType)}</select></label>
      <label><span>Langue</span><select data-e="language">${opts(lg, it.language || '')}</select></label>
      ${fieldsOf(it).map(([f, l, val, w, o]) => { const sh = (v.shared || []).includes(f), ad = wasAdded(rows[i], f) || sh; return `<label class="${w ? 'wide' : ''}${ad ? ' added' : ''}"><span>${l}${ad ? ` <em>${sh ? 'repris du même colloque' : 'ajouté par la recherche'}</em>` : ''}</span>${o ? `<select data-e="${f}">${opts(o, val || '')}</select>` : `<input data-e="${f}" value="${esc(val || '')}" autocomplete="off">`}</label>`; }).join('')}</div>
      <div class="row"><button type="button" class="${c ? 'btn-secondary' : 'btn-primary'}" data-ok="${i}">C’est correct${left ? ', suivante' : ''}</button><button type="button" class="btn-secondary" data-drop="${i}">Ne pas importer${left ? ', suivante' : ''}</button><button type="button" class="btn-secondary" data-cancel="${i}">Fermer</button><span class="hint">${left ? left + ' autre(s) à relire' : 'Dernière à relire'}</span></div>
      <p class="bad-line"${sourceLabel === FROM_LIST ? ' hidden' : ''}>${rows[i].flagged ? 'Ligne signalée, merci.' : `<button type="button" class="linkbtn" data-bad="${i}">Mal lue ? Signaler cette ligne</button>`}</p></td></tr>`;
  }
  // ───────────── communications d'un même colloque ─────────────
  // Ville, pays, dates, public, comité, actes : repris des autres communications du CV et de celles de Zotero. Jamais une valeur déjà remplie ni une ligne relue.
  const confOf = (it) => ({ name: it.conferenceName, year: yearIn((it.conf || {}).startDate || it.date), ...(it.conf || {}) });
  function confOfZ(z) {
    const t = z.tex || {}, p = String(z.place || '').split(',').map((x) => x.trim()).filter(Boolean), k = p.length > 1 ? P.country(p[p.length - 1]) : null;
    return { name: z.conferenceName || z.proceedingsTitle, year: yearIn(t['x-conferencestartdate'] || z.date), city: k ? p.slice(0, -1).join(', ') : '', country: k ? k.code : '', countryName: k ? k.name : '',
      startDate: P.isoDate(t['x-conferencestartdate'] || '', true), endDate: P.isoDate(t['x-conferenceenddate'] || '', true), audience: t['x-audience'] || '', peer: t['x-peerreviewing'] || '', proceedings: t['x-proceedings'] || '' };
  }
  function shareConf(targets) {
    const comm = (x) => x.item && x.item.pubType === 'conferencePaper' && !x.imported, zot = LIB.filter((z) => z.itemType === 'conferencePaper').map(confOfZ), mine = rows.filter(comm).map((x) => [x, confOf(x.item)]); let n = 0;
    targets.filter((x) => comm(x) && x.cv && !x.cv.ignored).forEach((x) => {
      const got = CorrectionsCore.fromSameConf(confOf(x.item), mine.filter((m) => m[0] !== x).map((m) => m[1]).concat(zot)), keys = Object.keys(got).filter((f) => got[f]); if (!keys.length) return;
      x.item.conf = Object.assign(x.item.conf || { city: '', country: '', countryName: '', startDate: '', endDate: '', audience: '', peer: '', invited: '', proceedings: '' }, got);
      x.cv.shared = [...new Set((x.cv.shared || []).concat(keys))]; P.finish(x.item); n++;
    });
    return n;
  }
  const SHARED = { city: 'ville', country: 'pays', startDate: 'date', audience: 'public', peer: 'comité de lecture', proceedings: 'actes' };

  // ───────────── « Mal lue ? » ─────────────
  // Envoie la ligne du CV, ce qui en a été lu et ce qui est dans le formulaire : l'administrateur s'en sert pour améliorer la lecture.
  async function flag(i, btn) {
    const x = rows[i], now = Object.fromEntries([...$('edit-' + i).querySelectorAll('[data-e]')].map((el) => [el.dataset.e, el.value.trim()]).filter((e) => e[1] && e[0] !== 'language'));
    const out = document.createElement('span'); out.setAttribute('role', 'status'); btn.after(out); btn.disabled = true; out.textContent = ' Envoi…';
    try {
      const r = await fetch('/.netlify/functions/lectures', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ line: x.item._raw, read: x.item._read || null, fixed: now }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message || '');
      x.flagged = true; saveDraft(); out.textContent = 'Ligne signalée, merci.'; const ok = $('edit-' + i) && $('edit-' + i).querySelector('[data-ok]'); if (ok && document.activeElement === btn) ok.focus({ preventScroll: true }); btn.remove();
    } catch (e) { btn.disabled = false; out.textContent = ' ' + (e.message || 'Envoi impossible : réessayez.'); }
  }
  let editing = -1;
  function readEdit(i) {
    const it = rows[i].item, box = $('edit-' + i), get = (f) => { const el = box.querySelector(`[data-e="${f}"]`); return el ? el.value.trim() : null; };
    ['title', 'date', 'publication', 'bookTitle', 'conferenceName', 'articleVolume', 'articleIssue', 'articlePages', 'pages', 'publisher', 'language'].forEach((f) => { const v = get(f); if (v !== null) it[f] = v; });
    const d = get('doi'), co = get('country'); it.doi = d ? CollabCore.doiClean(d) || d : '';
    it.authors = P.parseAuthors(get('authors')); it.pubType = get('pubType');
    if (it.pubType === 'conferencePaper') {
      const c = it.conf || { city: '', country: '', countryName: '', startDate: '', endDate: '', audience: '', peer: '', invited: '', proceedings: '' };
      if (co !== null) { const k = P.country(co); Object.assign(c, { city: get('city'), country: k ? k.code : '', countryName: k ? k.name : co, startDate: P.isoDate(get('startDate'), true) }); ['audience', 'peer', 'invited', 'proceedings'].forEach((f) => { c[f] = get(f) || ''; }); }
      it.conf = c;
    } else it.conf = null;
    const pg = get('articlePages') !== null ? get('articlePages') : get('pages'); if (pg !== null) it.pages = it.articlePages = pg;      // gardées si l'on change de type
  }
  function openEdit(i) { editing = i; renderPreview(); const el = $('edit-' + i); el.scrollIntoView({ block: el.offsetHeight > innerHeight ? 'start' : 'center' }); (el.querySelector('[data-yes]') || el.querySelector('select')).focus({ preventScroll: true }); }
  function closeEdit(i) { editing = -1; renderPreview(); const b = document.querySelector(`[data-edit="${i}"]`); if (b) b.focus(); }
  $('rows').addEventListener('click', (e) => {
    const d = e.target.dataset || {}; if (busy) return;
    if (d.edit != null) { if (+d.edit === editing) closeEdit(+d.edit); else openEdit(+d.edit); }
    else if (d.cancel != null) closeEdit(+d.cancel);
    else if (d.ok != null) { const x = rows[+d.ok]; readEdit(+d.ok); P.finish(x.item); x.cv.reviewed = true; x.cv.ignored = false; if (x.item.pubType === 'conferencePaper') { const n = shareConf(rows.filter((r) => r !== x && r.cv && !r.cv.reviewed)); if (n) stage(`Renseignements du colloque repris pour ${many(n, 'autre communication', 'autres communications')}.`); } next(x, +d.ok); }
    else if (d.bad != null) flag(+d.bad, e.target);
    else if (d.yes != null) accept(+d.yes);
    else if (d.no != null) { readEdit(+d.no); const x = rows[+d.no]; x.cv.cands.shift(); rejudge(x); saveDraft(); openEdit(+d.no); }
    else if (d.drop != null) { const x = rows[+d.drop]; readEdit(+d.drop); P.finish(x.item); x.cv.ignored = true; next(x, +d.drop); }
  });
  // « Oui » : la ligne est complétée avec la notice trouvée. Son titre remplace celui du CV, c'est lui que l'on vient de confirmer.
  async function accept(i) {
    const x = rows[i], v = x.cv, c = v.cands[0]; if (!c) return;
    readEdit(i); let rec = c.rec || null; if (rec && otherEdition(x.item, c)) rec = { ...rec, isbn: '', doi: '', edition: '' };
    if (c.halId) {
      busy = true; $('edit-' + i).querySelectorAll('button').forEach((b) => { b.disabled = true; });
      try { rec = (await halRecords([c.halId])).get(c.halId) || null; } catch (_) { rec = null; } finally { busy = false; }
      x.item.halId = c.halId;
    }
    const newTitle = c.title && P.norm(c.title) !== P.norm(x.item.title) && !(c.rec && CorrectionsCore.sameMainTitle(x.item.title, c.rec)); if (newTitle) x.item.title = c.title.slice(0, 490);
    v.added = [...new Set((newTitle ? ['titre'] : []).concat(v.added, rec ? CorrectionsCore.enrich(x.item, rec, PEOPLE, CollabCore.creatorMatcher(PEOPLE)) : []))];
    v.found = c.source; v.confirmed = true; v.ignored = false; v.url = c.url || ''; v.cands = [];
    P.finish(x.item); next(x, i);
  }
  $('rows').addEventListener('keydown', (e) => {            // Entrée dans un champ : même effet que « C'est correct »
    if (e.key === 'Enter' && e.repeat) { e.preventDefault(); return; }      // touche maintenue : ne valide pas les lignes suivantes à l'aveugle
    if (e.key === 'Enter' && e.target.matches('.edit-row input')) { e.preventDefault(); e.target.closest('.edit-row').querySelector('[data-ok]').click(); }
  });
  // Ligne suivante à relire, dans l'ordre affiché, en repartant du début à la fin de la liste
  function nextToRead(from) { const l = order().filter((k) => rows[k].status === 'read'); return l.find((k) => k > from) ?? l[0] ?? -1; }
  function next(x, i) {
    editing = -1; rejudge(x); saveDraft();
    if (rows[i].status === 'err') { openEdit(i); return; }          // valeur refusée : on reste sur la ligne, avec l'explication
    const k = nextToRead(i); if (k >= 0) { openEdit(k); return; }
    say('read-status', 'Tout est relu. Vous pouvez importer les notices cochées.', 'ok'); $('go').disabled ? closeEdit(i) : ($('card-go').scrollIntoView({ block: 'center' }), $('go').focus({ preventScroll: true }));
  }
  $('cv-review').addEventListener('click', () => { const k = nextToRead(-1); if (k >= 0 && !busy) openEdit(k); });
  // « À relire » en premier, puis l'ordre du CV
  const order = () => { const all = rows.map((_, i) => i); if (searching) return all; const top = (i) => (rows[i].cv && (rows[i].status === 'read' || i === editing) ? 0 : rows[i].status === 'skip' ? 2 : 1); return all.sort((a, b) => top(a) - top(b) || a - b); };
  $('rows').addEventListener('change', (e) => { if (e.target.dataset && e.target.dataset.e === 'pubType' && editing >= 0) { const k = editing; readEdit(k); openEdit(k); $('edit-' + k).querySelector('[data-e="pubType"]').focus({ preventScroll: true }); } });   // autres champs selon le type
  // Réévalue les doublons sans relire Zotero et sans toucher aux cases des autres lignes
  function rejudge(changed) {
    const keep = new Map(rows.map((x) => [x, x.selected])); judgeRows();
    rows.forEach((x) => { if (x !== changed) x.selected = x.status !== 'err' && !!keep.get(x); });
    renderPreview();
  }

  // ───────────── reprise d'un travail interrompu ─────────────
  function dropDraft() { try { localStorage.removeItem(DRAFT); } catch (_) {} $('cv-draft').hidden = true; }
  function saveDraft() {
    if (!byLine() || !rows.length) return;
    const left = rows.filter((x) => !x.imported); if (!left.some((x) => x.selected || x.status === 'read')) { dropDraft(); return; }
    safe.set(DRAFT, JSON.stringify({ at: Date.now(), from: sourceLabel, skipped, rows: left.map((x) => ({ item: { ...x.item, _cv: undefined, _check: undefined }, cv: x.cv, selected: x.selected, suggested: x.suggested, flagged: x.flagged, sent: x.sent })) }));
  }
  function readDraft() {
    try { const d = JSON.parse(safe.get(DRAFT) || 'null'); if (d && Array.isArray(d.rows) && d.rows.length && d.rows.every((x) => x.item && Array.isArray(x.item.authors) && x.cv && Array.isArray(x.cv.added)) && Date.now() - d.at < DRAFT_DAYS * 864e5) { d.rows.forEach((x) => { x.cv = { ...freshCv(), asked: ['HAL', 'Crossref'], ...x.cv }; }); return d; } }      // asked : brouillon d'une version précédente
    catch (_) { /* brouillon illisible */ }
    return null;
  }
  async function resume(d) {
    busy = true; $('analyse').disabled = true; $('cv-draft').hidden = true; sourceLabel = d.from === FROM_LIST ? FROM_LIST : 'CV'; listMode(sourceLabel === FROM_LIST); editing = -1; owner = null; $('cv-search').hidden = true;
    try {
      skipped = Array.isArray(d.skipped) ? d.skipped : [];
      rows = d.rows.map((x, i) => { const item = P.finish(x.item); return { n: i + 1, ok: true, item, cv: x.cv, reason: '', label: item.title, src: item._src, status: '', detail: '', dupLink: '', selected: false, result: null, suggested: !!x.suggested, flagged: !!x.flagged, sent: x.sent && /^[0-9a-f]{32}$/.test(x.sent.uid) ? x.sent : undefined }; });
      say('load-status', 'Vérification des doublons dans Zotero…'); await dedupe();
      rows.forEach((x, i) => { x.selected = !!d.rows[i].selected && ['ok', 'warn', 'read'].includes(x.status); });      // entrée dans Zotero depuis : décochée
      say('load-status', `Relecture reprise : ${rows.length} publication(s).`, 'ok'); renderSkipped(); renderPreview();
      ['card-settings', 'card-preview', 'card-go'].forEach((id) => ($(id).hidden = false)); $('card-preview').scrollIntoView({ block: 'start' });
    } finally { busy = false; $('analyse').disabled = false; updateCounts(); }
  }
  (function offerDraft() {
    const d = readDraft(); if (!d) { if (safe.get(DRAFT)) dropDraft(); return; }
    $('cv-draft').hidden = false; $('cv-draft-text').textContent = `${d.from === FROM_LIST ? 'Une sélection' : 'Un CV'} était en cours de relecture : ${d.rows.length} publication(s), le ${new Date(d.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}.`;
    $('cv-draft-go').addEventListener('click', () => { if (!busy) resume(d); });
    $('cv-draft-drop').addEventListener('click', () => { dropDraft(); $('paste').focus(); });
  })();

  // ───────────── liens cachés d'un collage ─────────────
  // Le collage « riche » (Word, page web) contient les adresses des liens : celles d'un DOI ou de HAL sont ajoutées au bout de leur ligne.
  // Le HTML n'est jamais affiché ; DOMParser n'exécute aucun script et ne charge aucune image.
  function markedLines(html) {
    const out = []; let cur = { text: '', links: [] };
    const cut = () => { if (cur.text.trim() || cur.links.length) out.push(cur); cur = { text: '', links: [] }; };
    const BLOCK = /^(P|DIV|LI|UL|OL|TR|TD|TH|TABLE|H[1-6]|DD|DT|DL|SECTION|ARTICLE|BLOCKQUOTE|HEADER|FOOTER|MAIN)$/;
    (function walk(n, depth) {
      if (depth > 200) return;
      for (const c of n.childNodes) {
        if (c.nodeType === 3) cur.text += c.nodeValue.replace(/\s+/g, ' ');
        else if (c.nodeType !== 1 || /^(SCRIPT|STYLE|HEAD|TITLE)$/.test(c.tagName)) continue;
        else if (c.tagName === 'BR') cut();
        else { const b = BLOCK.test(c.tagName); if (b) cut(); if (c.tagName === 'A' && c.getAttribute('href')) cur.links.push(c.getAttribute('href')); walk(c, depth + 1); if (b) cut(); }
      }
    })(new DOMParser().parseFromString(html, 'text/html').body, 0);
    cut(); return out;
  }
  $('paste').addEventListener('paste', (e) => {
    say('paste-status', '');
    const cb = e.clipboardData; if (!cb) return;
    const html = cb.getData('text/html'), plain = cb.getData('text/plain').replace(/\r\n?/g, '\n');
    if (!html || !plain || html.length > 5e6) return;
    let r; try { r = CvParse.addLinks(plain, markedLines(html)); } catch (err) { console.error(err); return; }      // au moindre souci, collage ordinaire
    if (!r.added) return;
    e.preventDefault();
    const t = e.target; if (!document.execCommand || !document.execCommand('insertText', false, r.text)) t.setRangeText(r.text, t.selectionStart, t.selectionEnd, 'end');
    say('paste-status', `${r.added} lien(s) vers un DOI ou HAL retrouvé(s) dans le collage et ajouté(s) au texte.`, 'ok');
  });

  // ───────────── doublons ─────────────
  const norm = P.norm;
  // après un envoi, Zotero est relu sans passer par la copie gardée une minute : les notices tout juste créées doivent être vues
  const SENT = 'larequoi.import.envoi', markSent = () => { try { sessionStorage.setItem(SENT, Date.now()); } catch (_) { /* facultatif */ } };
  const fresh = () => { try { return Date.now() - (+sessionStorage.getItem(SENT) || 0) < 15 * 60000 ? '?frais=' + Date.now() : ''; } catch (_) { return ''; } };
  async function dedupe() {
    let items = [];
    dupFailed = false;
    try {
      const r = await fetch('/.netlify/functions/public-suivi' + fresh());
      if (!r.ok) throw new Error('suivi ' + r.status);
      items = (await r.json()).items;
      if (!Array.isArray(items)) throw new Error('réponse inattendue');
    } catch (_) { items = []; dupFailed = true; }
    LIB = items; judgeRows();
    // déjà dans la salle d'attente ? sans réponse, on continue : l'administrateur verra le doublon
    const l = rows.filter((x) => x.ok && x.item && x.item.title); QUEUED = new Set(); if (!l.length) return;
    try {
      const r = await fetch('/.netlify/functions/check-doublon', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: l.map((x) => ({ title: x.item.title, doi: x.item.doi || '' })) }) });
      if (r.ok) { const w = (await r.json()).waiting || []; l.forEach((x, i) => { if (w[i] === true) QUEUED.add(norm(x.item.title)); }); if (QUEUED.size) judgeRows(); }
    } catch (e) { console.error(e); }
  }
  const MORE = { volume: 'volume', issue: 'numéro', pages: 'pages', publisher: 'éditeur' };      // DOI, ISSN, ISBN : tels quels
  function judgeRows() {
    const items = LIB;
    rows.forEach((x) => { x.dup = null; x.queued = false; x.more = null; x.twin = false; x.zkey = ''; if (x.ok && x.item) { x.selected = false; x.dupLink = ''; } });
    const byDoi = new Map(), byHal = new Map(), inv = new Map();
    items.forEach((z, i) => {
      if (z.doi) byDoi.set(String(z.doi).toLowerCase(), z);
      if (z.halId) byHal.set(String(z.halId).toLowerCase(), z);
      new Set(norm(z.title).split(' ').filter((w) => w.length > 3)).forEach((w) => { (inv.get(w) || inv.set(w, []).get(w)).push(i); });
    });
    const seen = new Map();
    rows.forEach((x) => {
      if (x.imported) { x.status = 'dup'; x.selected = false; x.detail = x.waiting ? 'Envoyée au laboratoire pour validation.' : 'Importée à l’instant.'; return; }      // jamais renvoyée, même après une relecture
      if (!x.ok) { x.status = 'err'; x.detail = x.reason; return; }
      const it = x.item, ck = it._check;
      if (ck.fatal.length || ck.blocked.length) {
        x.status = 'err';
        x.detail = 'Impossible à importer : ' + [ck.fatal.length ? ck.fatal.join(', ') + ' manquant' : '', ...ck.blocked].filter(Boolean).join(' ; ') + '.';
        return;
      }
      let dup = null, sure = false;
      const doi = String(it.doi || '').toLowerCase();
      if (doi && byDoi.has(doi)) { dup = byDoi.get(doi); sure = true; }
      else if (it.halId && byHal.has(it.halId)) { dup = byHal.get(it.halId); sure = true; }
      else {
        const cand = new Map();
        new Set(norm(it.title).split(' ').filter((w) => w.length > 3)).forEach((w) => (inv.get(w) || []).forEach((i) => cand.set(i, (cand.get(i) || 0) + 1)));
        let best = null, bv = 0;
        [...cand.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 40).forEach(([i]) => {
          const z = items[i]; const j = window.HalStatus ? HalStatus.judge({ title: it.title, date: it.date }, { title: z.title, year: +(String(z.date).match(/(19|20)\d\d/) || [0])[0] }) : null;
          const v = j === 'sure' ? 2 : j === 'prob' ? 1 : 0;
          if (v > bv) { bv = v; best = z; }
        });
        if (best) { dup = best; sure = bv === 2 && best.itemType === it.pubType; }
      }
      const key = doi || it.halId || norm(it.title) + '|' + (String(it.date).slice(0, 4));
      if (!dup && seen.has(key)) { x.status = 'dup'; x.twin = true; x.detail = `Même notice que la ligne ${seen.get(key)} de ce fichier.`; return; }
      if (!seen.has(key)) seen.set(key, x.n);
      if (!(dup && sure) && QUEUED.has(norm(it.title))) { x.status = 'dup'; x.queued = true; x.detail = 'Déjà envoyée au laboratoire, en attente de validation.'; return; }
      if (dup) {
        x.status = sure ? 'dup' : 'prob'; x.dupLink = dup.zoteroUrl || '';
        x.detail = (sure ? 'Déjà dans Zotero' : 'Notice proche dans Zotero') + ' : « ' + String(dup.title).slice(0, 80) + ' »' + (dup.itemType !== it.pubType ? ' (' + (TYPE_LABEL[dup.itemType] || dup.itemType) + ')' : '');
        x.zkey = dup.key || '';
        if (sure) {
          x.dup = dup; const more = CorrectionsCore.complement(it, dup), l = Object.keys(more);
          if (l.length && x.suggested) x.detail += '. Compléments proposés.'; else if (l.length && dup.key) { x.more = more; x.detail += '. À compléter : ' + l.map((f) => MORE[f] || f).join(', ') + '.'; }
        }
        return;
      }
      if (ck.missing.length) { x.status = 'warn'; x.detail = 'À compléter : ' + ck.missing.join(', ') + '.'; x.selected = true; return; }
      x.status = 'ok'; x.selected = true;
    });
    rows.forEach(cvState);
  }

  // ───────────── aperçu ─────────────
  const BADGE = { ok: ['ok', 'Prête'], warn: ['warn', 'Incomplète'], dup: ['dup', 'Doublon'], prob: ['dup', 'Doublon possible'], err: ['err', 'Non importable'], read: ['warn', 'À relire'], wait: ['', 'Recherche…'], skip: ['', 'Mise de côté'] };
  function authorsText(it) { const a = (it.authors || []).map((x) => [x.lastName, x.firstName && x.firstName[0] ? x.firstName[0] + '.' : ''].filter(Boolean).join(' ')); return a.slice(0, 3).join(', ') + (a.length > 3 ? ' et al.' : ''); }
  // ligne de CV : tous les champs lus, pour comparer d'un coup d'œil
  const fullNames = (it) => { const a = (it.authors || []).map((x) => [x.lastName, x.firstName].filter(Boolean).join(' ')); return a.slice(0, 6).join(', ') + (a.length > 6 || it._others ? ' et al.' : ''); };
  const cvLine = (x) => {
    const it = x.item, m = (f, t) => (t ? (wasAdded(x, f) ? `<mark>${esc(t)}</mark>` : esc(t)) : ''), pg = it.articlePages || it.pages;
    const nums = [m('articleVolume', it.articleVolume && 'vol. ' + it.articleVolume), m('articleIssue', it.articleIssue && 'n° ' + it.articleIssue), m('pages', pg && 'p. ' + pg)].filter(Boolean).join(', ');
    return [m('authors', fullNames(it)), it.publication ? m('publication', it.publication) : it.bookTitle ? m('bookTitle', it.bookTitle) : it.conferenceName ? esc([it.conferenceName, (it.conf || {}).city, (it.conf || {}).countryName].filter(Boolean).join(', ')) : m('publisher', it.publisher), nums, it.pubType === 'bookSection' ? m('publisher', it.publisher) : ''].filter(Boolean).join(' · ');
  };
  function renderPreview() {
    $('rows').innerHTML = order().map((i) => {
      const x = rows[i], b = BADGE[x.status], it = x.item;
      const disabled = x.status === 'err' || searching;
      const see = x.dupLink || (x.cv && (x.cv.url || (x.cv.cands[0] && x.cv.cands[0].url))) || '';
      const link = /^https:\/\//.test(see) ? ` <a href="${esc(see)}" target="_blank" rel="noopener" aria-label="Voir la notice trouvée pour la ligne ${x.n}">Voir</a>` : '';
      const fix = x.cv && !searching ? `<div><button type="button" class="linkbtn" data-edit="${i}" aria-expanded="${i === editing}" aria-label="Relire ou corriger la ligne ${x.n}">Relire ou corriger</button></div>` : '';
      return `<tr class="${x.selected ? '' : 'off'}" data-i="${i}">
        <td class="sel"><input type="checkbox" data-i="${i}" ${x.selected ? 'checked' : ''} ${disabled ? 'disabled' : ''} aria-label="Importer la notice ${x.n}"></td>
        <td><span class="badge ${b[0]}">${b[1]}</span></td>
        <td>${esc(it ? TYPE_LABEL[it.pubType] : '—')}</td>
        <td><div class="t-title">${esc(it ? it.title : x.label)}</div><div class="t-sub">${!it ? '' : x.cv ? cvLine(x) : esc(authorsText(it))} <span>· ${esc(x.src || '')}</span></div></td>
        <td>${esc(it ? String(it.date).slice(0, 4) : '')}</td>
        <td class="t-detail">${esc(x.detail)}${link}${fix}</td></tr>${i === editing ? editHtml(i) : ''}`;
    }).join('');
    $('dup-warn').hidden = !dupFailed;
    updateCounts();
  }
  $('rows').addEventListener('change', (e) => {
    const i = e.target.dataset && e.target.dataset.i; if (i == null) return;
    rows[+i].selected = e.target.checked; e.target.closest('tr').classList.toggle('off', !e.target.checked); updateCounts(); saveDraft();
  });
  function setSel(fn) { rows.forEach((x) => { x.selected = x.status !== 'err' && x.status !== 'skip' && !x.imported && fn(x); }); renderPreview(); saveDraft(); }
  $('sel-ready').addEventListener('click', () => setSel((x) => x.status === 'ok' || x.status === 'warn'));
  $('sel-all').addEventListener('click', () => setSel(() => true));
  $('sel-none').addEventListener('click', () => setSel(() => false));

  function updateCounts() {
    const c = { ok: 0, warn: 0, dup: 0, prob: 0, err: 0, read: 0, wait: 0, skip: 0 }; rows.forEach((x) => { c[x.status]++; });
    $('chips').innerHTML =
      `<span class="chip">Lues <b>${rows.length}</b></span><span class="chip ok">Prêtes <b>${c.ok}</b></span><span class="chip warn">Incomplètes <b>${c.warn}</b></span>` + (c.read ? `<span class="chip warn">À relire <b>${c.read}</b></span>` : '') + (c.wait ? `<span class="chip">En cours <b>${c.wait}</b></span>` : '') +
      `<span class="chip warn">Doublons <b>${c.dup + c.prob}</b></span><span class="chip bad">Non importables <b>${c.err}</b></span>`;
    $('cv-review').hidden = !c.read || searching; $('cv-review').textContent = c.read > 1 ? `Relire les ${c.read} lignes une par une` : 'Relire la ligne restante'; if (c.read) say('read-status', '');
    const n = rows.filter((x) => x.selected).length;
    $('go').disabled = busy || !n;
    const verb = LabSession.waits() ? 'Envoyer' : 'Importer'; $('go').textContent = n ? `${verb} ${n} notice${n > 1 ? 's' : ''}` : verb; $('h-go').textContent = LabSession.waits() ? 'Envoyer au laboratoire' : 'Importer dans Zotero';
    $('go-hint').textContent = searching ? 'Vous pourrez importer à la fin de la recherche. En attendant, répondez aux réglages du lot.' : n ? '' : 'Cochez au moins une notice.';
    renderMore(); renderBilan();
  }

  $('dup-retry').addEventListener('click', async () => {
    if (busy) return;
    busy = true; $('dup-retry').disabled = true; say('load-status', 'Vérification des doublons dans Zotero…');
    try { await dedupe(); renderPreview(); say('load-status', dupFailed ? 'La vérification a de nouveau échoué.' : 'Doublons vérifiés.', dupFailed ? 'err' : 'ok'); }
    finally { busy = false; $('dup-retry').disabled = false; updateCounts(); }
  });

  // ───────────── notices déjà dans Zotero, à compléter ─────────────
  // Rien n'est écrit dans Zotero : les compléments attendent un administrateur dans « Corrections proposées ».
  function renderMore() {
    const l = searching ? [] : rows.filter((x) => x.more), n = {}; l.forEach((x) => Object.keys(x.more).forEach((f) => { n[f] = (n[f] || 0) + 1; }));
    $('cv-more').hidden = !l.length && !$('cv-more-status').textContent; $('cv-more-go').hidden = !l.length; $('cv-more-go').disabled = busy;
    $('cv-more-text').textContent = l.length ? `${many(l.length, 'notice déjà dans Zotero peut être complétée', 'notices déjà dans Zotero peuvent être complétées')} (${Object.entries(n).map(([f, k]) => (MORE[f] || f) + ' : ' + k).join(' ; ')}). Un administrateur vérifiera avant toute modification.` : '';
  }
  $('cv-more-go').addEventListener('click', async () => {
    if (busy) return; busy = true; updateCounts(); say('cv-more-status', 'Envoi…');
    const l = rows.filter((x) => x.more); let sent = 0, problem = '';
    for (let i = 0; i < l.length && !problem; i += 50) {
      const part = l.slice(i, i + 50);
      try {
        const r = await fetch('/.netlify/functions/suggestions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from: sourceLabel, items: part.map((x) => ({ key: x.dup.key, set: x.more })) }) });
        const d = await r.json().catch(() => ({})); if (!r.ok) { problem = d.message || 'Envoi impossible : réessayez plus tard.'; break; }
        sent += d.saved || 0; part.forEach((x) => { x.suggested = true; });
      } catch (_) { problem = 'Connexion impossible : réessayez.'; }
    }
    busy = false; say('cv-more-status', problem || (sent ? `${many(sent, 'notice envoyée, à valider', 'notices envoyées, à valider')} dans « Corrections proposées ».` : 'Ces notices ont été complétées entre-temps : rien à envoyer.'), problem ? 'err' : 'ok');
    rejudge(null); saveDraft();
  });

  // ───────────── bilan du CV ─────────────
  // Présence dans HAL : yes | maybe (notice proche à confirmer) | no | '' (HAL n'a pas répondu)
  function inHal(x) {
    if (x.item.halId || x.cv.found === 'HAL' || (x.dup && x.dup.halId)) return 'yes';
    return x.cv.cands.some((c) => c.halId) ? 'maybe' : x.cv.asked.includes('HAL') ? 'no' : '';
  }
  const absent = () => rows.filter((x) => x.item && !x.twin && ['ok', 'warn', 'dup', 'prob'].includes(x.status) && inHal(x) === 'no');
  function renderBilan() {
    const box = $('card-bilan'), cv = sourceLabel === 'CV' && rows.length > 0 && !searching && !$('card-preview').hidden; box.hidden = !cv; if (!cv) return;
    $('bilan-num').textContent = $('card-report').hidden ? 'V.' : 'VI.';
    const l = rows.filter((x) => x.item && !x.twin && x.status !== 'skip'), n = (f) => l.filter(f).length, read = n((x) => x.status === 'read'), wait = n((x) => !x.imported && x.status !== 'dup'), gone = absent();
    const unread = n((x) => x.status === 'read' && inHal(x) === 'no'), mute = n((x) => inHal(x) === '');
    const word = (k, one, more) => [k, k > 1 ? more : one];
    $('bilan').innerHTML = [word(l.length, 'publication dans ce CV', 'publications dans ce CV'), [n((x) => !x.imported && x.status === 'dup' && !x.queued), 'déjà dans Zotero'], word(n((x) => x.imported && !x.waiting), 'ajoutée à l’instant', 'ajoutées à l’instant'), ...(n((x) => x.waiting || x.queued) ? [word(n((x) => x.waiting || x.queued), 'envoyée pour validation', 'envoyées pour validation')] : []), [wait, (wait > 1 ? 'pas encore importées' : 'pas encore importée') + (read ? `, dont ${read} à relire` : '')],
      [gone.length, (gone.length > 1 ? 'semblent absentes de HAL' : 'semble absente de HAL') + (unread ? `, et ${many(unread, 'autre', 'autres')} à relire d’abord` : '') + (mute ? ` ; HAL n’a pas répondu pour ${mute}` : '')]].map(([k, t]) => `<li><b>${k}</b> ${t}</li>`).join('');
    $('bilan-list').innerHTML = gone.map((x) => `<li>${esc(x.item.title)}${x.item.date ? ' (' + esc(String(x.item.date).slice(0, 4)) + ')' : ''}</li>`).join('');
    $('bilan-hal').hidden = !gone.length; $('bilan-dl').textContent = `Télécharger pour X2HAL (${gone.length})`;
    renderCompare();
  }
  // Dans l'autre sens : notices de Zotero au nom du chercheur qui ne sont pas dans ce CV. Mêmes types que le CV, à partir de sa plus ancienne année.
  let owner = null;                                 // null : à deviner ; '' : personne
  const AUTHORS = PEOPLE.map((c) => c.nom).filter(Boolean).sort((a, b) => a.localeCompare(b, 'fr'));
  $('bilan-who').insertAdjacentHTML('beforeend', AUTHORS.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join(''));
  $('bilan-who').addEventListener('change', () => { owner = $('bilan-who').value; renderCompare(); });
  function guessOwner() {
    const match = CollabCore.creatorMatcher(PEOPLE), n = new Map(), l = rows.filter((x) => x.item);
    l.forEach((x) => new Set(x.item.authors.map(match).filter((i) => i >= 0)).forEach((i) => n.set(i, (n.get(i) || 0) + 1)));
    const [i, k] = [...n].sort((a, b) => b[1] - a[1])[0] || [-1, 0]; return k > 0 && k >= l.length / 2 ? PEOPLE[i].nom : '';
  }
  function notInCv(name) {
    const is = CollabCore.forResearcher(PEOPLE, name), l = rows.filter((x) => x.item), types = new Set(l.map((x) => x.item.pubType)), from = Math.min(...l.map((x) => +yearIn(x.item.date)).filter(Boolean));
    const seen = new Set(l.map((x) => x.zkey).filter(Boolean)), title = (t, k) => t + '|' + P.norm(k), titles = new Set(l.map((x) => title(x.item.pubType, x.item.title)).concat(LIB.filter((z) => seen.has(z.key)).map((z) => title(z.itemType, z.title)))), tr = QC.translations(LIB);
    const miss = LIB.filter((z) => types.has(z.itemType) && +yearIn(z.date) >= from && (z.creators || []).some((c) => (!c.creatorType || c.creatorType === 'author' || c.creatorType === 'editor') && is(c))
      && !seen.has(z.key) && !titles.has(title(z.itemType, z.title)) && !(tr.get(z) || []).some((o) => seen.has(o.it.key)));      // la traduction d'une publication du CV n'est pas un manque
    return { miss: miss.sort((a, b) => yearIn(b.date) - yearIn(a.date)), types, from };
  }
  const PLURAL = { journalArticle: 'articles', book: 'livres', bookSection: 'chapitres', conferencePaper: 'communications' };
  function renderCompare() {
    if (owner === null) owner = guessOwner(); $('bilan-who').value = owner;
    const say2 = (t) => { $('bilan-cmp').textContent = t; }, box = $('bilan-miss'); box.hidden = true;
    if (dupFailed) { say2('Zotero n’a pas répondu : comparaison impossible.'); return; }
    if (!owner) { say2('Choisissez un nom pour voir ce que Zotero contient en plus de ce CV.'); return; }
    const { miss, types, from } = notInCv(owner), scope = `Comparaison faite sur les ${[...types].map((t) => PLURAL[t]).join(', ').replace(/, ([^,]+)$/, ' et $1')}${isFinite(from) ? `, depuis ${from}` : ''}.`;
    say2((miss.length ? `${many(miss.length, 'publication est', 'publications sont')} dans Zotero à ce nom, mais pas dans ce CV. ` : 'Tout ce que Zotero contient à ce nom est dans ce CV. ') + scope);
    box.hidden = !miss.length; $('bilan-miss-list').innerHTML = miss.map((z) => `<li>${esc(z.title)}${yearIn(z.date) ? ` (${yearIn(z.date)})` : ''} · ${esc(TYPE_LABEL[z.itemType] || '')}${/^https:\/\//.test(z.zoteroUrl || '') ? ` <a href="${esc(z.zoteroUrl)}" target="_blank" rel="noopener" aria-label="Voir dans Zotero : ${esc(String(z.title).slice(0, 80))}">Voir dans Zotero</a>` : ''}</li>`).join('');
  }
  // notice au format de l'export X2HAL ; pour un doublon, celle de Zotero, complétée par la ligne du CV
  function forHal(x) {
    if (x.dup) return { ...x.dup, ...Object.fromEntries([['doi', x.item.doi], ['issn', x.item.issn], ['isbn', x.item.isbn], ['volume', x.item.articleVolume], ['issue', x.item.articleIssue], ['pages', x.item.pages], ['language', x.item.language]].filter(([f, v]) => v && !x.dup[f])) };
    const it = x.item, c = it.conf || {}, art = it.pubType === 'journalArticle';
    return { ...asZotero(it, 'cv' + x.n), publicationTitle: it.publication, bookTitle: it.bookTitle, conferenceName: it.conferenceName, issn: it.issn, isbn: it.isbn, publisher: it.publisher, volume: art ? it.articleVolume : it.volume, issue: it.articleIssue,
      pages: it.articlePages || it.pages, series: it.series, language: it.language, abstractNote: it.abstract, tags: it.tags, place: [c.city, c.countryName].filter(Boolean).join(', ') || it.place, date: c.startDate || it.date,
      tex: { 'x-country': c.country, 'x-conferencestartdate': c.startDate, 'x-conferenceenddate': c.endDate, 'x-audience': c.audience, 'x-peerreviewing': c.peer, 'x-invitedcommunication': c.invited, 'x-proceedings': c.proceedings } };
  }
  $('bilan-dl').addEventListener('click', () => { const l = absent(); if (l.length) HalBib.save(l.map(forHal), 'cv-' + new Date().toISOString().slice(0, 10), { defaultLang: 'fr', tagsAsKeywords: true }); });

  // ───────────── import ─────────────
  // session : la connexion d'administrateur a expiré ou n'est pas acceptée ; c'est à la personne de choisir la suite
  async function post(items, sent) {
    for (let a = 0; a < 2; a++) {
      let auth; try { auth = await LabSession.headers(); } catch (e) { console.error(e); return { ok: false, session: true, message: 'Votre connexion a expiré.' }; }
      try {
        const r = await fetch('/.netlify/functions/zotero-import-items', { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify({ items, uids: sent.map((x) => x.uid), lot: sent[0].lot, start: sent[0].rank, ranks: sent.map((x) => x.rank), hp: '' }) });
        const body = await r.text();
        if (r.ok) return { ok: true, data: JSON.parse(body) };
        if (auth.Authorization && (r.status === 401 || (r.status === 403 && body[0] === '{'))) { let m = ''; try { m = JSON.parse(body).message; } catch (_) { /* message par défaut */ } return { ok: false, session: true, message: r.status === 401 ? 'Votre connexion a expiré.' : m || 'Votre compte n’est pas autorisé.' }; }
        return { ok: false, status: r.status, message: r.status >= 500 && !/^[A-ZÉ]/.test(body) ? 'Le serveur n’a pas répondu à temps.' : body.length < 400 ? body : 'Erreur ' + r.status };
      } catch (_) { if (a === 0) await sleep(1500); } // coupure réseau : on renvoie les mêmes repères, Zotero ne recrée rien
    }
    return { ok: false, status: 0, message: 'Connexion impossible.' };
  }

  function guard(e) { e.preventDefault(); e.returnValue = ''; }

  async function runImport(list, settings) {
    busy = true; $('go').disabled = true; $('analyse').disabled = true; $('dup-retry').disabled = true;
    window.addEventListener('beforeunload', guard);
    $('bar').hidden = false; $('bar').max = list.length; $('bar').value = 0;
    const payloads = list.map((x) => P.toPayload(x.item, settings));
    let done = 0; const lot = Date.now() + '-' + randomToken().slice(0, 8);
    // repère de chaque notice, donné au premier envoi et gardé ensuite : le serveur reconnaît une notice déjà créée, même si sa réponse s'est perdue
    list.forEach((x, k) => { if (!x.sent) x.sent = { uid: randomToken(), lot, rank: k }; }); saveDraft(); markSent();
    for (let i = 0, n; i < list.length; i += n) {
      n = 1; while (n < CHUNK && i + n < list.length && list[i + n].sent.lot === list[i].sent.lot) n++;      // un paquet ne mélange pas deux envois
      const part = list.slice(i, i + n), sent = part.map((x) => x.sent);
      say('go-status', `Import en cours… ${i + n}/${list.length}`);
      let res = await post(payloads.slice(i, i + n), sent), stop = false;
      while (res.session && !stop) {
        say('go-status', '');
        const left = list.length - i, choice = await LabSession.problem({ box: $('session-ask'), message: `${res.message} ${i ? `${many(i, 'notice est déjà traitée', 'notices sont déjà traitées')}, ` : ''}${left > 1 ? `${left} notices attendent` : '1 notice attend'} votre choix. Rien n’est perdu.` });
        if (choice === 'stop') { stop = true; break; }
        say('go-status', 'Import en cours…'); res = await post(payloads.slice(i, i + n), sent);
      }
      if (stop) { list.slice(i).forEach((x) => { x.result = { ok: false, error: 'Non envoyée : envoi arrêté.', retry: true }; }); break; }
      if (res.ok) part.forEach((x, k) => { x.result = res.data.results[k] || { ok: false, error: 'Pas de réponse pour cette notice.' }; });
      else part.forEach((x) => { x.result = { ok: false, error: 'Envoi non confirmé\u00a0: ' + res.message, retry: true }; });
      done += part.length; $('bar').value = done;
      if (!res.ok && res.status === 429) { part.length && list.slice(i + n).forEach((x) => { x.result = { ok: false, error: 'Non envoyée : trop de requêtes. Patientez puis « Réessayer les échecs ».', retry: true }; }); break; }
      await sleep(300);
    }
    $('bar').hidden = true; busy = false; $('analyse').disabled = false; $('dup-retry').disabled = false;
    window.removeEventListener('beforeunload', guard);
    say('go-status', '');
    renderReport(list); updateCounts();
  }

  $('go').addEventListener('click', async () => {
    if (busy) return;
    const settings = batchSettings(); if (!settings) return;
    const list = rows.filter((x) => x.selected && x.ok && x.status !== 'err');
    if (!list.length) return;
    rows.forEach((x) => { x.result = null; });
    await runImport(list, settings);
  });

  // ───────────── rapport ─────────────
  let lastList = [];
  function renderReport(list) {
    lastList = list;
    const okN = list.filter((x) => x.result && x.result.ok).length, ko = list.filter((x) => !(x.result && x.result.ok));
    const sentN = list.filter((x) => x.result && x.result.ok && x.result.waiting).length;
    $('rep-chips').innerHTML = `${okN - sentN || !sentN ? `<span class="chip ok">Créées <b>${okN - sentN}</b></span>` : ''}${sentN ? `<span class="chip ok">Envoyées pour validation <b>${sentN}</b></span>` : ''}<span class="chip bad">Échecs <b>${ko.length}</b></span><span class="chip">Non envoyées (non cochées) <b>${rows.length - list.length}</b></span>`;
    $('rep-rows').innerHTML = list.map((x) => {
      const r = x.result || { ok: false, error: 'Non traitée.' };
      const link = r.ok && /^https:\/\//.test(r.url || '') ? ` <a href="${esc(r.url)}" target="_blank" rel="noopener">Voir dans Zotero</a>` : '';
      return `<tr><td><span class="badge ${r.ok ? 'ok' : 'err'}">${r.ok ? (r.waiting ? 'Envoyée' : 'Créée') : 'Échec'}</span></td><td><div class="t-title">${esc(x.item.title)}</div><div class="t-sub">${esc(TYPE_LABEL[x.item.pubType])} · ${esc(x.src)}</div></td><td class="t-detail">${esc(r.ok ? (r.waiting ? 'Le laboratoire la relira avant de l’ajouter à Zotero.' : r.unchanged ? 'Identique à une notice existante.' : '') : r.error)}${link}</td></tr>`;
    }).join('');
    $('rep-retry').hidden = !ko.some((x) => x.result && x.result.retry !== false);
    $('card-report').hidden = false;
    say('go-status', okN ? [okN - sentN && `${okN - sentN} notice(s) créée(s) dans Zotero.`, sentN && `${many(sentN, 'notice envoyée', 'notices envoyées')} au laboratoire pour validation.`].filter(Boolean).join(' ') + (ko.length ? ` ${ko.length} échec(s) : voir le rapport.` : '') : 'Aucune notice envoyée : voir le rapport.', ko.length ? 'err' : 'ok');
    $('card-report').scrollIntoView({ behavior: 'smooth', block: 'start' });
    // les notices créées ne doivent pas être renvoyées par erreur
    list.forEach((x) => { if (x.result && x.result.ok) { x.imported = true; x.selected = false; x.waiting = !!x.result.waiting; x.status = 'dup'; x.detail = x.waiting ? 'Envoyée au laboratoire pour validation.' : 'Importée à l’instant.'; x.dupLink = x.result.url || ''; } });
    renderPreview(); saveDraft();
  }
  $('rep-retry').addEventListener('click', async () => {
    if (busy) return;
    const settings = batchSettings(); if (!settings) return;
    const again = lastList.filter((x) => x.result && !x.result.ok && x.result.retry !== false);
    if (!again.length) return;
    again.forEach((x) => { x.selected = true; x.status = x.status === 'dup' ? 'ok' : x.status; });
    await runImport(again, settings);
  });
  $('rep-dl').addEventListener('click', () => {
    const q = (c) => { let t = String(c == null ? '' : c).replace(/[\r\n]+/g, ' '); if (/^[=+\-@\t]/.test(t.trimStart())) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };   // neutralise les formules Excel
    const lines = [['resultat', 'type', 'titre', 'source', 'lien_zotero', 'detail'].map(q).join(';')];
    lastList.forEach((x) => { const r = x.result || { ok: false, error: 'Non traitée.' }; lines.push([r.ok ? (r.waiting ? 'envoyee' : 'creee') : 'echec', TYPE_LABEL[x.item.pubType], x.item.title, x.src, r.url || '', r.ok ? '' : r.error].map(q).join(';')); });
    download('rapport-import-' + new Date().toISOString().slice(0, 10) + '.csv', '\uFEFF' + lines.join('\r\n') + '\r\n');
  });

  function download(name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = name;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  LabSession.onchange = () => { if (rows.length) updateCounts(); };

  // ───────────── entrées ─────────────
  // lecture d'un fichier : UTF-8 si valide, sinon Windows-1252 (export Excel français) ; l'utilisateur est prévenu
  const WORD_ERR = { navigateur: 'Votre navigateur est trop ancien pour lire un fichier Word. Ouvrez-le, copiez tout son texte et collez-le ci-dessus.', taille: 'Ce fichier Word est trop volumineux. Copiez la partie « publications » et collez-la ci-dessus.' };
  const NOT_READ = { doc: 'Ancien format Word (.doc) ou fichier protégé par un mot de passe. Enregistrez-le au format .docx, sans mot de passe, ou copiez son texte et collez-le ci-dessus.',
    zip: 'Ce fichier n’est pas un document Word. Formats lus : Word (.docx), PDF, CSV et BibTeX.' };
  const COPY = ' Ouvrez-le, sélectionnez tout, copiez, puis collez ci-dessus.';
  const PDF_ERR = { image: 'Ce PDF ne contient que des images (document numérisé) : aucun texte à lire. Utilisez la version Word du CV, ou un PDF enregistré depuis Word.', police: 'Le texte de ce PDF est illisible pour le site. Utilisez la version Word du CV.',
    protege: 'Ce PDF est protégé par un mot de passe. Enregistrez-le sans mot de passe, ou copiez son texte et collez-le ci-dessus.', taille: 'Ce PDF est trop long (80 pages au plus). Copiez la partie « publications » et collez-la ci-dessus.',
    module: 'Le lecteur de PDF n’a pas pu se charger : connexion coupée, ou navigateur trop ancien.' + COPY };
  // une ligne vide sépare deux paragraphes, qui ne sont donc jamais recollés
  const cvText = (l) => CvParse.addLinks(l.map((x) => (x ? x.text : '')).join('\n'), l.filter(Boolean)).text;
  async function readFile(f) {
    if (f.size > 25e6) return { error: 'Fichier trop volumineux (25 Mo au plus). Copiez la partie « publications » et collez-la ci-dessus.' };
    const buf = await f.arrayBuffer(), kind = DocxRead.kind(new Uint8Array(buf));
    if (NOT_READ[kind]) return { error: NOT_READ[kind] };
    // Word et PDF : le texte est lu ici, dans le navigateur ; le fichier n'est pas envoyé
    if (kind === 'pdf') {
      say('load-status', 'Lecture du PDF…');
      try { return { text: cvText(await PdfRead.read(buf, CvParse.hooks)), force: 'cv', warn: ' Lecture d’un PDF : comparez ce nombre avec celui de votre CV. Une ligne oubliée se rattrape dans les lignes écartées.' }; }
      catch (e) { console.error(e); return { error: PDF_ERR[e && e.code] || 'Ce PDF n’a pas pu être lu : il est peut-être abîmé.' + COPY }; }
    }
    if (kind === 'docx') {
      try { return { text: cvText(await DocxRead.read(buf)), force: 'cv', warn: '' }; }
      catch (e) { console.error(e); return { error: WORD_ERR[e && e.code] || 'Ce fichier Word n’a pas pu être lu : il est peut-être abîmé. Copiez son texte et collez-le ci-dessus.' }; }
    }
    try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(buf), warn: '' }; }
    catch (e) {
      return { text: new TextDecoder('windows-1252').decode(buf), warn: ' Attention : ce fichier n\u2019est pas en UTF-8, il a été lu en Windows-1252 (Excel). Vérifiez les accents dans l\u2019aperçu.' };
    }
  }
  async function loadFile(f) {
    if (busy) return;
    let r; busy = true; $('analyse').disabled = true;
    try { r = await readFile(f); } finally { busy = false; $('analyse').disabled = false; }
    if (r.error) { say('load-status', r.error, 'err'); $('file').value = ''; return; }
    await analyse(r.text, f.name, r.force);
    if (r.warn && (r.force !== 'cv' || rows.length)) { const el = $('load-status'); el.textContent += r.warn; el.className = 'status warn'; }
  }
  $('template').addEventListener('click', () => download('modele-import-larequoi.csv', P.templateCSV()));
  $('analyse').addEventListener('click', async () => {
    const f = $('file').files && $('file').files[0];
    const pasted = $('paste').value;
    if (f) { await loadFile(f); }
    else if (pasted.trim()) analyse(pasted, '');
    else say('load-status', 'Choisissez un fichier ou collez son contenu.', 'err');
  });
  $('paste').addEventListener('input', () => { if ($('paste').value) $('file').value = ''; });      // le dernier contenu donné est celui qui compte
  // Fichier déposé n'importe où sur la page (sans cela, le navigateur l'ouvrirait à la place du site)
  const hasFile = (e) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files'), zone = $('card-load'); let leave = 0;
  document.addEventListener('dragover', (e) => { if (!hasFile(e)) return; e.preventDefault(); clearTimeout(leave); zone.classList.add('is-drop'); leave = setTimeout(() => zone.classList.remove('is-drop'), 300); });
  document.addEventListener('drop', async (e) => {
    if (!hasFile(e)) return; e.preventDefault(); zone.classList.remove('is-drop'); if (busy) return;
    const f = e.dataTransfer.files; if (f.length !== 1) { say('load-status', 'Déposez un seul fichier à la fois.', 'err'); return; }
    $('paste').value = ''; $('file').value = ''; zone.scrollIntoView({ block: 'start' }); await loadFile(f[0]);
  });
  $('file').addEventListener('change', async () => { const f = $('file').files[0]; if (f) { $('paste').value = ''; await loadFile(f); } });
  $('reset').addEventListener('click', () => {
    listMode(false);
    rows = []; lastList = []; skipped = []; editing = -1; $('cv-skipped').hidden = true; $('card-bilan').hidden = true; say('cv-more-status', ''); dropDraft(); say('paste-status', ''); $('file').value = ''; $('paste').value = ''; say('load-status', ''); say('go-status', '');
    ['card-settings', 'card-preview', 'card-go', 'card-report'].forEach((id) => ($(id).hidden = true));
  });
  // pré-remplissage depuis la page « Publications à examiner » : /import.html?hal=hal-01234567 (identifiants de forme stricte uniquement)
  (function fromQuery() {
    let ids = [];
    if (/[?&]selection=1(?:&|$)/.test(location.search)) {
      let d = null; const kept = readDraft();
      // une relecture déjà commencée n'est jamais remplacée sans le demander ; la sélection attend, il suffit de recharger la page
      if (kept && safe.get(PICKED) && !window.confirm(`Une relecture de ${kept.rows.length} publication(s) est déjà en cours dans ce navigateur. La remplacer par la nouvelle sélection ?\n\n« Annuler » garde la relecture en cours.`)) {
        say('load-status', 'Relecture en cours gardée. Terminez-la, puis rechargez cette page (dans l’heure) pour reprendre la nouvelle sélection.', 'ok'); return;
      }
      try { d = JSON.parse(localStorage.getItem(PICKED) || 'null'); localStorage.removeItem(PICKED); history.replaceState(null, '', location.pathname); } catch (e) { console.error(e); }
      const l = d && Date.now() - d.at < 36e5 && Array.isArray(d.items) ? d.items.filter((x) => x && x.title) : [];
      if (l.length) analyse('', '', '', l.slice(0, MAX_ROWS)); else if (!readDraft()) say('load-status', 'La sélection n’est plus disponible : recommencez depuis « Publications à examiner ».', 'err');
      return;
    }
    try { ids = (new URLSearchParams(location.search).get('hal') || '').split(/[\s,;]+/); } catch (_) { return; }
    ids = ids.filter((x) => /^(?:hal|halshs|tel|medihal|inserm|pasteur|cel|dumas|ird|cirad|emse|inria|in2p3)-\d{5,10}$/i.test(x)).slice(0, 20);
    if (!ids.length) return;
    $('paste').value = ids.join('\n');
    const d = document.querySelector('details.paste'); if (d) d.open = true;
    analyse(ids.join('\n'), '');
  })();
})();
