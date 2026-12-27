// netlify/functions/lib/blobstore.js
// Accès à Netlify Blobs depuis les fonctions « Lambda » du site.
// Remarque : dans ce mode (exports.handler), Netlify ne fournit pas l'adresse de lecture « forte » (uncachedEdgeURL) ;
// la cohérence « strong » y échoue (BlobsConsistencyError). On utilise donc la cohérence par défaut : une écriture peut
// mettre jusqu'à environ une minute à être visible en lecture. Chaque donnée est un enregistrement distinct
// (jamais « lire puis réécrire un fichier commun »), pour qu'un retard de lecture ne fasse perdre aucune écriture.
let given = null;                                   // module fourni par une fonction .mjs (voir backup-auto.mjs)
const useBlobs = (mod) => { given = mod; };
function openStore(event, name) {
  const blobs = given || require("@netlify/blobs");
  if (event && event.blobs && blobs.connectLambda) blobs.connectLambda(event);
  return blobs.getStore({ name });
}
module.exports = { openStore, useBlobs };
