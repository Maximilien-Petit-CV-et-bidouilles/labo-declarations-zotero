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
  const SECTIONS = [['presentation', 'Présentation'], ['titles', 'Titres et fonctions'], ['degrees', 'Principaux diplômes'], ['publications', 'Productions principales en recherche'], ['teaching', 'Investissement pédagogique et diffusion de la connaissance']];
  const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

  // ───────────── état et enregistrement automatique ─────────────
  const state = { nameManual: false, who: '', whoOther: '', name: '', contact: '', showIds: true, yearMin: '', yearMax: '', sort: 'date_desc', types: ['journalArticle', 'book', 'bookSection', 'conferencePaper'], authorLimit: 0, withEditor: false, texts: {}, excluded: {} };
  const TEXT_KEYS = ['presentation', 'titles', 'degrees', 'teaching'];
  let ITEMS = null, loadError = '';

  function loadState() {
    try {
      const raw = localStorage.getItem(LS);
      if (raw) { Object.assign(state, JSON.parse(raw)); return; }
      // reprise de l'ancienne version (textes Markdown et nom/contact)
      const md = JSON.parse(localStorage.getItem(OLD_MD) || 'null'), inl = JSON.parse(localStorage.getItem(OLD_INLINE) || 'null');
      if (md) TEXT_KEYS.forEach((k) => { if (typeof md['cv.' + k] === 'string') state.texts[k] = md['cv.' + k]; });
      if (inl) { if (typeof inl.name === 'string' && inl.name !== 'Nom Prénom') state.name = inl.name; if (typeof inl.contact === 'string' && !/^Email ·/.test(inl.contact)) state.contact = inl.contact; }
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
  LAB.forEach((c) => whoSel.insertAdjacentHTML('beforeend', `<option value="${esc(c.nom)}">${esc(c.nom)}</option>`));
  whoSel.insertAdjacentHTML('beforeend', '<option value="__other">Autre personne (saisie libre)</option>');

  const currentName = () => (state.who === '__other' ? state.whoOther : state.who).trim();
  const currentRecord = () => LAB.find((c) => c.nom === state.who) || null;

  // un auteur Zotero correspond si le nom de famille est identique et que le prénom est identique ou réduit à une initiale
  function matcher(fullName) {
    const full = norm(fullName);
    return (c) => {
      if (!full) return false;
      const last = norm(c.lastName), first = norm(c.firstName);
      if (!last) {
        // nom en un seul champ : « Prénom Nom » ou « Nom Prénom »
        const own = norm(c.name), tk = full.split(' ');
        if (!own) return false;
        for (let k = 0; k < tk.length; k++) if (tk.slice(k).concat(tk.slice(0, k)).join(' ') === own) return true;
        return false;
      }
      if (!(' ' + full).endsWith(' ' + last)) return false;
      const mineFirst = full.slice(0, full.length - last.length).trim();
      if (!mineFirst || !first) return true;
      if (mineFirst === first) return true;
      const a = mineFirst.replace(/ /g, ''), b = first.replace(/ /g, '');
      if (a === b) return true;
      return (first.length === 1 && first === mineFirst[0]) || (mineFirst.length === 1 && mineFirst === first[0]);
    };
  }

  // ───────────── données de publications ─────────────
  const year = (it) => { const m = String(it.date || '').match(/\b(19|20)\d\d\b/); return m ? +m[0] : 0; };
  const fullDate = (s) => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}` : ''; };
  const creatorName = (c) => [c.lastName, c.firstName].map((x) => String(x || '').trim()).filter(Boolean).join(' ') || String(c.name || '').trim();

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
      const asEditor = !asAuthor && state.withEditor && cs.some((c) => c.creatorType === 'editor' && isMe(c));
      if (!asAuthor && !asEditor) return;
      const y = year(it);
      if (y && ((Number.isFinite(minY) && y < minY) || (Number.isFinite(maxY) && y > maxY))) return;
      out.push({ it, role: asAuthor ? 'author' : 'editor', isMe });
    });
    out.sort((a, b) => {
      if (state.sort === 'title_asc') return String(a.it.title || '').localeCompare(String(b.it.title || ''), 'fr', { sensitivity: 'base' });
      const d = String(b.it.date || '').localeCompare(String(a.it.date || ''));
      return state.sort === 'date_asc' ? -d : d;
    });
    return out;
  }

  // ───────────── citation : suite de morceaux {t, i, b, href} ─────────────
  function citation(p) {
    const it = p.it, R = [], add = (t, o) => { if (t) R.push(Object.assign({ t: String(t) }, o || {})); };
    const wanted = p.role === 'editor' ? ['editor'] : ['author', 'presenter'];
    const cs = (it.creators || []).filter((c) => wanted.includes(c.creatorType));
    const lim = +state.authorLimit || 0;
    let shown = cs, cut = false;
    if (lim && cs.length > lim) {
      cut = true; shown = cs.slice(0, lim);
      if (!shown.some(p.isMe)) { const me = cs.find(p.isMe); if (me) shown = cs.slice(0, lim - 1).concat([me]); }
    }
    shown.forEach((c, k) => { add((k ? ', ' : '') + creatorName(c), p.isMe(c) ? { b: true } : null); });
    if (cut) add(' et al.');
    if (p.role === 'editor') add(' (dir.)');
    const y = year(it); add(y ? ` (${y}). ` : '. ');
    const T = String(it.title || '').trim();
    const sep = (s) => (/[.?!]$/.test(s) ? ' ' : '. ');
    if (it.itemType === 'book') add(T + sep(T), { i: true }); else add(T + sep(T));
    const bits = (arr) => arr.filter(Boolean).join(', ');
    const tex = it.tex || {};
    if (it.itemType === 'journalArticle') {
      const s = bits([null, it.volume && 'vol. ' + it.volume, it.issue && 'n° ' + it.issue, it.pages && 'pp. ' + it.pages]);
      if (it.publicationTitle) { add(it.publicationTitle, { i: true }); add(s ? ', ' + s + '. ' : '. '); } else if (s) add(s + '. ');
    } else if (it.itemType === 'book') {
      const s = bits([it.place, it.publisher, it.isbn && 'ISBN ' + it.isbn]); if (s) add(s + '. ');
    } else if (it.itemType === 'bookSection') {
      if (it.bookTitle) { add('Dans : '); add(it.bookTitle, { i: true }); add(', '); }
      const s = bits([it.place, it.publisher, it.pages && 'pp. ' + it.pages]); if (s) add(s + '. '); else if (it.bookTitle) { R[R.length - 1].t = '. '; }
    } else if (it.itemType === 'conferencePaper') {
      const when = fullDate(tex['x-conferencestartdate']) || fullDate(it.date);
      if (it.conferenceName) { add(it.conferenceName, { i: true }); add(', '); }
      const s = bits([it.place, when, it.pages && 'pp. ' + it.pages]); if (s) add(s + '. ');
      else if (it.conferenceName) R[R.length - 1].t = '. ';
    }
    if (it.doi) { add('DOI : '); add(it.doi, { href: 'https://doi.org/' + it.doi }); add('. '); }
    if (it.halId) { add('HAL : '); add(it.halId, { href: 'https://hal.science/' + it.halId }); add('.'); }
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
  function blocksHtml(bl) {
    let h = '', inList = false;
    bl.forEach((b) => { if (b.k === 'li') { if (!inList) { h += '<ul>'; inList = true; } h += `<li>${esc(b.t)}</li>`; } else { if (inList) { h += '</ul>'; inList = false; } h += `<p>${esc(b.t)}</p>`; } });
    return h + (inList ? '</ul>' : '');
  }

  // ───────────── identifiants ─────────────
  function idLinks() {
    const rec = currentRecord(); if (!rec || !state.showIds) return [];
    return [['IdRef', 'idref'], ['ORCID', 'orcid'], ['IdHAL', 'idhal'], ['HAL', 'hal'], ['Google Scholar', 'scholar'], ['Cairn', 'cairn']].filter(([, k]) => isHttps(rec[k])).map(([l, k]) => ({ label: l, url: rec[k] }));
  }

  // ───────────── affichage ─────────────
  function selected() { const ex = new Set(state.excluded[currentName()] || []); return myPublications().filter((p) => !ex.has(p.it.key)); }

  function renderCv() {
    const name = (state.name || currentName()).trim();
    const ids = idLinks();
    let h = `<h2 class="cv-name">${esc(name || 'Nom Prénom')}</h2>`;
    if (state.contact.trim()) h += `<p class="cv-contact">${esc(state.contact.trim())}</p>`;
    if (ids.length) h += '<p class="cv-ids">' + ids.map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.label)}</a>`).join(' · ') + '</p>';
    SECTIONS.forEach(([key, title]) => {
      if (key === 'publications') {
        const sel = selected();
        h += `<h3>${esc(title)}</h3>`;
        h += sel.length ? '<ol>' + sel.map((p) => `<li>${runsHtml(citation(p))}</li>`).join('') + '</ol>' : `<p class="empty">${currentName() ? 'Aucune publication sélectionnée.' : 'Choisissez un chercheur pour charger ses publications.'}</p>`;
      } else {
        const bl = textBlocks(state.texts[key]);
        if (bl.length) h += `<h3>${esc(title)}</h3>` + blocksHtml(bl);
      }
    });
    $('cv').innerHTML = h;
  }

  function renderPubs() {
    const ul = $('pubSel'), st = $('pub-status');
    $('pub-reload').hidden = !loadError;
    if (loadError) { st.className = 'status err'; st.textContent = loadError; ul.hidden = true; return; }
    if (!currentName()) { st.className = 'status'; st.textContent = 'Choisissez un chercheur.'; ul.hidden = true; return; }
    if (!ITEMS) { st.className = 'status'; st.textContent = 'Chargement des publications…'; ul.hidden = true; return; }
    const mine = myPublications(), ex = new Set(state.excluded[currentName()] || []);
    const on = mine.filter((p) => !ex.has(p.it.key)).length;
    st.className = 'status ' + (mine.length ? 'ok' : '');
    st.textContent = mine.length ? `${on} publication(s) sur ${mine.length} retenue(s) dans le CV.` : 'Aucune publication trouvée pour ce nom avec ces filtres.';
    ul.hidden = !mine.length;
    ul.innerHTML = mine.map((p, i) => `<li class="${ex.has(p.it.key) ? 'off' : ''}"><input type="checkbox" id="p${i}" data-key="${esc(p.it.key)}" ${ex.has(p.it.key) ? '' : 'checked'}><label for="p${i}" style="margin:0;font-weight:400;text-transform:none;letter-spacing:0;font-size:.88rem;cursor:pointer">${p.role === 'editor' ? '<span class="role-tag">Direction d’ouvrage</span> ' : ''}${runsHtml(citation(p))}</label></li>`).join('');
  }
  function refresh() { renderPubs(); renderCv(); }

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
    $('whoOther').value = state.whoOther; $('cvName').value = state.name; $('cvContact').value = state.contact; $('showIds').checked = !!state.showIds;
    $('yearMin').value = state.yearMin; $('yearMax').value = state.yearMax; $('sortMode').value = state.sort; $('authorLimit').value = String(state.authorLimit || 0); $('withEditor').checked = !!state.withEditor;
    document.querySelectorAll('input[name=type]').forEach((i) => { i.checked = state.types.includes(i.value); });
    TEXT_KEYS.forEach((k) => { $('t-' + k).value = state.texts[k] || ''; });
  }

  whoSel.addEventListener('change', () => {
    state.who = whoSel.value; $('whoOtherWrap').hidden = state.who !== '__other';
    if (!state.nameManual) { state.name = currentName(); $('cvName').value = state.name; }
    save(); refresh();
  });
  $('whoOther').addEventListener('input', () => { state.whoOther = $('whoOther').value; if (!state.nameManual) { state.name = currentName(); $('cvName').value = state.name; } save(); refresh(); });
  $('cvName').addEventListener('input', () => { state.name = $('cvName').value; state.nameManual = state.name.trim() !== '' && state.name.trim() !== currentName(); save(); renderCv(); });
  $('cvContact').addEventListener('input', () => { state.contact = $('cvContact').value; save(); renderCv(); });
  $('showIds').addEventListener('change', () => { state.showIds = $('showIds').checked; save(); renderCv(); });
  ['yearMin', 'yearMax'].forEach((id) => $(id).addEventListener('input', () => { state[id] = $(id).value.trim(); save(); refresh(); }));
  $('sortMode').addEventListener('change', () => { state.sort = $('sortMode').value; save(); refresh(); });
  $('authorLimit').addEventListener('change', () => { state.authorLimit = +$('authorLimit').value || 0; save(); refresh(); });
  $('withEditor').addEventListener('change', () => { state.withEditor = $('withEditor').checked; save(); refresh(); });
  document.querySelectorAll('input[name=type]').forEach((i) => i.addEventListener('change', () => { state.types = [...document.querySelectorAll('input[name=type]:checked')].map((x) => x.value); save(); refresh(); }));
  TEXT_KEYS.forEach((k) => $('t-' + k).addEventListener('input', () => { state.texts[k] = $('t-' + k).value; save(); renderCv(); }));
  $('pub-reload').addEventListener('click', loadItems);

  $('pubSel').addEventListener('change', (e) => {
    const key = e.target.dataset && e.target.dataset.key; if (!key) return;
    const n = currentName(), set = new Set(state.excluded[n] || []);
    if (e.target.checked) set.delete(key); else set.add(key);
    state.excluded[n] = [...set]; save(); refresh();
  });
  $('pub-all').addEventListener('click', () => { state.excluded[currentName()] = []; save(); refresh(); });
  $('pub-none').addEventListener('click', () => { state.excluded[currentName()] = myPublications().map((p) => p.it.key); save(); refresh(); });

  // ───────────── fichier de textes ─────────────
  function download(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
  const fileBase = () => (norm(state.name || currentName()).replace(/ /g, '-') || 'cv');
  $('txt-save').addEventListener('click', () => {
    download('textes-cv-' + fileBase() + '.json', new Blob([JSON.stringify({ cv: 'larequoi', texts: state.texts, name: state.name, contact: state.contact }, null, 2)], { type: 'application/json' }));
    $('txt-status').className = 'status ok'; $('txt-status').textContent = 'Fichier enregistré.';
  });
  $('txt-load').addEventListener('click', () => $('txt-file').click());
  $('txt-file').addEventListener('change', async () => {
    const f = $('txt-file').files[0]; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!d || d.cv !== 'larequoi' || typeof d.texts !== 'object') throw new Error('fichier non reconnu');
      TEXT_KEYS.forEach((k) => { state.texts[k] = typeof d.texts[k] === 'string' ? d.texts[k] : ''; });
      if (typeof d.name === 'string' && d.name) state.name = d.name;
      if (typeof d.contact === 'string') state.contact = d.contact;
      save(); toForm(); renderCv();
      $('txt-status').className = 'status ok'; $('txt-status').textContent = 'Textes chargés.';
    } catch (e) { $('txt-status').className = 'status err'; $('txt-status').textContent = 'Fichier illisible : ' + e.message; }
    $('txt-file').value = '';
  });

  // ───────────── impression / Word ─────────────
  $('print').addEventListener('click', () => {
    const old = document.title; document.title = 'CV ' + (state.name || currentName() || '');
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
      await loadDocx();
      const { Document, Packer, Paragraph, TextRun, HeadingLevel, ExternalHyperlink } = window.docx;
      const kids = [], name = (state.name || currentName() || 'CV').trim();
      const toRuns = (R) => R.map((r) => (r.href && isHttps(r.href)
        ? new ExternalHyperlink({ link: r.href, children: [new TextRun({ text: r.t, italics: !!r.i, bold: !!r.b, color: '1F4E9A', underline: {} })] })
        : new TextRun({ text: r.t, italics: !!r.i, bold: !!r.b })));
      kids.push(new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: name })] }));
      if (state.contact.trim()) kids.push(new Paragraph({ children: [new TextRun({ text: state.contact.trim() })] }));
      const ids = idLinks();
      if (ids.length) { const ch = []; ids.forEach((x, k) => { if (k) ch.push(new TextRun({ text: ' · ' })); ch.push(new ExternalHyperlink({ link: x.url, children: [new TextRun({ text: x.label, color: '1F4E9A', underline: {} })] })); }); kids.push(new Paragraph({ children: ch, spacing: { after: 120 } })); }
      SECTIONS.forEach(([key, title]) => {
        if (key === 'publications') {
          const sel = selected(); if (!sel.length) return;
          kids.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: title })], spacing: { before: 240, after: 120 } }));
          sel.forEach((p) => kids.push(new Paragraph({ children: toRuns(citation(p)), bullet: { level: 0 }, spacing: { after: 100 } })));
        } else {
          const bl = textBlocks(state.texts[key]); if (!bl.length) return;
          kids.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: title })], spacing: { before: 240, after: 120 } }));
          bl.forEach((b) => kids.push(new Paragraph({ children: [new TextRun({ text: b.t })], bullet: b.k === 'li' ? { level: 0 } : undefined, spacing: { after: 100 } })));
        }
      });
      const blob = await Packer.toBlob(new Document({ title: 'CV ' + name, sections: [{ children: kids }] }));
      download('cv-' + fileBase() + '.docx', blob);
      st.className = 'status ok'; st.textContent = 'Fichier Word généré.';
    } catch (e) { st.className = 'status err'; st.textContent = 'Export Word impossible : ' + (e && e.message ? e.message : e); }
  });

  // ───────────── démarrage ─────────────
  loadState(); toForm(); refresh();
  loadItems();
})();
