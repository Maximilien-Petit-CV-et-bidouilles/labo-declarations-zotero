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

  // DOI et adresses : recopiés tels quels, comme le fait Zotero (« \\_ » donnerait un DOI faux)
  const raw = (s) => String(s || "").replace(/[{}\s\\]/g, "").trim();
  // Mois et jour de parution, si la notice les donne : « 2025-06-04 », « 2025/06 », « 06/2025 »
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  function yearMonth(v) {
    const t = String(v || "").trim(), full = isoDay(t); if (full) return full.slice(0, 7);
    let m = t.match(/^((?:19|20)\d\d)[-\/.](\d{1,2})$/); if (m) m = [0, m[1], m[2]]; else if ((m = t.match(/^(\d{1,2})[-\/.]((?:19|20)\d\d)$/))) m = [0, m[2], m[1]];
    return m && +m[2] >= 1 && +m[2] <= 12 ? m[1] + "-" + m[2].padStart(2, "0") : "";
  }
  // Étiquettes de classement du laboratoire : jamais des mots-clés
  const NOT_KEYWORD = /^(?:FNEGE|HCERES|HCÉRES|CNRS|ABS|DDRS|ODD|PICMAP|MOPTIS|OCSO|HALID)(?![\p{L}\d])/iu;
  const keywords = (it) => (it.tags || []).map((t) => String(t || "").trim()).filter((t) => t && !NOT_KEYWORD.test(t));
  // Noms à relire dans Zotero : particule restée au bout du prénom (« Saïd, Khalil Aït »), prénom absent ou réduit à une initiale
  const PARTICLE = /\s(?:aït|ait|ben|bel|el|al|de|du|des|d['’]|la|le|von|van|der|den|di|da|dos|philip)$/i;
  function nameDoubt(c) {
    const fn = String(c.firstName || "").trim(), ln = String(c.lastName || "").trim();
    if (!ln) return "";
    if (!fn) return "sans prénom";
    if (PARTICLE.test(" " + fn)) return "nom mal coupé";
    return /^(?:\p{Lu}\.?[\s-]*){1,3}$/u.test(fn) ? "prénom abrégé" : "";
  }
  const AUDIENCE = { international: "International", national: "National" };

  // Options : domain (« shs » par défaut), defaultLang, tagsAsKeywords, audience, popular, peer (valeurs du lot, vides = non précisé)
  // Retourne { entry, missing: [champs à compléter], block: [ceux que X2HAL exige], directed: livre sans auteur, avec des directeurs }
  function toBibtex(it, opts = {}) {
    const type = TYPE[it.itemType];
    if (!type) return null;
    const f = [], missing = [], block = [];
    const need = (label) => { missing.push(label); block.push(label); };
    const add = (k, v) => { if (v) f.push(`  ${k} = {${v}}`); };

    const creators = Array.isArray(it.creators) ? it.creators : [];
    const authors = creators.filter((c) => !c.creatorType || c.creatorType === "author").map(person).filter(Boolean);
    const editors = creators.filter((c) => c.creatorType === "editor").map(person).filter(Boolean);
    const year = yearOf(it);
    const language = lang(it, opts.defaultLang);

    add("title", esc(it.title)); if (!it.title) need("titre");
    // Direction d'ouvrage : le fichier exige un auteur et n'a pas de rôle « éditeur scientifique » ; la fenêtre d'export dit à qui le donner ensuite.
    // Pour un chapitre, un article ou une communication, les directeurs du volume ne sont pas les auteurs du texte.
    const directed = type === "book" && !authors.length && editors.length > 0;
    add("author", (directed ? editors : authors).join(" and ")); if (!directed && !authors.length) need("auteur");
    add("year", year); if (!year) need("année");
    add("x-language", language); if (!language) need("langue");

    add("x-domain", opts.domain === undefined ? "shs" : opts.domain); if (opts.domain === "") need("domaine");
    const yn = { yes: "Yes", no: "No" };

    if (type === "article") {
      add("journal", esc(it.publicationTitle)); if (!it.publicationTitle) need("revue");
      add("issn", esc((String(it.issn || "").match(/\d{4}-?\d{3}[\dXx]/) || [it.issn])[0]));   // un seul ISSN : Zotero en contient souvent deux
      add("volume", esc(it.volume)); add("number", esc(it.issue));
      add("x-peerreviewing", yn[opts.peer]);
    } else if (type === "inproceedings") {
      const tex = it.tex || {};
      const conf = it.conferenceName || it.proceedingsTitle;
      add("booktitle", esc(conf)); if (!conf) need("nom de la conférence");
      // address = « Ville,Pays » (format attendu par X2HAL, pays en français ou en anglais)
      const place = String(it.place || "").split(",").map((x) => x.trim()).filter(Boolean);
      if (place.length >= 2) add("address", esc(place.slice(0, -1).join(" ")) + "," + esc(place[place.length - 1]));
      const cc = /^[A-Za-z]{2}$/.test(tex["x-country"] || "") ? tex["x-country"].toUpperCase() : "";
      if (place.length < 2) {
        if (cc && place.length) add("x-city", esc(place[0]));
        else { add("address", esc(it.place)); need("lieu (ville, pays)"); }
      }
      add("x-country", cc);
      // date de début : ligne tex.x-conferencestartdate, sinon date complète de la notice, sinon l'année
      const okDate = (d) => /^\d{4}(-\d{2}(-\d{2})?)?$/.test(d || "");
      const start = okDate(tex["x-conferencestartdate"]) ? tex["x-conferencestartdate"]
        : okDate(tex.conferencestartdate) ? tex.conferencestartdate
        : isoDay(it.date) || yearMonth(it.date) || year;
      add("x-conferencestartdate", start);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start || "")) missing.push("date de début de la conférence (jour exact)");
      if (okDate(tex["x-conferenceenddate"])) add("x-conferenceenddate", tex["x-conferenceenddate"]);
      const AUD = { international: "International", internationale: "International", national: "National", nationale: "National", "not set": "Not set", "non spécifiée": "Not set", "non specifiee": "Not set" };
      const YN = { yes: "Yes", oui: "Yes", no: "No", non: "No" };
      const aud = AUD[String(tex["x-audience"] || "").toLowerCase()] || AUDIENCE[opts.audience];
      add("x-audience", aud); if (!aud) missing.push("public (international / national)");
      const ask = (key, label) => { const v = YN[String(tex[key] || "").toLowerCase()]; add(key, v); if (!v) missing.push(label); };
      ask("x-peerreviewing", "comité de lecture (oui / non)");
      ask("x-invitedcommunication", "communication invitée (oui / non)");
      ask("x-proceedings", "publiée dans des actes (oui / non)");
      add("volume", esc(it.volume)); add("number", esc(it.issue));
      add("publisher", esc(it.publisher)); add("series", esc(it.series));
    } else if (type === "incollection") {
      add("booktitle", esc(it.bookTitle)); if (!it.bookTitle) need("titre de l'ouvrage");
      add("publisher", esc(it.publisher)); add("isbn", esc(it.isbn)); add("volume", esc(it.volume)); add("series", esc(it.series)); add("x-publicationlocation", esc(it.place));
      if (editors.length && authors.length) add("editor", editors.join(" and "));
    } else {
      add("publisher", esc(it.publisher)); add("isbn", esc(it.isbn)); add("volume", esc(it.volume)); add("series", esc(it.series)); add("x-publicationlocation", esc(it.place));
      if (editors.length && authors.length) add("editor", editors.join(" and "));
    }
    if (type !== "inproceedings") {
      add("x-audience", AUDIENCE[opts.audience]);
      // parution : mois en abréviation BibTeX, comme l'export de Zotero ; pour une communication, la date est celle du colloque
      const ym = yearMonth(it.date), day = isoDay(it.date);
      if (ym) f.push(`  month = ${MONTHS[+ym.slice(5, 7) - 1]}`);
      if (day) add("day", String(+day.slice(8, 10)));
    }
    add("x-popularlevel", yn[opts.popular]);
    if (it.abstractNote) add("abstract", esc(it.abstractNote));
    add("pages", esc(pagesN(it.pages)));
    add("doi", raw(doiN(it.doi)));
    add("url", raw(it.url));
    const kw = opts.tagsAsKeywords ? keywords(it).map((t) => esc(t).replace(/;/g, ",")) : [];
    add("keywords", kw.join("; "));      // facultatifs en gestion : leur absence n'est pas signalée

    const key = "larequoi_" + String(it.key || Math.random().toString(36).slice(2, 10)).replace(/[^A-Za-z0-9_]/g, "");
    return { entry: `@${type}{${key},\n${f.join(",\n")}\n}`, missing, block, directed };
  }

  function download(name, text) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" })); // UTF-8 sans BOM
    a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  const html = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
  const many = (n, one, more) => n + "\u00a0" + (n > 1 ? more : one);
  const link = (it) => { const t = html(it.title || "(sans titre)"); return /^https:\/\//.test(it.zoteroUrl || "") ? `<a href="${html(it.zoteroUrl)}" target="_blank" rel="noopener">${t}</a>` : t; };
  const authorsOf = (it) => (it.creators || []).filter((c) => !c.creatorType || c.creatorType === "author" || c.creatorType === "editor");
  // Ce qu'il vaut mieux corriger dans Zotero avant l'export, notice par notice
  function review(items, opts = {}) {
    const names = [], place = [], noLang = [], other = [], directed = [];
    items.forEach((it) => {
      const r = toBibtex(it, opts); if (!r) return;
      const bad = authorsOf(it).map((c) => [c, nameDoubt(c)]).filter((x) => x[1]).map(([c, why]) => `${c.lastName}, ${c.firstName || "?"} (${why})`);
      if (bad.length) names.push([it, bad.join(" ; ")]);
      if (r.block.includes("lieu (ville, pays)")) place.push([it, ""]);
      if (r.directed) directed.push([it, authorsOf(it).filter((c) => c.creatorType === "editor").map((c) => [c.lastName || c.name, c.firstName].filter(Boolean).join(", ")).join(" ; ")]);
      if (!lang(it, "")) noLang.push([it, ""]);
      const rest = r.block.filter((b) => b !== "lieu (ville, pays)" && b !== "langue"); if (rest.length) other.push([it, "manque : " + rest.join(", ")]);
    });
    return { names, place, lang: noLang, other, directed };
  }
  function fixes(items, opts, box) {
    const w = review(items, opts), opened = new Set([...box.querySelectorAll("details[open]")].map((d) => d.dataset.k));
    const part = (k, title) => !w[k].length ? "" : `<details data-k="${k}"${opened.has(k) ? " open" : ""}><summary>${title}\u00a0: ${many(w[k].length, "notice", "notices")}</summary><ul>${w[k].map(([it, why]) => `<li>${link(it)}${why ? `<br><span class="muted">${html(why)}</span>` : ""}</li>`).join("")}</ul></details>`;
    const out = part("names", "Noms d’auteurs à vérifier") + part("place", "Communications sans ville ni pays (obligatoire)") + part("other", "Autre champ obligatoire absent")
      + part("lang", opts.defaultLang ? `Langue absente, exportée en ${opts.defaultLang === "en" ? "anglais" : "français"}` : "Langue absente (obligatoire)");
    const dir = !w.directed.length ? "" : `<p><b>À régler après l’export</b></p>${part("directed", "Directions d’ouvrage")}<p class="muted">Le fichier présente ces personnes comme auteurs. Dans X2HAL ou dans la notice HAL, donnez-leur le rôle «\u00a0Éditeur scientifique\u00a0».</p>`;
    return (out ? `<p><b>À corriger de préférence dans Zotero avant l’export</b></p>${out}` : "") + dir;
  }
  // X2HAL n'a pas de champ d'affiliation : elle se choisit à l'écran, auteur par auteur
  function affiliations(items) {
    const C = window.CollabCore, L = typeof CHERCHEURS !== "undefined" ? CHERCHEURS : null, found = new Set();
    if (C && L) { const m = C.matcher(L); items.forEach((it) => m(it).forEach((i) => found.add(L[i].nom))); }
    const list = [...found].sort((a, b) => a.localeCompare(b, "fr"));
    return `<p>Le fichier ne peut pas porter l’affiliation : elle se règle dans X2HAL, à l’étape «\u00a0Générer les affiliations\u00a0». Pour chaque auteur du laboratoire, gardez une seule structure, le <b>LAREQUOI</b> (n°\u00a0<b>442419</b> dans AuréHAL), et supprimez les autres propositions.</p>`
      + (list.length ? `<p>Auteurs du laboratoire dans ce lot (${list.length})\u00a0:</p><ul>${list.map((x) => `<li>${html(x)}</li>`).join("")}</ul>` : "")
      + `<p class="muted">Un coauteur extérieur ne doit pas être rattaché au LAREQUOI.</p>`;
  }

  // Fenêtre d'export : items = publications Zotero ; status = Map key -> {s}
  function open(items, status, label) {
    const ready = status && status.size;
    const css = document.getElementById("x2css") || Object.assign(document.createElement("style"), { id: "x2css", textContent:
      "#x2dlg{margin:auto;max-width:560px;width:92vw;border:1px solid var(--rule,#ccc);padding:20px;font:inherit}#x2dlg h3{margin:0 0 8px}" +
      "#x2dlg label{display:block;margin:8px 0}#x2dlg input[type=checkbox]{appearance:auto;width:20px;height:20px;min-height:0;margin:0 6px 0 0;padding:0;vertical-align:-4px;accent-color:#8b1a2a}#x2dlg select{width:100%;padding:8px}#x2dlg .row{display:flex;gap:10px;justify-content:flex-end;margin-top:16px}" +
      "#x2dlg ul{max-height:160px;overflow:auto;font-size:.85rem}#x2dlg .muted{color:var(--muted,#666);font-size:.88rem}#x2dlg details{margin:8px 0}#x2dlg summary{cursor:pointer;padding:4px 0}#x2dlg li{overflow-wrap:anywhere}#x2dlg li a{color:var(--accent,#8b1a2a)}#x2fix p{margin:16px 0 4px}#x2dlg .x2grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:0 14px}#x2dlg select{width:100%;max-width:100%}" });
    document.head.append(css);
    document.getElementById("x2dlg")?.remove();
    const dlg = document.createElement("dialog"); dlg.id = "x2dlg";
    dlg.innerHTML = `<h3>Export pour X2HAL</h3>
      <p class="muted" id="x2sum"></p>
      <label><input type="checkbox" id="x2prob"> Inclure aussi les « À vérifier » (risque de doublon, X2HAL les signalera)</label>
      <label><input type="checkbox" id="x2tags" checked> Utiliser les étiquettes Zotero comme mots-clés (sauf classements : FNEGE, axes…)</label>
      <div class="x2grid">
      <label>Domaine HAL
        <select id="x2dom"><option value="shs">Sciences de l’Homme et Société (shs)</option><option value="shs.gestion">Gestion et management (shs.gestion)</option></select></label>
      <label>Langue si Zotero n’en indique pas
        <select id="x2lang"><option value="fr">Français</option><option value="en">Anglais</option><option value="">Aucune (à compléter dans X2HAL)</option></select></label>
      <label>Public
        <select id="x2aud"><option value="">Ne pas préciser</option><option value="international">International</option><option value="national">National</option></select></label>
      <label>Comité de lecture (articles)
        <select id="x2peer"><option value="">Ne pas préciser</option><option value="yes">Oui</option><option value="no">Non</option></select></label>
      <label>Vulgarisation
        <select id="x2pop"><option value="">Ne pas préciser</option><option value="no">Non</option><option value="yes">Oui</option></select></label>
      <label>Découpage
        <select id="x2split"><option value="year">Un fichier par année (50 max.)</option><option value="one">Un seul fichier (50 max.)</option></select></label>
      </div>
      <p class="muted">Ces choix valent pour tout le lot. Ce qu’une communication indique déjà est gardé.</p>
      <div id="x2fix"></div>
      <details><summary>À compléter ensuite dans X2HAL</summary><div id="x2miss"></div></details>
      <details><summary>Affiliations : mettre le LAREQUOI</summary><div id="x2aff"></div></details>
      <p class="muted">Essayez d’abord sur le
        <a href="https://qlf-x2hal.inria.fr/" target="_blank" rel="noopener">bac à sable</a>.</p>
      <div class="row"><button type="button" id="x2cancel">Fermer</button><button type="button" class="primary" id="x2go">Télécharger</button></div>`;
    document.body.append(dlg);
    const $ = (id) => dlg.querySelector("#" + id);
    let files = [];
    function compute() {
      const wanted = new Set(["todo"]); if ($("x2prob").checked) wanted.add("prob");
      const opts = { defaultLang: $("x2lang").value, tagsAsKeywords: $("x2tags").checked, domain: $("x2dom").value, audience: $("x2aud").value, peer: $("x2peer").value, popular: $("x2pop").value };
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
      $("x2fix").innerHTML = fixes(rows.map((x) => x.it), opts, $("x2fix")); $("x2aff").innerHTML = affiliations(rows.map((x) => x.it));
      $("x2go").disabled = !files.length;
    }
    ["x2prob", "x2tags", "x2lang", "x2split", "x2dom", "x2aud", "x2peer", "x2pop"].forEach((id) => $(id).addEventListener("change", compute));
    $("x2cancel").addEventListener("click", () => dlg.close());
    $("x2go").addEventListener("click", () => files.forEach((f, i) => setTimeout(() => download(f.name, f.text), i * 400)));
    compute(); dlg.showModal();
  }

  // Enregistre une liste choisie ailleurs (bilan d'un CV, page Import), 50 notices au plus par fichier
  function save(items, label, opts) {
    const list = items.map((it) => toBibtex(it, opts)).filter(Boolean);
    for (let i = 0; i < list.length; i += 50) setTimeout(() => download(`x2hal-${label}${list.length > 50 ? "-" + (i / 50 + 1) : ""}.bib`, list.slice(i, i + 50).map((r) => r.entry).join("\n\n") + "\n"), i * 8);
  }

  window.HalBib = { toBibtex, review, nameDoubt, open, save };
})();
