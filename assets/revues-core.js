/* Revues des articles : regroupement des écritures d'un même titre et rapprochement avec Mir@bel (https://reseau-mirabel.info, Licence Ouverte).
   Fonctions pures, testables hors navigateur, sauf load() qui interroge la fonction revues-mirabel.
   Principe : l'ISSN fait foi ; le nom sert à vérifier, avec souplesse (accents, « & », sous-titre, « Revue » initial, sigle). */
(function (root) {
  'use strict';

  const FOLD = { 'ł': 'l', 'ø': 'o', 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'ı': 'i' };
  const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[łøßæœđðþı]/g, (c) => FOLD[c]).replace(/&/g, ' et ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const EMPTY = new Set(['et', 'and', 'the', 'of', 'for', 'in', 'de', 'des', 'du', 'la', 'le', 'les', 'l', 'd', 'en', 'on', 'a', 'to']);
  const tokens = (v) => norm(v).split(' ').filter((w) => w && !EMPTY.has(w));

  // chiffre de contrôle d'un ISSN « 1234-567X »
  function issnOk(v) {
    const d = String(v || '').toUpperCase().replace('-', '');
    if (!/^\d{7}[\dX]$/.test(d)) return false;
    let t = 0; for (let i = 0; i < 7; i++) t += (8 - i) * +d[i];
    const c = (11 - (t % 11)) % 11;
    return (c === 10 ? 'X' : String(c)) === d[7];
  }
  function issnList(v) {
    const out = [], re = /(?:^|[^\dXx-])(\d{4})\s?[-–]?\s?(\d{3}[\dXx])(?![\dXx])/g; let m;
    while ((m = re.exec(String(v || '')))) out.push((m[1] + '-' + m[2]).toUpperCase());
    return [...new Set(out)];
  }

  // titre principal : sans titre parallèle (« X / Y »), ni sous-titre (« X : … », « X - … », « X. Revue … »)
  const mainTitle = (v) => String(v || '').split(/\s*\/\s*|\s+[-–—:]\s+|\u00a0:\s*|:\s+|\.\s+/)[0];
  const journalKey = (v) => tokens(mainTitle(v)).join(' ') || tokens(v).join(' ');

  // Deux noms peuvent-ils désigner la même revue ? Large à dessein : une fausse alerte coûte plus qu'un oubli.
  function sameName(a, b, sigle) {
    const A = tokens(a), B = tokens(b);
    if (!A.length || !B.length) return true;
    if (sigle && norm(sigle) === norm(a)) return true;
    const ka = journalKey(a), kb = journalKey(b);
    if (ka === kb) return true;
    const [s, l] = A.length <= B.length ? [A, B] : [B, A];
    if (s.every((w) => l.includes(w))) return true;
    // titre principal de l'un contenu dans l'autre, « revue » ignoré (« Hermès, La Revue » / « Hermès : cognition, communication, politique »)
    const M = [a, b].map((v) => tokens(mainTitle(v)).filter((w) => w !== 'revue'));
    if (M.some((x, i) => x.join('').length >= 5 && x.every((w) => (i ? A : B).includes(w)))) return true;                                     // l'un contient l'autre
    if (A.length === B.length && A.every((w, i) => w.startsWith(B[i]) || B[i].startsWith(w))) return true;   // abréviations
    const ini = (T) => T.map((w) => w[0]).join('');
    return (A.length === 1 && A[0].length > 2 && A[0] === ini(B)) || (B.length === 1 && B[0].length > 2 && B[0] === ini(A));
  }

  const yearOf = (it) => +((String(it.year || it.date || '').match(/(19|20)\d\d/) || [0])[0]);
  const isArticle = (it) => it && it.itemType === 'journalArticle' && tokens(it.publicationTitle).length > 0;

  // ISSN d'une revue d'après la liste FNEGE, rapprochée par le titre seulement
  function fnegeIssns(FN, title) {
    const m = FN && FN.match({ itemType: 'journalArticle', issn: '', publicationTitle: title });
    return m && m.journal ? (m.journal.i || []).filter(issnOk) : [];
  }

  // Écritures d'une même revue réunies : même titre principal, ou même ISSN avec des noms compatibles
  function groups(items, FN) {
    const byKey = new Map();
    (items || []).filter(isArticle).forEach((it) => {
      const k = journalKey(it.publicationTitle);
      if (!byKey.has(k)) byKey.set(k, { keys: [k], names: new Map(), issns: new Set(), items: [] });
      const g = byKey.get(k), nm = String(it.publicationTitle).trim();
      g.names.set(nm, (g.names.get(nm) || 0) + 1); g.items.push(it);
      issnList(it.issn).filter(issnOk).forEach((i) => g.issns.add(i));
    });
    const out = [];
    byKey.forEach((g) => {
      const name = topName(g);
      const twin = out.find((o) => [...g.issns].some((i) => o.issns.has(i)) && sameName(topName(o), name));
      if (!twin) { out.push(g); return; }
      twin.keys.push(...g.keys); twin.items.push(...g.items);
      g.names.forEach((n, k) => twin.names.set(k, (twin.names.get(k) || 0) + n)); g.issns.forEach((i) => twin.issns.add(i));
    });
    out.forEach((g) => { g.name = topName(g); g.known = g.issns.size ? [...g.issns] : fnegeIssns(FN, g.name); });
    return out;
  }
  function topName(g) { return [...g.names.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0]; }

  // Ce qu'il faut demander à Mir@bel : ISSN connus, et noms des revues dont aucun ISSN n'est connu. Trié : même adresse, donc même cache.
  function query(items, FN) {
    const issns = new Set(), titres = new Set();
    groups(items, FN).forEach((g) => { if (g.known.length) g.known.forEach((i) => issns.add(i)); else titres.add(mainTitle(g.name).trim().slice(0, 120)); });
    return { issns: [...issns].sort(), titres: [...titres].filter((t) => t.length >= 4).sort() };
  }

  // journals : réponse compacte de la fonction revues-mirabel
  function build(items, journals, FN) {
    const byIssn = new Map();
    (journals || []).forEach((j) => (j.issns || []).forEach((i) => { if (!byIssn.has(i.n)) byIssn.set(i.n, j); }));
    const G = groups(items, FN), ofItem = new Map();
    G.forEach((g) => {
      const cands = [...new Set(g.known.map((i) => byIssn.get(i)).filter(Boolean))];
      g.mirabel = cands.find((j) => sameName(g.name, j.title, j.sigle))
        || (g.known.length ? null : (journals || []).find((j) => journalKey(j.title) === journalKey(g.name)) || null);
      g.items.forEach((it) => ofItem.set(it, g));
    });

    // ISSN à proposer pour une notice qui n'en a pas → { issns, source } | null
    function suggest(it) {
      const g = ofItem.get(it); if (!g) return null;
      const ends = g.mirabel && g.mirabel.to && yearOf(it) > g.mirabel.to;      // revue renommée : l'ISSN du titre suivant
      if (ends) return g.mirabel.next && g.mirabel.next.issns.length ? { issns: g.mirabel.next.issns, source: 'Mir@bel, titre suivant' } : null;
      if (g.mirabel) return { issns: g.mirabel.issns.filter((i) => !bad(i)).map((i) => i.n), source: 'Mir@bel' };
      if (g.issns.size) return { issns: [...g.issns], source: 'vos autres notices de cette revue' };
      return g.known.length ? { issns: g.known, source: 'liste FNEGE' } : null;
    }
    // anomalies d'une notice : [{ code, detail }]
    function problems(it) {
      const out = []; if (!isArticle(it)) return out;
      const y = yearOf(it);
      issnList(it.issn).forEach((n) => {
        if (!issnOk(n)) { out.push({ code: 'issn', detail: n + '\u00a0: chiffre de contrôle faux' }); return; }
        const j = byIssn.get(n); if (!j) return;
        const st = j.issns.find((i) => i.n === n);
        if (!sameName(it.publicationTitle, j.title, j.sigle)) { out.push({ code: 'issnother', detail: n + ' est l’ISSN de «\u00a0' + j.title + '\u00a0», pas de «\u00a0' + it.publicationTitle + '\u00a0»' }); return; }
        if (st && bad(st)) out.push({ code: 'issn', detail: n + '\u00a0: ISSN annulé selon Mir@bel' });
      });
      const g = ofItem.get(it), j = g && g.mirabel;
      if (j && j.to && y && y > j.to) {
        const nx = j.next;
        out.push({ code: 'journalended', detail: '«\u00a0' + j.title + '\u00a0» s’arrête en ' + j.to + (nx ? ' ; titre suivant\u00a0: «\u00a0' + nx.title + '\u00a0»' + (nx.issns.length ? ' (ISSN ' + nx.issns.join(', ') + ')' : '') : '') });
      }
      return out;
    }
    return { groups: G, infoFor: (it) => ofItem.get(it) || null, suggest, problems };
  }
  const bad = (i) => /annul|cancel|erron/i.test(i.status || '');

  // Accès au texte intégral pour une année de parution : 'libre' | 'restreint' | ''
  function accessFor(j, y) {
    if (!j || !y) return '';
    const hit = (j.access || []).filter((a) => (!a.from || a.from <= y) && (!a.to || y <= a.to));
    return hit.some((a) => a.free) ? 'libre' : hit.length ? 'restreint' : '';
  }
  // Politique d'accès de la revue aujourd'hui → { code, text }
  function accessSummary(j, now) {
    const y = now || new Date().getFullYear(), ac = (j && j.access) || [];
    if (!ac.length) return { code: '', text: 'Non renseigné' };
    const free = ac.filter((a) => a.free);
    if (free.some((a) => !a.embargo && (!a.to || a.to >= y - 1))) return { code: 'free', text: 'Libre' };
    const months = free.map((a) => { const m = /^P(\d+)([YMD])$/.exec(a.embargo || ''); return m ? (m[2] === 'Y' ? +m[1] * 12 : m[2] === 'M' ? +m[1] : Math.ceil(+m[1] / 30)) : 0; }).filter(Boolean);
    if (months.length) { const m = Math.min(...months); return { code: 'delay', text: 'Libre après ' + (m % 12 === 0 ? m / 12 + (m > 12 ? ' ans' : ' an') : m + ' mois') }; }
    if (ac.some((a) => !a.free)) return { code: 'closed', text: free.length ? 'Abonnement, archives libres' : 'Abonnement' };
    return { code: 'archive', text: 'Archives libres' };
  }

  // Navigateur : interroge la fonction du site. Ne lève jamais d'erreur : { journals, ok }
  async function load(items, FN) {
    const q = query(items, FN), urls = [], out = new Map(); let ok = true;
    const enc = encodeURIComponent, base = '/.netlify/functions/revues-mirabel?';
    for (let i = 0; i < q.issns.length; i += 80) urls.push(base + 'issn=' + enc(q.issns.slice(i, i + 80).join(',')));
    for (let i = 0; i < q.titres.length; i += 15) urls.push(base + 'titres=' + enc(q.titres.slice(i, i + 15).join('|')));
    await Promise.all(urls.map(async (u) => {
      try { const r = await fetch(u); if (!r.ok) throw new Error('mirabel ' + r.status); ((await r.json()).journals || []).forEach((j) => out.set(j.id, j)); }
      catch (e) { ok = false; console.error(e); }
    }));
    return { journals: [...out.values()], ok };
  }

  const api = { norm, issnOk, issnList, mainTitle, journalKey, sameName, groups, query, build, accessFor, accessSummary, load };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RevuesCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
