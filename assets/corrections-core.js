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
    const t = String(first || '').trim();
    return !!t && /^\p{L}\.?$/u.test(t.split(/[\s-]+/)[0]) && !t.split(/[\s.-]+/).some((w) => w.length > 1);
  }
  // « B. L. » + « Bérangère » → « Bérangère L. » ; « J.-P. » + « Jean-Pierre » → « Jean-Pierre » ; '' si incompatible
  function expand(from, given) {
    const ini = String(from || '').split(/[\s.-]+/).filter(Boolean), g = String(given || '').trim().replace(/\s+/g, ' '), gw = g.split(/[\s-]+/);
    if (!abbreviated(from) || !g || abbreviated(g) || gw[0].replace(/\./g, '').length < 2) return '';
    const n = Math.min(ini.length, gw.length);
    for (let i = 0; i < n; i++) if (norm(gw[i])[0] !== norm(ini[i])[0]) return '';
    return ini.length > gw.length ? g + ' ' + ini.slice(gw.length).map((x) => x.toUpperCase() + '.').join(' ') : g;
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
      journal: strip((m['container-title'] || [])[0]), volume: strip(m.volume), issue: strip(m.issue), pages: strip(m.page),
      authors: (m.author || []).filter((a) => a.family).map((a) => ({ given: strip(a.given), family: strip(a.family) })) };
  }
  // Même titre (ou même titre sans son sous-titre), à la casse, aux accents et à la ponctuation près
  const titleKey = (t) => norm(t).replace(/^\d{1,2} (?=\p{L})/u, '');
  function sameTitle(a, rec) {
    const k = titleKey(a); if (!k) return false;
    return rec.titles.some((t) => { const o = titleKey(t); if (o === k) return true;
      const [s, l] = o.length < k.length ? [o, k] : [k, o]; return s.split(' ').length >= 5 && l.startsWith(s + ' '); });
  }
  function sameWork(it, rec) {
    const y = yearOf(it), first = (it.creators || []).find(isAuthor);
    if (rec.type !== 'journal-article' || !sameTitle(it.title, rec) || !y || !rec.years.some((v) => Math.abs(v - y) <= 1) || !first) return false;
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

  const BASE = 'https://api.crossref.org/works?', SELECT = 'DOI,type,title,subtitle,issued,published-print,published-online,container-title,volume,issue,page,author';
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
  // → { recs: Map(clé → notice concordante), found: Set(clés dont le DOI est une trouvaille), mismatch, failed }
  async function crossref(items, onStep, o) {
    const { look, jobs } = plan(items), wait = (ms) => new Promise((r) => setTimeout(r, ms)), gap = o && o.gap != null ? o.gap : 1200;
    const recs = new Map(), found = new Set(), byDoi = new Map(); let failed = 0, down = 0;
    const taken = new Set(items.map((it) => CC.doiClean(it.doi).toLowerCase()).filter(Boolean));
    for (let n = 0; n < jobs.length; n++) {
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
      if (!list) { failed++; if (++down >= 3) { failed += jobs.length - n - 1; break; } continue; }   // service indisponible : on n'insiste pas
      down = 0;
      if (jobs[n].dois) list.forEach((r) => byDoi.set(r.doi.toLowerCase(), r));
      else { const r = pick(jobs[n].it, list); if (r && !taken.has(r.doi.toLowerCase())) { recs.set(jobs[n].it.key, r); found.add(jobs[n].it.key); } }
    }
    // deux notices pour un même DOI trouvé : on ne tranche pas
    const n = new Map(); found.forEach((k) => { const d = recs.get(k).doi.toLowerCase(); n.set(d, (n.get(d) || 0) + 1); });
    [...found].forEach((k) => { if (n.get(recs.get(k).doi.toLowerCase()) > 1) { found.delete(k); recs.delete(k); } });
    let mismatch = 0;
    look.forEach((it) => { const r = byDoi.get(CC.doiClean(it.doi).toLowerCase()); if (!r) return; if (sameTitle(it.title, r)) recs.set(it.key, r); else mismatch++; });
    return { recs, found, mismatch, failed };
  }

  const api = { abbreviated, expand, givenOf, firstNames, record, sameTitle, sameWork, pick, biblio, plan, urlOf, crossref };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CorrectionsCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
