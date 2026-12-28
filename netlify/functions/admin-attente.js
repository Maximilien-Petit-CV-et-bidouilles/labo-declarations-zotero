// netlify/functions/admin-attente.js
// « Envois à valider » : notices de la salle d'attente (lib/attente.js). Réservé aux administrateurs.
//   GET ?count=1  → { pending }
//   GET           → { state:{ on, at, by }, items:[{ id, at, from, by, essai, item }], total, refused:[{ …, refusedAt, refusedBy, reason }] }
//   POST { action:"accept", items:[{ id, edit }] }     (10 au plus)  → { results:[{ id, ok, url | error }] }   ajoute à Zotero
//   POST { action:"refuse", ids:[…], reason }          (50 au plus)  → { done }      gardées 30 jours
//   POST { action:"restore", ids:[…] }                 (50 au plus)  → { items }     remet en attente une notice refusée
//   POST { action:"switch", on:true|false }                         → { state }     allume ou arrête la salle d'attente
//   POST { action:"essai" }                                          → { items }     faux envoi, jamais écrit dans Zotero
const { json, limiter, sameSite, zoteroUrl } = require("./lib/guard");
const { requireUser } = require("./lib/auth");
const { buildItem, s } = require("./lib/zotero-item");
const { zotero } = require("./lib/corrections");
const journal = require("./lib/journal");
const A = require("./lib/attente");

const tooMany = limiter(60 * 1000, 120), bad = (message) => json(400, { error: "bad_request", message });
const who = (a, b) => ({ firstName: a, lastName: b });
const ESSAI = [
  { pubType: "journalArticle", title: "La réunion du lundi comme rituel de gestion : une enquête inventée", authors: [who("Camille", "Modèle"), who("Alix", "Fictif")], date: "2024", publication: "Revue imaginaire de gestion", articleVolume: "12", articleIssue: "3", articlePages: "45-67" },
  { pubType: "book", title: "Petit traité de gestion inventée", authors: [who("Camille", "Modèle")], date: "2022", publisher: "Presses imaginaires", place: "Paris" },
  { pubType: "conferencePaper", title: "Mesurer l’enthousiasme au travail", authors: [who("Camille", "Modèle")], date: "2023-06-14", conferenceName: "3e Colloque inventé de management public", place: "Lyon,France" },
  { pubType: "journalArticle", title: "La réunion du lundi comme rituel de gestion : une enquête inventée", authors: [who("Alix", "Fictif")], date: "2024", publication: "Revue imaginaire de gestion" },
];

