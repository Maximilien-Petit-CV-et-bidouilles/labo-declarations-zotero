// netlify/functions/admin-corrections.js
// Page « Corrections proposées » : remplit des champs VIDES de notices Zotero, après validation par un administrateur, et sait revenir en arrière.
//   GET                                                   → { health, batches:[{ id, at, by, items:[{key,title,fields}], undone }] }   (20 derniers lots)
//   POST { action:"apply", items:[{ key, set:{ ISSN?, language? } }] }  → { id, results:[{ key, ok, message? }] }                     (20 notices au plus)
//   POST { action:"undo", id }                            → { results:[…] }
// Garde-fous :
// - seuls ISSN (articles) et language sont modifiables, et seulement s'ils sont vides dans Zotero au moment de l'écriture ;
// - l'écriture porte la version lue : une modification faite entre-temps est refusée par Zotero (412), la notice reste intacte ;
// - pas d'écriture sans sauvegarde de la nuit complète ;
// - le lot est enregistré AVANT l'écriture (magasin Blobs « corrections ») : l'annulation reste possible même si la réponse se perd ;
// - l'annulation ne vide un champ que s'il contient encore la valeur posée par l'outil.
const crypto = require("crypto");
const { json, limiter, sameSite } = require("./lib/guard");
const { requireUser } = require("./lib/auth");
const { record } = require("./lib/journal");
const { openStore } = require("./lib/blobstore");
const { readHealth } = require("./lib/backup-health");
const { issnOk } = require("../../assets/revues-core.js");

const MAX_ITEMS = 20, SHOWN = 20, TOP = 9999999999999;
const KEY_RE = /^[A-Za-z0-9]{8}$/, ID_RE = /^\d{13}-[0-9a-f]{8}$/;
const TYPES = ["journalArticle", "book", "bookSection", "conferencePaper"];
const FIELD_LABEL = { ISSN: "ISSN", language: "langue" };
const tooMany = limiter(60000, 20);

// → objet nettoyé, ou null si une valeur n'est pas exactement au format attendu
function cleanSet(set) {
  if (!set || typeof set !== "object" || Array.isArray(set)) return null;
  const out = {};
  for (const [f, raw] of Object.entries(set)) {
    const v = String(raw);
    if (f === "ISSN") { const l = v.split(", "); if (l.length > 3 || !l.every((i) => /^\d{4}-\d{3}[\dX]$/.test(i) && issnOk(i))) return null; }
    else if (f === "language") { if (!/^(fr|en|es)$/.test(v)) return null; }
    else return null;
    out[f] = v;
  }
  return Object.keys(out).length ? out : null;
}

async function readItems(z, keys) {
  const r = await fetch(`${z.url}?format=json&include=data&limit=50&itemKey=${keys.join(",")}`, { headers: z.headers, signal: AbortSignal.timeout(12000) });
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
    else if (bad && bad.code === 412) out.set(o.key, { ok: false, message: "Modifiée entre-temps : laissée intacte." });
    else out.set(o.key, { ok: false, message: "Refusée par Zotero" + (bad && bad.message ? " : " + String(bad.message).slice(0, 150) : ".") });
  });
  return out;
}
const upstream = (e) => {
  console.error("admin-corrections : Zotero", e && e.message);
  if (e && e.status === 429) return json(429, { error: "rate_limited", message: "Zotero est surchargé : réessayez dans quelques secondes." });
  if (e && (e.status === 401 || e.status === 403)) return json(502, { error: "zotero_forbidden", message: "Zotero refuse l'accès : la clé API du serveur doit être vérifiée." });
  return null;
};

async function history(st) {
  const { blobs } = await st.list();
  const all = (blobs || []).map((b) => b.key), undone = new Set(all.filter((k) => k.startsWith("u/")).map((k) => k.slice(2)));
  const ids = all.filter((k) => k.startsWith("b/")).map((k) => k.slice(2)).filter((k) => ID_RE.test(k)).sort().slice(0, SHOWN);
  const got = await Promise.all(ids.map(async (id) => {
    const [b, r] = await Promise.all([st.get("b/" + id, { type: "json" }).catch(() => null), st.get("r/" + id, { type: "json" }).catch(() => null)]);
    if (!b) return null;
    const items = r && Array.isArray(r.ok) ? b.items.filter((i) => r.ok.includes(i.key)) : b.items;
    return items.length ? { id, at: b.at, by: b.by, items, undone: undone.has(id) } : null;
  }));
  return got.filter(Boolean);
}

