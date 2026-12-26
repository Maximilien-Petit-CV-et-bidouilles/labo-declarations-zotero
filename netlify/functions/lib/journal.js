// netlify/functions/lib/journal.js
// Journal des actions du back-office (Netlify Blobs, un enregistrement par événement : pas de conflit entre deux administrateurs).
// Clé : ev/<13 chiffres décroissants avec l'heure>-<4 car. hexa> → l'ordre alphabétique donne les plus récents d'abord.
// record() ne lève jamais d'erreur : un échec d'écriture du journal ne doit pas bloquer l'action elle-même (il est écrit dans les logs).
const crypto = require("crypto");

const ACTIONS = ["status", "ignore", "restore", "backup"];
const TOP = 9999999999999;
const KEY_RE = /^ev\/\d{13}-[0-9a-f]{4}$/;

function store(event) {
  const blobs = require("@netlify/blobs");
  if (event && event.blobs && blobs.connectLambda) blobs.connectLambda(event);
  return blobs.getStore({ name: "journal", consistency: "strong" });
}

const clip = (v, n) => String(v == null ? "" : v).replace(/[\r\n\t]+/g, " ").trim().slice(0, n);

async function record(event, auth, entry) {
  try {
    if (!ACTIONS.includes(entry && entry.action)) throw new Error("action inconnue");
    const now = Date.now();
    const key = "ev/" + String(TOP - now).padStart(13, "0") + "-" + crypto.randomBytes(2).toString("hex");
    await store(event).setJSON(key, {
      at: new Date(now).toISOString(),
      by: clip(auth && auth.email, 120),
      action: entry.action,
      target: clip(entry.target, 200),
      label: clip(entry.label, 150),
      detail: clip(entry.detail, 200),
    });
    return true;
  } catch (e) {
    console.error("journal (écriture impossible) :", e && e.message ? e.message : e);
    return false;
  }
}

// → { events:[{key,at,by,action,target,label,detail}], next: <clé>|null }
async function list(event, o) {
  const st = store(event);
  const { blobs } = await st.list({ prefix: "ev/" });
  const keys = (blobs || []).map((b) => b.key).filter((k) => KEY_RE.test(k)).sort();
  const start = o.after ? keys.findIndex((k) => k > o.after) : 0;
  const pending = start === -1 ? [] : keys.slice(start);
  const out = [];
  let scanned = 0, i = 0;
  while (i < pending.length && out.length < o.limit && scanned < 1000) {
    const batch = pending.slice(i, i + 25); i += batch.length; scanned += batch.length;
    const got = await Promise.all(batch.map((k) => st.get(k, { type: "json" }).then((v) => (v ? Object.assign({ key: k }, v) : null)).catch(() => null)));
    for (const ev of got) {
      if (!ev) continue;
      const day = String(ev.at || "").slice(0, 10);
      if (o.action && ev.action !== o.action) continue;
      if (o.who && !String(ev.by || "").toLowerCase().includes(o.who)) continue;
      if (o.from && day < o.from) continue;
      if (o.to && day > o.to) continue;
      out.push(ev);
      if (out.length >= o.limit) break;
    }
  }
  const lastRead = i > 0 ? pending[i - 1] : null;
  // si on s'est arrêté avant la fin des clés, on indique d'où reprendre
  const lastShown = out.length >= o.limit ? out[out.length - 1].key : lastRead;
  const more = out.length >= o.limit ? pending.some((k) => k > lastShown) : i < pending.length;
  return { events: out, next: more ? lastShown : null };
}

module.exports = { record, list, ACTIONS, KEY_RE };
