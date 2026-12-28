// netlify/functions/presse.js
// Réglages publics de la page Presse (thèmes modifiés, formats refusés, personnes retirées). Jamais qui a modifié, ni quand.
// En cas de panne : 503, et la page n'affiche pas la liste (voir lib/presse.js, readAll).
const { json } = require("./lib/guard");
const { readAll } = require("./lib/presse");

exports.handler = async (event) => {
  if (event.httpMethod !== "GET") return json(405, { error: "method_not_allowed" });
  try {
    const all = await readAll(event), fiches = {};
    for (const [slug, v] of Object.entries(all)) fiches[slug] = v.masque ? { masque: true } : { themes: v.themes, refus: v.refus };
    const r = json(200, { fiches });
    r.headers["Cache-Control"] = "public, max-age=0, must-revalidate";
    r.headers["Netlify-CDN-Cache-Control"] = "public, max-age=30";
    return r;
  } catch (e) {
    console.error("presse :", e && e.message ? e.message : e);
    return json(503, { error: "unavailable" });
  }
};
