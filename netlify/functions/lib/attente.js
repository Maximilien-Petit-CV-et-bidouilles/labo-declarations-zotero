// netlify/functions/lib/attente.js
// Salle d'attente : notices envoyées sans connexion, gardées ici jusqu'à la décision d'un administrateur. Zotero n'est jamais touché par ce fichier.
// Magasin Blobs « attente », un enregistrement par notice (jamais « lire puis réécrire » un fichier commun, voir blobstore.js) :
//   p/<id>          notice en attente   { at, from, by, essai, item }      id = <heure, 13 chiffres>-<envoi, 8 hexa>-<rang, 3 chiffres>
//   r/<heure>-<id>  notice refusée      { …, refusedAt, refusedBy, reason }  effacée après 30 jours
//   a/<heure>-<id>  trace d'acceptation { key }                              évite d'ajouter deux fois la même notice ; effacée après 30 jours
const crypto = require("crypto");
const { openStore } = require("./blobstore");
const { s, impossibleDate } = require("./zotero-item");
const { LIMITS, tooLong } = require("../../../assets/limites.js");
const { bearer, requireUser } = require("./auth");

const ID = "\\d{13}-[0-9a-f]{8}-\\d{3}", ID_RE = new RegExp(`^${ID}$`), DONE_RE = new RegExp(`^[ra]/(\\d{13})-(${ID})$`);
const DAYS = 30, MAX_READ = 300, MAX_REFUSED = 200, MAX_BYTES = 3500000, MAX_REFUSED_BYTES = 500000;
const open = (event) => openStore(event, "attente");
const keysOf = async (st) => ((await st.list()).blobs || []).map((b) => b.key);
const readAll = async (st, keys) => { const out = []; for (let i = 0; i < keys.length; i += 50) out.push(...await Promise.all(keys.slice(i, i + 50).map((k) => st.get(k, { type: "json" }).catch(() => null)))); return out; };

// Interrupteur (clé « etat ») → { on, at, by }. Jamais allumé : arrêté. Illisible : on met en attente, jamais d'écriture dans Zotero par erreur.
async function state(event) {
  try { const v = await open(event).get("etat", { type: "json" }); return { on: !!(v && v.on), at: (v && v.at) || "", by: (v && v.by) || "" }; }
  catch (e) { console.error("attente (interrupteur illisible) :", e && e.message ? e.message : e); return { on: true, at: "", by: "" }; }
}
const setState = (event, on, who) => { const v = { on: !!on, at: new Date().toISOString(), by: s(who, 120) }; return open(event).setJSON("etat", v).then(() => v); };

// Où va un envoi venu d'une page du site ? → { direct:true } | { wait:true } | { error: réponse à renvoyer }
// Un jeton de connexion présent mais refusé donne une erreur, jamais une mise en attente silencieuse : la page demande alors quoi faire.
async function gate(event, context) {
  if (bearer(event)) { const auth = await requireUser(event, context); return auth.error ? { error: auth.error } : { direct: true, auth }; }
  return (await state(event)).on ? { wait: true } : { direct: true };
}
const declarant = (item) => ((String(item.extra || "").match(/^Declarant: (.+)$/m) || [])[1] || "").trim();

// info.lot (« <heure>-<8 hexa> ») et info.start viennent de la page : un paquet renvoyé après une coupure réécrit les mêmes enregistrements, sans doublon
// info.ranks : rang de chaque notice, quand le paquet n'est pas une suite (nouvel essai d'une partie des notices)
// items : notices déjà construites par buildItem (lib/zotero-item.js) → enregistrements, avec leur identifiant
async function put(event, info, items) {
  const st = open(event), at = new Date(), given = /^(\d{13})-([0-9a-f]{8})$/.exec(String(info.lot || "")), ok = given && Math.abs(+given[1] - at) < 864e5 && Number.isInteger(info.start) && info.start >= 0 && info.start + items.length <= 1000;
  const lot = ok ? given[0] : `${at.getTime()}-${crypto.randomBytes(4).toString("hex")}`, start = ok ? info.start : 0;
  const ranks = ok && Array.isArray(info.ranks) && info.ranks.length === items.length && new Set(info.ranks).size === items.length && info.ranks.every((n) => Number.isInteger(n) && n >= 0 && n < 1000) ? info.ranks : items.map((_, i) => start + i);
  const rec = { at: at.toISOString(), from: s(info.from, 40), by: s(info.by || declarant(items[0] || {}), 120), ...(info.essai ? { essai: true } : {}) };
  return Promise.all(items.map(async (item, i) => { const id = `${lot}-${String(ranks[i]).padStart(3, "0")}`; await st.setJSON("p/" + id, { ...rec, item }); return { id, ...rec, item }; }));
}