// → { ok, key, url } ou { ok:false, error }
async function toZotero(z, id, item) {
  const r = await fetch(z.url, { method: "POST", headers: { ...z.headers, "Content-Type": "application/json", "Zotero-Write-Token": A.token(id) }, body: JSON.stringify([item]), signal: AbortSignal.timeout(8000) });
  if (r.status === 412) return { ok: true, key: "", url: "" };                    // déjà créée par un premier envoi du même jeton
  const d = await r.json().catch(() => null), done = r.ok && d && ((d.successful && d.successful["0"]) || (d.unchanged && d.unchanged["0"]));
  if (done) { const key = done.key || (typeof done === "string" ? done : ""); return { ok: true, key, url: zoteroUrl(process.env.ZOTERO_LIBRARY_TYPE, process.env.ZOTERO_LIBRARY_ID, key) }; }
  if (r.ok && d && d.failed && d.failed["0"]) return { ok: false, error: "Refusée par Zotero : " + s(d.failed["0"].message || "motif inconnu", 200) };
  return { ok: false, error: r.status === 403 ? "Zotero refuse l’écriture : la clé n’a peut-être plus ce droit." : "Zotero ne répond pas pour le moment : la notice reste en attente." };
}
async function accept(event, auth, list) {
  const { found, accepted } = await A.take(event, list.map((x) => x.id)), z = zotero(), results = [], added = [];
  const one = async (x) => {
    if (accepted.has(x.id)) return { id: x.id, ok: true, already: true };
    const rec = found.get(x.id); if (!rec) return { id: x.id, ok: false, gone: true, error: "Cette notice n’est plus en attente : rechargez la page." };
    const e = A.edit(rec.item, x.edit); if (e.error) return { id: x.id, ok: false, error: e.error };
    if (!rec.essai && !z) return { id: x.id, ok: false, error: "Configuration Zotero incomplète côté serveur." };
    let r; try { r = rec.essai ? { ok: true, essai: true } : await toZotero(z, x.id, e.item); } catch (err) { console.error("admin-attente (Zotero) :", err && err.message); r = { ok: false, error: "Zotero ne répond pas pour le moment : la notice reste en attente." }; }
    if (r.ok) {
      if (!rec.essai) added.push({ key: r.key, title: e.item.title, by: rec.by, from: rec.from });
      try { await A.accepted(event, x.id, r.key || ""); } catch (err) { console.error("admin-attente (trace) :", err && err.message); }      // ajoutée malgré tout : le jeton évite le doublon
    }
    return { id: x.id, ...r };
  };
  for (let i = 0; i < list.length; i += 4) results.push(...await Promise.all(list.slice(i, i + 4).map(one)));
  if (added.length) await journal.record(event, auth, { action: "attente", target: added.map((a) => a.key).filter(Boolean).join(", "), label: added.length > 1 ? `${added.length} notices` : added[0].title, detail: `acceptée${added.length > 1 ? "s" : ""}, envoi de ${[...new Set(added.map((a) => a.by || "inconnu"))].join(", ")} (${added[0].from})` });
  return json(200, { results });
}
async function refuse(event, auth, ids, reason) {
  const { found } = await A.take(event, ids), real = [];
  for (const [id, rec] of found) { await A.refuse(event, id, rec, auth.email, reason); if (!rec.essai) real.push(rec); }
  if (real.length) await journal.record(event, auth, { action: "attente", target: "", label: real.length > 1 ? `${real.length} notices` : real[0].item.title, detail: `refusée${real.length > 1 ? "s" : ""}, envoi de ${[...new Set(real.map((r) => r.by || "inconnu"))].join(", ")}${reason ? " : " + reason : ""}` });
  return json(200, { done: found.size });
}

exports.handler = async (event, context) => {
  try {
    const method = event.httpMethod || "GET";
    if (method !== "GET" && method !== "POST") return json(405, { error: "method_not_allowed", message: "Méthode non autorisée." });
    const auth = await requireUser(event, context); if (auth.error) return auth.error;
    if (method === "POST" && !sameSite(event, true)) return json(403, { error: "origine_refusee", message: "Requête refusée (origine inconnue)." });
    if (tooMany(event)) return json(429, { error: "rate_limited", message: "Trop de requêtes : patientez une minute." });
    if (method === "GET") return json(200, (event.queryStringParameters || {}).count ? { pending: await A.count(event) } : await Promise.all([A.list(event), A.state(event)]).then(([l, state]) => ({ ...l, state })));

    let b; try { b = JSON.parse(event.body || "{}"); } catch (_) { b = null; }
    if (b && b.action === "essai") return json(200, { items: await A.put(event, { from: "Essai", by: "Camille Modèle", essai: true }, ESSAI.map((p) => buildItem(p).item)) });
    if (b && b.action === "switch") {
      if (typeof b.on !== "boolean") return bad("Demande invalide.");
      const state = await A.setState(event, b.on, auth.email); await journal.record(event, auth, { action: "attente", target: "", label: "Salle d’attente", detail: b.on ? "allumée" : "arrêtée" }); return json(200, { state });
    }
    const list = b && (b.action === "accept" ? b.items : ["refuse", "restore"].includes(b.action) ? (Array.isArray(b.ids) ? b.ids : []).map((id) => ({ id })) : null);
    if (!Array.isArray(list) || !list.length || list.length > (b.action === "accept" ? 10 : 50) || !list.every((x) => x && A.ID_RE.test(String(x.id))) || new Set(list.map((x) => x.id)).size !== list.length) return bad("Demande invalide.");
    if (b.action === "accept") return await accept(event, auth, list);
    if (b.action === "refuse") return await refuse(event, auth, list.map((x) => x.id), s(b.reason, 120));
    return json(200, { items: await A.restore(event, list.map((x) => x.id)) });
  } catch (e) {
    console.error("admin-attente :", e && e.message ? e.message : e);
    return json(502, { error: "upstream", message: "Le stockage ne répond pas pour le moment : réessayez dans quelques instants." });
  }
};
