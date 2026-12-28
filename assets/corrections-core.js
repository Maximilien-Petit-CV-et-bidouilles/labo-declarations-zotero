/* Page « Corrections proposées » : prénoms à compléter et rapprochement avec Crossref.
   Fonctions pures, testables hors navigateur, sauf crossref() et identify() (https://api.crossref.org) et openalex() (https://api.openalex.org).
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
  // Livre dont le catalogue colle le sous-titre au titre (« Le phénomène X, essai sur… ») : la ponctuation marque la fin du titre. Un tome n'est pas un sous-titre.
  function gluedTitle(a, rec) {
    const k = titleKey(a); if (rec.type !== 'book' || k.split(' ').filter((w) => w.length > 2).length < 2) return false;
    return rec.titles.some((t) => [...t.matchAll(/\s*[,:;.]\s+/g)].some((m) => titleKey(t.slice(0, m.index)) === k && !/^(?:tomes?|vol(?:ume)?s?|t|parties?|livre|n)\b\.?\s*[°\divxlc]/i.test(t.slice(m.index + m[0].length))));
  }
  // la notice a le même titre, au sous-titre près : celui du CV est gardé
  const sameMainTitle = (a, rec) => rec.type === 'book' && (titleKey(rec.titles[0]) === titleKey(a) || gluedTitle(a, rec));
  const bookTitle = (it, rec) => sameTitle(it.title, rec) || (it.itemType === 'book' && gluedTitle(it.title, rec));
  const KINDS = { journalArticle: ['journal-article'], book: ['book', 'monograph', 'edited-book', 'reference-book'], bookSection: ['book-chapter', 'book-section'] };
  function sameWork(it, rec) {
    const y = yearOf(it), first = (it.creators || []).find(isAuthor);
    if (!(KINDS[it.itemType] || KINDS.journalArticle).includes(rec.type) || !bookTitle(it, rec) || !y || !rec.years.some((v) => Math.abs(v - y) <= 1) || !first) return false;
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
  // o.stop() : vrai si l'utilisateur renonce ; o.got(liste, n) : appelé à chaque réponse → [ liste de notices | null (sans réponse) ] dans l'ordre des demandes
  async function run(jobs, onStep, o) {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms)), gap = o && o.gap != null ? o.gap : 1200, out = []; let down = 0, last = 0;
    for (let n = 0; n < jobs.length; n++) {
      if (o && o.stop && o.stop()) break;
      if (onStep) onStep(n, jobs.length);
      if (n) await wait(Math.max(0, gap - (Date.now() - last)));      // une par seconde, comptée de départ à départ
      last = Date.now();
      let list = null;
      for (let t = 0; t < 2 && !list; t++) {
        try {
          const r = await fetch(urlOf(jobs[n]), { signal: AbortSignal.timeout(20000) });
          if (r.ok) list = (((await r.json()).message || {}).items || []).map(record);
          else if (r.status !== 429 && r.status < 500) break;
        } catch (_) { /* réseau : un second essai */ }
        if (!list && !t) { await wait(gap * 4); last = Date.now(); }
      }
      out.push(list); if (o && o.got) o.got(list, n); down = list ? 0 : down + 1;
      if (down >= 3) break;                            // service indisponible : on n'insiste pas
    }
    while (out.length < jobs.length) { out.push(null); if (o && o.got) o.got(null, out.length - 1); }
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
  // items : [{ key, itemType, title, date, doi, publicationTitle, creators }] → { recs: Map(clé → notice), close: Map(clé → notices proches), mismatch: Set(clés dont le DOI mène ailleurs), failed: Set(clés sans réponse) }
  // o.each(clé) : appelé dès que le résultat d'une publication est connu
  async function identify(items, onStep, o) {
    const jobs = [], recs = new Map(), close = new Map(), mismatch = new Set(), failed = new Set(), withDoi = items.filter((it) => CC.doiClean(it.doi) && !/[,\s]/.test(CC.doiClean(it.doi)));
    for (let i = 0; i < withDoi.length; i += 20) { const part = withDoi.slice(i, i + 20); jobs.push({ part, dois: [...new Set(part.map((it) => CC.doiClean(it.doi).toLowerCase()))] }); }
    items.filter((it) => !CC.doiClean(it.doi) && KINDS[it.itemType] && words(it.title).length && (it.creators || []).some(isAuthor)).forEach((it) => jobs.push({ it }));
    const got = (list, n) => {
      const j = jobs[n]; if (!list) { (j.part || [j.it]).forEach((it) => failed.add(it.key)); return; }
      if (j.it) { const r = pick(j.it, list); if (r) recs.set(j.it.key, r); else close.set(j.it.key, near(j.it, list)); return; }
      const by = new Map(list.map((r) => [r.doi.toLowerCase(), r]));
      j.part.forEach((it) => { const r = by.get(CC.doiClean(it.doi).toLowerCase()); if (r) { if (sameTitle(it.title, r)) recs.set(it.key, r); else mismatch.add(it.key); } });
    };
    const asked = new Set(jobs.flatMap((j) => (j.part || [j.it]).map((it) => it.key)));
    await run(jobs, onStep, { ...o, got: (list, n) => { got(list, n); if (o && o.each) (jobs[n].part || [jobs[n].it]).forEach((it) => o.each(it.key, { recs, close, mismatch, failed })); } });
    if (o && o.each) items.filter((it) => !asked.has(it.key)).forEach((it) => o.each(it.key, { recs, close, mismatch, failed }));      // rien à demander (sans auteur, par exemple)
    return { recs, close, mismatch, failed };
  }

  // ── Seconde chance : notices proches, OpenAlex, livres (BnF, Sudoc) ──
  const sig = (t) => new Set(titleKey(t).split(' ').filter((w) => w.length > 2));
  // Ressemblance d'une notice trouvée avec la ligne du CV, de 0 à 1,2 ; 0 si elle n'est pas présentable (autre auteur, autre époque, titre éloigné)
  function closeness(it, rec) {
    const people = (it.creators || []).filter((c) => isAuthor(c) && (c.lastName || c.name)).map((c) => words(c.lastName || c.name)), a = sig(it.title), y = yearOf(it);
    const isBook = KINDS.book.includes(rec.type); if ((it.itemType === 'book') !== isBook) return 0;      // le compte rendu d'un livre porte souvent son titre et le nom de son auteur
    if (!a.size || !rec.authors.length || !people.some((p) => rec.authors.some((x) => { const f = words(x.family); return f.length && (f.every((w) => p.includes(w)) || p.every((w) => f.includes(w))); }))) return 0;
    const gap = y && rec.years.length ? Math.min(...rec.years.map((v) => Math.abs(v - y))) : 2, same = isBook && bookTitle(it, rec);
    if (gap > 3) return same ? 0.6 - 0.001 * Math.min(gap, 100) : 0;      // même livre, autre édition : à proposer, après les notices plus proches
    const dice = Math.max(same ? 0.9 : 0, ...rec.titles.map((t) => { const b = sig(t); if (!b.size) return 0; const n = [...a].filter((w) => b.has(w)).length, small = Math.min(a.size, b.size); return n / small >= 0.8 && small >= 3 ? Math.max(0.6, 2 * n / (a.size + b.size)) : 2 * n / (a.size + b.size); }));
    return dice < 0.55 ? 0 : dice + (gap ? -0.05 * gap : 0.2);
  }
  // Les plus proches d'abord, sans répétition
  const idOf = (r) => (r.doi || String(r.isbn || '').replace(/\W/g, '') || norm(r.title) + '|' + r.years[0]).toLowerCase();
  function near(it, recs, max) {
    const seen = new Set();
    return recs.map((r) => [closeness(it, r), r]).filter((x) => x[0]).sort((a, b) => b[0] - a[0]).map((x) => x[1]).filter((r) => { const k = idOf(r); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, max || 3);
  }
  // Plusieurs notices d'un même livre, la même année (tirages, avec ou sans sous-titre, coquille dans le sous-titre) → une seule, sans l'ISBN ni ce sur quoi elles se contredisent ; null si ce sont des œuvres différentes (« tome 1 », « tome 2 »)
  function oneBook(it, recs) {
    const t = recs.map((r) => titleKey(r.title)), long = t.reduce((a, b) => (b.length > a.length ? b : a), '');
    const nums = (k) => k.split(' ').filter((w) => /^(?:\d+\p{L}{0,3}|[ivx]+)$/u.test(w)).join(' '), rest = (k) => new Set(k.split(' ').slice(titleKey(it.title).split(' ').length));
    const alike = (k) => { if ((long + ' ').startsWith(k + ' ')) return true; const a = rest(k), b = rest(long), n = [...a].filter((w) => b.has(w)).length; return a.size + b.size > 0 && 2 * n / (a.size + b.size) >= 0.8; };
    if (!recs.every((r, i) => r.type === 'book' && !r.doi && r.years.includes(yearOf(it)) && nums(t[i]) === nums(long) && alike(t[i]))) return null;
    const same = (f) => (recs.every((r) => norm(r[f]) === norm(recs[0][f])) ? recs[0][f] : '');
    return { ...recs[0], isbn: '', publisher: same('publisher'), place: same('place'), edition: same('edition') };
  }
  // Notice sûre parmi les réponses d'un autre service : une seule œuvre concordante (même année d'abord), sinon rien
  function sure(it, recs) {
    const seen = new Set(); let ok = recs.filter((r) => sameWork(it, r)).filter((r) => { const k = idOf(r); if (seen.has(k)) return false; seen.add(k); return true; });
    if (ok.length > 1) { const same = ok.filter((r) => r.years.includes(yearOf(it))); if (same.length) ok = same; }
    if (ok.length > 1 && it.publicationTitle) ok = ok.filter((r) => norm(r.journal) === norm(it.publicationTitle));
    return ok.length === 1 ? ok[0] : ok.length ? oneBook(it, ok) : null;
  }

  // OpenAlex → même forme que record() ; null si le type ne nous intéresse pas. Une archive (HAL…) n'est pas une revue.
  const OA_TYPE = { article: 'journal-article', review: 'journal-article', editorial: 'journal-article', letter: 'journal-article', book: 'book', 'book-chapter': 'book-chapter' };
  function fromOpenalex(w) {
    const type = OA_TYPE[w && w.type], title = strip(w && (w.title || w.display_name)); if (!type || !title) return null;
    const src = (w.primary_location && w.primary_location.source) || {}, b = w.biblio || {}, mag = type === 'journal-article' && src.type === 'journal', id = String(w.id || '').replace(/^https?:\/\/openalex\.org\//, '');
    const span = [b.first_page, b.last_page].map(strip).filter(Boolean);
    return { source: 'OpenAlex', doi: CC.doiClean(w.doi) || '', type, titles: [title], title, years: [+w.publication_year].filter(Boolean), journal: mag ? strip(src.display_name) : '', publisher: '', issn: mag ? (src.issn || []).slice(0, 2).join(', ') : '', isbn: '',
      volume: strip(b.volume), issue: strip(b.issue), pages: [...new Set(span)].join('-'), url: /^W\d{1,12}$/.test(id) ? 'https://openalex.org/' + id : '',
      authors: (w.authorships || []).map((a) => strip(a && a.author && a.author.display_name)).filter(Boolean).slice(0, 60).map((n) => { const p = n.split(' '); return { given: p.slice(0, -1).join(' '), family: p[p.length - 1] }; }) };
  }
  // début du titre, sans ponctuation : un sous-titre écrit autrement ne doit pas faire échouer la recherche
  function lead(title) {
    const t = String(title || '').replace(/\s+/g, ' ').trim(), head = t.split(/\s*[:?!.;]\s+/)[0];
    return (words(head).length >= 4 ? head : t).replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').slice(0, 10).join(' ');
  }
  function openalexUrl(it) {
    const y = yearOf(it);
    return 'https://api.openalex.org/works?' + new URLSearchParams({ filter: ['title.search:' + lead(it.title)].concat(y ? [`from_publication_date:${y - 2}-01-01`, `to_publication_date:${y + 2}-12-31`] : []).join(','), 'per-page': '10',
      select: 'id,doi,title,display_name,publication_year,type,authorships,primary_location,biblio' });
  }
  // → { recs, close, failed } comme identify(). Sans clé, OpenAlex offre un petit nombre de recherches par jour et par adresse IP : au premier refus, on s'arrête.
  async function openalex(items, onStep, o) {
    const recs = new Map(), close = new Map(), failed = new Set(), quota = (o && o.quota) || {};      // quota.off : refus déjà reçu, partagé entre deux appels
    const tell = (it) => { if (o && o.each) o.each(it.key, { recs, close, failed }); };
    for (let i = 0; i < items.length; i += 5) {
      const part = items.slice(i, i + 5);
      if (quota.off || (o && o.stop && o.stop())) { part.forEach((it) => { failed.add(it.key); tell(it); }); continue; }
      if (onStep) onStep(i, items.length);
      await Promise.all(part.map(async (it) => {
        try {
          const r = await fetch(openalexUrl(it), { signal: AbortSignal.timeout(12000) });
          if (!r.ok) { quota.off = quota.off || [401, 403, 409, 429].includes(r.status); throw new Error('openalex ' + r.status); }
          const list = ((await r.json()).results || []).map(fromOpenalex).filter(Boolean), s = sure(it, list);
          if (s) recs.set(it.key, s); else close.set(it.key, near(it, list));
        } catch (_) { failed.add(it.key); }
        tell(it);
      }));
    }
    return { recs, close, failed };
  }
  // Livre renvoyé par la fonction « livres » (BnF, Sudoc) → même forme que record()
  const fromBook = (b) => ({ source: b.source, doi: '', type: 'book', titles: [b.title, b.sub && b.title + ' : ' + b.sub].filter(Boolean), title: [b.title, b.sub].filter(Boolean).join(' : '), years: [b.year].filter(Boolean), journal: '', publisher: b.publisher || '', place: b.place || '', edition: b.edition || '', issn: '', isbn: b.isbn || '',
    volume: '', issue: '', pages: '', url: b.url || '', authors: (b.authors || []).map((a) => ({ given: a.given || '', family: a.family || '' })).filter((a) => a.family) });

  // ── Communications d'un même colloque ──
  const CONF_STOP = new Set('conference conferences colloque colloques congres journee journees etude etudes recherche symposium workshop seminaire rencontres annual annuel annuelle meeting international internationale internationaux internationales national nationale of the for and on in at de des du la le les et sur en au aux edition actes proceedings'.split(' '));
  const confWords = (n) => words(n).filter((w) => w.length > 1 && !/^\d+(?:e|er|re|eme|ieme|st|nd|rd|th)?$/.test(w) && !/^[ivxl]+(?:e|eme|ieme)?$/.test(w) && !CONF_STOP.has(w));
  // Même manifestation : même année, et mêmes mots une fois retirés « colloque », « annuel », « 31e »… (ou au moins deux mots, tous repris dans l'autre nom)
  function sameConf(a, b) {
    if (!a.year || a.year !== b.year || !norm(a.name) || !norm(b.name)) return false;
    if (norm(a.name) === norm(b.name)) return true;
    const x = [...new Set(confWords(a.name))], y = [...new Set(confWords(b.name))], [s, l] = x.length <= y.length ? [x, y] : [y, x];
    return s.length > 0 && s.every((w) => l.includes(w)) && (s.length === l.length || s.length >= 2);
  }
  // t : { name, year, city, country, countryName, startDate, endDate, audience, peer, proceedings } ; others : même forme.
  // → champs vides de t que les autres notices de la même manifestation remplissent, si elles sont toutes d'accord
  function fromSameConf(t, others) {
    const src = others.filter((o) => sameConf(t, o)), out = {};
    const only = (l, key) => { const m = new Map(l.filter((o) => o[key]).map((o) => [norm(o[key]), o])); return m.size === 1 ? [...m.values()][0] : null; };
    const place = src.filter((o) => o.city && o.country && (!t.city || norm(o.city) === norm(t.city)));
    if (!t.country && place.length) { const c = only(place, 'city'); if (c && only(place, 'country')) { if (!t.city) out.city = c.city; out.country = c.country; out.countryName = c.countryName; } }
    else if (!t.city && t.country) { const c = only(place.filter((o) => o.country === t.country), 'city'); if (c) out.city = c.city; }
    ['startDate', 'endDate', 'audience', 'peer', 'proceedings'].forEach((f) => { if (t[f]) return; const o = only(src, f); if (o) out[f] = o[f]; });
    return out;
  }

  // ── Compléter une notice déjà dans Zotero avec la ligne importée ──
  function isbnOk(v) {
    const d = String(v || '').replace(/[\s-]/g, '').toUpperCase();
    if (/^97[89]\d{10}$/.test(d)) return [...d].reduce((n, c, i) => n + +c * (i % 2 ? 3 : 1), 0) % 10 === 0;
    return /^\d{9}[\dX]$/.test(d) && [...d].reduce((n, c, i) => n + (c === 'X' ? 10 : +c) * (10 - i), 0) % 11 === 0;
  }
  const issnGood = (v) => /^\d{4}-\d{3}[\dX]$/.test(v) && [...v.replace('-', '')].reduce((n, c, i) => n + (c === 'X' ? 10 : +c) * (8 - i), 0) % 11 === 0;
  const SHORT = /^[\p{L}\p{N} .,:()\/–-]{1,40}$/u, LONG = /^[\p{L}\p{M}\p{N} .,'’&()\/:–-]{2,200}$/u;
  // item : ligne importée ; z : notice de même type, telle que la page Suivi la reçoit → champs Zotero vides que la ligne sait remplir ({} si aucun)
  function complement(item, z) {
    const out = {}, t = z.itemType, empty = (f) => !String(z[f] || '').trim(), v = (x) => String(x || '').replace(/\s+/g, ' ').trim(); if (item.pubType !== t) return out;
    const put = (f, from, val, ok) => { const x = v(val); if (x && empty(from) && ok(x)) out[f] = x; }, short = (x) => SHORT.test(x);
    if (t === 'journalArticle') {
      put('DOI', 'doi', CC.doiClean(item.doi), (x) => /^10\.\d{4,9}\/[^\s<>"]{1,180}$/.test(x));
      // le même nombre déjà rangé dans l'autre champ (volume ou numéro) n'est pas un complément
      put('volume', 'volume', item.articleVolume, (x) => short(x) && x !== v(z.issue)); put('issue', 'issue', item.articleIssue, (x) => short(x) && x !== v(z.volume));
      put('pages', 'pages', item.articlePages || item.pages, short);
      put('ISSN', 'issn', v(item.issn).split(/[,;\s]+/).filter(issnGood).slice(0, 2).join(', '), Boolean);
    } else if (t === 'book' || t === 'bookSection') {
      if (t === 'bookSection') put('pages', 'pages', item.pages, short);
      put('publisher', 'publisher', item.publisher, (x) => LONG.test(x)); put('ISBN', 'isbn', (v(item.isbn).match(/\d[\d -]{8,15}[\dXx]/) || [''])[0], isbnOk);
    }
    return out;
  }
  // Complète une notice d'import avec une notice trouvée ; ce que dit le CV est gardé. → libellés de ce qui a été ajouté
  function enrich(item, rec, researchers, matcher) {
    const added = [], fill = (f, v, lab) => { if (v && !String(item[f] || '').trim()) { item[f] = String(v); if (lab) added.push(lab); } }, art = item.pubType === 'journalArticle';
    fill('doi', rec.doi, 'DOI'); fill('halId', rec.halId); fill('issn', art && rec.issn, 'ISSN'); fill('isbn', !art && rec.isbn, 'ISBN'); if (item.pubType === 'book') { fill('place', rec.place); fill('edition', rec.edition); }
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

  const api = { abbreviated, expand, givenOf, firstNames, record, sameTitle, sameMainTitle, sameWork, pick, biblio, plan, urlOf, crossref, identify, enrich, closeness, near, sure, lead, fromOpenalex, openalexUrl, openalex, fromBook, isbnOk, complement, sameConf, fromSameConf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CorrectionsCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
