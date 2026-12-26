// netlify/functions/lib/budget.js
// Plafond GLOBAL d'écritures par heure (« disjoncteur ») : même si un robot change d'adresse IP, il ne peut pas remplir Zotero.
// Compteur dans Netlify Blobs (un enregistrement par heure). Lecture à cohérence par défaut : le plafond est approximatif
// (quelques envois de dépassement possibles), ce qui suffit pour un disjoncteur.
// En cas de panne du stockage, on laisse passer (échec « ouvert ») : le formulaire ne doit jamais être bloqué par un incident annexe.
const { openStore } = require("./blobstore");

const hourKey = (name) => `${name}/${new Date().toISOString().slice(0, 13)}`;

// -> true si l'on peut dépenser n envois, false si le plafond de l'heure est atteint
async function spend(event, name, n, max) {
  let store, key, used = 0;
  try {
    store = openStore(event, "write-budget");
    key = hourKey(name);
    const cur = await store.get(key);
    used = Number(cur) || 0;
  } catch (e) {
    console.error("budget (lecture) :", e && e.message ? e.message : e);
    return true;
  }
  if (used + n > max) return false;
  try { await store.set(key, String(used + n)); } catch (e) { console.error("budget (écriture) :", e && e.message ? e.message : e); }
  return true;
}

module.exports = { spend };
