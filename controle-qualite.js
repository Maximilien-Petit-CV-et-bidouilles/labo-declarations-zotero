// Contrôle qualité des notices Zotero avant dépôt dans HAL (X2HAL) : repère ce qui manque ou pose problème
(function () {
  // lettres non décomposées par Unicode (mêmes règles que assets/collab-core.js) ; les alphabets non latins sont conservés
  const FOLD = { "ł": "l", "ø": "o", "ß": "ss", "æ": "ae", "œ": "oe", "đ": "d", "ð": "d", "þ": "th", "ı": "i" };
  const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[łøßæœđðþı]/g, (c) => FOLD[c]).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const doiN = (d) => String(d || "").trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "");
  const yearOf = (it) => (String(it.date || it.year || "").match(/(19|20)\d\d/) || [""])[0];
  const LANGS = new Set(["francais", "french", "anglais", "english", "espagnol", "spanish", "allemand", "german", "italien", "italian", "portugais", "portuguese"]);
  const ISO3 = new Set(["fre", "fra", "eng", "ger", "deu", "spa", "ita", "por", "dut", "nld", "ara", "chi", "zho", "rus"]);
  const TYPE_LAB = { journalArticle: "article", conferencePaper: "communication", bookSection: "chapitre", book: "livre" };
  const EXPORTABLE = new Set(["journalArticle", "conferencePaper", "bookSection", "book"]);

  // sev : 1 = à corriger avant export, 2 = à vérifier, 3 = information
  const PROBLEMS = {
    title: { sev: 1, label: "Titre manquant" },
    authors: { sev: 1, label: "Aucun auteur (les directeurs d’ouvrage ne suffisent pas pour un article, une communication ou un chapitre)" },
    year: { sev: 1, label: "Date de publication manquante" },
    venue: { sev: 1, label: "Revue, conférence ou ouvrage non renseigné" },
    language: { sev: 2, label: "Langue absente ou non reconnue" },
    firstname: { sev: 2, label: "Prénom abrégé (X2HAL recommande les prénoms en entier)" },
    onefield: { sev: 2, label: "Nom d’auteur saisi en un seul champ" },
    place: { sev: 2, label: "Lieu de conférence sans pays (format « ville, pays » attendu)" },
    confdate: { sev: 3, label: "Communication : date de début de la conférence (jour exact) absente, ou dans un format non reconnu (utiliser AAAA-MM-JJ)" },
    confmeta: { sev: 3, label: "Communication : public, comité de lecture, invitation ou actes non renseignés (à compléter dans X2HAL)" },
    doi: { sev: 2, label: "DOI mal formé" },
    issn: { sev: 2, label: "ISSN mal formé" },
    dup: { sev: 2, label: "Doublon possible dans Zotero" },
    nodoi: { sev: 3, label: "Article sans DOI (X2HAL pourra moins compléter la notice)" },
    noissn: { sev: 3, label: "Article sans ISSN (la revue sera créée par son nom dans HAL)" },
    type: { sev: 3, label: "Type de document non géré par l’export X2HAL (à déposer à la main)" },
  };

  // « fr », « FR », « fr-FR », « fre », « Français », « fr, en » (la première langue suffit) : même règle que l'export (hal-bibtex.js)
  function langOk(l) {
    const first = String(l || "").split(/[,;/]+|\s+(?:et|and)\s+/i)[0].trim();
    return /^[A-Za-z]{2}([-_][A-Za-z]{2,4})?$/.test(first) || ISO3.has(norm(first)) || LANGS.has(norm(first));
  }

  // Date au jour près en AAAA-MM-JJ depuis les formats courants (même fonction que dans hal-bibtex.js) ; "" si absente ou ambiguë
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

  // Retourne [{ it, codes: [{code, detail, links}] }] pour chaque publication de `items` ayant au moins un problème.
  // `all` = toute la bibliothèque : les doublons sont cherchés partout, même hors de la sélection affichée.
  function check(items, all) {
    const byDoi = new Map(), byTitle = new Map();
    (all || items).forEach((it) => {
      const d = doiN(it.doi); if (d) (byDoi.get(d) || byDoi.set(d, []).get(d)).push(it);
      const t = norm(it.title) + "|" + yearOf(it); if (norm(it.title)) (byTitle.get(t) || byTitle.set(t, []).get(t)).push(it);
    });
    const out = [];
    items.forEach((it) => {
      const c = []; const add = (code, detail, links) => c.push({ code, detail: detail || "", links: links || [] });
      const type = it.itemType;
      if (!norm(it.title)) add("title");
      const creators = (Array.isArray(it.creators) ? it.creators : []).filter((x) => !x.creatorType || x.creatorType === "author" || x.creatorType === "editor");
      // un livre peut n'avoir que des directeurs d'ouvrage ; article, communication et chapitre ont besoin d'au moins un auteur
      const hasAuthor = creators.some((x) => !x.creatorType || x.creatorType === "author");
      if (type === "book" ? !creators.length : !hasAuthor) add("authors", creators.length ? "directeurs d’ouvrage seulement" : "");
      if (!yearOf(it)) add("year");
      if (!EXPORTABLE.has(type)) add("type", type);
      else {
        const venue = { journalArticle: it.publicationTitle, conferencePaper: it.conferenceName || it.proceedingsTitle, bookSection: it.bookTitle, book: "ok" }[type];
        if (!venue) add("venue");
        if (!langOk(it.language)) add("language", it.language || "");
        if (type === "conferencePaper" && !/,/.test(it.place || "")) add("place", it.place || "");
        if (type === "conferencePaper") {
          const tex = it.tex || {};
          if (!/^\d{4}-\d{2}-\d{2}$/.test(tex["x-conferencestartdate"] || "") && !isoDay(it.date)) add("confdate", it.date ? "date saisie : " + it.date : "");
          const miss = ["x-audience", "x-peerreviewing", "x-invitedcommunication", "x-proceedings"].filter((k) => !tex[k]);
          if (miss.length) add("confmeta", miss.map((k) => k.replace("x-", "")).join(", "));
        }
        if (type === "journalArticle") {
          if (!it.doi) add("nodoi");
          if (!it.issn) add("noissn");
        }
      }
      const abbr = creators.filter((x) => x.lastName && x.firstName && /^[A-Za-zÀ-ÿ]\.?$/.test(String(x.firstName).trim().split(/[\s-]+/)[0])).map((x) => `${x.lastName}, ${x.firstName}`);
      if (abbr.length) add("firstname", abbr.join(" ; "));
      if (creators.some((x) => !x.lastName && x.name)) add("onefield", creators.filter((x) => !x.lastName).map((x) => x.name).join(" ; "));
      if (it.doi && !/^10\.\d{4,9}\/\S+$/.test(doiN(it.doi))) add("doi", it.doi);
      if (it.issn && !/^\d{4}-?\d{3}[\dXx]$/.test(String(it.issn).trim())) add("issn", it.issn);
      const others = new Set();
      [byDoi.get(doiN(it.doi)), byTitle.get(norm(it.title) + "|" + yearOf(it))].forEach((g) => (g || []).forEach((x) => { if (x !== it) others.add(x); }));
      if (others.size) {
        const o = [...others];
        add("dup", "autre notice : " + o.map((x) => [yearOf(x), TYPE_LAB[x.itemType] || x.itemType].filter(Boolean).join(", ")).join(" ; "),
          o.filter((x) => /^https:\/\//.test(x.zoteroUrl || "")).map((x) => ({ label: x.title || "(sans titre)", url: x.zoteroUrl })));
      }
      if (c.length) out.push({ it, codes: c });
    });
    return out;
  }

  const api = { check, PROBLEMS, yearOf, isoDay, langOk };
  if (typeof module !== "undefined") module.exports = api; else window.QC = api;
})();
