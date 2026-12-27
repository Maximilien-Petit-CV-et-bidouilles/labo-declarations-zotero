// netlify/functions/theses-auto.mjs
// Mise à jour de nuit de la liste des thèses (theses.fr), pour que la page publique s'affiche tout de suite.
// theses.fr laisse souvent les serveurs de Netlify sans réponse : un échec est sans gravité, la page l'interroge alors depuis le navigateur.
// Tâche planifiée Netlify, sur la production uniquement : un essai toutes les heures de 3 h à 7 h UTC, sans rien demander si la liste du jour est déjà là.
// Import direct indispensable : pour une fonction .mjs, Netlify n'embarque pas un module demandé seulement par require() dans lib/blobstore.js.
import * as netlifyBlobs from "@netlify/blobs";
import blob from "./lib/blobstore.js";
import chercheurs from "./lib/chercheurs.js";
import T from "./lib/theses.js";

blob.useBlobs(netlifyBlobs);

export default async function handler() {
  try {
    const [{ list }, kept] = await Promise.all([chercheurs.publicList(null), T.read(null)]);
    if (T.sameList(kept, T.ppnsOf(list)) && T.ageOf(kept) < 12 * T.HOUR) return new Response("déjà à jour");
    const fresh = await T.collect(list, [20000], { "User-Agent": "labo-declarations-zotero (LAREQUOI, UVSQ)" });      // une tâche planifiée est coupée à 30 s
    const ok = await T.keep(null, fresh, kept);
    console.log(`theses-auto : ${fresh.theses.length} thèses${ok ? "" : ", réponse incomplète ou trop courte, non gardée"}`);
    return new Response(ok ? "ok" : "non gardée");
  } catch (e) {
    console.error("theses-auto :", e && e.message ? e.message : e);
    return new Response("échec", { status: 500 });
  }
}

export const config = { schedule: "10 3-7 * * *" };
