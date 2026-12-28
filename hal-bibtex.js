// Export BibTeX pour X2HAL (https://x2hal.inria.fr) à partir des publications Zotero
// Règles : doc.hal.science/x2hal (champs obligatoires par type, équivalence des types, auteur « Nom, Prénom »)
(function () {
  const TYPE = { journalArticle: "article", conferencePaper: "inproceedings", bookSection: "incollection", book: "book" };
  const LANGS = { francais: "fr", french: "fr", anglais: "en", english: "en", espagnol: "es", spanish: "es", allemand: "de", german: "de", italien: "it", italian: "it", portugais: "pt", portuguese: "pt" };

  const esc = (s) => String(s || "").replace(/\\/g, " ").replace(/[{}]/g, "").replace(/([&%$#_])/g, "\\$1")
    .replace(/~/g, "\\textasciitilde{}").replace(/\^/g, "\\textasciicircum{}").replace(/\s+/g, " ").trim();
  const yearOf = (it) => { const m = String(it.date || it.year || "").match(/(19|20)\d\d/); return m ? m[0] : ""; };
  const doiN = (d) => String(d || "").trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
  const pagesN = (p) => String(p || "").trim().replace(/\s*[-–—]+\s*/g, "--");

  // Langue : « fr », « FR », « fr-FR », « fre », « Français », « fr, en » (on garde la première)
  const ISO3 = { fre: "fr", fra: "fr", eng: "en", ger: "de", deu: "de", spa: "es", ita: "it", por: "pt", dut: "nl", nld: "nl", ara: "ar", chi: "zh", zho: "zh", rus: "ru" };
  function lang(it, fallback) {
    const first = String(it.language || "").split(/[,;/]+|\s+(?:et|and)\s+/i)[0].trim();
    if (/^[A-Za-z]{2}([-_][A-Za-z]{2,4})?$/.test(first)) return first.slice(0, 2).toLowerCase();
    const n = first.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    return ISO3[n] || LANGS[n] || fallback || "";
  }
  // Date au jour près, en AAAA-MM-JJ, depuis les formats courants (même fonction dans controle-qualite.js) ; "" si absente ou ambiguë
  const MOIS = { jan: 1, fev: 2, feb: 2, mar: 3, avr: 4, apr: 4, mai: 5, may: 5, aou: 8, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  function isoDay(raw) {
    const t = String(raw || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    let y, m, d, x;
    const ok = () => { const dim = new Date(Date.UTC(y, m, 0)).getUTCDate(); return m >= 1 && m <= 12 && d >= 1 && d <= dim; };
    const mon = (w) => (w.startsWith("jul") || w.startsWith("juil")) ? 7 : (w.startsWith("jun") || w.startsWith("juin")) ? 6 : MOIS[w.slice(0, 3)] || 0;
    if ((x = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[t ].*)?$/)) || (x = t.match(/^(\d{4})[\/.](\d{1,2})[\/.](\d{1,2})$/))) { y = +x[1]; m = +x[2]; d = +x[3]; }
    else if ((x = t.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/))) {
      y = +x[3]; const a = +x[1], b = +x[2];
      if (a > 12) { d = a; m = b; } else if (b > 12) { m = a; d = b; } else if (a === b) { d = a; m = b; } else return "";
    }
    else if ((x = t.match(/^(\d{1,2})(?:er|st|nd|rd|th)?\s+([a-z]+)\.?,?\s+(\d{4})$/))) { d = +x[1]; m = mon(x[2]); y = +x[3]; }
    else if ((x = t.match(/^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/))) { m = mon(x[1]); d = +x[2]; y = +x[3]; }
    else return "";
    if (!ok()) return "";
    return String(y).padStart(4, "0") + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
  }
  function person(c) {
    if (c.lastName) return esc(c.lastName) + (c.firstName ? ", " + esc(c.firstName) : "");
    return esc(c.name);
  }

  // Retourne { entry, missing: [champs à compléter dans X2HAL] }
  function toBibtex(it, opts = {}) {
    const type = TYPE[it.itemType];
    if (!type) return null;
    const f = [], missing = [];
    const add = (k, v) => { if (v) f.push(`  ${k} = {${v}}`); };

    const creators = Array.isArray(it.creators) ? it.creators : [];
    const authors = creators.filter((c) => !c.creatorType || c.creatorType === "author").map(person).filter(Boolean);
    const editors = creators.filter((c) => c.creatorType === "editor").map(person).filter(Boolean);
    const year = yearOf(it);
    const language = lang(it, opts.defaultLang);

    add("title", esc(it.title)); if (!it.title) missing.push("titre");
    add("author", (authors.length ? authors : editors).join(" and ")); if (!authors.length && !editors.length) missing.push("auteur");
    add("year", year); if (!year) missing.push("année");
    add("x-language", language); if (!language) missing.push("langue");

    if (type === "article") {
      add("journal", esc(it.publicationTitle)); if (!it.publicationTitle) missing.push("revue");
      add("issn", esc((String(it.issn || "").match(/\d{4}-?\d{3}[\dXx]/) || [it.issn])[0]));   // un seul ISSN : Zotero en contient souvent deux
      add("volume", esc(it.volume)); add("number", esc(it.issue));
    } else if (type === "inproceedings") {
      const tex = it.tex || {};
      const conf = it.conferenceName || it.proceedingsTitle;
      add("booktitle", esc(conf)); if (!conf) missing.push("nom de la conférence");
      // address = « Ville,Pays » (format attendu par X2HAL, pays en français ou en anglais)
      const place = String(it.place || "").split(",").map((x) => x.trim()).filter(Boolean);
      if (place.length >= 2) add("address", esc(place.slice(0, -1).join(" ")) + "," + esc(place[place.length - 1]));
      else { add("address", esc(it.place)); missing.push("lieu (ville, pays)"); }
      if (/^[A-Za-z]{2}$/.test(tex["x-country"] || "")) add("x-country", tex["x-country"].toUpperCase());
      // date de début : ligne tex.x-conferencestartdate, sinon date complète de la notice, sinon l'année
      const okDate = (d) => /^\d{4}(-\d{2}(-\d{2})?)?$/.test(d || "");
      const start = okDate(tex["x-conferencestartdate"]) ? tex["x-conferencestartdate"]
        : okDate(tex.conferencestartdate) ? tex.conferencestartdate
        : isoDay(it.date) || year;
      add("x-conferencestartdate", start);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start || "")) missing.push("date de début de la conférence (jour exact)");
      if (okDate(tex["x-conferenceenddate"])) add("x-conferenceenddate", tex["x-conferenceenddate"]);
      const AUD = { international: "International", internationale: "International", national: "National", nationale: "National", "not set": "Not set", "non spécifiée": "Not set", "non specifiee": "Not set" };
      const YN = { yes: "Yes", oui: "Yes", no: "No", non: "No" };
      const aud = AUD[String(tex["x-audience"] || "").toLowerCase()];
      add("x-audience", aud); if (!aud) missing.push("public (international / national)");
      const yn = (key, label) => { const v = YN[String(tex[key] || "").toLowerCase()]; add(key, v); if (!v) missing.push(label); };
      yn("x-peerreviewing", "comité de lecture (oui / non)");
      yn("x-invitedcommunication", "communication invitée (oui / non)");
      yn("x-proceedings", "publiée dans des actes (oui / non)");
      add("volume", esc(it.volume)); add("number", esc(it.issue));
      add("publisher", esc(it.publisher)); add("series", esc(it.series));
    } else if (type === "incollection") {
      add("booktitle", esc(it.bookTitle)); if (!it.bookTitle) missing.push("titre de l'ouvrage");
      add("publisher", esc(it.publisher)); add("isbn", esc(it.isbn)); add("volume", esc(it.volume)); add("series", esc(it.series));
      if (editors.length && authors.length) add("editor", editors.join(" and "));
    } else {
      add("publisher", esc(it.publisher)); add("isbn", esc(it.isbn)); add("volume", esc(it.volume)); add("series", esc(it.series));
      if (editors.length && authors.length) add("editor", editors.join(" and "));
    }
    if (it.abstractNote) add("abstract", esc(it.abstractNote));
    add("pages", esc(pagesN(it.pages)));
    add("doi", esc(doiN(it.doi)));
    add("url", esc(it.url));
    const kw = opts.tagsAsKeywords ? (it.tags || []).map(esc).filter(Boolean) : [];
    add("keywords", kw.join("; ")); if (!kw.length) missing.push("mots-clés");

    const key = "larequoi_" + String(it.key || Math.random().toString(36).slice(2, 10)).replace(/[^A-Za-z0-9_]/g, "");
    return { entry: `@${type}{${key},\n${f.join(",\n")}\n}`, missing };
  }

  function download(name, text) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" })); // UTF-8 sans BOM
    a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // Fenêtre d'export : items = publications Zotero ; status = Map key -> {s}
  function open(items, status, label) {
    const ready = status && status.size;
    const css = document.getElementById("x2css") || Object.assign(document.createElement("style"), { id: "x2css", textContent:
      "#x2dlg{margin:auto;max-width:560px;width:92vw;border:1px solid var(--rule,#ccc);padding:20px;font:inherit}#x2dlg h3{margin:0 0 8px}" +
      "#x2dlg label{display:block;margin:8px 0}#x2dlg input[type=checkbox]{appearance:auto;width:20px;height:20px;min-height:0;margin:0 6px 0 0;padding:0;vertical-align:-4px;accent-color:#8b1a2a}#x2dlg select{width:100%;padding:8px}#x2dlg .row{display:flex;gap:10px;justify-content:flex-end;margin-top:16px}" +
      "#x2dlg ul{max-height:160px;overflow:auto;font-size:.85rem}#x2dlg .muted{color:var(--muted,#666);font-size:.88rem}" });
    document.head.append(css);
    document.getElementById("x2dlg")?.remove();
    const dlg = document.createElement("dialog"); dlg.id = "x2dlg";
    dlg.innerHTML = `<h3>Export pour X2HAL</h3>
      <p class="muted" id="x2sum"></p>
      <label><input type="checkbox" id="x2prob"> Inclure aussi les « À vérifier » (risque de doublon, X2HAL les signalera)</label>
      <label><input type="checkbox" id="x2tags"> Utiliser les étiquettes Zotero comme mots-clés</label>
      <label>Langue par défaut si Zotero n’en indique pas
        <select id="x2lang"><option value="fr">Français</option><option value="en">Anglais</option><option value="">Aucune (à compléter dans X2HAL)</option></select></label>
      <label>Découpage
        <select id="x2split"><option value="year">Un fichier par année (50 notices maximum)</option><option value="one">Un seul fichier (50 notices maximum)</option></select></label>
      <details><summary>À compléter ensuite dans X2HAL</summary><div id="x2miss"></div></details>
      <p class="muted">Dans X2HAL, choisissez le domaine pour toute la liste à la création de l’import. Essayez d’abord sur le
        <a href="https://qlf-x2hal.inria.fr/" target="_blank" rel="noopener">bac à sable</a>.</p>
      <div class="row"><button type="button" id="x2cancel">Fermer</button><button type="button" class="primary" id="x2go">Télécharger</button></div>`;
    document.body.append(dlg);
    const $ = (id) => dlg.querySelector("#" + id);
    let files = [];
    function compute() {
      const wanted = new Set(["todo"]); if ($("x2prob").checked) wanted.add("prob");
      const opts = { defaultLang: $("x2lang").value, tagsAsKeywords: $("x2tags").checked };
      const rows = items.filter((it) => wanted.has(status.get(it.key)?.s)).map((it) => ({ it, r: toBibtex(it, opts) })).filter((x) => x.r);
      const groups = {};
      rows.forEach((x) => { const g = $("x2split").value === "year" ? (yearOf(x.it) || "sans-date") : "tout"; (groups[g] = groups[g] || []).push(x); });
      files = [];
      Object.keys(groups).sort().forEach((g) => {
        const list = groups[g];
        for (let i = 0; i < list.length; i += 50) files.push({ name: `x2hal-${label}-${g}${list.length > 50 ? "-" + (i / 50 + 1) : ""}.bib`, text: list.slice(i, i + 50).map((x) => x.r.entry).join("\n\n") + "\n", n: Math.min(50, list.length - i) });
      });
      const miss = {};
      rows.forEach((x) => x.r.missing.forEach((m) => (miss[m] = (miss[m] || 0) + 1)));
      $("x2sum").textContent = !ready ? "La vérification HAL n’est pas terminée : réessayez dans un instant."
        : rows.length ? `${rows.length} publication(s) à déposer, réparties en ${files.length} fichier(s).` : "Aucune publication à déposer dans la sélection actuelle.";
      $("x2miss").innerHTML = Object.keys(miss).length ? "<ul>" + Object.entries(miss).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<li>${k} : ${v} notice(s)</li>`).join("") + "</ul>" : "<p class='muted'>Rien à signaler.</p>";
      $("x2go").disabled = !files.length;
    }
    ["x2prob", "x2tags", "x2lang", "x2split"].forEach((id) => $(id).addEventListener("change", compute));
    $("x2cancel").addEventListener("click", () => dlg.close());
    $("x2go").addEventListener("click", () => files.forEach((f, i) => setTimeout(() => download(f.name, f.text), i * 400)));
    compute(); dlg.showModal();
  }

  // Enregistre une liste choisie ailleurs (bilan d'un CV, page Import), 50 notices au plus par fichier
  function save(items, label, opts) {
    const list = items.map((it) => toBibtex(it, opts)).filter(Boolean);
    for (let i = 0; i < list.length; i += 50) setTimeout(() => download(`x2hal-${label}${list.length > 50 ? "-" + (i / 50 + 1) : ""}.bib`, list.slice(i, i + 50).map((r) => r.entry).join("\n\n") + "\n"), i * 8);
  }

  window.HalBib = { toBibtex, open, save };
})();