exports.handler = async (event, context) => {
  try {
    const method = event.httpMethod || "GET";
    if (method !== "GET" && method !== "POST") return json(405, { error: "method_not_allowed", message: "Méthode non autorisée." });
    const auth = await requireUser(event, context);
    if (auth.error) return auth.error;
    if (method === "POST" && !sameSite(event, true)) return json(403, { error: "origine_refusee", message: "Requête refusée (origine inconnue)." });
    if (tooMany(event)) return json(429, { error: "rate_limited", message: "Trop de requêtes : patientez une minute." });

    const st = openStore(event, "corrections");
    if (method === "GET") {
      const [health, batches] = await Promise.all([readHealth(event).catch(() => ({ state: "unknown", latest: "" })), history(st)]);
      return json(200, { health, batches });
    }

    const apiKey = process.env.ZOTERO_API_KEY, type = process.env.ZOTERO_LIBRARY_TYPE, lib = process.env.ZOTERO_LIBRARY_ID;
    if (!apiKey || !type || !lib) return json(500, { error: "config", message: "Configuration Zotero incomplète côté serveur." });
    const z = { url: `https://api.zotero.org/${type}/${lib}/items`, headers: { "Zotero-API-Key": apiKey, "Zotero-API-Version": "3" } };
    let body; try { body = JSON.parse(event.body || "{}"); } catch (_) { body = null; }
    if (!body || typeof body !== "object") return json(400, { error: "bad_request", message: "Requête illisible." });

    if (body.action === "apply") {
      const list = Array.isArray(body.items) ? body.items : [];
      if (!list.length || list.length > MAX_ITEMS) return json(400, { error: "bad_request", message: `Entre 1 et ${MAX_ITEMS} notices par envoi.` });
      const want = new Map();
      for (const i of list) {
        const set = cleanSet(i && i.set), key = String((i && i.key) || "");
        if (!set || !KEY_RE.test(key) || want.has(key)) return json(400, { error: "bad_request", message: "Correction invalide : rechargez la page." });
        want.set(key, set);
      }
      const h = await readHealth(event);
      if (h.state !== "ok") return json(409, { error: "no_backup", message: "Aucune correction n'a été faite : la sauvegarde de la nuit manque ou est incomplète." });

      const res = new Map(), objs = [], items = [];
      const cur = await readItems(z, [...want.keys()]);
      want.forEach((set, key) => {
        const d = cur.get(key);
        if (!d || d.deleted) { res.set(key, { ok: false, message: "Notice introuvable ou à la corbeille." }); return; }
        if (!TYPES.includes(d.itemType) || (set.ISSN && d.itemType !== "journalArticle")) { res.set(key, { ok: false, message: "Champ sans objet pour ce type de notice." }); return; }
        const full = Object.keys(set).filter((f) => String(d[f] || "").trim());
        if (full.length) { res.set(key, { ok: false, message: "Déjà rempli dans Zotero (" + full.map((f) => FIELD_LABEL[f]).join(", ") + ") : laissée intacte." }); return; }
        objs.push({ key, version: d.version, ...set }); items.push({ key, title: String(d.title || "").slice(0, 200), fields: set });
      });
      let id = null;
      if (objs.length) {
        id = String(TOP - Date.now()).padStart(13, "0") + "-" + crypto.randomBytes(4).toString("hex");
        await st.setJSON("b/" + id, { at: new Date().toISOString(), by: auth.email, items });   // sans trace possible, pas d'écriture
        (await writeItems(z, objs)).forEach((v, k) => res.set(k, v));
        const ok = items.filter((i) => res.get(i.key).ok);
        await st.setJSON("r/" + id, { ok: ok.map((i) => i.key) }).catch((e) => console.error("admin-corrections (résultat) :", e && e.message));
        if (ok.length) await record(event, auth, { action: "corrections", target: ok.map((i) => i.key).join(" "), label: ok.length + " notice(s) complétée(s)", detail: "ISSN : " + ok.filter((i) => i.fields.ISSN).length + " ; langue : " + ok.filter((i) => i.fields.language).length });
        if (!ok.length) id = null;
      }
      return json(200, { id, results: [...res].map(([key, v]) => ({ key, ...v })) });
    }

    if (body.action === "undo") {
      const id = String(body.id || "");
      if (!ID_RE.test(id)) return json(400, { error: "bad_request", message: "Lot invalide." });
      const b = await st.get("b/" + id, { type: "json" });
      if (!b) return json(404, { error: "not_found", message: "Ce lot n'est pas encore disponible : réessayez dans une minute." });
      const cur = await readItems(z, b.items.map((i) => i.key));
      const res = new Map(), objs = [];
      b.items.forEach((i) => {
        const d = cur.get(i.key);
        if (!d || d.deleted) { res.set(i.key, { ok: false, message: "Notice introuvable ou à la corbeille." }); return; }
        const same = Object.keys(i.fields).filter((f) => d[f] === i.fields[f]);
        if (!same.length) { res.set(i.key, { ok: false, message: "Valeur changée depuis : laissée intacte." }); return; }
        objs.push({ key: i.key, version: d.version, ...Object.fromEntries(same.map((f) => [f, ""])) });
      });
      (await writeItems(z, objs)).forEach((v, k) => res.set(k, v));
      const n = [...res.values()].filter((v) => v.ok).length;
      if (![...res.values()].some((v) => !v.ok && /entre-temps|Refusée/.test(v.message))) await st.setJSON("u/" + id, { at: new Date().toISOString(), by: auth.email }).catch((e) => console.error("admin-corrections (annulation) :", e && e.message));
      if (n) await record(event, auth, { action: "corrections", target: objs.map((o) => o.key).join(" "), label: n + " notice(s) remise(s) à l'état précédent", detail: "annulation du lot du " + String(b.at).slice(0, 10) });
      return json(200, { results: [...res].map(([key, v]) => ({ key, ...v })) });
    }
    return json(400, { error: "bad_request", message: "Action inconnue." });
  } catch (err) {
    const known = err && err.status ? upstream(err) : null; if (known) return known;
    console.error("admin-corrections :", err && err.message ? err.message : err);
    return json(502, { error: "upstream", message: "L'échange a été interrompu. Rechargez la page : elle montre l'état réel des notices." });
  }
};
