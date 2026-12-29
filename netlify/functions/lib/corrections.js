// netlify/functions/lib/corrections.js
// Règles communes à « Corrections proposées » (admin-corrections.js) et aux compléments envoyés par la page Import (suggestions.js) :
// champs autorisés, formats, types de notice, et ce qui est déjà rempli dans Zotero.
const { openStore } = require("./blobstore");
const { parseTex } = require("./tex");
const { issnOk } = require("../../../assets/revues-core.js");
const { abbreviated, expand, isbnOk } = require("../../../assets/corrections-core.js");

const KEY_RE = /^[A-Za-z0-9]{8}$/;
const TYPES = ["journalArticle", "book", "bookSection", "conferencePaper"];
const YN = /^(Yes|No)$/, NUM = /^[\p{L}\p{N} .,:()\/–-]{1,40}$/u, NAME = /^[\p{L}\p{M} .'’-]{2,100}$/u;
const ART = ["journalArticle"], BOOKS = ["book", "bookSection"], CONF = ["conferencePaper"];
const SIMPLE = {   // champ Zotero : [format, types de notice admis (null : tous), nom affiché]
  language: [/^(fr|en|es)$/, null, "langue"],
  DOI: [/^10\.\d{4,9}\/[^\s<>"]{1,180}$/, ART, "DOI"],
  volume: [NUM, ART, "volume"], issue: [NUM, ART, "numéro"], pages: [NUM, ["journalArticle", "bookSection"], "pages"],
  publisher: [/^[\p{L}\p{M}\p{N} .,'’&()\/:–-]{2,200}$/u, BOOKS, "éditeur"], ISBN: [/^[\dXx -]{10,20}$/, BOOKS, "ISBN"],
  place: [/^[\p{L}\p{M}\p{N} .,'’()\/-]{2,100}, [\p{L}\p{M} .,'’()-]{2,60}$/u, CONF, "lieu"],
};
const TEX = {      // lignes « tex.… » du champ Extra
  "x-country": [/^[A-Z]{2}$/, "pays"], "x-audience": [/^(International|National|Not set)$/, "public"],
  "x-peerreviewing": [YN, "comité de lecture"], "x-invitedcommunication": [YN, "communication invitée"], "x-proceedings": [YN, "actes"],
};
const typesFor = (f) => (f === "ISSN" ? ART : TEX[f] ? CONF : f === "firstNames" ? null : SIMPLE[f][1]);
const wrongType = (set, type) => !TYPES.includes(type) || Object.keys(set).some((f) => typesFor(f) && !typesFor(f).includes(type));
const labelOf = (f) => (f === "ISSN" ? "ISSN" : TEX[f] ? TEX[f][1] : SIMPLE[f][2]);

// → objet nettoyé, ou null si une valeur n'est pas exactement au format attendu
function cleanSet(set) {
  if (!set || typeof set !== "object" || Array.isArray(set)) return null;
  const out = {};
  for (const [f, raw] of Object.entries(set)) {
    if (f === "firstNames") {
      if (!Array.isArray(raw) || !raw.length || raw.length > 50) return null;
      const l = raw.map((n) => ({ i: n && n.i, last: String((n && n.last) || ""), from: String((n && n.from) || ""), to: String((n && n.to) || "").trim() }));
      if (!l.every((n) => Number.isInteger(n.i) && n.i >= 0 && n.last && NAME.test(n.to) && abbreviated(n.from) && expand(n.from, n.to) === n.to) || new Set(l.map((n) => n.i)).size !== l.length) return null;
      out[f] = l; continue;
    }
    if (typeof raw !== "string") return null;
    const v = raw;
    if (f === "ISSN") { const l = v.split(", "); if (l.length > 3 || !l.every((i) => /^\d{4}-\d{3}[\dX]$/.test(i) && issnOk(i))) return null; }
    else { const rule = Object.hasOwn(SIMPLE, f) ? SIMPLE[f] : Object.hasOwn(TEX, f) ? TEX[f] : null; if (!rule || !rule[0].test(v) || (f === "ISBN" && !isbnOk(v))) return null; }
    out[f] = v;
  }
  return Object.keys(out).length ? out : null;
}

// champs demandés mais déjà remplis dans la notice (ou prénom qui n'est plus celui qu'on voulait compléter)
function taken(d, set) {
  const tex = parseTex(d.extra);
  return Object.keys(set).filter((f) => {
    if (f === "firstNames") return !set[f].every((n) => { const c = (d.creators || [])[n.i]; return c && c.lastName === n.last && c.firstName === n.from; });
    if (TEX[f]) return !!tex[f];
    const cur = String(d[f] || "").trim();
    return !!cur && !(f === "place" && !cur.includes(",") && set.place.startsWith(cur + ", "));
  });
}
const zotero = () => {
  const apiKey = process.env.ZOTERO_API_KEY, type = process.env.ZOTERO_LIBRARY_TYPE, lib = process.env.ZOTERO_LIBRARY_ID;
  return apiKey && type && lib ? { url: `https://api.zotero.org/${type}/${lib}/items`, headers: { "Zotero-API-Key": apiKey, "Zotero-API-Version": "3" } } : null;
};
async function readItems(z, keys, trashed, timeout) {
  const r = await fetch(`${z.url}?format=json&include=data&limit=50&itemKey=${keys.join(",")}${trashed ? "&includeTrashed=1" : ""}`, { headers: z.headers, signal: AbortSignal.timeout(timeout || 12000) });
  if (!r.ok) throw Object.assign(new Error("lecture " + r.status), { status: r.status });
  return new Map((await r.json()).map((i) => [i.key, i.data]));
}

// Zotero n'écrit que les propriétés envoyées ; chaque notice porte sa version
async function writeItems(z, objs) {
  const out = new Map(); if (!objs.length) return out;
  const r = await fetch(z.url, { method: "POST", headers: { ...z.headers, "Content-Type": "application/json" }, body: JSON.stringify(objs), signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw Object.assign(new Error("écriture " + r.status), { status: r.status });
  const b = await r.json();
  objs.forEach((o, i) => {
    const k = String(i), bad = b.failed && b.failed[k];
    if ((b.successful && b.successful[k]) || (b.unchanged && b.unchanged[k])) out.set(o.key, { ok: true });
    else if (bad && bad.code === 412) out.set(o.key, { ok: false, message: "Modifiée entre-temps : laissée intacte." });
    else out.set(o.key, { ok: false, message: "Refusée par Zotero" + (bad && bad.message ? " : " + String(bad.message).slice(0, 150) : ".") });
  });
  return out;
}

// ── Compléments proposés depuis la page Import, en attente d'un administrateur (magasin « suggestions », une entrée par notice) ──
const suggestions = {
  open: (event) => openStore(event, "suggestions"),
  async list(event) {
    const st = this.open(event), { blobs } = await st.list();
    const got = await Promise.all((blobs || []).map((b) => b.key).filter((k) => KEY_RE.test(k)).slice(0, 500).map((key) => st.get(key, { type: "json" }).then((v) => (v && v.set ? { key, at: v.at, from: v.from, set: v.set } : null)).catch(() => null)));
    return got.filter(Boolean);
  },
  // retire des champs traités ou écartés ; l'entrée disparaît quand il n'en reste plus
  async drop(event, key, fields) {
    const st = this.open(event), v = await st.get(key, { type: "json" }); if (!v || !v.set) return;
    fields.forEach((f) => { delete v.set[f]; });
    if (Object.keys(v.set).length) await st.setJSON(key, v); else await st.delete(key);
  },
};

module.exports = { KEY_RE, TEX, cleanSet, taken, wrongType, labelOf, zotero, readItems, writeItems, suggestions };
