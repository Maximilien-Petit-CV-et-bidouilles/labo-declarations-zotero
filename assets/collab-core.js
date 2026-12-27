/* Calcul du réseau de collaborations (fonctions pures, testables hors navigateur).
   Règles :
   - seuls les auteurs comptent (les directeurs d'ouvrage ne comptent que si la notice n'a aucun auteur) ;
   - un chercheur est reconnu par son nom de famille (en entier, éventuellement composé) ET son prénom
     (complet = sûr, initiale seule = faible) ; une signature qui correspond à plusieurs chercheurs
     sans pouvoir les départager n'est attribuée à personne et est signalée ;
   - un même travail présent sous plusieurs formes (article + communication de même titre) n'est compté qu'une fois. */
(function (root) {
  'use strict';

  // lettres que la normalisation Unicode ne décompose pas : Łukasz = Lukasz, Søren = Soren, Strauß = Strauss, cœur = coeur
  const FOLD = { 'ł': 'l', 'ø': 'o', 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'ı': 'i' };
  const fold = (v) => v.replace(/[łøßæœđðþı]/g, (ch) => FOLD[ch]);
  const norm = (v) => fold(String(v || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase())
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .replace(/\s+/g, ' ').trim();

  const words = (v) => { const n = norm(v); return n ? n.split(' ') : []; };

  // Les prénoms de la signature (F) sont-ils compatibles avec ceux du chercheur (G) ?  2 = sûr, 1 = initiale(s), 0 = non
  function givenScore(G, F) {
    if (!F.length || F.length > G.length) return 0;
    let score = 2;
    for (let i = 0; i < F.length; i++) {
      if (F[i] === G[i]) continue;
      if (F[i].length === 1 && G[i].startsWith(F[i])) { score = 1; continue; }
      return 0;
    }
    return score;
  }

  // T = mots du nom complet du chercheur ; given/surname = mots de la signature
  function partsScore(T, given, surname) {
    if (!surname.length || !given.length) return 0;
    const S = surname.join(' ');
    let best = 0;
    for (let k = 1; k < T.length; k++) {
      if (T.slice(k).join(' ') !== S) continue;
      best = Math.max(best, givenScore(T.slice(0, k), given));
    }
    return best;
  }

  // « JP » → « J P » : initiales collées en majuscules, essayées seulement si la lecture normale ne donne rien
  const splitInitials = (v) => String(v || '').replace(/(^|\s)(\p{Lu}{2,3})(?=\s|$)/gu, (m, a, b) => a + [...b].join(' '));
  // « J.-Ph. », « Th. » : abréviations de plusieurs lettres, lues comme des initiales si chacune est bien le début d'un mot du nom
  const SHORT = /\p{Lu}\p{Ll}{1,2}\./gu;
  function creatorScore(T, c) {
    const base = scoreAsWritten(T, c);
    if (base) return base;
    const cut = c.lastName && String(c.firstName || '').match(SHORT);
    if (cut && cut.every((a) => T.some((w) => w.startsWith(norm(a))))) { const sc = scoreAsWritten(T, { lastName: c.lastName, firstName: c.firstName.replace(SHORT, (a) => a[0] + '.') }); if (sc) return sc; }
    const alt = (c.lastName && c.firstName) ? { lastName: c.lastName, firstName: splitInitials(c.firstName) }
      : { name: /\p{Ll}/u.test(sigName(c)) ? splitInitials(sigName(c)) : '' };     // nom tout en majuscules : on ne devine pas
    if ((alt.firstName || alt.name || '') === (c.lastName && c.firstName ? c.firstName : sigName(c))) return 0;
    return scoreAsWritten(T, alt);
  }
  function scoreAsWritten(T, c) {
    const last = words(c.lastName), first = words(c.firstName);
    if (last.length && first.length) return partsScore(T, first, last);
    // nom en un seul champ (name, ou tout dans lastName) : on essaie les deux ordres
    const N = last.length ? last : words(c.name || c.firstName);
    if (N.length < 2) return 0;
    if (N.join(' ') === T.join(' ')) return 2;
    let best = 0;
    for (let k = 1; k < N.length; k++) {
      best = Math.max(best, partsScore(T, N.slice(0, k), N.slice(k)), partsScore(T, N.slice(k), N.slice(0, k)));
    }
    return best;
  }

  // -> { ids: [indices de chercheurs], ambiguous: [indices candidats] }
  // own : pour chaque forme de nom de TT, l'indice du chercheur auquel elle appartient (nom principal ou ancienne forme du nom)
  function matchCreator(c, TT, own) {
    const owner = own || null;
    const strong = new Set(), weak = new Set();
    TT.forEach((T, i) => { const sc = creatorScore(T, c); if (sc === 2) strong.add(owner ? owner[i] : i); else if (sc === 1) weak.add(owner ? owner[i] : i); });
    // une signature qui correspond au nom principal ET à une variante du même chercheur n'est pas ambiguë
    if (strong.size === 1) return { ids: [...strong], ambiguous: [] };
    if (strong.size > 1) return { ids: [], ambiguous: [...strong] };
    if (weak.size === 1) return { ids: [...weak], ambiguous: [] };
    if (weak.size > 1) return { ids: [], ambiguous: [...weak] };
    return { ids: [], ambiguous: [] };
  }

  // Formes de nom de tous les chercheurs : nom principal puis variantes (changement de nom, autre orthographe)
  function namesOf(researchers) {
    const TT = [], own = [];
    researchers.forEach((r, i) => { TT.push(words(r.nom)); own.push(i); });
    researchers.forEach((r, i) => (Array.isArray(r.variantes) ? r.variantes : []).forEach((v) => { const w = words(v); if (w.length) { TT.push(w); own.push(i); } }));
    return { TT, own };
  }

  function authorsOf(it) {
    const cs = Array.isArray(it.creators) ? it.creators : [];
    const au = cs.filter((c) => c && (!c.creatorType || c.creatorType === 'author'));
    return au.length ? au : cs.filter((c) => c && c.creatorType === 'editor');
  }

  const yearOf = (it) => (String(it.date || it.year || '').match(/\b(19|20)\d\d\b/) || [''])[0];
  const titleKey = (t) => norm(t).replace(/ /g, '');

  function sigName(c) {
    return (c.name || [c.firstName, c.lastName].filter(Boolean).join(' ')).trim();
  }

  // Clé de regroupement de chaque notice (un même travail = une clé).
  // Titre long : même travail si les années se suivent (écart de 3 ans au plus : une communication devient souvent un article) ;
  // au-delà, ce sont deux travaux différents (« Introduction au numéro spécial » 2018 et 2024). Titre court ou générique : même année exigée.
  const MAX_GAP = 3;
  function groupKeys(items) {
    const keys = new Map(), long = new Map();
    items.forEach((it, n) => {
      const tk = titleKey(it.title), y = yearOf(it);
      if (tk.length < 20) { keys.set(it, (tk || 'k' + n) + '|' + y); return; }
      if (!long.has(tk)) long.set(tk, []);
      long.get(tk).push({ it, y: +y || 0 });
    });
    long.forEach((arr, tk) => {
      arr.sort((a, b) => a.y - b.y);                          // les notices sans année (0) viennent d'abord et rejoignent le premier groupe
      let part = 0, prev = 0;
      arr.forEach((x) => { if (prev && x.y - prev > MAX_GAP) part++; if (x.y) prev = x.y; keys.set(x.it, tk + '#' + part); });
    });
    return keys;
  }

  const MEMO = new WeakMap(); // reconnaissance des signatures conservée d'un calcul à l'autre (changement d'année)

  // researchers : [{nom}] ; opts.year : '' ou 'AAAA'
  function compute(items, researchers, opts) {
    const year = (opts && opts.year) || '';
    let memo = MEMO.get(researchers);
    if (!memo) { memo = Object.assign(namesOf(researchers), { byCreator: new Map() }); MEMO.set(researchers, memo); }
    const TT = memo.TT, OWN = memo.own;
    const matchMemo = (c) => {
      const k = (c.firstName || '') + '|' + (c.lastName || '') + '|' + (c.name || '');
      let m = memo.byCreator.get(k); if (!m) { m = matchCreator(c, TT, OWN); memo.byCreator.set(k, m); }
      return m;
    };
    const groups = new Map(), KEYS = groupKeys(items || []);
    const ambiguous = new Map();

    (items || []).forEach((it) => {
      const ids = new Set();
      authorsOf(it).forEach((c) => {
        const m = matchMemo(c);
        m.ids.forEach((i) => ids.add(i));
        if (m.ambiguous.length) {
          const nm = sigName(c);
          if (!ambiguous.has(nm)) ambiguous.set(nm, m.ambiguous.map((i) => researchers[i].nom));
        }
      });
      if (!ids.size) return;
      const y = yearOf(it), key = KEYS.get(it);
      let g = groups.get(key);
      if (!g) { g = { title: it.title || '(sans titre)', year: y, ids: new Set(), n: 0 }; groups.set(key, g); }
      ids.forEach((i) => g.ids.add(i));
      g.n++;
      if (y && (!g.year || y < g.year)) g.year = y;
    });

    const nodes = researchers.map((r) => ({ nom: r.nom, pubs: 0, links: {}, list: [] }));
    const edges = new Map();
    groups.forEach((g) => {
      if (year && g.year !== year) return;
      const ids = [...g.ids].sort((a, b) => a - b);
      const pub = { title: g.title, year: g.year };
      ids.forEach((i) => { nodes[i].pubs++; nodes[i].list.push(pub); });
      for (let a = 0; a < ids.length; a++) for (let b = a + 1; b < ids.length; b++) {
        const k = ids[a] + '-' + ids[b];
        let e = edges.get(k); if (!e) { e = { a: ids[a], b: ids[b], pubs: [] }; edges.set(k, e); }
        e.pubs.push(pub);
        nodes[ids[a]].links[ids[b]] = (nodes[ids[a]].links[ids[b]] || 0) + 1;
        nodes[ids[b]].links[ids[a]] = (nodes[ids[b]].links[ids[a]] || 0) + 1;
      }
    });
    const years = [...new Set([...groups.values()].map((g) => g.year).filter(Boolean))].sort().reverse();
    const sortPubs = (l) => l.sort((p, q) => (q.year || '').localeCompare(p.year || '') || p.title.localeCompare(q.title, 'fr'));
    nodes.forEach((n) => sortPubs(n.list));
    const edgeList = [...edges.values()];
    edgeList.forEach((e) => sortPubs(e.pubs));
    return {
      nodes, edges: edgeList, years,
      ambiguous: [...ambiguous.entries()].map(([name, cand]) => ({ name, candidates: cand })),
    };
  }


  // ── Collaborateurs externes ──────────────────────────────────────────────────
  // Signature d'un auteur Zotero → { last: [mots], given: [mots], display } ; null pour une signature inexploitable
  // (nom d'organisme sans prénom, mot unique).
  function extSignature(c) {
    let last = words(c.lastName), given = words(c.firstName);
    if (!(last.length && given.length)) {
      const raw = String(c.name || [c.firstName, c.lastName].filter(Boolean).join(' ')).trim();
      if (!raw) return null;
      const comma = raw.indexOf(',');
      if (comma > 0) { last = words(raw.slice(0, comma)); given = words(raw.slice(comma + 1)); }
      else { const w = words(raw); if (w.length < 2) return null; last = w.slice(-1); given = w.slice(0, -1); }
    }
    if (!last.length || !given.length) return null;
    const display = [c.firstName, c.lastName].filter(Boolean).join(' ').trim() || sigName(c);
    return { last, given, display };
  }

  const isInitialOnly = (g) => g.every((w) => w.length === 1);
  // prénoms compatibles : l'un est le début de l'autre (initiale ou prénom composé tronqué)
  const givenCompat = (a, b) => (a.length <= b.length ? givenScore(b, a) : givenScore(a, b)) > 0;

  // items : notices ; researchers : [{nom}] ; opts : { year, min (défaut 2), exclude: [noms à ne pas compter] }
  // → { list: [{ name, n, pubs, lab: [{ nom, n }] }], unresolved: [{ name, candidates }], totalExternal }
  function externals(items, researchers, opts) {
    opts = opts || {};
    const year = opts.year || '', min = Math.max(1, +opts.min || 2);
    let memo = MEMO.get(researchers);
    if (!memo) { memo = Object.assign(namesOf(researchers), { byCreator: new Map() }); MEMO.set(researchers, memo); }
    const TT = memo.TT, OWN = memo.own;
    const matchMemo = (c) => {
      const k = (c.firstName || '') + '|' + (c.lastName || '') + '|' + (c.name || '');
      let m = memo.byCreator.get(k); if (!m) { m = matchCreator(c, TT, OWN); memo.byCreator.set(k, m); }
      return m;
    };
    const excluded = new Set((opts.exclude || []).map((n) => words(n).join(' ')));

    // 1) un « travail » (article + communication de même titre comptés une fois) : ses membres du labo et ses signatures externes
    const groups = new Map(), KEYS = groupKeys(items || []);
    (items || []).forEach((it) => {
      const lab = new Set(), ext = new Map();
      authorsOf(it).forEach((c) => {
        const m = matchMemo(c);
        if (m.ids.length) { m.ids.forEach((i) => lab.add(i)); return; }
        if (m.ambiguous.length) return;                       // probablement un membre du labo : jamais « externe »
        const sg = extSignature(c); if (!sg) return;
        if (excluded.has(sg.given.concat(sg.last).join(' ')) || excluded.has(sg.last.concat(sg.given).join(' '))) return;
        ext.set(sg.given.join(' ') + '|' + sg.last.join(' '), sg);
      });
      if (!lab.size) return;                                  // pas une publication du laboratoire
      const y = yearOf(it), key = KEYS.get(it);
      let g = groups.get(key);
      if (!g) { g = { title: it.title || '(sans titre)', year: y, lab: new Set(), ext: new Map() }; groups.set(key, g); }
      lab.forEach((i) => g.lab.add(i));
      ext.forEach((sg, k) => g.ext.set(k, sg));
      if (y && (!g.year || y < g.year)) g.year = y;
    });

    // 2) regroupement des signatures d'une même personne (même nom de famille, prénoms compatibles)
    const sigs = new Map();                                    // clé de signature -> sg
    groups.forEach((g) => g.ext.forEach((sg, k) => { if (!sigs.has(k)) sigs.set(k, sg); }));
    const byLast = new Map();
    sigs.forEach((sg, k) => { const l = sg.last.join(' '); if (!byLast.has(l)) byLast.set(l, []); byLast.get(l).push({ k, sg }); });
    const cluster = new Map();                                 // clé de signature -> id de personne (ou null si ambigu)
    const people = new Map();                                  // id -> { name, given, ... }
    const unresolved = [];
    byLast.forEach((arr, last) => {
      const full = arr.filter((x) => !isInitialOnly(x.sg.given)).sort((a, b) => b.sg.given.length - a.sg.given.length);
      const reps = [];                                         // personnes à prénom complet
      full.forEach((x) => {
        let r = reps.find((q) => givenCompat(q.given, x.sg.given));
        if (!r) { r = { id: last + '#' + reps.length, given: x.sg.given, display: x.sg.display }; reps.push(r); }
        cluster.set(x.k, r.id);
        if (x.sg.display.length > r.display.length) r.display = x.sg.display;
      });
      reps.forEach((r) => people.set(r.id, { name: r.display }));
      const inits = arr.filter((x) => isInitialOnly(x.sg.given));
      const initReps = [];
      inits.forEach((x) => {
        const cands = reps.filter((q) => givenCompat(x.sg.given, q.given));
        if (cands.length === 1) { cluster.set(x.k, cands[0].id); return; }
        if (cands.length > 1) {                                 // « J. Martin » peut être Jean ou Julie Martin : on ne tranche pas
          cluster.set(x.k, null);
          unresolved.push({ name: x.sg.display, candidates: cands.map((q) => q.display) });
          return;
        }
        let r = initReps.find((q) => givenCompat(q.given, x.sg.given));
        if (!r) { r = { id: last + '#i' + initReps.length, given: x.sg.given, display: x.sg.display }; initReps.push(r); people.set(r.id, { name: r.display }); }
        cluster.set(x.k, r.id);
      });
    });

    // 3) comptage par personne
    const acc = new Map();
    groups.forEach((g) => {
      if (year && g.year !== year) return;
      const seen = new Set();
      g.ext.forEach((sg, k) => {
        const id = cluster.get(k); if (!id || seen.has(id)) return; seen.add(id);
        let a = acc.get(id); if (!a) { a = { name: people.get(id).name, pubs: [], lab: new Map() }; acc.set(id, a); }
        a.pubs.push({ title: g.title, year: g.year });
        g.lab.forEach((i) => a.lab.set(i, (a.lab.get(i) || 0) + 1));
      });
    });
    const sortPubs = (l) => l.sort((p, q) => (q.year || '').localeCompare(p.year || '') || p.title.localeCompare(q.title, 'fr'));
    const all = [...acc.values()].map((a) => ({
      name: a.name, n: a.pubs.length, pubs: sortPubs(a.pubs),
      lab: [...a.lab.entries()].map(([i, n]) => ({ nom: researchers[i].nom, n }))
        .sort((p, q) => q.n - p.n || p.nom.localeCompare(q.nom, 'fr')),
    }));
    const list = all.filter((a) => a.n >= min)
      .sort((p, q) => q.n - p.n || p.name.localeCompare(q.name, 'fr'));
    const years = [...new Set([...groups.values()].map((g) => g.year).filter(Boolean))].sort().reverse();
    return { list, unresolved, totalExternal: all.length, years };
  }

  // Pour un filtre « chercheur » : it -> Set des indices de chercheurs reconnus parmi les auteurs de la notice
  function matcher(researchers) {
    const { TT, own: OWN } = namesOf(researchers), memo = new Map();
    return (it) => {
      const ids = new Set();
      authorsOf(it).forEach((c) => {
        const k = (c.firstName || '') + '|' + (c.lastName || '') + '|' + (c.name || '');
        let m = memo.get(k); if (!m) { m = matchCreator(c, TT, OWN); memo.set(k, m); }
        m.ids.forEach((i) => ids.add(i));
      });
      return ids;
    };
  }

  // Pour l'affichage : creator Zotero -> indice du chercheur reconnu, ou -1 (aucun, ou signature ambiguë)
  function creatorMatcher(researchers) {
    const { TT, own: OWN } = namesOf(researchers), memo = new Map();
    return (c) => {
      const k = (c.firstName || '') + '|' + (c.lastName || '') + '|' + (c.name || '');
      let m = memo.get(k); if (!m) { m = matchCreator(c || {}, TT, OWN); memo.set(k, m); }
      return m.ids.length === 1 ? m.ids[0] : -1;
    };
  }

  // Un seul algorithme de reconnaissance pour tout le site (CV, fiche chercheur, collaborations, contrôle).
  // Prédicat « cet auteur Zotero est-il la personne <fullName> ? » : la signature est comparée à TOUS les chercheurs du laboratoire,
  // si bien qu'une signature qui pourrait désigner deux personnes (K. Said : Karim Saïd ou Khalil Ait Said) n'est attribuée à aucune.
  // Une personne hors liste (saisie libre) est ajoutée aux candidats le temps de la comparaison.
  const CACHE = new WeakMap();
  function forResearcher(researchers, fullName) {
    const me = words(fullName);
    if (!me.length) return () => false;
    let base = CACHE.get(researchers);
    if (!base) { base = namesOf(researchers); CACHE.set(researchers, base); }
    const meKey = me.join(' ');
    let idx = base.TT.findIndex((T) => T.join(' ') === meKey), TT = base.TT, OWN = base.own;
    if (idx >= 0) idx = OWN[idx];                                   // nom principal ou ancienne forme du nom d'un chercheur
    else { TT = base.TT.concat([me]); OWN = base.own.concat([researchers.length]); idx = researchers.length; }
    const memo = new Map();
    return (c) => {
      const k = (c.firstName || '') + '|' + (c.lastName || '') + '|' + (c.name || '');
      let m = memo.get(k); if (!m) { m = matchCreator(c || {}, TT, OWN); memo.set(k, m); }
      return m.ids.includes(idx);
    };
  }

  // DOI « propre » (10.xxxx/yyyy) à partir d'une saisie libre : retire l'URL doi.org, le préfixe « doi: » et la ponctuation finale ; '' si invalide
  function doiClean(raw) {
    const v = String(raw == null ? '' : raw).trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi\s*:\s*/i, '').replace(/[.,;:)\]]+$/, '').trim();
    return /^10\.\d{4,9}\/\S+$/.test(v) ? v : '';
  }
  // adresse https://doi.org/… avec le suffixe encodé (# et ? ne tronquent plus le lien) ; '' si le DOI est invalide
  function doiUrl(raw) {
    const v = doiClean(raw);
    return v ? 'https://doi.org/' + v.split('/').map(encodeURIComponent).join('/') : '';
  }
  // « Nom Prénom » d'un créateur Zotero, y compris en champ unique (organisation, auteur collectif)
  function creatorLabel(c) {
    if (!c) return '';
    const fn = String(c.firstName || '').trim(), ln = String(c.lastName || '').trim(), nm = String(c.name || '').trim();
    return (ln && fn) ? ln + ' ' + fn : (ln || fn || nm);
  }

  const api = { norm, fold, matchCreator, authorsOf, compute, externals, yearOf, matcher, creatorMatcher, forResearcher, doiClean, doiUrl, creatorLabel };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CollabCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
