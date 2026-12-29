// netlify/functions/lib/chercheurs.js
// Liste des chercheurs du laboratoire : validation, résumé des changements, enregistrement versionné (Netlify Blobs) et liste de secours.
// Module partagé : un sous-dossier sans index.js n'est pas déployé comme fonction.
//
// Enregistrement : un enregistrement par version (clé « v/<13 chiffres décroissants avec l'heure>-<4 car. hexa> », la plus récente d'abord),
// jamais « lire puis réécrire un fichier commun ». La version courante est la plus récente.
// La liste de secours (chercheurs-seed.json) est servie tant qu'aucune version n'a été enregistrée, et en cas de panne du stockage.

const crypto = require("crypto");
const SEED = require("./chercheurs-seed.json");

const MAX_ENTRIES = 200;
const MAX_VARIANTS = 5;
const KEEP_VERSIONS = 30;
const TOP = 9999999999999;
const KEY_RE = /^v\/\d{13}-[0-9a-f]{4}$/;

const clean = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const FOLD = { "ł": "l", "ø": "o", "ß": "ss", "æ": "ae", "œ": "oe", "đ": "d", "ð": "d", "þ": "th", "ı": "i" };   // mêmes règles que assets/collab-core.js
const norm = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[łøßæœđðþı]/g, (c) => FOLD[c]).replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();

// ── validation des champs ─────────────────────────────────────────────────────────────────────────────────────────────
function orcidChecksumOk(id) {
  const digits = id.replace(/-/g, "");
  let total = 0;
  for (let i = 0; i < 15; i++) total = (total + +digits[i]) * 2;
  const r = (12 - (total % 11)) % 11;
  return (r === 10 ? "X" : String(r)) === digits[15];
}

