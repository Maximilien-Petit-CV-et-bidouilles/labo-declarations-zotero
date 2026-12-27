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
  let LIB = [];         // notices de Zotero, pour les doublons
  let skipped = [];     // lignes d'un CV qui ne sont pas des publications
  let skipSearch = false;
  const DRAFT = 'larequoi.import.cv', DRAFT_DAYS = 30;      // relecture en cours, gardée dans ce navigateur

  function say(id, msg, kind) { const el = $(id); el.textContent = msg || ''; el.className = 'status' + (kind ? ' ' + kind : ''); }

  // ───────────── réglages ─────────────
  const LAB = (typeof CHERCHEURS !== 'undefined' ? CHERCHEURS : []).filter((c) => c.actif !== false).map((c) => c.nom).filter(Boolean).sort((a, b) => a.localeCompare(b, 'fr'));
  const decl = $('declarant');
  LAB.forEach((n) => decl.insertAdjacentHTML('beforeend', `<option value="${esc(n)}">${esc(n)}</option>`));
  decl.insertAdjacentHTML('beforeend', '<option value="__other">Autre personne (hors liste)</option>');
  decl.addEventListener('change', () => { $('declarantOtherWrap').hidden = decl.value !== '__other'; if (decl.value && decl.value !== '__other') safe.set('larequoi.declarant', decl.value); clearErr('declarant'); });
  const saved = safe.get('larequoi.declarant'); if (saved && LAB.includes(saved)) decl.value = saved;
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

  async function analyse(text, filename) {
    if (busy) return;
    busy = true; $('analyse').disabled = true;
    say('load-status', ''); say('go-status', '');
    ['card-settings', 'card-preview', 'card-go', 'card-report'].forEach((id) => ($(id).hidden = true));
    rows = []; skipped = []; editing = -1; $('cv-skipped').hidden = true;
    try {
      const kind = detect(text);
      if (kind === 'empty') { say('load-status', 'Le contenu est vide.', 'err'); return; }
      let built;
      if (kind === 'bibtex') { sourceLabel = 'BibTeX'; built = readBib(text); }
      else if (kind === 'halids') { sourceLabel = 'HAL'; built = await fromHal(text.split(/\r?\n/).map((l) => P.parseHalId(l)).filter(Boolean)); }
      else {
        const csv = P.parseCSV(text);
        if (csv.headers.includes('halid_s')) { sourceLabel = 'CSV HAL'; built = await fromHal(csv.rows.map((r) => P.parseHalId(r.halid_s)).filter(Boolean)); }
        else if (csv.headers.includes('titre') || csv.headers.includes('title')) { sourceLabel = 'CSV'; built = csv.rows.map((r) => P.fromTemplateRow(r)); }
        else if ((built = await fromCv(text))) sourceLabel = 'CV';
        else { say('load-status', 'Contenu non reconnu : il faut une liste de publications (auteurs, année, titre), un fichier BibTeX, le CSV du laboratoire (colonnes « type » et « titre ») ou un export HAL (colonne halId_s). Le modèle CSV est téléchargeable ci-dessus.', 'err'); return; }
      }
      if (sourceLabel === 'CV' && !built.length) { say('load-status', 'Aucune publication sûre dans ce texte. Chaque ligne doit commencer par les auteurs, suivis de l’année et du titre.', 'err'); return; }
      if (!built || !built.length) { say('load-status', 'Aucune notice trouvée dans ce contenu.', 'err'); return; }
      if (built.length > MAX_ROWS) { say('load-status', `Fichier trop long : ${built.length} notices (${MAX_ROWS} au plus). Découpez-le en plusieurs fichiers.`, 'err'); return; }
      rows = built.map((b, i) => ({ n: i + 1, ok: b.ok, item: b.item || null, reason: b.reason || '', cv: b.cv || null, label: b.label || (b.item && b.item.title) || '', src: b.item ? b.item._src : '', status: '', detail: '', dupLink: '', selected: false, result: null }));
      say('load-status', 'Vérification des doublons dans Zotero…');
      await dedupe();
      say('load-status', sourceLabel === 'CV' ? `${rows.length} publication(s) lue(s), ${skipped.length} ligne(s) écartée(s).` : `${rows.length} notice(s) lues${filename ? ' dans ' + filename : ''}.`, 'ok');
      renderSkipped();
      renderPreview(); if (sourceLabel === 'CV') saveDraft();
      ['card-settings', 'card-preview', 'card-go'].forEach((id) => ($(id).hidden = false));
      $('card-preview').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      console.error(e);
      say('load-status', 'Impossible de lire ce contenu : ' + (e && e.message ? e.message : e), 'err');
    } finally { busy = false; $('analyse').disabled = false; if (rows.length) updateCounts(); }
  }

  function readBib(text) {
    return P.readBibtex(text).map((e) => P.fromBibtex(e));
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
        if (x.ok) { const it = x.item; it._src = x.halId; it.conf = null; it.conferenceName = ''; out.push({ ok: true, item: P.finish(it) }); }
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
  const ADDED = { DOI: 'doi', revue: 'publication', volume: 'articleVolume', numéro: 'articleIssue', pages: 'articlePages', éditeur: 'publisher', ouvrage: 'bookTitle', prénoms: 'authors', auteurs: 'authors' };
  const wasAdded = (x, f) => !!x.cv && x.cv.added.some((l) => ADDED[l] === f || (l === 'pages' && f === 'pages'));
  const freshCv = () => ({ found: '', added: [], url: '', near: null, reviewed: false, unchecked: false, badDoi: '' });

  async function fromCv(text) {
    const cv = CvParse.parse(text, known);
    if (!cv.pubs.length && !cv.skipped.some((x) => x.maybe)) return null;
    skipped = cv.skipped;
    const items = cv.pubs.map((x) => x.item); items.forEach((it) => { it._cv = freshCv(); });
    if (items.length <= MAX_ROWS) await search(items);
    return items.map((it) => { if (!it.language) it.language = QC.titleLang(it.title); return { ok: true, item: P.finish(it), cv: it._cv }; });
  }

  async function searchHal(part, match) {
    const r = await fetch('/.netlify/functions/hal-check', { method: 'POST', body: JSON.stringify({ items: part.map((it, k) => ({ k: String(k), halId: it.halId, doi: it.doi, title: it.title })) }) });
    if (!r.ok) throw new Error('hal');
    const m = (await r.json()).matches || {}, ids = new Map();
    part.forEach((it, k) => {
      const h = m[k]; if (!h) return;
      if (h.via === 'error') { it._cv.unchecked = true; return; }
      const z = asZotero(it, String(k)), judged = (h.candidates || [h]).map((d) => [HalStatus.judge(z, d), d]);
      const sure = judged.find((x) => x[0] === 'sure'), prob = judged.find((x) => x[0] === 'prob');
      if (sure) { it.halId = HalStatus.idN(sure[1].id); it._cv.found = 'HAL'; it._cv.url = sure[1].uri || halPage(it.halId); ids.set(it.halId, it); }
      else if (h.via === 'id' && !prob) { it._cv.badDoi = it.halId; it.halId = ''; }
      else if (prob) it._cv.near = { title: prob[1].title, url: prob[1].uri || halPage(HalStatus.idN(prob[1].id)) };
    });
    if (!ids.size) return;
    // compléments (auteurs, ISSN, résumé…) : sans eux, la publication reste reconnue
    const q = await fetch('/.netlify/functions/hal-notices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [...ids.keys()] }) }).catch(() => null);
    if (!q || !q.ok) return;
    (await q.json()).items.forEach((x) => {
      const it = x.ok && ids.get(HalStatus.idN(x.halId)); if (!it) return; const h = x.item;
      it._cv.added = CorrectionsCore.enrich(it, { doi: h.doi, issn: h.issn, isbn: h.isbn, journal: h.publication || h.bookTitle, publisher: h.publisher, volume: h.articleVolume, issue: h.articleIssue, pages: h.articlePages || h.pages,
        abstract: h.abstract, language: h.language, tags: h.tags, authors: (h.authors || []).map((a) => ({ given: a.firstName, family: a.lastName })) }, PEOPLE, match);
    });
  }
  async function search(items) {
    const match = CollabCore.creatorMatcher(PEOPLE);
    skipSearch = false; $('cv-skip').hidden = false;
    try {
      // 1. HAL : par paquets, rapide
      for (let i = 0; i < items.length; i += 20) {
        const part = items.slice(i, i + 20);
        if (skipSearch) { part.forEach((it) => { it._cv.unchecked = true; }); continue; }
        say('load-status', `Recherche dans HAL… ${Math.min(i + 20, items.length)}/${items.length}`);
        try { await searchHal(part, match); } catch (_) { part.forEach((it) => { it._cv.unchecked = true; }); }
      }
      // 2. Crossref : celles que HAL ne connaît pas (une recherche par seconde, limite du service)
      const rest = items.filter((it) => !it._cv.found && it.pubType !== 'conferencePaper');
      const cr = await CorrectionsCore.identify(rest.map((it, k) => asZotero(it, String(k))), (n, t) => say('load-status', `Recherche dans Crossref… ${n + 1}/${t}`), { stop: () => skipSearch, gap: window.CROSSREF_GAP });
      rest.forEach((it, k) => {
        const rec = cr.recs.get(String(k)), v = it._cv;
        if (rec) { v.found = 'Crossref'; v.url = CollabCore.doiUrl(rec.doi); v.added = CorrectionsCore.enrich(it, rec, PEOPLE, match); }
        else if (cr.mismatch.has(String(k))) { v.badDoi = it.doi; it.doi = ''; }
        else if (cr.failed.has(String(k))) v.unchecked = true;
      });
    } finally { $('cv-skip').hidden = true; }
    items.forEach((it) => {      // prénoms des membres du laboratoire, même sans notice trouvée
      if (CorrectionsCore.enrich(it, { authors: [] }, PEOPLE, match).length && !it._cv.added.includes('prénoms')) it._cv.added.push('prénoms');
    });
  }
  $('cv-skip').addEventListener('click', () => { skipSearch = true; $('cv-skip').hidden = true; });

  // État d'une ligne de CV, après le contrôle des doublons : seules les publications confirmées ou relues sont cochées
  function cvState(x) {
    if (!x.cv || !['ok', 'warn'].includes(x.status)) return;
    const v = x.cv, base = x.status === 'warn' ? x.detail : '', bad = v.badDoi ? `L’identifiant du CV (${v.badDoi}) mène à une autre publication : il a été retiré.` : '';
    if (v.ignored) { x.status = 'skip'; x.selected = false; x.detail = 'Mise de côté.'; return; }
    if (v.found || v.reviewed) { x.detail = [v.reviewed ? 'Relue.' : `Reconnue dans ${v.found}.`, v.added.length && !v.reviewed ? 'Ajouté : ' + v.added.join(', ') + '.' : '', bad, base].filter(Boolean).join(' '); return; }
    x.status = 'read'; x.selected = false;
    x.detail = [v.near ? `Proche dans HAL : « ${String(v.near.title).slice(0, 90)} ».` : v.unchecked ? 'Recherche non faite ou sans réponse.' : x.item.pubType === 'conferencePaper' ? 'Non trouvée dans HAL.' : 'Non trouvée dans HAL ni Crossref.', bad, 'Relisez avant de cocher.', base].filter(Boolean).join(' ');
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
    rows.push({ n: rows.length + 1, ok: true, item: it, reason: '', cv: { ...freshCv(), unchecked: true }, label: it.title, src: it._src, status: '', detail: '', dupLink: '', selected: false, result: null });
    rejudge(null); renderSkipped(); openEdit(rows.length - 1); saveDraft();
  });

  // Correction d'une ligne : ce que le chercheur valide est considéré comme relu
  const VENUE = { journalArticle: ['publication', 'Revue'], bookSection: ['bookTitle', 'Titre de l’ouvrage'], conferencePaper: ['conferenceName', 'Conférence'] };
  function fieldsOf(it) {
    const c = it.conf || {}, t = it.pubType, v = VENUE[t], out = [['title', 'Titre', it.title, 1], ['authors', 'Auteurs (Nom, Prénom ; Nom, Prénom)', it.authors.map((a) => [a.lastName, a.firstName].filter(Boolean).join(', ')).join(' ; '), 1]];
    if (v) out.push([v[0], v[1], it[v[0]], 1]);
    out.push(['date', 'Année', it.date]);
    if (t === 'journalArticle') out.push(['articleVolume', 'Volume', it.articleVolume], ['articleIssue', 'Numéro', it.articleIssue], ['articlePages', 'Pages', it.articlePages]);
    if (t === 'bookSection') out.push(['pages', 'Pages', it.pages]);
    if (t === 'book' || t === 'bookSection') out.push(['publisher', 'Éditeur', it.publisher]);
    if (t === 'conferencePaper') out.push(['city', 'Ville', c.city], ['country', 'Pays', c.countryName], ['startDate', 'Début (AAAA-MM-JJ)', c.startDate]);
    out.push(['doi', 'DOI', it.doi]); return out;
  }
  const LANGS = [['', '—'], ['fr', 'Français'], ['en', 'Anglais'], ['es', 'Espagnol']];
  function editHtml(i) {
    const left = rows.filter((x, k) => x.status === 'read' && k !== i).length;
    const it = rows[i].item, lg = LANGS.concat(it.language && !LANGS.some((l) => l[0] === it.language) ? [[it.language, it.language]] : []);
    const opts = (l, cur) => l.map(([v, t]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(t)}</option>`).join('');
    return `<tr class="edit-row" id="edit-${i}"><td colspan="6"><p class="t-sub">Texte du CV : ${esc(it._raw)}</p>${rows[i].status === 'err' ? `<p class="status err" role="alert">${esc(rows[i].detail)}</p>` : ''}<div class="edit-grid">
      <label><span>Type</span><select data-e="pubType">${opts(Object.entries(TYPE_LABEL), it.pubType)}</select></label>
      <label><span>Langue</span><select data-e="language">${opts(lg, it.language || '')}</select></label>
      ${fieldsOf(it).map(([f, l, v, w]) => `<label class="${w ? 'wide' : ''}${wasAdded(rows[i], f) ? ' added' : ''}"><span>${l}${wasAdded(rows[i], f) ? ' <em>ajouté par la recherche</em>' : ''}</span><input data-e="${f}" value="${esc(v || '')}" autocomplete="off"></label>`).join('')}</div>
      <div class="row"><button type="button" class="btn-primary" data-ok="${i}">C’est correct${left ? ', suivante' : ''}</button><button type="button" class="btn-secondary" data-drop="${i}">Ne pas importer${left ? ', suivante' : ''}</button><button type="button" class="btn-secondary" data-cancel="${i}">Fermer</button><span class="hint">${left ? left + ' autre(s) à relire' : 'Dernière à relire'}</span></div></td></tr>`;
  }
  let editing = -1;
  function readEdit(i) {
    const it = rows[i].item, box = $('edit-' + i), get = (f) => { const el = box.querySelector(`[data-e="${f}"]`); return el ? el.value.trim() : null; };
    ['title', 'date', 'publication', 'bookTitle', 'conferenceName', 'articleVolume', 'articleIssue', 'articlePages', 'pages', 'publisher', 'language'].forEach((f) => { const v = get(f); if (v !== null) it[f] = v; });
    const d = get('doi'), co = get('country'); it.doi = d ? CollabCore.doiClean(d) || d : '';
    it.authors = P.parseAuthors(get('authors')); it.pubType = get('pubType');
    if (it.pubType === 'conferencePaper') {
      const c = it.conf || { city: '', country: '', countryName: '', startDate: '', endDate: '', audience: '', peer: '', invited: '', proceedings: '' };
      if (co !== null) { const k = P.country(co); Object.assign(c, { city: get('city'), country: k ? k.code : '', countryName: k ? k.name : co, startDate: P.isoDate(get('startDate'), true) }); }
      it.conf = c;
    } else it.conf = null;
    const pg = get('articlePages') !== null ? get('articlePages') : get('pages'); if (pg !== null) it.pages = it.articlePages = pg;      // gardées si l'on change de type
  }
  function openEdit(i) { editing = i; renderPreview(); const el = $('edit-' + i); el.scrollIntoView({ block: 'center' }); el.querySelector('select').focus({ preventScroll: true }); }
  function closeEdit(i) { editing = -1; renderPreview(); const b = document.querySelector(`[data-edit="${i}"]`); if (b) b.focus(); }
  $('rows').addEventListener('click', (e) => {
    const d = e.target.dataset || {}; if (busy) return;
    if (d.edit != null) { if (+d.edit === editing) closeEdit(+d.edit); else openEdit(+d.edit); }
    else if (d.cancel != null) closeEdit(+d.cancel);
    else if (d.ok != null) { const x = rows[+d.ok]; readEdit(+d.ok); P.finish(x.item); x.cv.reviewed = true; x.cv.ignored = false; next(x, +d.ok); }
    else if (d.drop != null) { const x = rows[+d.drop]; readEdit(+d.drop); P.finish(x.item); x.cv.ignored = true; next(x, +d.drop); }
  });
  $('rows').addEventListener('keydown', (e) => {            // Entrée dans un champ : même effet que « C'est correct »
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
  const order = () => { const all = rows.map((_, i) => i), top = (i) => (rows[i].cv && (rows[i].status === 'read' || i === editing) ? 0 : rows[i].status === 'skip' ? 2 : 1); return all.sort((a, b) => top(a) - top(b) || a - b); };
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
    if (sourceLabel !== 'CV' || !rows.length) return;
    const left = rows.filter((x) => !x.imported); if (!left.some((x) => x.selected || x.status === 'read')) { dropDraft(); return; }
    safe.set(DRAFT, JSON.stringify({ at: Date.now(), skipped, rows: left.map((x) => ({ item: { ...x.item, _cv: undefined, _check: undefined }, cv: x.cv, selected: x.selected })) }));
  }
  function readDraft() {
    try { const d = JSON.parse(safe.get(DRAFT) || 'null'); if (d && Array.isArray(d.rows) && d.rows.length && d.rows.every((x) => x.item && Array.isArray(x.item.authors) && x.cv && Array.isArray(x.cv.added)) && Date.now() - d.at < DRAFT_DAYS * 864e5) return d; } catch (_) { /* brouillon illisible */ }
    return null;
  }
  async function resume(d) {
    busy = true; $('analyse').disabled = true; $('cv-draft').hidden = true; sourceLabel = 'CV'; editing = -1;
    try {
      skipped = Array.isArray(d.skipped) ? d.skipped : [];
      rows = d.rows.map((x, i) => { const item = P.finish(x.item); return { n: i + 1, ok: true, item, cv: x.cv, reason: '', label: item.title, src: item._src, status: '', detail: '', dupLink: '', selected: false, result: null }; });
      say('load-status', 'Vérification des doublons dans Zotero…'); await dedupe();
      rows.forEach((x, i) => { x.selected = !!d.rows[i].selected && ['ok', 'warn', 'read'].includes(x.status); });      // entrée dans Zotero depuis : décochée
      say('load-status', `Relecture reprise : ${rows.length} publication(s).`, 'ok'); renderSkipped(); renderPreview();
      ['card-settings', 'card-preview', 'card-go'].forEach((id) => ($(id).hidden = false)); $('card-preview').scrollIntoView({ block: 'start' });
    } finally { busy = false; $('analyse').disabled = false; updateCounts(); }
  }
  (function offerDraft() {
    const d = readDraft(); if (!d) { if (safe.get(DRAFT)) dropDraft(); return; }
    $('cv-draft').hidden = false; $('cv-draft-text').textContent = `Un CV était en cours de relecture : ${d.rows.length} publication(s), le ${new Date(d.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}.`;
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
  async function dedupe() {
    let items = [];
    dupFailed = false;
    try {
      const r = await fetch('/.netlify/functions/public-suivi');
      if (!r.ok) throw new Error('suivi ' + r.status);
      items = (await r.json()).items;
      if (!Array.isArray(items)) throw new Error('réponse inattendue');
    } catch (_) { items = []; dupFailed = true; }
    LIB = items; judgeRows();
  }
  function judgeRows() {
    const items = LIB;
    rows.forEach((x) => { if (x.ok && x.item) { x.selected = false; x.dupLink = ''; } });
    const byDoi = new Map(), byHal = new Map(), inv = new Map();
    items.forEach((z, i) => {
      if (z.doi) byDoi.set(String(z.doi).toLowerCase(), z);
      if (z.halId) byHal.set(String(z.halId).toLowerCase(), z);
      new Set(norm(z.title).split(' ').filter((w) => w.length > 3)).forEach((w) => { (inv.get(w) || inv.set(w, []).get(w)).push(i); });
    });
    const seen = new Map();
    rows.forEach((x) => {
      if (x.imported) { x.status = 'dup'; x.selected = false; x.detail = 'Importée à l’instant.'; return; }      // jamais renvoyée, même après une relecture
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
      if (!dup && seen.has(key)) { x.status = 'dup'; x.detail = `Même notice que la ligne ${seen.get(key)} de ce fichier.`; return; }
      if (!seen.has(key)) seen.set(key, x.n);
      if (dup) {
        x.status = sure ? 'dup' : 'prob'; x.dupLink = dup.zoteroUrl || '';
        x.detail = (sure ? 'Déjà dans Zotero' : 'Notice proche dans Zotero') + ' : « ' + String(dup.title).slice(0, 80) + ' »' + (dup.itemType !== it.pubType ? ' (' + (TYPE_LABEL[dup.itemType] || dup.itemType) + ')' : '');
        return;
      }
      if (ck.missing.length) { x.status = 'warn'; x.detail = 'À compléter : ' + ck.missing.join(', ') + '.'; x.selected = true; return; }
      x.status = 'ok'; x.selected = true;
    });
    rows.forEach(cvState);
  }

  // ───────────── aperçu ─────────────
  const BADGE = { ok: ['ok', 'Prête'], warn: ['warn', 'Incomplète'], dup: ['dup', 'Doublon'], prob: ['dup', 'Doublon possible'], err: ['err', 'Non importable'], read: ['warn', 'À relire'], skip: ['', 'Mise de côté'] };
  function authorsText(it) { const a = (it.authors || []).map((x) => [x.lastName, x.firstName && x.firstName[0] ? x.firstName[0] + '.' : ''].filter(Boolean).join(' ')); return a.slice(0, 3).join(', ') + (a.length > 3 ? ' et al.' : ''); }
  // ligne de CV : tous les champs lus, pour comparer d'un coup d'œil
  const fullNames = (it) => { const a = (it.authors || []).map((x) => [x.lastName, x.firstName].filter(Boolean).join(' ')); return a.slice(0, 6).join(', ') + (a.length > 6 || it._others ? ' et al.' : ''); };
  const cvLine = (x) => {
    const it = x.item, m = (f, t) => (t ? (wasAdded(x, f) ? `<mark>${esc(t)}</mark>` : esc(t)) : ''), pg = it.articlePages || it.pages;
    const nums = [m('articleVolume', it.articleVolume && 'vol. ' + it.articleVolume), m('articleIssue', it.articleIssue && 'n° ' + it.articleIssue), m('pages', pg && 'p. ' + pg)].filter(Boolean).join(', ');
    return [m('authors', fullNames(it)), it.publication ? m('publication', it.publication) : it.bookTitle ? m('bookTitle', it.bookTitle) : it.conferenceName ? esc(it.conferenceName) : m('publisher', it.publisher), nums, it.pubType === 'bookSection' ? m('publisher', it.publisher) : ''].filter(Boolean).join(' · ');
  };
  function renderPreview() {
    $('rows').innerHTML = order().map((i) => {
      const x = rows[i], b = BADGE[x.status], it = x.item;
      const disabled = x.status === 'err';
      const see = x.dupLink || (x.cv && (x.cv.url || (x.cv.near && x.cv.near.url))) || '';
      const link = /^https:\/\//.test(see) ? ` <a href="${esc(see)}" target="_blank" rel="noopener" aria-label="Voir la notice trouvée pour la ligne ${x.n}">Voir</a>` : '';
      const fix = x.cv ? `<div><button type="button" class="linkbtn" data-edit="${i}" aria-expanded="${i === editing}" aria-label="Relire ou corriger la ligne ${x.n}">Relire ou corriger</button></div>` : '';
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
    const c = { ok: 0, warn: 0, dup: 0, prob: 0, err: 0, read: 0, skip: 0 }; rows.forEach((x) => { c[x.status]++; });
    $('chips').innerHTML =
      `<span class="chip">Lues <b>${rows.length}</b></span><span class="chip ok">Prêtes <b>${c.ok}</b></span><span class="chip warn">Incomplètes <b>${c.warn}</b></span>` + (c.read ? `<span class="chip warn">À relire <b>${c.read}</b></span>` : '') +
      `<span class="chip warn">Doublons <b>${c.dup + c.prob}</b></span><span class="chip bad">Non importables <b>${c.err}</b></span>`;
    $('cv-review').hidden = !c.read; $('cv-review').textContent = c.read > 1 ? `Relire les ${c.read} lignes une par une` : 'Relire la ligne restante'; if (c.read) say('read-status', '');
    const n = rows.filter((x) => x.selected).length;
    $('go').disabled = busy || !n;
    $('go').textContent = n ? `Importer ${n} notice${n > 1 ? 's' : ''}` : 'Importer';
    $('go-hint').textContent = n ? '' : 'Cochez au moins une notice.';
  }

  $('dup-retry').addEventListener('click', async () => {
    if (busy) return;
    busy = true; $('dup-retry').disabled = true; say('load-status', 'Vérification des doublons dans Zotero…');
    try { await dedupe(); renderPreview(); say('load-status', dupFailed ? 'La vérification a de nouveau échoué.' : 'Doublons vérifiés.', dupFailed ? 'err' : 'ok'); }
    finally { busy = false; $('dup-retry').disabled = false; updateCounts(); }
  });

  // ───────────── import ─────────────
  async function post(items, token) {
    for (let a = 0; a < 2; a++) {
      try {
        const r = await fetch('/.netlify/functions/zotero-import-items', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items, token, hp: '' }) });
        const body = await r.text();
        if (r.ok) return { ok: true, data: JSON.parse(body) };
        return { ok: false, status: r.status, message: body.length < 400 ? body : 'Erreur ' + r.status };
      } catch (_) { if (a === 0) await sleep(1500); } // coupure réseau : on renvoie le même jeton, Zotero ne recrée rien
    }
    return { ok: false, status: 0, message: 'Connexion impossible.' };
  }

  function guard(e) { e.preventDefault(); e.returnValue = ''; }

  async function runImport(list, settings) {
    busy = true; $('go').disabled = true; $('analyse').disabled = true; $('dup-retry').disabled = true;
    window.addEventListener('beforeunload', guard);
    $('bar').hidden = false; $('bar').max = list.length; $('bar').value = 0;
    const payloads = list.map((x) => P.toPayload(x.item, settings));
    let done = 0;
    for (let i = 0; i < list.length; i += CHUNK) {
      const part = list.slice(i, i + CHUNK);
      say('go-status', `Import en cours… ${Math.min(i + CHUNK, list.length)}/${list.length}`);
      const res = await post(payloads.slice(i, i + CHUNK), randomToken());
      if (res.ok) part.forEach((x, k) => { x.result = res.data.results[k] || { ok: false, error: 'Pas de réponse pour cette notice.' }; });
      else part.forEach((x) => { x.result = { ok: false, error: res.status === 409 ? res.message : 'Paquet non envoyé : ' + res.message, retry: res.status !== 409 }; });
      done += part.length; $('bar').value = done;
      if (!res.ok && res.status === 429) { part.length && list.slice(i + CHUNK).forEach((x) => { x.result = { ok: false, error: 'Non envoyée : trop de requêtes. Patientez puis « Réessayer les échecs ».', retry: true }; }); break; }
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
    $('rep-chips').innerHTML = `<span class="chip ok">Créées <b>${okN}</b></span><span class="chip bad">Échecs <b>${ko.length}</b></span><span class="chip">Non envoyées (non cochées) <b>${rows.length - list.length}</b></span>`;
    $('rep-rows').innerHTML = list.map((x) => {
      const r = x.result || { ok: false, error: 'Non traitée.' };
      const link = r.ok && /^https:\/\//.test(r.url || '') ? ` <a href="${esc(r.url)}" target="_blank" rel="noopener">Voir dans Zotero</a>` : '';
      return `<tr><td><span class="badge ${r.ok ? 'ok' : 'err'}">${r.ok ? 'Créée' : 'Échec'}</span></td><td><div class="t-title">${esc(x.item.title)}</div><div class="t-sub">${esc(TYPE_LABEL[x.item.pubType])} · ${esc(x.src)}</div></td><td class="t-detail">${esc(r.ok ? (r.unchanged ? 'Identique à une notice existante.' : '') : r.error)}${link}</td></tr>`;
    }).join('');
    $('rep-retry').hidden = !ko.some((x) => x.result && x.result.retry !== false);
    $('card-report').hidden = false;
    say('go-status', okN ? `${okN} notice(s) créée(s) dans Zotero.` + (ko.length ? ` ${ko.length} échec(s) : voir le rapport.` : '') : 'Aucune notice créée : voir le rapport.', ko.length ? 'err' : 'ok');
    $('card-report').scrollIntoView({ behavior: 'smooth', block: 'start' });
    // les notices créées ne doivent pas être renvoyées par erreur
    list.forEach((x) => { if (x.result && x.result.ok) { x.imported = true; x.selected = false; x.status = 'dup'; x.detail = 'Importée à l’instant.'; x.dupLink = x.result.url || ''; } });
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
    lastList.forEach((x) => { const r = x.result || { ok: false, error: 'Non traitée.' }; lines.push([r.ok ? 'creee' : 'echec', TYPE_LABEL[x.item.pubType], x.item.title, x.src, r.url || '', r.ok ? '' : r.error].map(q).join(';')); });
    download('rapport-import-' + new Date().toISOString().slice(0, 10) + '.csv', '\uFEFF' + lines.join('\r\n') + '\r\n');
  });

  function download(name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = name;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ───────────── entrées ─────────────
  // lecture d'un fichier : UTF-8 si valide, sinon Windows-1252 (export Excel français) ; l'utilisateur est prévenu
  async function readFile(f) {
    const buf = await f.arrayBuffer();
    try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(buf), warn: '' }; }
    catch (e) {
      return { text: new TextDecoder('windows-1252').decode(buf), warn: ' Attention : ce fichier n\u2019est pas en UTF-8, il a été lu en Windows-1252 (Excel). Vérifiez les accents dans l\u2019aperçu.' };
    }
  }
  async function loadFile(f) {
    const r = await readFile(f);
    await analyse(r.text, f.name);
    if (r.warn) { const el = $('load-status'); el.textContent += r.warn; el.className = 'status warn'; }
  }
  $('template').addEventListener('click', () => download('modele-import-larequoi.csv', P.templateCSV()));
  $('analyse').addEventListener('click', async () => {
    const f = $('file').files && $('file').files[0];
    const pasted = $('paste').value;
    if (f) { await loadFile(f); }
    else if (pasted.trim()) analyse(pasted, '');
    else say('load-status', 'Choisissez un fichier ou collez son contenu.', 'err');
  });
  $('file').addEventListener('change', async () => { const f = $('file').files[0]; if (f) { $('paste').value = ''; await loadFile(f); } });
  $('reset').addEventListener('click', () => {
    rows = []; lastList = []; skipped = []; editing = -1; $('cv-skipped').hidden = true; dropDraft(); say('paste-status', ''); $('file').value = ''; $('paste').value = ''; say('load-status', ''); say('go-status', '');
    ['card-settings', 'card-preview', 'card-go', 'card-report'].forEach((id) => ($(id).hidden = true));
  });
  // pré-remplissage depuis la page « Publications à examiner » : /import.html?hal=hal-01234567 (identifiants de forme stricte uniquement)
  (function fromQuery() {
    let ids = [];
    try { ids = (new URLSearchParams(location.search).get('hal') || '').split(/[\s,;]+/); } catch (_) { return; }
    ids = ids.filter((x) => /^(?:hal|halshs|tel|medihal|inserm|pasteur|cel|dumas|ird|cirad|emse|inria|in2p3)-\d{5,10}$/i.test(x)).slice(0, 20);
    if (!ids.length) return;
    $('paste').value = ids.join('\n');
    const d = document.querySelector('details.paste'); if (d) d.open = true;
    analyse(ids.join('\n'), '');
  })();
})();
