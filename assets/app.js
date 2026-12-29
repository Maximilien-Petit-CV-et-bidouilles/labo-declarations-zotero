// assets/app.js — page « Déclarer une publication » (publication.html)
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const form = $('pub-form');
  const submitBtn = form.querySelector('button[type="submit"]');
  const pubTypeSelect = $('pubType');

  // ───────────── utilitaires ─────────────
  const esc = (s) => String(s == null ? '' : s)
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#039;');
  const val = (name) => (form.elements[name] ? String(form.elements[name].value || '').trim() : '');
  const safeStore = {
    get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} },
  };
  const randomToken = () => {
    const a = new Uint8Array(16);
    (window.crypto || {}).getRandomValues ? crypto.getRandomValues(a) : a.forEach((_, i) => (a[i] = Math.floor(Math.random() * 256)));
    return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
  };
  let writeToken = randomToken(); // même jeton pour un même envoi : un renvoi ne crée pas de doublon

  function setStatus(message, kind) {
    const el = $('pub-status');
    el.textContent = message || '';
    el.className = 'status' + (kind === 'ok' ? ' ok' : kind === 'err' ? ' err' : '');
  }

  // ───────────── dates ─────────────
  // Accepte 2024, 2024-06, 2024-06-15, 15/06/2024, 06/2024 ; renvoie la forme normalisée
  function normalizeDate(raw) {
    const v = String(raw || '').trim();
    if (!v) return { ok: true, value: '' };
    let y, m, d, x;
    if ((x = v.match(/^(\d{4})$/))) y = +x[1];
    else if ((x = v.match(/^(\d{4})-(\d{1,2})$/))) { y = +x[1]; m = +x[2]; }
    else if ((x = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) { y = +x[1]; m = +x[2]; d = +x[3]; }
    else if ((x = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) { d = +x[1]; m = +x[2]; y = +x[3]; }
    else if ((x = v.match(/^(\d{1,2})\/(\d{4})$/))) { m = +x[1]; y = +x[2]; }
    else return { ok: false };
    if (y < 1000 || y > new Date().getFullYear() + 2) return { ok: false };
    if (m !== undefined && (m < 1 || m > 12)) return { ok: false };
    if (d !== undefined) { const t = new Date(y, m - 1, d); if (t.getMonth() !== m - 1 || t.getDate() !== d) return { ok: false }; }
    const pad = (n) => String(n).padStart(2, '0');
    return { ok: true, value: String(y) + (m ? '-' + pad(m) + (d ? '-' + pad(d) : '') : '') };
  }

  // ───────────── noms ─────────────
  const PARTICLES = new Set(['de', 'du', 'des', 'del', 'della', 'di', 'da', 'dos', 'van', 'von', 'der', 'den', 'la', 'le', 'el', 'al', 'bin', 'ben', "d'", 'ter', 'ten']);
  // "Jean-Pierre de La Fontaine" → { firstName: "Jean-Pierre", lastName: "de La Fontaine" }
  function splitName(full) {
    const t = String(full || '').trim().replace(/\s+/g, ' ').split(' ');
    if (t.length === 1) return { firstName: '', lastName: t[0] };
    let i = t.length - 1;
    while (i > 1 && PARTICLES.has(t[i - 1].toLowerCase())) i--;
    return { firstName: t.slice(0, i).join(' '), lastName: t.slice(i).join(' ') };
  }

  // ───────────── auteurs ─────────────
  const authorsList = $('authors-list');

  function relabelAuthors() {
    [...authorsList.querySelectorAll('.author-row')].forEach((row, i) => {
      const n = i + 1;
      const [fn, ln] = row.querySelectorAll('input');
      fn.setAttribute('aria-label', 'Prénom de l’auteur ' + n);
      ln.setAttribute('aria-label', 'Nom de l’auteur ' + n);
      row.querySelector('[data-act="up"]').disabled = i === 0;
      row.querySelector('[data-act="down"]').disabled = i === authorsList.children.length - 1;
      row.querySelector('[data-act="del"]').disabled = authorsList.children.length === 1 && !fn.value && !ln.value;
    });
  }

  function addAuthorRow(firstName = '', lastName = '', focus = false) {
    const div = document.createElement('div');
    div.className = 'author-row';
    div.innerHTML = `
      <div class="two-cols author-fields">
        <input placeholder="Prénom" autocomplete="off" value="${esc(firstName)}">
        <input placeholder="Nom *" autocomplete="off" value="${esc(lastName)}">
      </div>
      <div class="row-actions">
        <button type="button" class="icon-btn" data-act="up" aria-label="Monter cet auteur" title="Monter">↑</button>
        <button type="button" class="icon-btn" data-act="down" aria-label="Descendre cet auteur" title="Descendre">↓</button>
        <button type="button" class="icon-btn danger" data-act="del" aria-label="Supprimer cet auteur" title="Supprimer">✕</button>
      </div>`;
    authorsList.appendChild(div);
    relabelAuthors();
    if (focus) div.querySelector('input').focus();
    return div;
  }

  function resetAuthors(keep) {
    authorsList.innerHTML = '';
    if (keep && keep.length) keep.forEach((a) => addAuthorRow(a.firstName, a.lastName));
    else addAuthorRow();
    relabelAuthors();
  }

  function getAuthors() {
    return [...authorsList.querySelectorAll('.author-row')]
      .map((row) => { const [fn, ln] = row.querySelectorAll('input'); return { firstName: fn.value.trim(), lastName: ln.value.trim() }; })
      .filter((a) => a.firstName || a.lastName);
  }

  authorsList.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const row = b.closest('.author-row');
    if (b.dataset.act === 'del') {
      if (authorsList.children.length === 1) { row.querySelectorAll('input').forEach((i) => (i.value = '')); }
      else row.remove();
    } else if (b.dataset.act === 'up' && row.previousElementSibling) authorsList.insertBefore(row, row.previousElementSibling);
    else if (b.dataset.act === 'down' && row.nextElementSibling) authorsList.insertBefore(row.nextElementSibling, row);
    relabelAuthors();
    clearError('authors');
  });
  authorsList.addEventListener('input', () => { clearError('authors'); relabelAuthors(); });
  // « DUPONT » → « Dupont » ; « JEAN-PIERRE DE LA TOUR » → « Jean-Pierre de la Tour ». Les noms déjà en casse mixte ne sont pas touchés.
  function fixCase(v) {
    const t = String(v || '').trim();
    if (t.length < 2 || t !== t.toUpperCase() || t === t.toLowerCase()) return t;
    return t.toLowerCase().replace(/(^|[\s'’-])([a-zà-ÿ])/g, (m, sep, ch, off) => {
      const word = t.toLowerCase().slice(off + sep.length).split(/[\s'’-]/)[0];
      return sep + (off > 0 && PARTICLES.has(word) ? ch : ch.toUpperCase());
    });
  }
  authorsList.addEventListener('focusout', (e) => {
    if (e.target.tagName === 'INPUT') { const f = fixCase(e.target.value); if (f !== e.target.value) e.target.value = f; }
  });
  $('add-author-btn').addEventListener('click', () => addAuthorRow('', '', true));

  // Coller une liste d'auteurs
  function parseAuthorList(text) {
    const t = String(text || '').trim();
    if (!t) return [];
    let parts;
    if (/[;\n]/.test(t)) parts = t.split(/;|\n/);
    else parts = t.split(/\s+(?:and|et|&)\s+/i).flatMap((p) => p.split(/,(?=\s*[A-ZÀ-Ý])/));
    parts = parts.map((p) => p.trim()).filter(Boolean);
    // « Dupont, Jean, Martin, Paul » : jetons sans espace → paires Nom, Prénom
    if (!/[;\n]/.test(t) && parts.length > 1 && parts.every((p) => !/\s/.test(p)) && parts.length % 2 === 0) {
      const pairs = [];
      for (let i = 0; i < parts.length; i += 2) pairs.push(parts[i] + ', ' + parts[i + 1]);
      parts = pairs;
    }
    return parts.map((p) => {
      if (p.includes(',')) { const [ln, ...fn] = p.split(','); return { firstName: fn.join(',').trim(), lastName: ln.trim() }; }
      return splitName(p);
    }).filter((a) => a.lastName || a.firstName);
  }
  $('paste-authors-btn').addEventListener('click', () => {
    const list = parseAuthorList($('paste-authors').value);
    if (!list.length) return;
    const current = getAuthors();
    resetAuthors(current.concat(list));
    $('paste-authors').value = '';
    $('paste-wrap').open = false;
    clearError('authors');
  });

  // Membres du laboratoire (liste chercheurs.js) : ajout rapide + déclarant
  const LAB = (typeof CHERCHEURS !== 'undefined' ? CHERCHEURS : []).filter((c) => c.actif !== false).map((c) => c.nom).filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'fr'));
  const labSelect = $('lab-author');
  const decl = $('declarant');
  LAB.forEach((n) => {
    labSelect.insertAdjacentHTML('beforeend', `<option value="${esc(n)}">${esc(n)}</option>`);
    decl.insertAdjacentHTML('beforeend', `<option value="${esc(n)}">${esc(n)}</option>`);
  });
  decl.insertAdjacentHTML('beforeend', '<option value="__other">Autre personne (hors liste)</option>');
  labSelect.addEventListener('change', () => {
    if (!labSelect.value) return;
    const a = splitName(labSelect.value);
    const rows = [...authorsList.querySelectorAll('.author-row')];
    const empty = rows.find((r) => [...r.querySelectorAll('input')].every((i) => !i.value.trim()));
    if (empty) { const [fn, ln] = empty.querySelectorAll('input'); fn.value = a.firstName; ln.value = a.lastName; relabelAuthors(); }
    else addAuthorRow(a.firstName, a.lastName);
    labSelect.value = '';
    clearError('authors');
  });
  decl.addEventListener('change', () => {
    $('declarantOtherWrap').hidden = decl.value !== '__other';
    if (decl.value && decl.value !== '__other') safeStore.set('larequoi.declarant', decl.value);
  });
  const savedDecl = safeStore.get('larequoi.declarant');
  if (savedDecl && LAB.includes(savedDecl)) decl.value = savedDecl;
  LabSession.linkedName(decl, LAB);

  // ───────────── type de publication ─────────────
  const DOI_HELP = 'Collez un DOI (ou un lien doi.org) puis cliquez sur « Préremplir » : titre, auteurs, revue, ISSN, résumé… seront récupérés.';
  // réponse de « Préremplir » : sous le champ DOI, là où l'on vient de cliquer (le message du bas de page est hors de l'écran)
  function doiMsg(message, kind) {
    const el = $('doi-hint');
    el.textContent = message || DOI_HELP;
    el.className = message ? 'status' + (kind ? ' ' + kind : '') : 'small-muted';
    if (kind) el.scrollIntoView({ block: 'nearest' }); // petit écran : la réponse peut dépasser sous le bord
  }
  const BLOCKS = { book: 'book-fields', bookSection: 'section-fields', journalArticle: 'article-fields' };
  function togglePubType(t) {
    Object.entries(BLOCKS).forEach(([k, id]) => { $(id).hidden = k !== t; });
    // le DOI ne concerne que les articles de revue
    $('doi-wrap').hidden = t !== 'journalArticle';
    doiMsg('');
  }
  pubTypeSelect.addEventListener('change', () => { togglePubType(pubTypeSelect.value); clearAllErrors(); setStatus(''); });
  togglePubType(pubTypeSelect.value);

  $('language').addEventListener('change', () => { $('languageOtherWrap').hidden = $('language').value !== 'other'; });

  // ───────────── validation en ligne ─────────────
  const REQUIRED = {
    all: [['title', 'Le titre est obligatoire.'], ['declarant', 'Indiquez qui déclare cette publication.'], ['optHal', 'Répondez à cette question.'], ['optComms', 'Répondez à cette question.']],
    book: [['date', 'La date est obligatoire.'], ['publisher', 'L’éditeur est obligatoire.'], ['place', 'Le lieu de publication est obligatoire.']],
    bookSection: [['bookTitle', 'Le titre de l’ouvrage est obligatoire.'], ['sectionDate', 'La date est obligatoire.'], ['sectionPublisher', 'L’éditeur est obligatoire.'], ['sectionPlace', 'Le lieu de publication est obligatoire.']],
    journalArticle: [['articlePublication', 'Le titre de la revue est obligatoire.'], ['articleDate', 'La date est obligatoire.']],
  };
  const DATE_FIELDS = ['date', 'sectionDate', 'articleDate'];

  function errSlot(name) {
    let s = document.getElementById('err-' + name);
    if (s) return s;
    const target = name === 'authors' ? $('authors-wrap') : form.elements[name] && form.elements[name].closest('label, .doi-field');
    if (!target) return null;
    s = document.createElement('span');
    s.id = 'err-' + name; s.className = 'field-error'; s.setAttribute('role', 'alert');
    target.appendChild(s);
    return s;
  }
  function clearError(name) {
    const s = document.getElementById('err-' + name);
    if (s) s.textContent = '';
    const el = name === 'authors' ? null : form.elements[name];
    if (el && el.removeAttribute) { el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby'); }
  }
  function clearAllErrors() {
    form.querySelectorAll('.field-error').forEach((s) => (s.textContent = ''));
    form.querySelectorAll('[aria-invalid]').forEach((el) => { el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby'); });
  }
  form.addEventListener('input', (e) => { if (e.target.name) clearError(e.target.name); });
  form.addEventListener('change', (e) => { if (e.target.name) clearError(e.target.name); });
  DATE_FIELDS.forEach((n) => form.elements[n].addEventListener('blur', (e) => {
    const r = normalizeDate(e.target.value);
    if (r.ok && r.value) e.target.value = r.value;
  }));

  // champ de la page qui correspond à un champ de la notice : il dépend du type choisi
  const FIELD_OF = { bookSection: { publisher: 'sectionPublisher', place: 'sectionPlace', date: 'sectionDate', isbn: 'sectionIsbn' }, journalArticle: { publisher: 'articlePublisher', place: 'articlePlace', date: 'articleDate', publication: 'articlePublication', issn: 'articleIssn' } };
  const fieldOf = (f) => (f === 'language' && val('language') === 'other' ? 'languageOther' : (FIELD_OF[pubTypeSelect.value] || {})[f] || f);

  function validate() {
    const errors = []; // { name, msg }
    const t = pubTypeSelect.value;
    const need = REQUIRED.all.concat(REQUIRED[t] || []);
    need.forEach(([n, msg]) => { if (!val(n)) errors.push({ name: n, msg }); });
    if (decl.value === '__other' && !val('declarantOther')) errors.push({ name: 'declarantOther', msg: 'Indiquez votre nom.' });
    if (!getAuthors().some((a) => a.lastName)) errors.push({ name: 'authors', msg: 'Renseignez au moins un auteur avec son nom.' });
    // jamais de coupure silencieuse : on prévient avant l'envoi (mêmes limites que le serveur)
    const n = (x) => x.toLocaleString('fr-FR');
    const p = buildPayload(), badTags = Limites.tagsError(p.tags);
    Limites.tooLong(p).forEach((x) => { const name = fieldOf(x.field); if (!errors.some((e) => e.name === name)) errors.push({ name, msg: x.msg }); });
    if (badTags) errors.push({ name: 'keywords', msg: badTags });
    if (val('abstract').length > 10000) errors.push({ name: 'abstract', msg: `Résumé trop long : ${n(val('abstract').length)} caractères, ${n(10000)} au plus.` });
    if (getAuthors().length > 200) errors.push({ name: 'authors', msg: `Trop d’auteurs : ${getAuthors().length}, 200 au plus.` });
    if (val('extra').length > 3000) errors.push({ name: 'extra', msg: `Notes trop longues : ${n(val('extra').length)} caractères, ${n(3000)} au plus.` });
    DATE_FIELDS.forEach((n) => {
      const v = val(n);
      if (v && !errors.some((e) => e.name === n) && !normalizeDate(v).ok) errors.push({ name: n, msg: 'Format attendu : 2024, 2024-06 ou 2024-06-15 (ou 15/06/2024).' });
    });
    const doi = t === 'journalArticle' ? normalizeDoi(val('doi')) : '';
    if (doi && !/^10\.\d{4,9}\/\S+$/.test(doi)) errors.push({ name: 'doi', msg: 'DOI invalide : il commence par « 10. » (ex. 10.1000/xyz123).' });
    const issn = val('articleIssn');
    if (t === 'journalArticle' && issn && !/^\d{4}-?\d{3}[\dXx]$/.test(issn)) errors.push({ name: 'articleIssn', msg: 'ISSN invalide : 8 chiffres, ex. 1234-5678.' });
    if (val('halId') && !parseHalId(val('halId'))) errors.push({ name: 'halId', msg: 'Identifiant HAL non reconnu (ex. hal-01234567 ou lien hal.science/hal-01234567).' });
    return errors;
  }
  function showErrors(errors) {
    clearAllErrors();
    errors.forEach(({ name, msg }) => {
      const s = errSlot(name);
      if (s) s.textContent = msg;
      const el = form.elements[name];
      if (el && el.setAttribute) { el.setAttribute('aria-invalid', 'true'); if (s) el.setAttribute('aria-describedby', s.id); }
    });
    const first = errors[0];
    const target = first.name === 'authors' ? authorsList.querySelector('input') : form.elements[first.name];
    if (target) { target.scrollIntoView({ block: 'center', behavior: 'smooth' }); target.focus({ preventScroll: true }); }
    setStatus('❌ ' + errors.length + (errors.length > 1 ? ' champs sont à corriger' : ' champ est à corriger') + ' (signalés en rouge).', 'err');
  }

  // ───────────── DOI & HAL ─────────────
  function normalizeDoi(raw) {
    return String(raw || '').trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '').trim();
  }
  function parseHalId(raw) {
    const m = String(raw || '').match(/\b((?:hal|halshs|tel|medihal|inserm|pasteur|cel|dumas|ird|cirad|emse|inria|in2p3)-\d{5,10})(?:v\d+)?\b/i);
    return m ? m[1].toLowerCase() : '';
  }
  const stripTags = (h) => {
    const d = new DOMParser().parseFromString(String(h || ''), 'text/html');
    return (d.body.textContent || '').replace(/\s+/g, ' ').trim();
  };
  const dp = (m) => {
    const p = m && m['date-parts'] && m['date-parts'][0];
    if (!p || !p[0]) return '';
    return [p[0], p[1] && String(p[1]).padStart(2, '0'), p[2] && String(p[2]).padStart(2, '0')].filter(Boolean).join('-');
  };

  async function fetchCrossref(doi) {
    const r = await fetch('https://api.crossref.org/works/' + encodeURIComponent(doi));
    if (!r.ok) throw new Error('crossref');
    const m = (await r.json()).message || {};
    let title = stripTags((m.title || [])[0]);
    const sub = stripTags((m.subtitle || [])[0]);
    if (sub && !title.toLowerCase().includes(sub.toLowerCase())) title += ' : ' + sub;
    const type = { 'journal-article': 'journalArticle', 'book-chapter': 'bookSection', 'book-section': 'bookSection', book: 'book', monograph: 'book', 'edited-book': 'book', 'reference-book': 'book', 'proceedings-article': 'conferencePaper' }[m.type] || '';
    return {
      type, title,
      authors: (m.author || []).map((a) => (a.family ? { firstName: a.given || '', lastName: a.family } : { firstName: '', lastName: a.name || '' })).filter((a) => a.firstName || a.lastName),
      container: stripTags((m['container-title'] || [])[0]),
      publisher: m.publisher || '', place: m['publisher-location'] || '',
      issn: (m.ISSN || [])[0] || '', isbn: (m.ISBN || [])[0] || '',
      volume: m.volume || '', issue: m.issue || '', pages: m.page || '',
      language: (m.language || '').slice(0, 2), abstract: stripTags(m.abstract),
      date: dp(m.issued) || dp(m['published-print']) || dp(m['published-online']),
      doi: m.DOI || doi,
    };
  }
  async function fetchOpenAlex(doi) {
    const r = await fetch('https://api.openalex.org/works/https://doi.org/' + encodeURIComponent(doi));
    if (!r.ok) throw new Error('openalex');
    const w = await r.json();
    const src = (w.primary_location && w.primary_location.source) || {};
    const type = { article: 'journalArticle', 'book-chapter': 'bookSection', book: 'book' }[w.type] || '';
    return {
      type, title: w.title || '',
      authors: (w.authorships || []).map((a) => splitName((a.author && a.author.display_name) || '')).filter((a) => a.firstName || a.lastName),
      container: src.display_name || '', publisher: src.host_organization_name || '', place: '',
      issn: src.issn_l || (src.issn || [])[0] || '', isbn: '',
      volume: (w.biblio && w.biblio.volume) || '', issue: (w.biblio && w.biblio.issue) || '',
      pages: w.biblio && w.biblio.first_page ? (w.biblio.last_page ? w.biblio.first_page + '-' + w.biblio.last_page : w.biblio.first_page) : '',
      language: (w.language || '').slice(0, 2), abstract: '',
      date: w.publication_date || (w.publication_year ? String(w.publication_year) : ''), doi,
    };
  }
  async function fetchDoiMetadata(doi) {
    try { return await fetchCrossref(doi); } catch (_) { /* repli */ }
    return fetchOpenAlex(doi);
  }

  const set = (name, v) => { if (v && form.elements[name]) form.elements[name].value = String(v); };
  $('doi-prefill').addEventListener('click', async () => {
    const doi = normalizeDoi(val('doi'));
    if (!doi) { showErrors([{ name: 'doi', msg: 'Collez d’abord un DOI.' }]); return; }
    if (!/^10\.\d{4,9}\/\S+$/.test(doi)) { showErrors([{ name: 'doi', msg: 'DOI invalide : il commence par « 10. ».' }]); return; }
    const btn = $('doi-prefill');
    btn.disabled = true; clearError('doi'); setStatus(''); doiMsg('⏳ Récupération des informations…');
    try {
      const m = await fetchDoiMetadata(doi);
      if (m.type && m.type !== 'journalArticle') {
        const nom = { conferencePaper: 'une communication : utilisez plutôt la page « Conférence »', bookSection: 'un chapitre d’ouvrage : choisissez ce type et saisissez la notice à la main', book: 'un livre : choisissez ce type et saisissez la notice à la main' }[m.type];
        doiMsg('ℹ️ Ce DOI correspond à ' + nom + '.', 'err');
        return;
      }
      set('doi', m.doi); set('title', m.title);
      set('language', ['fr', 'en', 'es', 'de', 'it', 'pt'].includes(m.language) ? m.language : '');
      if (m.abstract && !val('abstract')) set('abstract', m.abstract);
      set('articlePublication', m.container); set('articleDate', m.date); set('articleVolume', m.volume);
      set('articleIssue', m.issue); set('articlePages', m.pages); set('articleIssn', m.issn);
      set('articlePublisher', m.publisher); set('articlePlace', m.place);
      if (m.authors.length) resetAuthors(m.authors);
      clearAllErrors();
      doiMsg('✅ Informations récupérées. Vérifiez-les et complétez si besoin.', 'ok');
      runDuplicateCheck(false);
    } catch (e) {
      doiMsg('❌ Aucune information trouvée pour ce DOI. Vérifiez-le ou saisissez la notice à la main.', 'err');
    } finally { btn.disabled = false; }
  });

  // Entrée dans le champ DOI : préremplir (et non envoyer le formulaire)
  $('doi').addEventListener('input', () => { if (!$('doi-prefill').disabled) doiMsg(''); });
  $('doi').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); $('doi-prefill').click(); }
  });

  // ───────────── doublons (Zotero du labo + HAL) ─────────────
  function currentInfo() {
    const t = pubTypeSelect.value;
    const date = normalizeDate(t === 'journalArticle' ? val('articleDate') : t === 'bookSection' ? val('sectionDate') : val('date')).value || '';
    return { title: val('title'), doi: t === 'journalArticle' ? normalizeDoi(val('doi')) : '', date };
  }
  const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

  async function checkDuplicates(info) {
    const out = { zotero: [], hal: null };
    if (!info.title && !info.doi) return out;
    const jobs = [];
    jobs.push(withTimeout(fetch('/.netlify/functions/check-doublon?doi=' + encodeURIComponent(info.doi) + '&title=' + encodeURIComponent(info.title)).then((r) => (r.ok ? r.json() : null)), 12000).then((j) => {
      if (!j) return;
      out.zotero = (j.items || []).map((c) => {
        const sameDoi = info.doi && c.doi && c.doi === info.doi.toLowerCase();
        const j2 = window.HalStatus ? HalStatus.judge({ title: info.title, date: info.date }, { title: c.title, year: +c.year || 0 }) : null;
        return sameDoi || j2 ? { ...c, strength: sameDoi || j2 === 'sure' ? 'sure' : 'prob' } : null;
      }).filter(Boolean);
    }).catch(() => {}));
    if (window.HalStatus && info.title) {
      jobs.push(withTimeout(HalStatus.run([{ key: 'new', title: info.title, doi: info.doi, date: info.date, halId: '' }]), 15000).then((res) => {
        const h = res.get('new');
        if (h && ['coll', 'hal', 'prob'].includes(h.s)) out.hal = h;
      }).catch(() => {}));
    }
    await Promise.all(jobs);
    return out;
  }

  const dupBox = $('dup');
  let confirmedDup = ''; // signature de la publication pour laquelle l'utilisateur a choisi « envoyer quand même »
  const sig = (i) => (i.doi || '') + '|' + i.title.toLowerCase();
  const halText = (h, plus) => ({ coll: 'Elle est déjà sur HAL, dans la collection du laboratoire.', hal: 'Elle est déjà sur HAL, mais hors de la collection du laboratoire (le rattachement est à demander au référent HAL).', prob: 'Une notice HAL ressemble à celle-ci : à vérifier.' }[h.s]) + (plus || '') + (/^https:\/\//.test(h.url || '') ? ` <a href="${esc(h.url)}" target="_blank" rel="noopener">Voir sur HAL</a>` : '');
  let halSeen = null; // dernière réponse de HAL, rappelée sur l'écran de confirmation : { s: publication, hal }
  function renderDup(d, blocking) {
    const parts = [];
    if (d.zotero.length) {
      const all = d.zotero.every((c) => c.waiting);      // déjà envoyée, pas encore validée
      parts.push('<p class="dup-title">' + (all ? 'Une notice semblable a déjà été envoyée et attend la validation du laboratoire' : d.zotero.some((c) => c.strength === 'sure') ? 'Cette publication semble déjà déclarée dans Zotero' : 'Une notice proche existe peut-être déjà dans Zotero') + '</p><ul>' +
        d.zotero.slice(0, 5).map((c) => `<li>${/^https:\/\//.test(c.url || '') ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.title)}</a>` : esc(c.title)}${c.year ? ' (' + esc(c.year) + ')' : ''}${c.waiting ? ' : en attente de validation' : ''}</li>`).join('') + '</ul>');
    }
    if (d.hal) {
      parts.push('<p class="dup-hal">' + halText(d.hal, val('optHal') === 'yes' && d.hal.s !== 'prob' ? ' Inutile alors de demander la création d’une notice HAL.' : '') + '</p>');
    }
    if (!parts.length) { dupBox.hidden = true; dupBox.innerHTML = ''; return; }
    dupBox.innerHTML = '<div class="dup-inner" role="status">' + parts.join('') +
      (blocking ? '<div class="dup-actions"><button type="button" class="btn-secondary" id="dup-cancel">Annuler, je vérifie</button> <button type="button" class="btn-secondary strong" id="dup-go">Envoyer quand même</button></div>' : '') + '</div>';
    dupBox.hidden = false;
    if (blocking) {
      $('dup-cancel').addEventListener('click', () => { dupBox.hidden = true; setStatus(''); });
      $('dup-go').addEventListener('click', () => { confirmedDup = sig(currentInfo()); dupBox.hidden = true; form.requestSubmit(); });
    }
  }
  async function runDuplicateCheck(blocking) {
    const info = currentInfo();
    const d = await checkDuplicates(info);
    halSeen = { s: sig(info), hal: d.hal };
    renderDup(d, blocking && d.zotero.length > 0);
    return d;
  }

  // ───────────── envoi ─────────────
  function buildExtra(notes, halId, declarant, optHal, optComms, axes) {
    const lines = [];
    if (notes) lines.push(notes);
    if (halId) lines.push('HAL: ' + halId);
    lines.push('Declarant: ' + declarant);
    const block = `[DLAB]\nhal_create: ${optHal}\ncomms_publish: ${optComms}\naxes: ${axes.length ? axes.join(',') : 'none'}\n[/DLAB]`;
    return lines.join('\n') + '\n\n' + block;
  }
  const axesOf = () => ['PICMAP', 'MOPTIS', 'OCSO'].filter((a) => form.elements['axis' + a] && form.elements['axis' + a].checked);
  const keywordsOf = () => [...new Set(val('keywords').split(/[;,\n]/).map((k) => k.trim()).filter(Boolean))];

  function buildPayload() {
    const t = pubTypeSelect.value;
    const sec = t === 'bookSection', art = t === 'journalArticle';
    const language = val('language') === 'other' ? val('languageOther') : val('language');
    const doi = art ? normalizeDoi(val('doi')) : '';
    const declarant = decl.value === '__other' ? val('declarantOther') : decl.value;
    const pick = (a, b, c) => (sec ? val(b) : art ? val(c) : val(a));
    return {
      kind: 'publication', pubType: t, token: writeToken, hp: val('hp_zx7'),
      title: val('title'), authors: getAuthors(),
      date: normalizeDate(pick('date', 'sectionDate', 'articleDate')).value || pick('date', 'sectionDate', 'articleDate'),
      publisher: pick('publisher', 'sectionPublisher', 'articlePublisher'),
      place: pick('place', 'sectionPlace', 'articlePlace'),
      isbn: sec ? val('sectionIsbn') : t === 'book' ? val('isbn') : '',
      abstract: val('abstract'), language, tags: keywordsOf(),
      bookTitle: val('bookTitle'), pages: val('pages'), series: val('series'), seriesNumber: val('seriesNumber'),
      volume: val('volume'), edition: val('edition'),
      publication: val('articlePublication'), articleVolume: val('articleVolume'), articleIssue: val('articleIssue'),
      articlePages: val('articlePages'), issn: val('articleIssn').toUpperCase(), doi: art ? doi : '',
      extra: buildExtra(val('extra'), parseHalId(val('halId')), declarant, val('optHal'), val('optComms'), axesOf()),
    };
  }

  function showDone(payload, res) {
    $('done-title').textContent = payload.title;
    $('done-note').textContent = res && res.waiting ? 'Elle sera relue par le laboratoire avant d’être ajoutée à Zotero et d’apparaître dans le Suivi.' : 'Elle est enregistrée dans la base Zotero du laboratoire.';
    const link = $('done-link');
    if (res && /^https:\/\//.test(res.url || '')) { link.href = res.url; link.hidden = false; } else link.hidden = true;
    const hal = halSeen && halSeen.s === sig(currentInfo()) ? halSeen.hal : null;
    $('done-hal').hidden = !hal; $('done-hal').innerHTML = hal ? halText(hal, val('optHal') === 'yes' && hal.s !== 'prob' ? ' La création d’une notice HAL, demandée dans le formulaire, est donc inutile.' : '') : '';
    form.hidden = true;
    garde.propre();
    $('done').hidden = false;
    $('done').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('done-new').focus();
  }
  function resetForm(keepAuthors) {
    const keep = keepAuthors ? getAuthors() : null;
    const type = pubTypeSelect.value, d = decl.value, dOther = val('declarantOther');
    const axes = keepAuthors ? axesOf() : [];
    form.reset();
    pubTypeSelect.value = type; decl.value = d; $('declarantOtherWrap').hidden = decl.value !== '__other'; if (form.elements.declarantOther) form.elements.declarantOther.value = dOther;
    axes.forEach((a) => (form.elements['axis' + a].checked = true));
    syncAxes();
    $('languageOtherWrap').hidden = true;
    togglePubType(type); resetAuthors(keep); clearAllErrors(); setStatus('');
    dupBox.hidden = true; confirmedDup = ''; halSeen = null; writeToken = randomToken();
    $('done').hidden = true; form.hidden = false;
    garde.propre();
    form.elements.title.focus();
  }
  $('done-new').addEventListener('click', () => resetForm(false));
  $('done-same').addEventListener('click', () => resetForm(true));

  const label = () => { submitBtn.textContent = LabSession.waits() ? 'Envoyer au laboratoire' : 'Soumettre vers Zotero'; };
  LabSession.onchange = label; label();

  let sending = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (sending) return;
    const errors = validate();
    if (errors.length) { showErrors(errors); return; }
    sending = true; submitBtn.disabled = true; clearAllErrors();
    try {
      const info = currentInfo();
      if (confirmedDup !== sig(info)) {
        setStatus('⏳ Vérification des doublons…');
        const d = await runDuplicateCheck(true);
        if (d.zotero.length) { setStatus('⚠️ Vérifiez les notices proches signalées ci-dessus avant d’envoyer.', 'err'); dupBox.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
      }
      setStatus('⏳ Envoi en cours…');
      const payload = buildPayload();
      let r, body = '';
      try {
        const out = await LabSession.send('/.netlify/functions/zotero-create-item', payload, { box: $('session-ask'), wait: () => setStatus('') });      // direct ou salle d'attente : le serveur décide
        if (out.stopped) { setStatus('Envoi arrêté. Votre saisie est conservée.', 'err'); return; }
        ({ r, body } = out);
      } catch (_) {
        setStatus('❌ Connexion impossible. Votre saisie est conservée : réessayez dans un instant.', 'err');
        return;
      }
      let res = null;
      try { res = JSON.parse(body); } catch (_) {}
      if (r.ok && res && res.ok) { setStatus(''); showDone(payload, res); return; }
      const msg = r.ok ? 'Réponse inattendue du serveur.' : (body && body.length < 300 && !body.trim().startsWith('{') ? body : 'Erreur ' + r.status + '.');
      setStatus('❌ ' + msg + ' Votre saisie est conservée.', 'err');
    } finally {
      sending = false; submitBtn.disabled = false;
    }
  });

  // ───────────── indices dynamiques ─────────────
  const kwHint = $('kw-hint');
  const updateKw = () => {
    const n = keywordsOf().length;
    kwHint.classList.toggle('warn', val('optHal') === 'yes' && n === 0);
    kwHint.textContent = val('optHal') === 'yes' && n === 0
      ? 'Pour un dépôt HAL, des mots-clés sont attendus (3 à 8 recommandés).'
      : 'Séparés par des virgules (3 à 8 recommandés). Utiles pour le dépôt HAL.';
  };
  form.elements.keywords.addEventListener('input', updateKw);
  form.elements.optHal.addEventListener('change', updateKw);

  // ───────────── axes : état visible ─────────────
  const syncAxes = () => form.querySelectorAll('.check').forEach((l) => l.classList.toggle('is-checked', l.querySelector('input').checked));
  form.querySelectorAll('.check input').forEach((i) => i.addEventListener('change', syncAxes));
  form.addEventListener('reset', () => setTimeout(syncAxes, 0));

  // ───────────── init ─────────────
  resetAuthors();
  updateKw();
  const garde = SaisieGarde(form); // confirmation avant de quitter une saisie commencée
  // pré-remplissage depuis la page « Publications à examiner » : /publication.html?doi=10.xxxx/yyyy (article de revue)
  (function fromQuery() {
    let d = '';
    try { d = normalizeDoi(new URLSearchParams(location.search).get('doi') || ''); } catch (_) { return; }
    if (!d || d.length > 200 || !/^10\.\d{4,9}\/\S+$/.test(d)) return;
    pubTypeSelect.value = 'journalArticle'; togglePubType('journalArticle');
    form.elements.doi.value = d;
    $('doi-prefill').click();
  })();
})();
