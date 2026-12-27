// assets/conference.js — page « Déclarer une communication » (conference.html)
// Crée une notice Zotero « conferencePaper » avec toutes les métadonnées exigées par HAL / X2HAL :
//  - champs Zotero : titre, auteurs, nom de la manifestation, lieu « Ville, Pays », date de début, langue, résumé, mots-clés
//  - champ Extra : Declarant, bloc [DLAB], puis lignes « tex.x-… » (convention Better BibTeX, lues aussi par l'export du site)
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const form = $('conf-form');
  const submitBtn = form.querySelector('button[type="submit"]');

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
  let writeToken = randomToken();

  function setStatus(message, kind) {
    const el = $('pub-status');
    el.textContent = message || '';
    el.className = 'status' + (kind === 'ok' ? ' ok' : kind === 'err' ? ' err' : '');
  }

  // ───────────── dates ─────────────
  // Renvoie AAAA-MM-JJ si la date est complète et valide (accepte aussi JJ/MM/AAAA), sinon ''
  function fullDate(raw) {
    const v = String(raw || '').trim();
    let y, m, d, x;
    if ((x = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) { y = +x[1]; m = +x[2]; d = +x[3]; }
    else if ((x = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) { d = +x[1]; m = +x[2]; y = +x[3]; }
    else return '';
    if (y < 1900 || y > new Date().getFullYear() + 2) return '';
    const t = new Date(y, m - 1, d);
    if (t.getFullYear() !== y || t.getMonth() !== m - 1 || t.getDate() !== d) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return y + '-' + pad(m) + '-' + pad(d);
  }

  // ───────────── noms & auteurs ─────────────
  const PARTICLES = new Set(['de', 'du', 'des', 'del', 'della', 'di', 'da', 'dos', 'van', 'von', 'der', 'den', 'la', 'le', 'el', 'al', 'bin', 'ben', "d'", 'ter', 'ten']);
  function splitName(full) {
    const t = String(full || '').trim().replace(/\s+/g, ' ').split(' ');
    if (t.length === 1) return { firstName: '', lastName: t[0] };
    let i = t.length - 1;
    while (i > 1 && PARTICLES.has(t[i - 1].toLowerCase())) i--;
    return { firstName: t.slice(0, i).join(' '), lastName: t.slice(i).join(' ') };
  }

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
      if (authorsList.children.length === 1) row.querySelectorAll('input').forEach((i) => (i.value = ''));
      else row.remove();
    } else if (b.dataset.act === 'up' && row.previousElementSibling) authorsList.insertBefore(row, row.previousElementSibling);
    else if (b.dataset.act === 'down' && row.nextElementSibling) authorsList.insertBefore(row.nextElementSibling, row);
    relabelAuthors();
    clearError('authors');
  });
  authorsList.addEventListener('input', () => { clearError('authors'); relabelAuthors(); });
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

  function parseAuthorList(text) {
    const t = String(text || '').trim();
    if (!t) return [];
    let parts;
    if (/[;\n]/.test(t)) parts = t.split(/;|\n/);
    else parts = t.split(/\s+(?:and|et|&)\s+/i).flatMap((p) => p.split(/,(?=\s*[A-ZÀ-Ý])/));
    parts = parts.map((p) => p.trim()).filter(Boolean);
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
    resetAuthors(getAuthors().concat(list));
    $('paste-authors').value = '';
    $('paste-wrap').open = false;
    clearError('authors');
  });

  // Membres du laboratoire + déclarant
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
    const empty = [...authorsList.querySelectorAll('.author-row')].find((r) => [...r.querySelectorAll('input')].every((i) => !i.value.trim()));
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

  // ───────────── pays (ISO 3166-1, noms en français ; la valeur du choix est le code ISO) ─────────────
  const ISO = ('AF ZA AL DZ DE AD AO AG SA AR AM AU AT AZ BS BH BD BB BE BZ BJ BT BY MM BO BA BW BR BN BG BF BI KH CM CA CV CL CN CY CO KM CG CD KR KP CR CI HR CU DK DJ DM EG AE EC ER ES EE SZ US ET FJ FI FR GA GM GE GH GR GD GT GN GW GQ GY HT HN HU IN ID IQ IR IE IS IL IT JM JP JO KZ KE KG KI KW LA LS LV LB LR LY LI LT LU MK MG MY MW MV ML MT MA MH MU MR MX FM MD MC MN ME MZ NA NR NP NI NE NG NO NZ OM UG UZ PK PW PS PA PG PY NL PE PH PL PT QA CF DO CZ RO GB RU RW KN LC VC WS SM ST SN RS SC SL SG SK SI SB SO SD SS LK SE CH SR SY TJ TW TZ TD TH TL TG TO TT TN TM TR TV UA UY VU VA VE VN YE ZM ZW HK MO XK ' +
    // territoires et collectivités (outre-mer français, etc.)
    'GP MQ GF RE YT NC PF PM WF BL MF PR GU VI AS MP AW AI BM KY FK FO GI GL GG JE IM MS PN SH TC VG CW SX BQ AX NU NF CK TK').split(' ');
  // noms plus simples que ceux du navigateur, plus proches des usages et du référentiel de HAL
  const NAME_FIX = { MM: 'Myanmar', CD: 'République démocratique du Congo', CG: 'Congo', PS: 'Palestine', HK: 'Hong Kong', MO: 'Macao', VA: 'Vatican', CZ: 'Tchéquie', TL: 'Timor-Leste' };
  const countrySel = form.elements.country;
  const countryByCode = {};
  (function fillCountries() {
    let names;
    try { names = new Intl.DisplayNames(['fr'], { type: 'region' }); } catch (_) { names = null; }
    const list = [];
    ISO.forEach((c) => {
      let n = NAME_FIX[c] || '';
      if (!n) { try { n = names ? names.of(c) : ''; } catch (_) { n = ''; } }
      n = String(n || '').replace(/\s*\(.*?\)\s*/g, ' ').replace(/’/g, "'").replace(/\s+/g, ' ').trim();
      if (n && n !== c) { countryByCode[c] = n; list.push({ c, n }); }
    });
    list.sort((a, b) => a.n.localeCompare(b.n, 'fr'));
    const fr = list.filter((x) => x.c === 'FR'), rest = list.filter((x) => x.c !== 'FR');
    fr.concat(rest).forEach((x) => countrySel.insertAdjacentHTML('beforeend', `<option value="${x.c}">${esc(x.n)}</option>`));
  })();

  // ───────────── affichages conditionnels ─────────────
  $('language').addEventListener('change', () => { $('languageOtherWrap').hidden = $('language').value !== 'other'; });
  form.elements.proceedings.addEventListener('change', () => { $('proc-fields').hidden = val('proceedings') !== 'Yes'; });

  // ───────────── estimation carbone du déplacement (facultative, informative) ─────────────
  const carbonOut = $('carbon-out');
  let carbonData = null, carbonLoading = null, lastCarbon = null;
  function loadCarbonData() {
    if (carbonData) return Promise.resolve(carbonData);
    if (!carbonLoading) {
      carbonLoading = fetch('/assets/carbon-villes.json').then((r) => { if (!r.ok) throw new Error('http'); return r.json(); })
        .then((d) => (carbonData = d)).catch(() => { carbonLoading = null; return null; });
    }
    return carbonLoading;
  }
  function currentCarbon() {
    if (!carbonData || !val('city') || !val('country')) return null;
    return CarbonCore.estimate({ data: carbonData, country: val('country'), city: val('city'), mode: val('travelMode'), persons: val('travelPersons') });
  }
  const modeLabel = (m) => (CarbonCore.MODES[m] || m).toLowerCase();
  async function renderCarbon() {
    if (!val('city') || !val('country')) { lastCarbon = null; carbonOut.textContent = 'Renseignez la ville et le pays pour obtenir une estimation.'; return; }
    if (!carbonData) { carbonOut.textContent = 'Calcul en cours…'; await loadCarbonData(); }
    if (!carbonData) { lastCarbon = null; carbonOut.textContent = 'Estimation indisponible pour le moment.'; return; }
    const e = lastCarbon = currentCarbon();
    if (!e) { carbonOut.textContent = 'Lieu non reconnu : pas d’estimation.'; return; }
    const F = CarbonCore.format, who = e.persons > 1 ? e.persons + ' personnes' : '1 personne';
    let t;
    if (e.impossible) t = 'Trajet de ' + e.km.toLocaleString('fr-FR') + '\u202fkm : ' + ({ train: 'le train', voiture: 'la voiture', commun: 'le bus ou l’autocar' }[e.mode] || 'ce mode') + ' n’est pas envisageable pour cette destination. Choisissez l’avion, ou « Je ne sais pas encore ».';
    else if (e.mode === 'aucun') t = 'Participation à distance : aucune émission de déplacement.';
    else {
      const trip = 'Trajet Guyancourt → ' + (e.approx ? e.place.replace(/(^|\s)\S/g, (m) => m.toUpperCase()) : val('city')) + ' : environ ' + e.km.toLocaleString('fr-FR') + '\u202fkm à vol d’oiseau. ';
      if (e.range) t = trip + 'Estimation aller-retour pour ' + who + ' : entre ' + F(e.kg) + ' (' + modeLabel(e.minMode) + ') et ' + F(e.kgMax) + ' (' + modeLabel(e.maxMode) + '). Choisissez le mode de transport pour affiner.';
      else t = trip + 'Estimation aller-retour pour ' + who + ' (' + modeLabel(e.mode === 'inconnu' ? e.suggested : e.mode) + ') : ' + F(e.kg) + '.';
      if (e.approx) t += ' Ville non trouvée : position approchée (capitale du pays).';
    }
    carbonOut.textContent = t;
  }
  let carbonTimer = null;
  const queueCarbon = () => { clearTimeout(carbonTimer); carbonTimer = setTimeout(renderCarbon, 250); };
  ['city', 'country', 'travelMode', 'travelPersons'].forEach((n) => {
    form.elements[n].addEventListener('input', queueCarbon);
    form.elements[n].addEventListener('change', queueCarbon);
  });

  // ───────────── validation en ligne ─────────────
  const REQUIRED = [
    ['title', 'Le titre est obligatoire.'],
    ['conferenceName', 'Le nom de la manifestation est obligatoire.'],
    ['city', 'La ville est obligatoire.'],
    ['country', 'Le pays est obligatoire.'],
    ['startDate', 'La date de début est obligatoire.'],
    ['language', 'Choisissez la langue de la communication.'],
    ['audience', 'Choisissez le public de la manifestation.'],
    ['peer', 'Répondez à cette question.'],
    ['invited', 'Répondez à cette question.'],
    ['proceedings', 'Répondez à cette question.'],
    ['declarant', 'Indiquez qui déclare cette communication.'],
    ['optHal', 'Répondez à cette question.'],
    ['optComms', 'Répondez à cette question.'],
  ];

  function errSlot(name) {
    let s = document.getElementById('err-' + name);
    if (s) return s;
    const target = name === 'authors' ? $('authors-wrap') : form.elements[name] && form.elements[name].closest('label');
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

  function parseHalId(raw) {
    const m = String(raw || '').match(/\b((?:hal|halshs|tel|medihal|inserm|pasteur|cel|dumas|ird|cirad|emse|inria|in2p3)-\d{5,10})(?:v\d+)?\b/i);
    return m ? m[1].toLowerCase() : '';
  }

  function validate() {
    const errors = [];
    REQUIRED.forEach(([n, msg]) => { if (!val(n)) errors.push({ name: n, msg }); });
    if (val('language') === 'other' && !/^[a-z]{2}$/i.test(val('languageOther')) ) errors.push({ name: 'languageOther', msg: 'Indiquez le code de la langue sur 2 lettres (ex. nl).' });
    if (decl.value === '__other' && !val('declarantOther')) errors.push({ name: 'declarantOther', msg: 'Indiquez votre nom.' });
    if (!getAuthors().some((a) => a.lastName)) errors.push({ name: 'authors', msg: 'Renseignez au moins un auteur avec son nom.' });
    // jamais de coupure silencieuse : on prévient avant l'envoi (mêmes limites que le serveur)
    const n = (x) => x.toLocaleString('fr-FR');
    if (val('title').length > 500) errors.push({ name: 'title', msg: `Titre trop long : ${n(val('title').length)} caractères, 500 au plus.` });
    if (val('abstract').length > 10000) errors.push({ name: 'abstract', msg: `Résumé trop long : ${n(val('abstract').length)} caractères, ${n(10000)} au plus.` });
    if (getAuthors().length > 200) errors.push({ name: 'authors', msg: `Trop d’auteurs : ${getAuthors().length}, 200 au plus.` });
    if (val('extra').length > 3000) errors.push({ name: 'extra', msg: `Notes trop longues : ${n(val('extra').length)} caractères, ${n(3000)} au plus.` });
    const sd = fullDate(val('startDate')), ed = fullDate(val('endDate'));
    if (val('startDate') && !errors.some((e) => e.name === 'startDate') && !sd) errors.push({ name: 'startDate', msg: 'Date invalide : choisissez-la dans le calendrier (jour, mois et année).' });
    if (val('endDate') && !ed) errors.push({ name: 'endDate', msg: 'Date invalide : choisissez-la dans le calendrier (jour, mois et année).' });
    if (sd && ed && ed < sd) errors.push({ name: 'endDate', msg: 'La date de fin est antérieure à la date de début.' });
    if (val('halId') && !parseHalId(val('halId'))) errors.push({ name: 'halId', msg: 'Identifiant HAL non reconnu (ex. hal-01234567 ou lien hal.science/hal-01234567).' });
    // ordre d'apparition dans la page
    const order = [...form.elements].map((e) => e.name).filter(Boolean);
    errors.sort((a, b) => (a.name === 'authors' ? order.indexOf('title') + 0.5 : order.indexOf(a.name)) - (b.name === 'authors' ? order.indexOf('title') + 0.5 : order.indexOf(b.name)));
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

  // ───────────── doublons (Zotero du labo + HAL) ─────────────
  const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
  const currentInfo = () => ({ title: val('title'), doi: '', date: fullDate(val('startDate')) });

  async function checkDuplicates(info) {
    const out = { zotero: [], hal: null };
    if (!info.title) return out;
    const jobs = [];
    jobs.push(withTimeout(fetch('/.netlify/functions/check-doublon?doi=&type=conferencePaper&title=' + encodeURIComponent(info.title)).then((r) => (r.ok ? r.json() : null)), 12000).then((j) => {
      if (!j) return;
      out.zotero = (j.items || []).map((c) => {
        const j2 = window.HalStatus ? HalStatus.judge({ title: info.title, date: info.date }, { title: c.title, year: +c.year || 0 }) : null;
        return j2 ? { ...c, strength: j2 === 'sure' ? 'sure' : 'prob' } : null;
      }).filter(Boolean);
    }).catch(() => {}));
    if (window.HalStatus) {
      jobs.push(withTimeout(HalStatus.run([{ key: 'new', title: info.title, doi: '', date: info.date, halId: '' }]), 15000).then((res) => {
        const h = res.get('new');
        if (h && ['coll', 'hal', 'prob'].includes(h.s)) out.hal = h;
      }).catch(() => {}));
    }
    await Promise.all(jobs);
    return out;
  }

  const dupBox = $('dup');
  let confirmedDup = '';
  const sig = (i) => i.title.toLowerCase();
  function renderDup(d, blocking) {
    const parts = [];
    if (d.zotero.length) {
      parts.push('<p class="dup-title">' + (d.zotero.some((c) => c.strength === 'sure') ? 'Cette communication semble déjà déclarée dans Zotero' : 'Une notice proche existe peut-être déjà dans Zotero') + '</p><ul>' +
        d.zotero.slice(0, 5).map((c) => `<li>${/^https:\/\//.test(c.url || '') ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.title)}</a>` : esc(c.title)}${c.year ? ' (' + esc(c.year) + ')' : ''}</li>`).join('') + '</ul>');
    }
    if (d.hal) {
      // La recherche HAL ne distingue pas le type de document : simple mention, jamais bloquante
      const l = { coll: 'Un document de même titre figure déjà dans la collection du laboratoire sur HAL (il peut s’agir de l’article tiré de cette communication).', hal: 'Un document de même titre existe sur HAL, hors de la collection du laboratoire (il peut s’agir de l’article tiré de cette communication).', prob: 'Un document HAL a un titre proche : à vérifier (il peut s’agir de l’article tiré de cette communication).' }[d.hal.s];
      parts.push('<p class="dup-hal">' + l + (/^https:\/\//.test(d.hal.url || '') ? ` <a href="${esc(d.hal.url)}" target="_blank" rel="noopener">Voir sur HAL</a>` : '') + '</p>');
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
    const d = await checkDuplicates(currentInfo());
    renderDup(d, blocking && d.zotero.length > 0);
    return d;
  }

  // ───────────── envoi ─────────────
  const axesOf = () => ['PICMAP', 'MOPTIS', 'OCSO'].filter((a) => form.elements['axis' + a] && form.elements['axis' + a].checked);
  const keywordsOf = () => [...new Set(val('keywords').split(/[;,\n]/).map((k) => k.trim()).filter(Boolean))].slice(0, 30);

  // Extra : notes, HAL, Declarant, bloc [DLAB], puis lignes tex.x-… (noms X2HAL / Better BibTeX)
  function buildExtra(c) {
    const lines = [];
    if (c.notes) lines.push(c.notes);
    if (c.halId) lines.push('HAL: ' + c.halId);
    lines.push('Declarant: ' + c.declarant);
    const carbon = CarbonCore.dlabLines(c.carbon).map((l) => '\n' + l).join('');
    const block = `[DLAB]\nhal_create: ${c.optHal}\ncomms_publish: ${c.optComms}\naxes: ${c.axes.length ? c.axes.join(',') : 'none'}${carbon}\n[/DLAB]`;
    const tex = [
      ['tex.x-conferencestartdate', c.startDate],
      ['tex.x-conferenceenddate', c.endDate],
      ['tex.x-audience', c.audience],
      ['tex.x-peerreviewing', c.peer],
      ['tex.x-invitedcommunication', c.invited],
      ['tex.x-proceedings', c.proceedings],
      ['tex.x-country', c.country === 'XK' ? '' : c.country], // XK (Kosovo) n'est pas dans l'ISO 3166-1 officiel
      ['tex.x-language', c.language],
    ].filter(([, v]) => v).map(([k, v]) => k + ': ' + v);
    return lines.join('\n') + '\n\n' + block + '\n\n' + tex.join('\n');
  }

  function buildPayload() {
    const language = (val('language') === 'other' ? val('languageOther') : val('language')).toLowerCase();
    const declarant = decl.value === '__other' ? val('declarantOther') : decl.value;
    const startDate = fullDate(val('startDate'));
    const endDate = fullDate(val('endDate'));
    const proc = val('proceedings') === 'Yes';
    const conferenceName = val('conferenceName');
    return {
      kind: 'publication', pubType: 'conferencePaper', token: writeToken, hp: val('hp_zx7'),
      title: val('title'), authors: getAuthors(),
      conferenceName,
      proceedingsTitle: conferenceName, // Better BibTeX exporte ce champ en « booktitle », attendu par X2HAL
      place: val('city') + ', ' + (countryByCode[val('country')] || val('country')),
      date: startDate,
      language,
      abstract: val('abstract'), tags: keywordsOf(),
      publisher: proc ? val('publisher') : '', pages: proc ? val('pages') : '',
      extra: buildExtra({
        notes: val('extra'), halId: parseHalId(val('halId')), declarant,
        optHal: val('optHal'), optComms: val('optComms'), axes: axesOf(),
        carbon: currentCarbon(), startDate, endDate, country: val('country'), audience: val('audience'), peer: val('peer'), invited: val('invited'), proceedings: val('proceedings'), language,
      }),
    };
  }

  function showDone(payload, res) {
    $('done-title').textContent = payload.title;
    const link = $('done-link');
    if (res && /^https:\/\//.test(res.url || '')) { link.href = res.url; link.hidden = false; } else link.hidden = true;
    form.hidden = true;
    $('done').hidden = false;
    $('done').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('done-new').focus();
  }
  const syncAxes = () => form.querySelectorAll('.check').forEach((l) => l.classList.toggle('is-checked', l.querySelector('input').checked));
  function resetForm(keepAuthors) {
    const keep = keepAuthors ? getAuthors() : null;
    const d = decl.value, dOther = val('declarantOther');
    const axes = keepAuthors ? axesOf() : [];
    const keepPlace = keepAuthors ? { conf: val('conferenceName'), city: val('city'), country: val('country'), s: val('startDate'), e: val('endDate'), a: val('audience'), l: val('language'), lo: val('languageOther') } : null;
    form.reset();
    decl.value = d; $('declarantOtherWrap').hidden = decl.value !== '__other'; if (form.elements.declarantOther) form.elements.declarantOther.value = dOther;
    axes.forEach((a) => (form.elements['axis' + a].checked = true));
    if (keepPlace) {
      form.elements.conferenceName.value = keepPlace.conf; form.elements.city.value = keepPlace.city; form.elements.country.value = keepPlace.country;
      form.elements.startDate.value = keepPlace.s; form.elements.endDate.value = keepPlace.e; form.elements.audience.value = keepPlace.a;
      form.elements.language.value = keepPlace.l; form.elements.languageOther.value = keepPlace.lo;
    }
    syncAxes(); renderCarbon();
    $('languageOtherWrap').hidden = val('language') !== 'other';
    $('proc-fields').hidden = true;
    resetAuthors(keep); clearAllErrors(); setStatus('');
    dupBox.hidden = true; confirmedDup = ''; writeToken = randomToken();
    $('done').hidden = true; form.hidden = false;
    form.elements.title.focus();
    updateKw();
  }
  $('done-new').addEventListener('click', () => resetForm(false));
  $('done-same').addEventListener('click', () => resetForm(true));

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
      if (val("city") && val("country")) await loadCarbonData();
      const payload = buildPayload();
      let r, body = '';
      try {
        r = await fetch('/.netlify/functions/zotero-create-item', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        body = await r.text();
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
  function updateKw() {
    const n = keywordsOf().length;
    kwHint.classList.toggle('warn', val('optHal') === 'yes' && n === 0);
    kwHint.textContent = val('optHal') === 'yes' && n === 0
      ? 'Pour un dépôt HAL, des mots-clés sont attendus (3 à 8 recommandés).'
      : 'Séparés par des virgules (3 à 8 recommandés). Utiles pour le dépôt HAL.';
  }
  form.elements.keywords.addEventListener('input', updateKw);
  form.elements.optHal.addEventListener('change', updateKw);

  form.querySelectorAll('.check input').forEach((i) => i.addEventListener('change', syncAxes));
  form.addEventListener('reset', () => setTimeout(syncAxes, 0));

  resetAuthors();
  updateKw();
})();
