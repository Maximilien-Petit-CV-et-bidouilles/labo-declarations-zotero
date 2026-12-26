// Statut HAL de chaque publication : coll (dans la collection du labo) / hal (hors collection) / prob / todo
(function () {
  const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const doiN = (d) => String(d || "").toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "").trim();
  const idN = (s) => String(s || "").trim().toLowerCase().replace(/v\d+$/, "");
  const toks = (s) => new Set(norm(s).split(" ").filter((w) => w.length > 2));
  const yearOf = (it) => { const m = String(it.year || it.date || "").match(/(19|20)\d\d/); return m ? +m[0] : 0; };
  function sim(a, b) {
    if (!a.size || !b.size) return 0;
    let n = 0; a.forEach((w) => { if (b.has(w)) n++; });
    const m = Math.min(a.size, b.size);
    // un titre contenu dans l'autre (sous-titre ajouté) : correspondance probable
    return Math.max(n / (a.size + b.size - n), n === m && m >= 3 ? 0.8 : 0);
  }
  // 'sure' : titres quasi identiques et années cohérentes ; 'prob' : à vérifier à la main ; null : rien
  function judge(it, doc) {
    const v = sim(toks(it.title), toks(doc.title));
    if (v < 0.75) return null;
    const y1 = yearOf(it), y2 = doc.year || 0;
    return v >= 0.9 && (!y1 || !y2 || Math.abs(y1 - y2) <= 1) ? "sure" : "prob";
  }
  const LABELS = {
    coll: { txt: "Sur HAL (labo)", cls: "ok" },
    hal: { txt: "HAL, hors labo", cls: "warn" },
    prob: { txt: "À vérifier", cls: "warn" },
    todo: { txt: "À déposer", cls: "bad" },
    err: { txt: "Non vérifié", cls: "" },
  };
  const best = (it, docs) => {
    let b = null, bv = 0;
    docs.forEach((d) => { const j = judge(it, d); const v = j === "sure" ? 2 : j === "prob" ? 1 : 0; if (v > bv) { bv = v; b = { doc: d, j }; } });
    return b;
  };

  async function run(items, onDone) {
    const res = new Map();
    let coll;
    try {
      const r = await fetch("/.netlify/functions/hal-check");
      if (!r.ok) throw 0;
      coll = (await r.json()).docs || [];
    } catch (e) { items.forEach((it) => res.set(it.key, { s: "err" })); return res; }
    const byId = new Map(coll.map((d) => [idN(d.id), d]));
    const byDoi = new Map(coll.filter((d) => d.doi).map((d) => [d.doi, d]));
    const rest = [];
    items.forEach((it) => {
      const d = byId.get(idN(it.halId)) || byDoi.get(doiN(it.doi));
      if (d) return res.set(it.key, { s: "coll", url: d.uri });
      const b = best(it, coll);
      if (b) return res.set(it.key, { s: b.j === "sure" ? "coll" : "prob", url: b.doc.uri });
      rest.push(it);
    });
    if (onDone) onDone(res);
    for (let i = 0; i < rest.length; i += 40) {
      const chunk = rest.slice(i, i + 40);
      try {
        const r = await fetch("/.netlify/functions/hal-check", { method: "POST", body: JSON.stringify({ items: chunk.map((it) => ({ k: it.key, halId: it.halId || "", doi: doiN(it.doi), title: it.title })) }) });
        if (!r.ok) throw 0;
        const m = (await r.json()).matches || {};
        chunk.forEach((it) => {
          const h = m[it.key];
          if (!h) return res.set(it.key, { s: "todo" });
          if (h.via === "id" || h.via === "doi") return res.set(it.key, { s: h.inColl ? "coll" : "hal", url: h.uri });
          const b = best(it, h.candidates || []);
          if (!b) return res.set(it.key, { s: "todo" });
          res.set(it.key, b.j === "sure" ? { s: b.doc.inColl ? "coll" : "hal", url: b.doc.uri } : { s: "prob", url: b.doc.uri });
        });
      } catch (e) { chunk.forEach((it) => res.set(it.key, { s: "err" })); }
      if (onDone) onDone(res);
    }
    return res;
  }

  // Notices HAL d'un chercheur (par son idHAL)
  async function author(idhal) {
    const r = await fetch("/.netlify/functions/hal-check?mode=author&idhal=" + encodeURIComponent(idhal));
    if (!r.ok) throw new Error("HAL");
    return (await r.json()).docs || [];
  }
  window.HalStatus = { run, author, judge, idN, doiN, LABELS };
})();