// Une suppression peut mettre une minute à être visible : ce qui est déjà refusé ou accepté est écarté de la liste
function sort(keys) {
  const done = { r: new Map(), a: new Map() };
  keys.forEach((k) => { const m = k.match(DONE_RE); if (m) done[k[0]].set(m[2], k); });
  const waiting = keys.filter((k) => k.startsWith("p/")).map((k) => k.slice(2)).filter((id) => ID_RE.test(id) && !done.a.has(id) && !done.r.has(id)).sort();
  return { waiting, refused: done.r, accepted: done.a };
}
const count = async (event) => sort(await keysOf(open(event))).waiting.length;

// Une page ne peut pas dépasser environ 6 Mo : on s'arrête avant ; le reste apparaît une fois les premières traitées
function within(l, max) { let n = 0; const out = []; for (const x of l) { n += Buffer.byteLength(JSON.stringify(x)); if (n > max) break; out.push(x); } return out; }
// → { items:[{ id, at, from, by, essai, item }], total, refused:[…] } ; les plus anciennes d'abord, sans résumé ni mots-clés (la page ne les montre pas)
// L'heure contenue dans l'identifiant vient de la page : on lit les deux bouts de la liste, puis on trie sur l'heure du serveur (at), pour qu'un envoi antidaté ne cache pas les autres
async function list(event) {
  const st = open(event), k = sort(await keysOf(st)), ids = k.waiting.length > 2 * MAX_READ ? k.waiting.slice(0, MAX_READ).concat(k.waiting.slice(-MAX_READ)) : k.waiting, no = [...k.refused].filter(([id]) => !k.accepted.has(id)).sort((a, b) => (a[1] < b[1] ? 1 : -1)).slice(0, MAX_REFUSED);
  const [w, r] = await Promise.all([readAll(st, ids.map((id) => "p/" + id)), readAll(st, no.map((x) => x[1]))]);
  const items = w.map((v, i) => { if (!v || !v.item) return null; const { abstractNote, tags, ...item } = v.item; return { id: ids[i], ...v, item }; }).filter(Boolean).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1));
  const refused = r.map((v, i) => v && v.item && { id: no[i][0], ...v, item: { title: v.item.title, itemType: v.item.itemType } }).filter(Boolean);
  return { items: within(items, MAX_BYTES), total: k.waiting.length, refused: within(refused, MAX_REFUSED_BYTES) };
}
// notices encore en attente parmi ids → Map(id → enregistrement) ; accepted : déjà ajoutées à Zotero
async function take(event, ids) {
  const st = open(event), k = sort(await keysOf(st)), left = ids.filter((id) => !k.accepted.has(id) && !k.refused.has(id)), got = await readAll(st, left.map((id) => "p/" + id));
  return { found: new Map(left.map((id, i) => [id, got[i]]).filter((x) => x[1] && x[1].item)), accepted: new Set(ids.filter((id) => k.accepted.has(id))) };
}
async function accepted(event, id, key) { const st = open(event); await st.setJSON(`a/${Date.now()}-${id}`, { key }); await st.delete("p/" + id); }
async function refuse(event, id, rec, who, reason) { const st = open(event); await st.setJSON(`r/${Date.now()}-${id}`, { ...rec, refusedAt: new Date().toISOString(), refusedBy: s(who, 120), reason: s(reason, 200) }); await st.delete("p/" + id); }
// → enregistrements remis en attente, sous un nouvel identifiant : l'ancien reste écarté tant que la suppression n'est pas visible partout
async function restore(event, ids) {
  const st = open(event), k = sort(await keysOf(st)), out = [];
  for (const id of ids) {
    const key = k.refused.get(id), v = key && !k.accepted.has(id) ? await st.get(key, { type: "json" }) : null; if (!v || !v.item) continue;
    const { refusedAt, refusedBy, reason, item, ...info } = v;
    const fresh = `${id.slice(0, 14)}${crypto.randomBytes(4).toString("hex")}-000`; await st.setJSON("p/" + fresh, { ...info, item }); await st.delete(key); out.push({ id: fresh, ...info, item });
  }
  return out;
}
async function purge(event, now) {
  const st = open(event), limit = (now || Date.now()) - DAYS * 864e5, old = (await keysOf(st)).filter((k) => { const m = k.match(DONE_RE); return m && +m[1] < limit; });
  await Promise.all(old.map((k) => st.delete(k))); return old.length;
}