function httpsUrl(v) {
  const t = clean(v, 400);
  if (!t) return { ok: true, value: "" };
  let u;
  try { u = new URL(/^[a-z]+:\/\//i.test(t) ? t : "https://" + t); } catch (_) { return { ok: false }; }
  if (u.protocol !== "https:" || u.username || u.password || /\s/.test(t)) return { ok: false };
  return { ok: true, value: u.toString(), host: u.hostname.toLowerCase(), url: u };
}

const FIELD_RULES = {
  idref(v) {
    const t = clean(v, 100);
    if (!t) return { ok: true, value: "" };
    const m = t.match(/^(?:https?:\/\/(?:www\.)?idref\.fr\/)?(\d{8}[\dX])\/?$/i);
    return m ? { ok: true, value: "https://www.idref.fr/" + m[1].toUpperCase() } : { ok: false, message: "IdRef : 9 chiffres, ou l'adresse https://www.idref.fr/…" };
  },
  orcid(v) {
    const t = clean(v, 100);
    if (!t) return { ok: true, value: "" };
    const m = t.match(/^(?:https?:\/\/(?:www\.)?orcid\.org\/)?(\d{4}-\d{4}-\d{4}-\d{3}[\dX])\/?$/i);
    if (!m) return { ok: false, message: "ORCID : format 0000-0000-0000-000X, ou l'adresse https://orcid.org/…" };
    const id = m[1].toUpperCase();
    if (!orcidChecksumOk(id)) return { ok: false, message: "ORCID : la clé de contrôle est incorrecte (faute de frappe ?)." };
    return { ok: true, value: "https://orcid.org/" + id };
  },
  idhal(v) {
    const t = clean(v, 100);
    if (!t) return { ok: true, value: "" };
    const m = t.match(/^(?:https?:\/\/(?:cv\.)?hal\.science\/)?([a-z0-9][a-z0-9-]{1,60})\/?$/i);
    return m ? { ok: true, value: m[1].toLowerCase() } : { ok: false, message: "IdHAL : lettres, chiffres et tirets (ex. prenom-nom), ou l'adresse https://cv.hal.science/…" };
  },
  hal(v) {
    const r = httpsUrl(v);
    if (!r.ok) return { ok: false, message: "HAL : adresse https invalide." };
    if (r.value && !/^(?:cv\.)?hal\.science$|^halshs\.archives-ouvertes\.fr$|^hal\.archives-ouvertes\.fr$/.test(r.host)) return { ok: false, message: "HAL : l'adresse doit être sur hal.science." };
    return { ok: true, value: r.value };
  },
  scholar(v) {
    const r = httpsUrl(v);
    if (!r.ok) return { ok: false, message: "Google Scholar : adresse https invalide." };
    if (r.value && !/^scholar\.google\.[a-z.]{2,6}$/.test(r.host)) return { ok: false, message: "Google Scholar : l'adresse doit être sur scholar.google.…" };
    return { ok: true, value: r.value };
  },
  cairn(v) {
    const r = httpsUrl(v);
    if (!r.ok) return { ok: false, message: "Cairn : adresse https invalide." };
    if (r.value && !/(^|\.)cairn(-int)?\.info$/.test(r.host)) return { ok: false, message: "Cairn : l'adresse doit être sur cairn.info." };
    return { ok: true, value: r.value };
  },
};

const FIELDS = Object.keys(FIELD_RULES);
const hasTwoWords = (n) => norm(n).split(" ").filter(Boolean).length >= 2;

// Une fiche → { ok:true, entry } ou { ok:false, errors:[…] }
function normalizeEntry(e, now) {
  const errors = [];
  const src = e && typeof e === "object" ? e : {};
  const nom = clean(src.nom, 100);
  if (!nom || !hasTwoWords(nom)) errors.push("Nom : indiquez le prénom et le nom.");
  const entry = { nom };
  for (const f of FIELDS) {
    const r = FIELD_RULES[f](src[f]);
    if (!r.ok) errors.push(r.message); else entry[f] = r.value;
  }
  entry.actif = src.actif !== false && src.actif !== "false" && src.actif !== 0;
  const depart = clean(src.depart, 4);
  const year = (now ? new Date(now) : new Date()).getFullYear();
  if (depart && !(/^\d{4}$/.test(depart) && +depart >= 1990 && +depart <= year + 1)) errors.push("Année de départ : quatre chiffres (ex. 2024).");
  else entry.depart = depart;
  if (entry.actif) entry.depart = "";
  // année d'arrivée : information réservée à l'administration (jamais dans /chercheurs.js ni dans le dépôt) ; clé absente si inconnue
  const arrivee = clean(src.arrivee, 10);
  if (arrivee && !(/^\d{4}$/.test(arrivee) && +arrivee >= 1960 && +arrivee <= year + 1)) errors.push("Année d’arrivée : quatre chiffres (ex. 2019).");
  else if (arrivee) entry.arrivee = arrivee;
  const raw = Array.isArray(src.variantes) ? src.variantes : [];
  const vs = [];
  for (const v of raw.slice(0, 20)) {
    const t = clean(v, 100);
    if (!t) continue;
    if (!hasTwoWords(t)) { errors.push("Variante de nom « " + t + " » : indiquez le prénom et le nom."); continue; }
    if (norm(t) !== norm(nom) && !vs.some((x) => norm(x) === norm(t))) vs.push(t);
  }
  if (vs.length > MAX_VARIANTS) errors.push("Au plus " + MAX_VARIANTS + " variantes de nom par personne.");
  entry.variantes = vs.slice(0, MAX_VARIANTS);
  return errors.length ? { ok: false, errors: errors.map((m) => (nom ? nom + " : " : "") + m) } : { ok: true, entry };
}

// Liste complète → { ok:true, list } ou { ok:false, errors }
function validateList(input, now) {
  if (!Array.isArray(input)) return { ok: false, errors: ["Liste illisible."] };
  if (!input.length) return { ok: false, errors: ["La liste ne peut pas être vide."] };
  if (input.length > MAX_ENTRIES) return { ok: false, errors: ["Au plus " + MAX_ENTRIES + " personnes."] };
  const list = [], errors = [], seen = new Map();
  input.forEach((e, i) => {
    const r = normalizeEntry(e, now);
    if (!r.ok) { errors.push(...r.errors.map((m) => (r.entry || (e && e.nom) ? m : "Fiche " + (i + 1) + " : " + m))); return; }
    for (const n of [r.entry.nom].concat(r.entry.variantes)) {
      const k = norm(n);
      const pos = list.length;                      // position de cette fiche dans la liste des fiches valides
      if (seen.has(k) && seen.get(k) !== pos) errors.push("Le nom « " + n + " » est déjà utilisé par " + list[seen.get(k)].nom + ".");
      else seen.set(k, pos);
    }
    list.push(r.entry);
  });
  return errors.length ? { ok: false, errors: errors.slice(0, 20) } : { ok: true, list };
}

// Résumé lisible des changements entre deux listes (pour l'historique et le journal)
function summarize(before, after) {
  const key = (c) => norm(c.nom);
  const b = new Map((before || []).map((c) => [key(c), c]));
  const a = new Map((after || []).map((c) => [key(c), c]));
  const added = [], removed = [], archived = [], reactivated = [];
  let changed = 0;
  for (const [k, c] of a) {
    const o = b.get(k);
    if (!o) { added.push(c.nom); continue; }
    if (o.actif !== false && c.actif === false) archived.push(c.nom);
    else if (o.actif === false && c.actif !== false) reactivated.push(c.nom);
    else if (JSON.stringify(o) !== JSON.stringify(c)) changed++;
    else continue;
  }
  for (const [k, c] of b) if (!a.has(k)) removed.push(c.nom);
  const bits = [];
  if (added.length) bits.push("ajouté : " + added.join(", "));
  if (removed.length) bits.push("retiré : " + removed.join(", "));
  if (archived.length) bits.push("archivé : " + archived.join(", "));
  if (reactivated.length) bits.push("réactivé : " + reactivated.join(", "));
  if (changed) bits.push(changed + " fiche(s) modifiée(s)");
  return (bits.join(" ; ") || "aucun changement").slice(0, 300);
}

// ── stockage ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const { openStore } = require("./blobstore");
const store = (event) => openStore(event, "chercheurs");

async function versionKeys(event) {
  const { blobs } = await store(event).list({ prefix: "v/" });
  return (blobs || []).map((b) => b.key).filter((k) => KEY_RE.test(k)).sort();
}

// → { key, at, by, note, summary, list } ou null (aucune version enregistrée)
async function getCurrent(event, st) {
  const s = st || store(event);
  const { blobs } = await s.list({ prefix: "v/" });
  const keys = (blobs || []).map((b) => b.key).filter((k) => KEY_RE.test(k)).sort();
  for (const k of keys.slice(0, 3)) {           // les plus récentes d'abord ; une version illisible est ignorée
    const v = await s.get(k, { type: "json" }).catch(() => null);
    if (v && Array.isArray(v.list) && v.list.length) return Object.assign({ key: k }, v);
  }
  return null;
}

// Liste servie aux pages : version courante, sinon liste de secours. Ne lève jamais d'erreur.
async function publicList(event) {
  try {
    const cur = await getCurrent(event);
    if (cur) {
      const v = validateList(cur.list);
      if (v.ok) return { list: v.list, source: "stockage" };
      console.error("chercheurs : la version enregistrée n'est plus valide, liste de secours servie :", (v.errors || []).slice(0, 3).join(" | "));
    }
  } catch (e) { console.error("chercheurs : lecture impossible, liste de secours servie :", e && e.message ? e.message : e); }
  return { list: SEED, source: "secours" };
}

async function history(event, limit) {
  const keys = (await versionKeys(event)).slice(0, limit || 20);
  const st = store(event);
  const got = await Promise.all(keys.map((k) => st.get(k, { type: "json" }).then((v) => (v ? { key: k, at: v.at, by: v.by, note: v.note, summary: v.summary, count: Array.isArray(v.list) ? v.list.length : 0 } : null)).catch(() => null)));
  return got.filter(Boolean);
}

// Enregistre une nouvelle version. base = clé de la version vue par l'administrateur (null s'il n'y en avait pas) : conflit si elle n'est plus la courante.
// → { ok:true, version } | { ok:false, conflict:true, current }
async function saveVersion(event, auth, list, o) {
  const st = store(event);
  const cur = await getCurrent(event, st);
  const curKey = cur ? cur.key : null;
  // Conflit seulement si une version plus récente que celle de départ existe. Les clés trient les plus récentes en premier ;
  // une lecture en retard (cohérence éventuelle des Blobs : une écriture met jusqu'à ~1 min à être visible) renvoie une version
  // plus ancienne que la base, voire aucune : ce n'est pas un conflit.
  const base = o.base || null;
  if (curKey !== null && (base === null || curKey < base)) return { ok: false, conflict: true, current: cur };
  const now = Date.now();
  const key = "v/" + String(TOP - now).padStart(13, "0") + "-" + crypto.randomBytes(2).toString("hex");
  const before = cur ? cur.list : SEED;
  const rec = {
    at: new Date(now).toISOString(),
    by: clean(auth && auth.email, 120),
    note: clean(o.note, 200),
    summary: o.summary || summarize(before, list),
    list,
  };
  await st.setJSON(key, rec);
  // élagage au mieux : on garde les KEEP_VERSIONS plus récentes
  try {
    const keys = (await versionKeys(event)).filter((k) => k !== key);
    for (const k of keys.slice(KEEP_VERSIONS - 1)) await st.delete(k);
  } catch (_) { /* sans importance */ }
  return { ok: true, version: Object.assign({ key }, rec) };
}

async function getVersion(event, key) {
  if (!KEY_RE.test(String(key || ""))) return null;
  const v = await store(event).get(key, { type: "json" }).catch(() => null);
  return v && Array.isArray(v.list) ? Object.assign({ key }, v) : null;
}

module.exports = { SEED, KEEP_VERSIONS, FIELDS, norm, orcidChecksumOk, normalizeEntry, validateList, summarize, getCurrent, publicList, history, saveVersion, getVersion, KEY_RE };
