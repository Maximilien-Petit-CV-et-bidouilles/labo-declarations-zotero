// Statut HAL de chaque publication : coll (dans la collection du labo) / hal (hors collection) / prob / todo / abs (absente, avant la période d'évaluation) / err
// Rapprochement : identifiant HAL ou DOI (certain), sinon titre + année + type de document + auteurs.
(function () {
  // lettres non décomposées par Unicode (mêmes règles que assets/collab-core.js) ; les alphabets non latins sont conservés
  const FOLD = { "ł": "l", "ø": "o", "ß": "ss", "æ": "ae", "œ": "oe", "đ": "d", "ð": "d", "þ": "th", "ı": "i" };
  const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[łøßæœđðþı]/g, (c) => FOLD[c]).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const doiN = (d) => String(d || "").toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "").trim();
  const idN = (s) => String(s || "").trim().toLowerCase().replace(/v\d+$/, "");
  // mots de plus de 2 lettres, et nombres (« partie 1 » et « partie 2 » sont deux publications différentes)
  const toks = (s) => new Set(norm(s).split(" ").filter((w) => w.length > 2 || /^\d+$/.test(w)));
  const yearOf = (it) => { const m = String(it.year || it.date || "").match(/(19|20)\d\d/); return m ? +m[0] : 0; };
  function sim(a, b) {
    if (!a.size || !b.size) return 0;
    let n = 0; a.forEach((w) => { if (b.has(w)) n++; });
    const m = Math.min(a.size, b.size);
    // un titre contenu dans l'autre (sous-titre ajouté) : correspondance probable
    return Math.max(n / (a.size + b.size - n), n === m && m >= 3 ? 0.8 : 0);
  }

  // Types de documents HAL compatibles avec chaque type Zotero
  const TYPES = { journalArticle: ["ART"], conferencePaper: ["COMM", "POSTER"], bookSection: ["COUV"], book: ["OUV", "DOUV"] };
  const typeOk = (zType, halType) => !zType || !halType || !TYPES[zType] || TYPES[zType].includes(String(halType).toUpperCase());
  // noms de famille des auteurs (Zotero : creators ; HAL : liste de noms)
  const lastNames = (it) => new Set((it.creators || []).filter((c) => !c.creatorType || ["author", "editor", "presenter"].includes(c.creatorType)).map((c) => norm(c.lastName || String(c.name || "").split(" ")[0])).filter((x) => x.length > 1));
  const docNames = (d) => new Set((d.authors || []).map((x) => norm(x)).filter((x) => x.length > 1));
  const share = (a, b) => { for (const x of a) if (b.has(x)) return true; return false; };

  // préparation d'un élément Zotero ou d'un document HAL pour les comparaisons (calculée une seule fois)
  const prepIt = (it) => it._p || (it._p = { t: toks(it.title), y: yearOf(it), a: lastNames(it) });
  const prepDoc = (d) => d._p || (d._p = { ts: [d.title].concat(d.titles || []).map(toks), a: docNames(d) });      // une notice HAL peut avoir un titre par langue

  // 'sure' : même publication, très probablement ; 'prob' : à vérifier à la main ; null : rien
  function judge(it, doc) {
    const P = prepIt(it), D = prepDoc(doc);
    let v = 0, t = D.ts[0]; D.ts.forEach((x) => { const s = sim(P.t, x); if (s > v) { v = s; t = x; } });
    if (v < 0.75) return null;
    const yOk = !P.y || !doc.year || Math.abs(P.y - doc.year) <= 1;
    const tOk = typeOk(it.itemType, doc.type);
    const aKnown = P.a.size && D.a.size;
    const aOk = !aKnown || share(P.a, D.a);
    // titre quasi identique, année, type et auteurs cohérents, et titre assez long pour être distinctif
    if (v >= 0.9 && yOk && tOk && aOk && Math.min(P.t.size, t.size) >= 3) return "sure";
    // des auteurs entièrement différents avec un titre ressemblant : on ne propose que si le titre est quasi identique
    if (aKnown && !aOk && v < 0.9) return null;
    return "prob";
  }

  const LABELS = {
    coll: { txt: "Sur HAL (labo)", cls: "ok" },
    hal: { txt: "HAL, hors labo", cls: "warn" },
    prob: { txt: "À vérifier", cls: "warn" },
    todo: { txt: "À déposer", cls: "bad" },
    abs: { txt: "Absente de HAL", cls: "" },          // avant la période d'évaluation : constaté, sans relance de dépôt
    err: { txt: "Non vérifié", cls: "" },
  };
  const rank = (j) => (j === "sure" ? 2 : j === "prob" ? 1 : 0);
  const best = (it, docs) => {
    let b = null, bv = 0;
    docs.forEach((d) => { const j = judge(it, d); const v = rank(j); if (v > bv) { bv = v; b = { doc: d, j }; } });
    return b;
  };

  // index des documents de la collection par mot du titre : on ne compare qu'avec les documents qui partagent des mots
  function indexDocs(docs) {
    const idx = new Map();
    docs.forEach((d, i) => { new Set(prepDoc(d).ts.flatMap((t) => [...t])).forEach((w) => { let a = idx.get(w); if (!a) idx.set(w, (a = [])); a.push(i); }); });
    return (it) => {
      const T = prepIt(it).t; if (!T.size) return [];
      const hits = new Map();
      T.forEach((w) => { (idx.get(w) || []).forEach((i) => hits.set(i, (hits.get(i) || 0) + 1)); });
      const need = Math.max(1, Math.min(2, T.size));
      const out = []; hits.forEach((n, i) => { if (n >= need) out.push(docs[i]); });
      return out;
    };
  }

  // cache des recherches faites dans tout HAL (hors collection du labo) : évite de les refaire à chaque visite
  const CK = "hal.cache.v4", TTL = 12 * 3600 * 1000;
  const sig = (it) => [it.key, it.halId || "", doiN(it.doi), norm(it.title).slice(0, 80)].join("|");
  function cacheLoad() {
    try {
      const m = JSON.parse(localStorage.getItem(CK) || "{}"), now = Date.now(), out = {};
      Object.keys(m).forEach((k) => { if (m[k] && now - m[k].t < TTL) out[k] = m[k]; });
      return out;
    } catch (e) { return {}; }
  }
  function cacheSave(m) { try { localStorage.setItem(CK, JSON.stringify(m)); } catch (e) { /* stockage plein ou indisponible */ } }

  async function run(items, onDone, opts) {
    opts = opts || {};
    const res = new Map();
    const put = (it, o) => res.set(it.key, o.s === "todo" && window.Periode && Periode.isArchive(it) ? { ...o, s: "abs" } : o);
    const done = () => { if (onDone) onDone(res); };
    let coll;
    try {
      // opts.ahead : demande déjà lancée à l'ouverture de la page ; si elle a échoué, on réessaie une fois
      const get = () => fetch("/.netlify/functions/hal-check").then((r) => { if (!r.ok) throw 0; return r.json(); });
      coll = (await (opts.ahead ? opts.ahead.catch(get) : get())).docs || [];
    } catch (e) { items.forEach((it) => res.set(it.key, { s: "err" })); done(); return res; }
    const byId = new Map(coll.map((d) => [idN(d.id), d]));
    const byDoi = new Map(coll.filter((d) => d.doi).map((d) => [d.doi, d]));
    const near = indexDocs(coll);
    const rest = [];
    items.forEach((it) => {
      const d = byId.get(idN(it.halId)) || byDoi.get(doiN(it.doi));
      if (d) return res.set(it.key, { s: "coll", url: d.uri });
      const b = best(it, near(it));
      if (b) return res.set(it.key, { s: b.j === "sure" ? "coll" : "prob", url: b.doc.uri });
      rest.push(it);
    });

    // les notices restantes : recherche dans tout HAL (résultats mis en cache pour la durée TTL)
    const cache = opts.cache ? cacheLoad() : null;
    const todo = [];
    rest.forEach((it) => { const c = cache && !opts.fresh && cache[sig(it)]; if (c) put(it, c.o); else todo.push(it); });
    done();

    const chunks = []; for (let i = 0; i < todo.length; i += 40) chunks.push(todo.slice(i, i + 40));
    let finished = 0, next = 0;
    const apply = (chunk, m) => chunk.forEach((it) => {
      const h = m[it.key]; let out;
      if (h && h.via === "error") { res.set(it.key, { s: "err" }); return; }   // recherche HAL en échec : pas de verdict, rien en cache
      if (!h) out = { s: "todo" };
      else if (h.via === "id" || h.via === "doi") out = { s: h.inColl ? "coll" : "hal", url: h.uri };
      else {
        const b = best(it, h.candidates || []);
        out = !b ? { s: "todo" } : b.j === "sure" ? { s: b.doc.inColl ? "coll" : "hal", url: b.doc.uri } : { s: "prob", url: b.doc.uri };
      }
      put(it, out); if (cache) cache[sig(it)] = { o: out, t: Date.now() };
    });
    async function worker() {
      while (next < chunks.length) {
        const chunk = chunks[next++];
        try {
          const r = await fetch("/.netlify/functions/hal-check", { method: "POST", body: JSON.stringify({ items: chunk.map((it) => ({ k: it.key, halId: it.halId || "", doi: doiN(it.doi), title: it.title })) }) });
          if (!r.ok) throw 0;
          apply(chunk, (await r.json()).matches || {});
        } catch (e) { chunk.forEach((it) => res.set(it.key, { s: "err" })); }
        finished += chunk.length;
        if (opts.progress) opts.progress({ done: finished, total: todo.length });
        done();
      }
    }
    // trois paquets de 40 notices en parallèle au plus
    await Promise.all([worker(), worker(), worker()].slice(0, Math.max(1, Math.min(3, chunks.length))));
    if (cache) cacheSave(cache);
    return res;
  }

  // Notices HAL d'un chercheur (par son idHAL)
  // ch : entrée de la liste des chercheurs → { via: "idhal" | "identifiant" | "nom", docs } ; voir hal-check.js
  async function author(ch) {
    const last = (v) => String(v || "").replace(/\/+$/, "").split("/").pop();
    const q = new URLSearchParams({ mode: "author", idhal: last(ch.idhal), orcid: last(ch.orcid), idref: last(ch.idref), nom: [ch.nom].concat(ch.variantes || []).join("|") });
    const r = await fetch("/.netlify/functions/hal-check?" + q);
    if (!r.ok) throw new Error("HAL");
    const d = await r.json(); return { via: d.via || "", docs: d.docs || [] };
  }
  window.HalStatus = { run, author, judge, idN, doiN, LABELS };
})();
