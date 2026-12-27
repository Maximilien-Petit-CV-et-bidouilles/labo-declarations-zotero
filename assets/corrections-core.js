/* Page « Corrections proposées » : prénoms à compléter et rapprochement avec Crossref.
   Fonctions pures, testables hors navigateur, sauf crossref() qui interroge https://api.crossref.org.
   Principe : on ne propose que ce qui concorde ; dans le doute, rien. */
(function (root) {
  'use strict';
  const CC = typeof module !== 'undefined' && module.exports ? require('./collab-core.js') : root.CollabCore;
  const norm = CC.norm, words = (v) => norm(v).split(' ').filter(Boolean);
  const yearOf = (it) => +((String(it.date || '').match(/(19|20)\d\d/) || [0])[0]);
  const isAuthor = (c) => c && (!c.creatorType || c.creatorType === 'author');

  // « J. » → true ; « W. Gregory » → false (le prénom usuel est donné)
  function abbreviated(first) {
    const t = String(first || '').trim().replace(/(\p{Lu})\p{Ll}\./gu, '$1.');      // « J.-Ph. », « Ch. »
    return !!t && /^\p{L}\.?$/u.test(t.split(/[\s-]+/)[0]) && !t.split(/[\s.-]+/).some((w) => w.length > 1);
  }
  // « B. L. » + « Bérangère » → « Bérangère L. » ; « J.-P. » + « Jean-Pierre » → « Jean-Pierre » ; '' si incompatible
  function expand(from, given) {
    const ini = String(from || '').split(/[\s.-]+/).filter(Boolean), g = String(given || '').trim().replace(/\s+/g, ' '), gw = g.split(/[\s-]+/);
    if (!abbreviated(from) || !g || abbreviated(g) || gw[0].replace(/\./g, '').length < 2) return '';
    const n = Math.min(ini.length, gw.length);
    for (let i = 0; i < n; i++) if (!norm(gw[i]).startsWith(norm(ini[i]))) return '';
    return ini.length > gw.length ? g + ' ' + ini.slice(gw.length).map((x) => (x.length > 1 ? x : x.toUpperCase()) + '.').join(' ') : g;
  }
  // prénom d'un chercheur « Prénom Nom », sachant le nom de famille de la signature
  function givenOf(researcher, last) {
    for (const full of [researcher.nom].concat(researcher.variantes || [])) {
      const w = String(full || '').trim().split(/\s+/);
      for (let n = 1; n < w.length; n++) if (norm(w.slice(n).join(' ')) === norm(last)) return w.slice(0, n).join(' ');
    }
    return '';
  }
  // → [{ i, last, from, to, source }] ; matcher = CollabCore.creatorMatcher(researchers), rec = notice Crossref concordante (facultatif)
  function firstNames(it, researchers, matcher, rec) {
    const out = [];
    (it.creators || []).forEach((c, i) => {
      if (!c || !c.lastName || !abbreviated(c.firstName)) return;
      const id = matcher(c); let to = id >= 0 ? expand(c.firstName, givenOf(researchers[id], c.lastName)) : '', source = 'liste des chercheurs';
      if (!to && rec) {
        const same = rec.authors.filter((a) => norm(a.family) === norm(c.lastName) && expand(c.firstName, a.given));
        if (same.length === 1) { to = expand(c.firstName, same[0].given); source = 'Crossref'; }
      }
      if (to) out.push({ i, last: c.lastName, from: c.firstName, to, source });
    });
    return out;
  }

  // ── Crossref ──
  const strip = (h) => String(h || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&(lt|gt|nbsp|quot|#\d+);/g, ' ').replace(/\s+/g, ' ').trim();
  function record(m) {
    const t = (m.title || []).map(strip).filter(Boolean), sub = strip((m.subtitle || [])[0]);
    const years = ['issued', 'published-print', 'published-online'].map((k) => m[k] && m[k]['date-parts'] && m[k]['date-parts'][0] && +m[k]['date-parts'][0][0]).filter(Boolean);
    return { doi: String(m.DOI || ''), type: m.type || '', titles: t.concat(sub ? t.map((x) => x + ' : ' + sub) : []), title: [t[0], sub].filter(Boolean).join(' : '), years,
      journal: strip((m['container-title'] || [])[0]), publisher: strip(m.publisher), issn: (m.ISSN || []).slice(0, 2).join(', '), isbn: (m.ISBN || [])[0] || '', volume: strip(m.volume), issue: strip(m.issue), pages: strip(m.page),
      authors: ((m.author || []).length ? m.author : m.editor || []).filter((a) => a.family).map((a) => ({ given: strip(a.given), family: strip(a.family) })) };
  }
  // Même titre (ou même titre sans son sous-titre), à la casse, aux accents et à la ponctuation près
  const titleKey = (t) => norm(t).replace(/^\d{1,2} (?=\p{L})/u, '');
  function sameTitle(a, rec) {
    const k = titleKey(a); if (!k) return false;
    return rec.titles.some((t) => { const o = titleKey(t); if (o === k) return true;
      const [s, l] = o.length < k.length ? [o, k] : [k, o]; return s.split(' ').length >= 5 && l.startsWith(s + ' '); });
  }
  const KINDS = { journalArticle: ['journal-article'], book: ['book', 'monograph', 'edited-book', 'reference-book'], bookSection: ['book-chapter', 'book-section'] };
  function sameWork(it, rec) {
    const y = yearOf(it), first = (it.creators || []).find(isAuthor);
    if (!(KINDS[it.itemType] || KINDS.journalArticle).includes(rec.type) || !sameTitle(it.title, rec) || !y || !rec.years.some((v) => Math.abs(v - y) <= 1) || !first) return false;
    const mine = words([first.firstName, first.lastName, first.name].filter(Boolean).join(' '));
    return rec.authors.some((a) => { const f = words(a.family); return f.length && f.every((w) => mine.includes(w)); });
  }
  // Un seul DOI concordant, sinon celui de la même revue, sinon rien
  function pick(it, recs) {
    let ok = recs.filter((r) => /^10\.\d{4,9}\/\S+$/.test(r.doi) && sameWork(it, r));
    if (ok.length > 1) ok = ok.filter((r) => norm(r.journal) === norm(it.publicationTitle));
    return ok.length === 1 ? ok[0] : null;
  }
  // champs vides de l'article que la notice Crossref sait remplir
  function biblio(it, rec) {
    const out = {};
    ['volume', 'issue', 'pages'].forEach((f) => { const v = rec[f]; if (!String(it[f] || '').trim() && v && v.length <= 40 && /^[\p{L}\p{N} .,:()\/–-]+$/u.test(v)) out[f] = v; });
    return out;
  }
  const needsLookup = (it) => it.itemType === 'journalArticle' && CC.doiClean(it.doi)
    && (['volume', 'issue', 'pages'].some((f) => !String(it[f] || '').trim()) || (it.creators || []).some((c) => c && c.lastName && abbreviated(c.firstName)));
  const needsSearch = (it) => it.itemType === 'journalArticle' && !String(it.doi || '').trim() && words(it.title).length >= 3 && (it.creators || []).some(isAuthor);

  const BASE = 'https://api.crossref.org/works?', SELECT = 'DOI,type,title,subtitle,issued,published-print,published-online,container-title,volume,issue,page,author,editor,publisher,ISSN,ISBN';
  function plan(items) {
    const look = items.filter(needsLookup), jobs = [];
    const dois = [...new Set(look.map((it) => CC.doiClean(it.doi).toLowerCase()))].filter((d) => !/[,\s]/.test(d));   // la virgule sépare les filtres
    for (let i = 0; i < dois.length; i += 20) jobs.push({ dois: dois.slice(i, i + 20) });
    items.filter(needsSearch).forEach((it) => jobs.push({ it }));
    return { look, jobs };
  }
  function urlOf(job) {
    if (job.dois) return BASE + new URLSearchParams({ filter: job.dois.map((d) => 'doi:' + d).join(','), rows: String(job.dois.length), select: SELECT });
    const a = job.it.creators.find(isAuthor);
    return BASE + new URLSearchParams({ 'query.bibliographic': (job.it.title + ' ' + (yearOf(job.it) || '')).slice(0, 300), 'query.author': a.lastName || a.name || '', rows: '5', select: SELECT });
  }
  // Crossref accepte une recherche à la fois et une par seconde : requêtes l'une après l'autre, espacées.
  // o.stop() : vrai si l'utilisateur renonce → [ liste de notices | null (sans réponse) ] dans l'ordre des demandes
  async function run(jobs, onStep, o) {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms)), gap = o && o.gap != null ? o.gap : 1200, out = []; let down = 0;
    for (let n = 0; n < jobs.length; n++) {
      if (o && o.stop && o.stop()) break;
      if (onStep) onStep(n, jobs.length);
      if (n) await wait(gap);
      let list = null;
      for (let t = 0; t < 2 && !list; t++) {
        try {
          const r = await fetch(urlOf(jobs[n]), { signal: AbortSignal.timeout(20000) });
          if (r.ok) list = (((await r.json()).message || {}).items || []).map(record);
          else if (r.status !== 429 && r.status < 500) break;
        } catch (_) { /* réseau : un second essai */ }
        if (!list && !t) await wait(gap * 4);
      }
      out.push(list); down = list ? 0 : down + 1;
      if (down >= 3) break;                            // service indisponible : on n'insiste pas
    }
    while (out.length < jobs.length) out.push(null);
    return out;
  }
  // → { recs: Map(clé → notice concordante), found: Set(clés dont le DOI est une trouvaille), mismatch, failed }
  async function crossref(items, onStep, o) {
    const { look, jobs } = plan(items), recs = new Map(), found = new Set(), byDoi = new Map();
    const taken = new Set(items.map((it) => CC.doiClean(it.doi).toLowerCase()).filter(Boolean));
    const lists = await run(jobs, onStep, o), failed = lists.filter((l) => !l).length;
    lists.forEach((list, n) => {
      if (!list) return;
      if (jobs[n].dois) list.forEach((r) => byDoi.set(r.doi.toLowerCase(), r));
      else { const r = pick(jobs[n].it, list); if (r && !taken.has(r.doi.toLowerCase())) { recs.set(jobs[n].it.key, r); found.add(jobs[n].it.key); } }
    });
    // deux notices pour un même DOI trouvé : on ne tranche pas
    const n = new Map(); found.forEach((k) => { const d = recs.get(k).doi.toLowerCase(); n.set(d, (n.get(d) || 0) + 1); });
    [...found].forEach((k) => { if (n.get(recs.get(k).doi.toLowerCase()) > 1) { found.delete(k); recs.delete(k); } });
    let mismatch = 0;
    look.forEach((it) => { const r = byDoi.get(CC.doiClean(it.doi).toLowerCase()); if (!r) return; if (sameTitle(it.title, r)) recs.set(it.key, r); else mismatch++; });
    return { recs, found, mismatch, failed };
  }

  // ── Publications lues dans un CV (page Import) ──
  // items : [{ key, itemType, title, date, doi, publicationTitle, creators }] → { recs: Map(clé → notice), mismatch: Set(clés dont le DOI mène ailleurs), failed: Set(clés sans réponse) }
  async function identify(items, onStep, o) {
    const jobs = [], recs = new Map(), mismatch = new Set(), failed = new Set(), withDoi = items.filter((it) => CC.doiClean(it.doi) && !/[,\s]/.test(CC.doiClean(it.doi)));
    for (let i = 0; i < withDoi.length; i += 20) { const part = withDoi.slice(i, i + 20); jobs.push({ part, dois: [...new Set(part.map((it) => CC.doiClean(it.doi).toLowerCase()))] }); }
    items.filter((it) => !CC.doiClean(it.doi) && KINDS[it.itemType] && words(it.title).length && (it.creators || []).some(isAuthor)).forEach((it) => jobs.push({ it }));
    (await run(jobs, onStep, o)).forEach((list, n) => {
      const j = jobs[n]; if (!list) { (j.part || [j.it]).forEach((it) => failed.add(it.key)); return; }
      if (j.it) { const r = pick(j.it, list); if (r) recs.set(j.it.key, r); return; }
      const by = new Map(list.map((r) => [r.doi.toLowerCase(), r]));
      j.part.forEach((it) => { const r = by.get(CC.doiClean(it.doi).toLowerCase()); if (r) { if (sameTitle(it.title, r)) recs.set(it.key, r); else mismatch.add(it.key); } });
    });
    return { recs, mismatch, failed };
  }
  // Complète une notice d'import avec une notice trouvée ; ce que dit le CV est gardé. → libellés de ce qui a été ajouté
  function enrich(item, rec, researchers, matcher) {
    const added = [], fill = (f, v, lab) => { if (v && !String(item[f] || '').trim()) { item[f] = String(v); if (lab) added.push(lab); } }, art = item.pubType === 'journalArticle';
    fill('doi', rec.doi, 'DOI'); fill('halId', rec.halId); fill('issn', art && rec.issn, 'ISSN'); fill('isbn', !art && rec.isbn, 'ISBN');
    // « 203 » lu seul dans le CV : volume ou numéro, la notice trouvée tranche
    const lone = !item.articleIssue ? item.articleVolume : !item.articleVolume ? item.articleIssue : '';
    if (art && lone && [rec.volume, rec.issue].includes(lone) && rec.volume !== rec.issue) { item.articleVolume = rec.volume === lone ? lone : ''; item.articleIssue = rec.issue === lone ? lone : ''; }
    if (art) { fill('publication', rec.journal, 'revue'); fill('articleVolume', rec.volume, 'volume'); fill('articleIssue', rec.issue, 'numéro'); fill('articlePages', rec.pages, 'pages'); if (item.articlePages) item.pages = item.articlePages; }
    else { fill('publisher', rec.publisher, 'éditeur'); if (item.pubType === 'bookSection') { fill('bookTitle', rec.journal, 'ouvrage'); fill('pages', rec.pages, 'pages'); } }
    fill('abstract', rec.abstract, 'résumé'); fill('language', rec.language); if (!(item.tags || []).length && (rec.tags || []).length) item.tags = rec.tags.slice(0, 30);
    const all = (rec.authors || []).filter((a) => a.family);
    if (item._others && all.length > item.authors.length) { item.authors = all.map((a) => ({ firstName: a.given, lastName: a.family })); item._others = false; added.push('auteurs'); }
    const names = firstNames({ creators: item.authors.map((a) => ({ ...a, creatorType: 'author' })) }, researchers, matcher, rec);
    names.forEach((n) => { item.authors[n.i].firstName = n.to; }); if (names.length) added.push('prénoms');
    return added;
  }

  const api = { abbreviated, expand, givenOf, firstNames, record, sameTitle, sameWork, pick, biblio, plan, urlOf, crossref, identify, enrich };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CorrectionsCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
