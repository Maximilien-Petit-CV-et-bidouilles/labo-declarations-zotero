// netlify/functions/lib/theses.js
// Dernière bonne liste des thèses, gardée dans Blobs (magasin « theses »). La lecture de theses.fr est dans assets/theses-core.js.
// Utilisé par theses.js (page publique) et theses-auto.mjs (mise à jour de nuit).
const { openStore } = require("./blobstore");
const { collect, ppnsOf, compact } = require("../../../assets/theses-core.js");

const KEY = "latest", HOUR = 3600 * 1000;
const sameList = (kept, ppns) => !!kept && kept.ppns.length === ppns.length && kept.ppns.every((p) => ppns.includes(p));
const ageOf = (kept) => (kept ? Date.now() - Date.parse(kept.at) : Infinity);

async function read(event) {
  try { const k = await openStore(event, "theses").get(KEY, { type: "json" }); return k && Array.isArray(k.theses) && k.theses.length && Array.isArray(k.ppns) && Date.parse(k.at) ? k : null; }
  catch (e) { console.error("theses : copie illisible :", e && e.message ? e.message : e); return null; }
}
// Garde une nouvelle liste, sauf si elle est moins sûre que l'ancienne : incomplète, vide, ou amputée de moitié alors que les chercheurs n'ont pas changé.
async function keep(event, fresh, kept) {
  if (!fresh.complete || !fresh.theses.length || (sameList(kept, fresh.ppns) && fresh.theses.length < kept.theses.length / 2)) return false;
  try { await openStore(event, "theses").setJSON(KEY, fresh); } catch (e) { console.error("theses : copie non gardée :", e && e.message ? e.message : e); }
  return true;
}

module.exports = { compact, collect, read, keep, ppnsOf, sameList, ageOf, HOUR };
