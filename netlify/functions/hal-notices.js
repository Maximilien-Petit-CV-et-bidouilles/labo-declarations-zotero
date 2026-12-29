// netlify/functions/hal-notices.js
// Lecture seule : métadonnées de notices HAL à partir de leurs identifiants (pour l'aperçu de la page d'import).
//   POST { ids: ["hal-01234567", ...] }   (20 identifiants au plus)
//   → { items: [ { halId, ok:true, item:{...modèle de notice...} } | { halId, ok:false, reason } ] }
// Seuls les identifiants de la forme hal-12345678 (ou halshs-…, tel-…) sont acceptés : rien n'est inséré tel quel dans la requête HAL.
const { text, json, sameSite, limiter } = require("./lib/guard");

const HAL_SEARCH = "https://api.archives-ouvertes.fr/search/";
const ID_RE = /^(?:hal|halshs|tel|medihal|inserm|pasteur|cel|dumas|ird|cirad|emse|inria|in2p3)-\d{5,10}$/i;
const TYPES = { ART: "journalArticle", OUV: "book", COUV: "bookSection", COMM: "conferencePaper" };
const tooMany = limiter(10 * 60 * 1000, 60);

const FL = ["halId_s", "docType_s", "title_s", "title_t", "year_i", "producedDate_s", "publicationDate_s",
  "authLastName_s", "authFirstName_s", "authFullName_s", "journalTitle_s", "journalTitle_t", "journalIssn_s", "volume_s", "issue_s", "page_s",
  "publisher_s", "publisher_t", "city_s", "bookTitle_s", "bookTitle_t", "isbn_s", "serie_s", "series_s", "doiId_s",
  "abstract_s", "abstract_t", "language_s", "keyword_s", "conferenceTitle_s", "conferenceStartDate_s", "conferenceEndDate_s", "country_s", "peerReviewing_s", "invitedCommunication_s", "proceedings_s"].join(",");
const YN = { 1: "Yes", 0: "No", yes: "Yes", no: "No" };

const str = (v) => (Array.isArray(v) ? v.map((x) => String(x == null ? "" : x).trim()).filter(Boolean).join(" ") : String(v == null ? "" : v).trim());
const first = (d, keys) => { for (const k of keys) { const v = str(d[k]); if (v) return v; } return ""; };

function creators(d) {
  const ln = d.authLastName_s, fn = d.authFirstName_s;
  if (Array.isArray(ln) && Array.isArray(fn) && ln.length) {
    const out = [];
    for (let i = 0; i < Math.min(ln.length, fn.length); i++) { const lastName = str(ln[i]), firstName = str(fn[i]); if (lastName || firstName) out.push({ firstName, lastName }); }
    if (out.length) return out;
  }
  const full = Array.isArray(d.authFullName_s) ? d.authFullName_s : d.authFullName_s ? [d.authFullName_s] : [];
  return full.map((raw) => {
    const t = str(raw); if (!t) return null;
    if (t.includes(",")) { const [l, f] = t.split(",", 2); return { lastName: l.trim(), firstName: (f || "").trim() }; }
    const parts = t.split(/\s+/); return parts.length === 1 ? { lastName: parts[0], firstName: "" } : { lastName: parts[parts.length - 1], firstName: parts.slice(0, -1).join(" ") };
  }).filter(Boolean);
}

