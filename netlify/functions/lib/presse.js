// netlify/functions/lib/presse.js
// Réglages de la page Presse faits depuis le back-office (Netlify Blobs, un enregistrement par chercheur : clé « f/<fiche> »).
// Sans enregistrement, la fiche affichée est celle de assets/presse-core.js (thèmes du site officiel, six formats acceptés).
const { FICHES, FORMATS } = require("../../../assets/presse-core.js");
const { openStore } = require("./blobstore");

const MAX_THEMES = 10, MAX_LEN = 150;
const store = (event) => openStore(event, "presse");
const clean = (v) => String(v == null ? "" : v).replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
const base = (slug) => FICHES.find((c) => c.slug === slug) || null;

// → { ok:true, fiche:{ themes, refus, masque } } ou { ok:false, message }
function validate(src) {
  const o = src && typeof src === "object" ? src : {};
  if (!Array.isArray(o.themes) || !Array.isArray(o.refus) || typeof o.masque !== "boolean") return { ok: false, message: "Fiche illisible." };
  const themes = [];
  for (const t of o.themes.map(clean)) if (t && !themes.some((x) => x.toLowerCase() === t.toLowerCase())) themes.push(t);
  if (themes.length > MAX_THEMES) return { ok: false, message: "Au plus " + MAX_THEMES + " thèmes par personne." };
  const long = themes.find((t) => t.length > MAX_LEN);
  if (long) return { ok: false, message: "Thème trop long (" + MAX_LEN + " caractères au plus) : « " + long.slice(0, 40) + "… »" };
  if (o.refus.some((f) => !Object.prototype.hasOwnProperty.call(FORMATS, f))) return { ok: false, message: "Format inconnu." };
  return { ok: true, fiche: { themes, refus: Object.keys(FORMATS).filter((f) => o.refus.includes(f)), masque: o.masque } };
}

// Toutes les fiches enregistrées : { fiche: enregistrement }. Lève une erreur si l'une d'elles est illisible :
// mieux vaut ne rien afficher que montrer « Accepte » pour quelqu'un qui a refusé, ou une personne retirée.
async function readAll(event) {
  const st = store(event);
  const { blobs } = await st.list({ prefix: "f/" });
  const slugs = (blobs || []).map((b) => b.key.slice(2)).filter(base);
  const got = await Promise.all(slugs.map((s) => st.get("f/" + s, { type: "json" })));
  const out = {};
  got.forEach((v, i) => {
    const r = validate(v);
    if (!r.ok) throw new Error("fiche illisible : " + slugs[i]);
    out[slugs[i]] = Object.assign(r.fiche, { at: String(v.at || ""), by: String(v.by || "") });
  });
  return out;
}

function summary(before, after) {
  const bits = [];
  if (before.themes.join("\n") !== after.themes.join("\n")) bits.push("thèmes modifiés (" + after.themes.length + ")");
  if (before.refus.join() !== after.refus.join()) bits.push(after.refus.length ? "refuse : " + after.refus.map((f) => FORMATS[f]).join(", ") : "accepte tous les formats");
  if (!!before.masque !== after.masque) bits.push(after.masque ? "retiré de la page" : "affiché sur la page");
  return bits.join(" ; ") || "aucun changement";
}

// seen : date (at) de l'enregistrement vu par l'administrateur, "" s'il n'y en avait pas. Une lecture en retard (plus ancienne) n'est pas un conflit.
async function save(event, auth, slug, fiche, seen) {
  const st = store(event), key = "f/" + slug;
  const cur = await st.get(key, { type: "json" });
  if (cur && String(cur.at) > String(seen || "")) return { ok: false, conflict: true };
  const rec = Object.assign({}, fiche, { at: new Date().toISOString(), by: clean(auth && auth.email).slice(0, 120) });
  await st.setJSON(key, rec);
  return { ok: true, rec, summary: summary(cur || base(slug), fiche) };
}

module.exports = { MAX_THEMES, MAX_LEN, base, validate, readAll, save, summary };
