// netlify/functions/lib/zotero-item.js
// Validation et mise en forme d'une notice (même modèle que le formulaire de déclaration) → objet Zotero.
// Module partagé : un sous-dossier sans index.js n'est pas déployé comme fonction.

const { LIMITS, tooLong, tagsError } = require("../../../assets/limites.js");

const TYPES = ["book", "bookSection", "journalArticle", "conferencePaper"];

// chaîne nettoyée et plafonnée
// (un demi-caractère Unicode isolé est remplacé : il ferait échouer les liens et les envois)
const s = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max).toWellFormed();

// ── Champ Extra : le serveur reconstruit lui-même le bloc [DLAB] ──
// Le navigateur n'est pas une source fiable : à la création, seules les trois réponses du formulaire (HAL, communication, axes)
// sont acceptées, avec des valeurs contrôlées. Les marqueurs de traitement (hal_done, comms_done, dates, hal_id, ddrs, axes_auto…)
// ne peuvent être posés que par le back-office. Pour une saisie légitime, le résultat est identique à ce qui a été envoyé.
const AXES_ORDER = ["PICMAP", "MOPTIS", "OCSO"];
function sanitizeExtra(extra, maxLen) {
  const src = String(extra || "").replace(/\r\n?|[\u0085\u2028\u2029]/g, "\n");
  const re = /\[DLAB\]([\s\S]*?)\[\/DLAB\]/g;
  const first = re.exec(src);
  const flags = {};
  if (first) first[1].split("\n").forEach((l) => { const i = l.indexOf(":"), k = l.slice(0, i).trim(); if (i > 0 && /^[A-Za-z_]+$/.test(k)) flags[k] = l.slice(i + 1).trim(); });      // pas de regex sur la valeur : temps linéaire
  const block = [];
  ["hal_create", "comms_publish"].forEach((k) => { const v = String(flags[k] || "").toLowerCase(); if (v === "yes" || v === "no") block.push(`${k}: ${v}`); });
  if (flags.axes !== undefined) {
    const wanted = String(flags.axes).toUpperCase().split(/[,;\s]+/).filter(Boolean);
    const ok = AXES_ORDER.filter((a) => wanted.includes(a));
    block.push("axes: " + (ok.length ? ok.join(",") : "none"));
  }
  // estimation carbone du déplacement (facultative, informative) : valeurs numériques bornées ou mode connu, jamais de texte libre
  const CARBON_MODES = ["avion", "train", "voiture", "commun", "aucun", "inconnu"];
  const intIn = (v, lo, hi) => (/^\d{1,7}$/.test(String(v == null ? "" : v)) && +v >= lo && +v <= hi ? String(+v) : null);
  if (CARBON_MODES.includes(String(flags.carbon_mode || ""))) {
    const km = intIn(flags.carbon_km, 0, 20100), pe = intIn(flags.carbon_persons, 1, 50), kg = intIn(flags.carbon_kg, 0, 1000000);
    if (km !== null && pe !== null && kg !== null) {
      block.push(`carbon_mode: ${flags.carbon_mode}`, `carbon_km: ${km}`, `carbon_persons: ${pe}`, `carbon_kg: ${kg}`);
      const kgMax = intIn(flags.carbon_kg_max, 0, 1000000);
      if (kgMax !== null && +kgMax >= +kg) block.push(`carbon_kg_max: ${kgMax}`);
      if (String(flags.carbon_approx || "").toLowerCase() === "yes") block.push("carbon_approx: yes");
    }
  }
  // texte hors bloc : tous les blocs et marqueurs isolés sont retirés ; le premier bloc est remplacé à sa place
  let placed = false;
  let out = src.replace(re, () => { if (placed) return ""; placed = true; return "\u0001"; });
  while (/\[\/?DLAB\]/.test(out)) out = out.replace(/\[\/?DLAB\]/g, "");      // jusqu'au bout : en retirer un peut en reformer un autre
  const lines = out.split("\n");
  let seenDecl = false;
  const kept = [];
  for (let l of lines) {
    if (/^\s*Declarant\s*:/i.test(l)) { if (seenDecl) continue; seenDecl = true; l = "Declarant: " + l.replace(/^\s*Declarant\s*:\s*/i, "").slice(0, 120); }
    else if (/^\s*hal_id\s*:/i.test(l)) continue;
    else if (/^\s*HAL\s*:/i.test(l) && !/^\s*HAL\s*:\s*[A-Za-z0-9_-]{4,40}\s*$/.test(l)) continue;
    kept.push(l);
  }
  out = kept.join("\n");
  const blockText = block.length ? `[DLAB]\n${block.join("\n")}\n[/DLAB]` : "";
  out = placed ? out.replace("\u0001", blockText || "\n") : out;
  out = out.replace(/\u0001/g, "").replace(/\n{3,}/g, "\n\n").trim();
  return maxLen ? capExtra(out, maxLen) : out;
}