function toItem(d) {
  const type = TYPES[str(d.docType_s)];
  if (!type) return { ok: false, reason: "Type HAL non importé (" + (str(d.docType_s) || "inconnu") + ") : seuls articles, ouvrages, chapitres et communications le sont." };
  const date = str(d.year_i) || str(d.producedDate_s || d.publicationDate_s).slice(0, 10);
  const item = {
    pubType: type, halId: str(d.halId_s), title: first(d, ["title_s", "title_t"]), authors: creators(d), date,
    language: first(d, ["language_s"]), abstract: first(d, ["abstract_s", "abstract_t"]),
    tags: (Array.isArray(d.keyword_s) ? d.keyword_s : d.keyword_s ? [d.keyword_s] : []).map((k) => String(k).trim()).filter(Boolean),
    publisher: first(d, ["publisher_s", "publisher_t"]), place: first(d, ["city_s"]), pages: first(d, ["page_s"]),
    doi: first(d, ["doiId_s"]).replace(/^https?:\/\/(dx\.)?doi\.org\//i, ""),
    publication: first(d, ["journalTitle_s", "journalTitle_t"]), issn: first(d, ["journalIssn_s"]),
    articleVolume: first(d, ["volume_s"]), articleIssue: first(d, ["issue_s"]), articlePages: first(d, ["page_s"]),
    bookTitle: first(d, ["bookTitle_s", "bookTitle_t"]), isbn: first(d, ["isbn_s"]), series: first(d, ["serie_s", "series_s"]), volume: first(d, ["volume_s"]),
  };
  // communication : le public (national, international) n'est pas repris, son code dans HAL n'a pas pu être vérifié ; il reste « à compléter »
  if (type === "conferencePaper") {
    const yn = (k) => YN[str(d[k]).toLowerCase()] || "", day = (k) => (str(d[k]).match(/^\d{4}-\d{2}-\d{2}/) || [""])[0];
    item.conferenceName = first(d, ["conferenceTitle_s"]);
    item.conf = { city: first(d, ["city_s"]), country: str(d.country_s).toUpperCase().slice(0, 2), startDate: day("conferenceStartDate_s"), endDate: day("conferenceEndDate_s"), audience: "", peer: yn("peerReviewing_s"), invited: yn("invitedCommunication_s"), proceedings: yn("proceedings_s") };
    item.place = "";
  }
  return { ok: true, item };
}

async function fetchDocs(ids) {
  const q = "halId_s:(" + ids.join(" OR ") + ")";
  const url = `${HAL_SEARCH}?q=${encodeURIComponent(q)}&wt=json&rows=${ids.length}&fl=${encodeURIComponent(FL)}`;
  let lastErr;
  for (let a = 0; a < 3; a++) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 9000);
    try {
      const r = await fetch(url, { headers: { Accept: "application/json" }, signal: ctl.signal });
      if (r.status === 429 || r.status >= 500) { lastErr = new Error("HAL " + r.status); await new Promise((x) => setTimeout(x, 400 * (a + 1))); continue; }
      if (!r.ok) throw new Error("HAL " + r.status);
      return ((await r.json()).response || {}).docs || [];
    } catch (e) { lastErr = e; await new Promise((x) => setTimeout(x, 300 * (a + 1))); } finally { clearTimeout(t); }
  }
  throw lastErr || new Error("HAL indisponible");
}

exports.handler = async (event) => {
  try {
    if (event.httpMethod !== "POST") return text(405, "Méthode non autorisée.");
    if (!sameSite(event, true)) return text(403, "Requête refusée (origine inconnue).");
    if ((event.body || "").length > 20000) return text(413, "Requête trop volumineuse.");
    if (tooMany(event)) return text(429, "Trop de requêtes en peu de temps. Réessayez dans quelques minutes.");
    let p; try { p = JSON.parse(event.body || "{}"); } catch (_) { return text(400, "Requête invalide."); }
    const raw = Array.isArray(p.ids) ? p.ids.map((x) => String(x || "").trim().toLowerCase().replace(/v\d+$/, "")).filter(Boolean) : [];
    if (!raw.length) return text(400, "Aucun identifiant.");
    if (raw.length > 20) return text(400, "20 identifiants au plus par requête.");
    const ids = [...new Set(raw)];
    const bad = ids.filter((i) => !ID_RE.test(i));
    const good = ids.filter((i) => ID_RE.test(i));
    const out = bad.map((halId) => ({ halId, ok: false, reason: "Identifiant HAL mal formé." }));
    if (good.length) {
      let docs;
      try { docs = await fetchDocs(good); } catch (e) { return text(502, "L'API HAL ne répond pas. Réessayez dans un instant."); }
      const byId = new Map(docs.map((d) => [str(d.halId_s).toLowerCase(), d]));
      good.forEach((halId) => {
        const d = byId.get(halId);
        if (!d) { out.push({ halId, ok: false, reason: "Introuvable dans HAL." }); return; }
        const r = toItem(d);
        out.push(r.ok ? { halId, ok: true, item: r.item } : { halId, ok: false, reason: r.reason });
      });
    }
    return json(200, { items: out });
  } catch (e) {
    console.error(e);
    return text(500, "Erreur serveur.");
  }
};
