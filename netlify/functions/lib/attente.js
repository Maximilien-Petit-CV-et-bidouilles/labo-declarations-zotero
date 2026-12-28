// netlify/functions/lib/attente.js
// Salle d'attente : notices envoyées sans connexion, gardées ici jusqu'à la décision d'un administrateur. Zotero n'est jamais touché par ce fichier.
// Magasin Blobs « attente », un enregistrement par notice (jamais « lire puis réécrire » un fichier commun, voir blobstore.js) :
//   p/<id>          notice en attente   { at, from, by, essai, item }      id = <heure, 13 chiffres>-<envoi, 8 hexa>-<rang, 3 chiffres>
//   r/<heure>-<id>  notice refusée      { …, refusedAt, refusedBy, reason }  effacée après 30 jours
//   a/<heure>-<id>  trace d'acceptation { key }                              évite d'ajouter deux fois la même notice ; effacée après 30 jours
const crypto = require("crypto");
const { openStore } = require("./blobstore");
const { s, impossibleDate } = require("./zotero-item");
const { bearer, requireUser } = require("./auth");

const ID = "\\d{13}-[0-9a-f]{8}-\\d{3}", ID_RE = new RegExp(`^${ID}$`), DONE_RE = new RegExp(`^[ra]/(\\d{13})-(${ID})$`);
const DAYS = 30, MAX_READ = 200;
const open = (event) => openStore(event, "attente");
const keysOf = async (st) => ((await st.list()).blobs || []).map((b) => b.key);
const readAll = async (st, keys) => { const out = []; for (let i = 0; i < keys.length; i += 50) out.push(...await Promise.all(keys.slice(i, i + 50).map((k) => st.get(k, { type: "json" }).catch(() => null)))); return out; };

// Interrupteur (clé « etat ») → { on, at, by }. Jamais allumé : arrêté. Illisible : on met en attente, jamais d'écriture dans Zotero par erreur.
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

// info.lot (« <heure>-<8 hexa> ») et info.start viennent de la page : un paquet renvoyé après une coupure réécrit les mêmes enregistrements, sans doublon
// items : notices déjà construites par buildItem (lib/zotero-item.js) → enregistrements, avec leur identifiant
async function put(event, info, items) {
  const st = open(event), at = new Date(), given = /^(\d{13})-([0-9a-f]{8})$/.exec(String(info.lot || "")), ok = given && Math.abs(+given[1] - at) < 864e5 && Number.isInteger(info.start) && info.start >= 0 && info.start + items.length <= 1000;
  const lot = ok ? given[0] : `${at.getTime()}-${crypto.randomBytes(4).toString("hex")}`, start = ok ? info.start : 0;
  const rec = { at: at.toISOString(), from: s(info.from, 40), by: s(info.by || declarant(items[0] || {}), 120), ...(info.essai ? { essai: true } : {}) };
  return Promise.all(items.map(async (item, i) => { const id = `${lot}-${String(start + i).padStart(3, "0")}`; await st.setJSON("p/" + id, { ...rec, item }); return { id, ...rec, item }; }));
}

// Une suppression peut mettre une minute à être visible : ce qui est déjà refusé ou accepté est écarté de la liste
function sort(keys) {
  const done = { r: new Map(), a: new Map() };
  keys.forEach((k) => { const m = k.match(DONE_RE); if (m) done[k[0]].set(m[2], k); });
  const waiting = keys.filter((k) => k.startsWith("p/")).map((k) => k.slice(2)).filter((id) => ID_RE.test(id) && !done.a.has(id) && !done.r.has(id)).sort();
  return { waiting, refused: done.r, accepted: done.a };
}
const count = async (event) => sort(await keysOf(open(event))).waiting.length;

// → { items:[{ id, at, from, by, essai, item }], total, refused:[…] } ; les plus anciennes d'abord, 200 au plus
async function list(event) {
  const st = open(event), k = sort(await keysOf(st)), ids = k.waiting.slice(0, MAX_READ), no = [...k.refused].filter(([id]) => !k.accepted.has(id)).sort((a, b) => (a[1] < b[1] ? 1 : -1)).slice(0, MAX_READ);
  const [w, r] = await Promise.all([readAll(st, ids.map((id) => "p/" + id)), readAll(st, no.map((x) => x[1]))]);
  return { items: w.map((v, i) => v && v.item && { id: ids[i], ...v }).filter(Boolean), total: k.waiting.length, refused: r.map((v, i) => v && v.item && { id: no[i][0], ...v }).filter(Boolean) };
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

// Correction faite par l'administrateur avant d'accepter → { item } ou { error }. Seuls des champs que la notice possède déjà sont acceptés.
const EDIT = { title: 500, date: 40, publicationTitle: 300, bookTitle: 500, conferenceName: 300, publisher: 200, place: 200, volume: 40, issue: 40, pages: 60, DOI: 200, ISSN: 20, ISBN: 40 };
function edit(item, change) {
  if (change == null) return { item };
  if (typeof change !== "object" || Array.isArray(change)) return { error: "Correction illisible." };
  const out = { ...item };
  for (const [f, v] of Object.entries(change)) {
    if (f === "creators") {
      const l = (Array.isArray(v) ? v : []).slice(0, 200).map((a) => ({ creatorType: "author", firstName: s(a && a.firstName, 100), lastName: s(a && a.lastName, 100) })).filter((a) => a.firstName || a.lastName);
      if (!l.some((a) => a.lastName)) return { error: "Au moins un auteur avec un nom est obligatoire." }; out.creators = l; continue;
    }
    if (!Object.hasOwn(EDIT, f) || !Object.hasOwn(item, f) || typeof v !== "string") return { error: "Champ non modifiable ici." };
    if (s(v, 1e4).length > EDIT[f]) return { error: `Texte trop long (${EDIT[f]} caractères au plus).` };
    out[f] = s(v, EDIT[f]);
  }
  if (!out.title) return { error: "Le titre est obligatoire." };
  if (impossibleDate(out.date)) return { error: `Date impossible : « ${s(out.date, 40)} ».` };
  return { item: out };
}
// même notice, même jeton : Zotero refuse de la créer deux fois
const token = (id) => crypto.createHash("sha256").update("attente:" + id).digest("hex").slice(0, 32);

module.exports = { ID_RE, DAYS, state, setState, gate, put, count, list, take, accepted, refuse, restore, purge, edit, token };