// Ramène le champ à maxLen caractères en retirant des lignes de texte libre en partant de la fin ;
// la ligne « Declarant » et le bloc [DLAB] ne sont jamais coupés.
function capExtra(text, maxLen) {
  if (text.length <= maxLen) return text;
  const lines = text.split("\n");
  let inBlock = false;
  const protectedLine = lines.map((l) => {
    if (l.includes("[DLAB]")) inBlock = true;
    const p = inBlock || /^Declarant:/.test(l) || /^HAL:/.test(l);
    if (l.includes("[/DLAB]")) inBlock = false;
    return p;
  });
  let total = text.length;
  for (let i = lines.length - 1; i >= 0 && total > maxLen; i--) {
    if (protectedLine[i]) continue;
    const over = total - maxLen, cut = lines[i].length + 1;
    if (cut <= over) { total -= cut; lines[i] = null; }
    else { lines[i] = lines[i].slice(0, lines[i].length - over); total -= over; }
  }
  return lines.filter((l) => l !== null).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// Limites communes au formulaire et à l'import. Une valeur trop longue est refusée avec un message, jamais coupée en silence
// (assets/limites.js ; seules exceptions : le résumé et les mots-clés d'un import, que la page d'import annonce avant l'envoi).

// AAAA-MM ou AAAA-MM-JJ : le mois et le jour doivent exister ; les autres écritures (« juin 2024 ») sont laissées telles quelles
function impossibleDate(v) {
  const m = String(v || "").trim().match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/);
  if (!m) return false;
  const mo = +m[2], d = m[3] === undefined ? 1 : +m[3];
  return mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(+m[1], mo, 0)).getUTCDate();
}

// → message d'erreur, ou "" si tout va bien
function limitError(p, o) {
  const long = tooLong(p);
  if (long.length) return long[0].msg;
  if (Array.isArray(p.authors) && p.authors.length > LIMITS.authors) return `Trop d'auteurs : ${LIMITS.authors} au plus.`;
  if (!(o && o.clipAbstract) && s(p.abstract, 1e6).length > LIMITS.abstract) return `Résumé trop long : ${LIMITS.abstract} caractères au plus.`;
  if (!(o && o.clipAbstract)) { const e = tagsError(p.tags); if (e) return e; }
  if (impossibleDate(p.date)) return `Date impossible : « ${s(p.date, 40)} ».`;
  return "";
}

// p : { pubType, title, authors:[{firstName,lastName}], date, language, abstract, tags[], extra, ... }
// Retourne { ok:true, item } ou { ok:false, error }
function buildItem(p, o) {
  if (!p || typeof p !== "object") return { ok: false, error: "Notice illisible." };
  if (!TYPES.includes(p.pubType)) return { ok: false, error: "Type de publication non géré." };
  const title = s(p.title, LIMITS.title);
  if (!title) return { ok: false, error: "Le titre est obligatoire." };
  const tooLong = limitError(p, o);
  if (tooLong) return { ok: false, error: tooLong };
  const creators = (Array.isArray(p.authors) ? p.authors : [])
    .map((a) => ({ creatorType: "author", firstName: s(a && a.firstName, LIMITS.name), lastName: s(a && a.lastName, LIMITS.name) }))
    .filter((a) => a.firstName || a.lastName);
  if (!creators.some((a) => a.lastName)) return { ok: false, error: "Au moins un auteur avec un nom est obligatoire." };
  const tags = (Array.isArray(p.tags) ? p.tags : []).slice(0, LIMITS.tags).map((t) => s(t, LIMITS.tag)).filter(Boolean).map((tag) => ({ tag }));
  const common = {
    title, creators, tags,
    date: s(p.date, LIMITS.date), language: s(p.language, LIMITS.language),
    abstractNote: s(p.abstract, LIMITS.abstract), extra: sanitizeExtra(s(p.extra, 20000), 4000),
  };
  let item;
  if (p.pubType === "book") {
    item = { itemType: "book", ...common, publisher: s(p.publisher, LIMITS.publisher), place: s(p.place, LIMITS.place), ISBN: s(p.isbn, LIMITS.isbn), series: s(p.series, LIMITS.series), seriesNumber: s(p.seriesNumber, LIMITS.seriesNumber), volume: s(p.volume, LIMITS.volume), edition: s(p.edition, LIMITS.edition), pages: s(p.pages, LIMITS.pages) };
  } else if (p.pubType === "bookSection") {
    item = {
      itemType: "bookSection", ...common,
      bookTitle: s(p.bookTitle, LIMITS.bookTitle), series: s(p.series, LIMITS.series), seriesNumber: s(p.seriesNumber, LIMITS.seriesNumber),
      volume: s(p.volume, LIMITS.volume), edition: s(p.edition, LIMITS.edition), publisher: s(p.publisher, LIMITS.publisher), place: s(p.place, LIMITS.place),
      pages: s(p.pages, LIMITS.pages), ISBN: s(p.isbn, LIMITS.isbn),
    };
  } else if (p.pubType === "journalArticle") {
    item = {
      itemType: "journalArticle", ...common,
      publicationTitle: s(p.publication, LIMITS.publication), volume: s(p.articleVolume, LIMITS.articleVolume), issue: s(p.articleIssue, LIMITS.articleIssue),
      pages: s(p.articlePages, LIMITS.articlePages), DOI: s(p.doi, LIMITS.doi), ISSN: s(p.issn, LIMITS.issn), publisher: s(p.publisher, LIMITS.publisher), place: s(p.place, LIMITS.place),
    };
  } else {
    item = { itemType: "conferencePaper", ...common, conferenceName: s(p.conferenceName, LIMITS.conferenceName), proceedingsTitle: s(p.proceedingsTitle, LIMITS.proceedingsTitle), publisher: s(p.publisher, LIMITS.publisher), place: s(p.place, LIMITS.place), pages: s(p.pages, LIMITS.pages), DOI: s(p.doi, LIMITS.doi) };
  }
  return { ok: true, item };
}

module.exports = { TYPES, LIMITS, s, impossibleDate, buildItem, sanitizeExtra };