// Notices en attente qui ressemblent à celles qu'on prépare (même DOI, ou titres presque identiques) → [[{ title, doi, year, type }]…], une liste par demande
const STOP = new Set(["the", "and", "les", "des", "une", "dans", "pour", "avec", "sur", "par", "that", "for", "from", "with", "aux", "est", "son", "ses"]);
const words = (t) => new Set(String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w)));
let seen = { at: 0, list: [] };      // relu au plus toutes les 20 secondes par instance
async function similar(event, asked) {
  if (Date.now() - seen.at > 20000) {
    const st = open(event), ids = sort(await keysOf(st)).waiting.slice(-500), got = await readAll(st, ids.map((id) => "p/" + id));
    seen = { at: Date.now(), list: got.filter((v) => v && v.item && !v.essai).map(({ item }) => ({ title: item.title, doi: String(item.DOI || "").toLowerCase(), year: (String(item.date || "").match(/(19|20)\d\d/) || [""])[0], type: item.itemType, w: words(item.title) })) };
  }
  return asked.map((a) => {
    const w = words(a.title), doi = String(a.doi || "").toLowerCase();
    return seen.list.filter((x) => (!a.type || x.type === a.type) && ((doi && x.doi === doi) || (w.size && x.w.size && [...w].filter((k) => x.w.has(k)).length / Math.max(w.size, x.w.size) >= 0.75))).slice(0, 5).map(({ w: _, ...x }) => x);
  });
}

// Correction faite par l'administrateur avant d'accepter → { item } ou { error }. Seuls des champs que la notice possède déjà sont acceptés.
const EDIT = { title: LIMITS.title, date: LIMITS.date, publicationTitle: LIMITS.publication, bookTitle: LIMITS.bookTitle, conferenceName: LIMITS.conferenceName, publisher: LIMITS.publisher, place: LIMITS.place, volume: LIMITS.volume, issue: LIMITS.articleIssue, pages: LIMITS.pages, DOI: LIMITS.doi, ISSN: LIMITS.issn, ISBN: LIMITS.isbn };
function edit(item, change) {
  if (change == null) return { item };
  if (typeof change !== "object" || Array.isArray(change)) return { error: "Correction illisible." };
  const out = { ...item };
  for (const [f, v] of Object.entries(change)) {
    if (f === "creators") {
      const long = tooLong({ authors: v }); if (long.length) return { error: long[0].msg };
      if (Array.isArray(v) && v.length > LIMITS.authors) return { error: `Trop d’auteurs : ${LIMITS.authors} au plus.` };
      const l = (Array.isArray(v) ? v : []).map((a) => ({ creatorType: "author", firstName: s(a && a.firstName, LIMITS.name), lastName: s(a && a.lastName, LIMITS.name) })).filter((a) => a.firstName || a.lastName);
      if (!l.some((a) => a.lastName)) return { error: "Au moins un auteur avec un nom est obligatoire." }; out.creators = l; continue;
    }
    if (!Object.hasOwn(EDIT, f) || !Object.hasOwn(item, f) || typeof v !== "string") return { error: "Champ non modifiable ici." };
    if (s(v, 1e4).length > EDIT[f]) return { error: `Texte trop long (${EDIT[f]} caractères au plus).` };
    out[f] = s(v, EDIT[f]);
  }
  if (!out.title) return { error: "Le titre est obligatoire." };
  if (impossibleDate(out.date)) return { error: `Date impossible : « ${s(out.date, 40)} ».` };
  // champs recopiés ailleurs dans la notice d'une communication (formulaire Conférence) : ils suivent la correction
  if (item.proceedingsTitle && item.proceedingsTitle === item.conferenceName) out.proceedingsTitle = out.conferenceName;
  if (item.date && out.date !== item.date && item.extra) out.extra = item.extra.replace(`tex.x-conferencestartdate: ${item.date}`, /^\d{4}-\d{2}-\d{2}$/.test(out.date) ? `tex.x-conferencestartdate: ${out.date}` : `tex.x-conferencestartdate: ${item.date}`);
  return { item: out };
}
module.exports = { ID_RE, DAYS, state, setState, gate, put, count, list, take, accepted, refuse, restore, purge, similar, forget: () => { seen = { at: 0, list: [] }; }, edit };
