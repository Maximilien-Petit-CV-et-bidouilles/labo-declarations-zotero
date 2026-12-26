// Contrôle qualité des notices Zotero avant dépôt dans HAL (X2HAL) : repère ce qui manque ou pose problème
(function () {
  const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const doiN = (d) => String(d || "").trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "");
  const yearOf = (it) => (String(it.date || it.year || "").match(/(19|20)\d\d/) || [""])[0];
  const LANGS = new Set(["francais", "french", "anglais", "english", "espagnol", "spanish", "allemand", "german", "italien", "italian", "portugais", "portuguese"]);
  const EXPORTABLE = new Set(["journalArticle", "conferencePaper", "bookSection", "book"]);

  // sev : 1 = à corriger avant export, 2 = à vérifier, 3 = information
  const PROBLEMS = {
    title: { sev: 1, label: "Titre manquant" },
    authors: { sev: 1, label: "Aucun auteur" },
    year: { sev: 1, label: "Date de publication manquante" },
    venue: { sev: 1, label: "Revue, conférence ou ouvrage non renseigné" },
    language: { sev: 2, label: "Langue absente ou non reconnue" },
    firstname: { sev: 2, label: "Prénom abrégé (X2HAL recommande les prénoms en entier)" },
    onefield: { sev: 2, label: "Nom d'auteur saisi en un seul champ" },
    place: { sev: 2, label: "Lieu de conférence sans pays (format « ville, pays » attendu)" },
    confdate: { sev: 3, label: "Communication : date de début de la conférence (jour exact) non renseignée" },
    confmeta: { sev: 3, label: "Communication : public, comité de lecture, invitation ou actes non renseignés (à compléter dans X2HAL)" },
    doi: { sev: 2, label: "DOI mal formé" },
    issn: { sev: 2, label: "ISSN mal formé" },
    dup: { sev: 2, label: "Doublon possible dans Zotero" },
    nodoi: { sev: 3, label: "Article sans DOI (X2HAL pourra moins compléter la notice)" },
    noissn: { sev: 3, label: "Article sans ISSN (la revue sera créée par son nom dans HAL)" },
    type: { sev: 3, label: "Type de document non géré par l'export X2HAL (à déposer à la main)" },
  };

  function langOk(l) {
    l = String(l || "").trim();
    return /^[a-z]{2}([-_][A-Za-z]{2})?$/.test(l) || LANGS.has(norm(l));
  }

  // Retourne [{ it, codes: [{code, detail}] }] pour chaque publication ayant au moins un problème
  function check(items) {
    const byDoi = new Map(), byTitle = new Map();
    items.forEach((it) => {
      const d = doiN(it.doi); if (d) (byDoi.get(d) || byDoi.set(d, []).get(d)).push(it);
      const t = norm(it.title) + "|" + yearOf(it); if (norm(it.title)) (byTitle.get(t) || byTitle.set(t, []).get(t)).push(it);
    });
    const out = [];
    items.forEach((it) => {
      const c = []; const add = (code, detail) => c.push({ code, detail: detail || "" });
      const type = it.itemType;
      if (!norm(it.title)) add("title");
      const creators = (Array.isArray(it.creators) ? it.creators : []).filter((x) => !x.creatorType || x.creatorType === "author" || x.creatorType === "editor");
      if (!creators.length) add("authors");
      if (!yearOf(it)) add("year");
      if (!EXPORTABLE.has(type)) add("type", type);
      else {
        const venue = { journalArticle: it.publicationTitle, conferencePaper: it.conferenceName || it.proceedingsTitle, bookSection: it.bookTitle, book: "ok" }[type];
        if (!venue) add("venue");
        if (!langOk(it.language)) add("language", it.language || "");
        if (type === "conferencePaper" && !/,/.test(it.place || "")) add("place", it.place || "");
        if (type === "conferencePaper") {
          const tex = it.tex || {};
          if (!/^\d{4}-\d{2}-\d{2}$/.test(tex["x-conferencestartdate"] || "") && !/^\d{4}-\d{2}-\d{2}$/.test(it.date || "")) add("confdate");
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
      const dupes = [byDoi.get(doiN(it.doi)), byTitle.get(norm(it.title) + "|" + yearOf(it))].filter((g) => g && g.length > 1);
      if (dupes.length) add("dup", dupes[0].filter((x) => x !== it).map((x) => x.title).join(" ; "));
      if (c.length) out.push({ it, codes: c });
    });
    return out;
  }

  const api = { check, PROBLEMS, yearOf };
  if (typeof module !== "undefined") module.exports = api; else window.QC = api;
})();
