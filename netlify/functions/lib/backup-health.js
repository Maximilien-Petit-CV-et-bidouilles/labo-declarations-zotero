// netlify/functions/lib/backup-health.js
// État de la sauvegarde nocturne (02 h 30 UTC), affiché dans l'Admin : « none » (aucune), « late » (celle de la nuit manque), « incomplete », sinon « ok ».
// Avec 5 h de recul, la sauvegarde du jour (heure de Paris) doit être là, été comme hiver.
const parisDay = (ms) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date(ms));
async function backupHealth(store, names, now) {
  const latest = names[0] || "";
  if (!latest) return { state: "none", latest: "" };
  const day = latest.slice(7, 17);
  if (day < parisDay(now - 5 * 3600 * 1000)) return { state: "late", latest: day };
  let meta = null;
  try { const m = await store.getMetadata(latest); meta = m && m.metadata; } catch (_) { /* information facultative */ }
  return { state: meta && meta.complete === false ? "incomplete" : "ok", latest: day };
}

// Lecture directe du magasin des sauvegardes → même résultat
async function readHealth(event, now) {
  const store = require("./blobstore").openStore(event, "backups");
  const { blobs } = await store.list();
  const names = (blobs || []).map((b) => b.key).filter((k) => /^zotero-\d{4}-\d{2}-\d{2}\.json\.gz$/.test(k)).sort().reverse();
  return backupHealth(store, names, now || Date.now());
}

module.exports = { backupHealth, readHealth };
