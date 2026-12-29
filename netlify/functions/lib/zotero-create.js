// netlify/functions/lib/zotero-create.js
// Création de notices sans doublon possible : la clé Zotero de chaque notice est fixée d'avance, à partir d'un repère qui ne change pas d'un essai à l'autre.
// Version 0 = « cette notice ne doit pas encore exister » : si un premier envoi a abouti sans que sa réponse arrive, Zotero refuse le second, et on retrouve la notice sous sa clé.
const crypto = require("crypto");
const { readItems } = require("./corrections");

const LETTERS = "23456789ABCDEFGHIJKLMNPQRSTUVWXYZ";      // caractères admis par Zotero dans une clé
const keyFor = (seed) => [...crypto.createHash("sha256").update("notice:" + seed).digest().subarray(0, 8)].map((b) => LETTERS[b % LETTERS.length]).join("");

// z : { url, headers } ; seeds : un repère par notice → [{ ok, key, existing?, data? } | { ok:false, error }]
// Zotero en panne ou muet : lève une erreur (status s'il est connu) ; l'envoi peut être refait avec les mêmes repères
async function createItems(z, seeds, items, timeout) {
  const objs = items.map((it, i) => ({ ...it, key: keyFor(seeds[i]), version: 0 }));
  const r = await fetch(z.url, { method: "POST", headers: { ...z.headers, "Content-Type": "application/json" }, body: JSON.stringify(objs), signal: AbortSignal.timeout(timeout || 8000) });
  if (!r.ok) throw Object.assign(new Error("création " + r.status), { status: r.status });
  const b = await r.json(), has = (g, i) => b[g] && b[g][String(i)], done = (i) => has("successful", i) || has("unchanged", i);
  const left = objs.filter((_, i) => !done(i)).map((o) => o.key);
  let there = new Map(), unread = false;
  if (left.length) { try { there = await readItems(z, left, true, 4000); } catch (e) { unread = true; console.error("création (vérification) :", e && e.message); } }
  return objs.map((o, i) => {
    if (done(i)) return { ok: true, key: o.key };
    if (there.has(o.key)) return { ok: true, key: o.key, existing: true, data: there.get(o.key) };
    const bad = has("failed", i);
    if (bad && !(unread && bad.code === 412)) {
      // detail : message brut de Zotero, pour la page de l'administrateur seulement ; jamais renvoyé par une fonction publique
      const detail = String(bad.message || "").slice(0, 200); console.error("création refusée :", bad.code, detail);
      return { ok: false, error: "Refusée par Zotero. Vérifiez les champs de cette notice, puis réessayez.", detail };
    }
    return { ok: false, error: "Réponse de Zotero incomplète pour cette notice : réessayez, elle ne sera pas créée deux fois." };
  });
}

module.exports = { keyFor, createItems };
