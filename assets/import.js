// assets/import.js — page « Import par lot » (import.html)
// Charger (CSV / BibTeX / identifiants HAL) → aperçu avec doublons → import par paquets → rapport.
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
    rows = [];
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
        else { say('load-status', 'Fichier non reconnu : il faut un fichier BibTeX, le CSV du laboratoire (colonnes « type » et « titre ») ou un export HAL (colonne halId_s). Le modèle CSV est téléchargeable ci-dessus.', 'err'); return; }
      }
      if (!built || !built.length) { say('load-status', 'Aucune notice trouvée dans ce contenu.', 'err'); return; }
      if (built.length > MAX_ROWS) { say('load-status', `Fichier trop long : ${built.length} notices (${MAX_ROWS} au plus). Découpez-le en plusieurs fichiers.`, 'err'); return; }
      rows = built.map((b, i) => ({ n: i + 1, ok: b.ok, item: b.item || null, reason: b.reason || '', label: b.label || (b.item && b.item.title) || '', src: b.item ? b.item._src : '', status: '', detail: '', dupLink: '', selected: false, result: null }));
      say('load-status', 'Vérification des doublons dans Zotero…');
      await dedupe();
      say('load-status', `${rows.length} notice(s) lues${filename ? ' dans ' + filename : ''}.`, 'ok');
      renderPreview();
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
    rows.forEach((x) => { if (x.ok && x.item) { x.selected = false; x.dupLink = ''; } });
    const byDoi = new Map(), byHal = new Map(), inv = new Map();
    items.forEach((z, i) => {
      if (z.doi) byDoi.set(String(z.doi).toLowerCase(), z);
      if (z.halId) byHal.set(String(z.halId).toLowerCase(), z);
      new Set(norm(z.title).split(' ').filter((w) => w.length > 3)).forEach((w) => { (inv.get(w) || inv.set(w, []).get(w)).push(i); });
    });
    const seen = new Map();
    rows.forEach((x) => {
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
  }

  // ───────────── aperçu ─────────────
  const BADGE = { ok: ['ok', 'Prête'], warn: ['warn', 'Incomplète'], dup: ['dup', 'Doublon'], prob: ['dup', 'Doublon possible'], err: ['err', 'Non importable'] };
  function authorsText(it) { const a = (it.authors || []).map((x) => [x.lastName, x.firstName && x.firstName[0] ? x.firstName[0] + '.' : ''].filter(Boolean).join(' ')); return a.slice(0, 3).join(', ') + (a.length > 3 ? ' et al.' : ''); }
  function renderPreview() {
    $('rows').innerHTML = rows.map((x, i) => {
      const b = BADGE[x.status], it = x.item;
      const disabled = x.status === 'err';
      const link = /^https:\/\//.test(x.dupLink) ? ` <a href="${esc(x.dupLink)}" target="_blank" rel="noopener">Voir</a>` : '';
      return `<tr class="${x.selected ? '' : 'off'}" data-i="${i}">
        <td class="sel"><input type="checkbox" data-i="${i}" ${x.selected ? 'checked' : ''} ${disabled ? 'disabled' : ''} aria-label="Importer la notice ${x.n}"></td>
        <td><span class="badge ${b[0]}">${b[1]}</span></td>
        <td>${esc(it ? TYPE_LABEL[it.pubType] : '—')}</td>
        <td><div class="t-title">${esc(it ? it.title : x.label)}</div><div class="t-sub">${esc(it ? authorsText(it) : '')} <span style="opacity:.7">· ${esc(x.src || '')}</span></div></td>
        <td>${esc(it ? String(it.date).slice(0, 4) : '')}</td>
        <td class="t-detail">${esc(x.detail)}${link}</td></tr>`;
    }).join('');
    $('dup-warn').hidden = !dupFailed;
    updateCounts();
  }
  $('rows').addEventListener('change', (e) => {
    const i = e.target.dataset && e.target.dataset.i; if (i == null) return;
    rows[+i].selected = e.target.checked; e.target.closest('tr').classList.toggle('off', !e.target.checked); updateCounts();
  });
  function setSel(fn) { rows.forEach((x) => { x.selected = x.status !== 'err' && fn(x); }); renderPreview(); }
  $('sel-ready').addEventListener('click', () => setSel((x) => x.status === 'ok' || x.status === 'warn'));
  $('sel-all').addEventListener('click', () => setSel(() => true));
  $('sel-none').addEventListener('click', () => setSel(() => false));

  function updateCounts() {
    const c = { ok: 0, warn: 0, dup: 0, prob: 0, err: 0 }; rows.forEach((x) => { c[x.status]++; });
    $('chips').innerHTML =
      `<span class="chip">Lues <b>${rows.length}</b></span><span class="chip ok">Prêtes <b>${c.ok}</b></span><span class="chip warn">Incomplètes <b>${c.warn}</b></span>` +
      `<span class="chip warn">Doublons <b>${c.dup + c.prob}</b></span><span class="chip bad">Non importables <b>${c.err}</b></span>`;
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
    list.forEach((x) => { if (x.result && x.result.ok) { x.selected = false; x.status = 'dup'; x.detail = 'Importée à l’instant.'; x.dupLink = x.result.url || ''; } });
    renderPreview();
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
    rows = []; lastList = []; $('file').value = ''; $('paste').value = ''; say('load-status', ''); say('go-status', '');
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
