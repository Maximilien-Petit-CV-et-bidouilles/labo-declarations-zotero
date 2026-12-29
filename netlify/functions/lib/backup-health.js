// netlify/functions/lib/backup-health.js
// État de la sauvegarde nocturne (02 h 30 UTC), affiché dans l'Admin : « none » (aucune), « late » (celle de la nuit manque), « incomplete », « drop » (bien moins de notices que d'habitude), sinon « ok ».
// Avec 5 h de recul, la sauvegarde du jour (heure de Paris) doit être là, été comme hiver.
// Baisse anormale : plus de 10 % et au moins 5 notices de moins que la référence (ou bibliothèque lue vide).
const dropped = (count, before) => before > 0 && (count === 0 || (count < before * 0.9 && before - count >= 5));
const infos = (store, names) => Promise.all(names.map(async (k) => { try { const m = await store.getMetadata(k); return { k, ...((m && m.metadata) || {}) }; } catch (_) { return { k }; } }));

// names : de la plus ancienne à la plus récente. À effacer : au-delà des « keep » dernières, sauf les 5 dernières bonnes copies (complètes, sans baisse) et la plus fournie des copies complètes.
async function toDelete(store, names, keep) {
  if (names.length <= keep) return [];
  const all = await infos(store, names), full = all.filter((x) => x.complete === true && x.count > 0), safe = new Set(full.filter((x) => !x.drop).slice(-5).map((x) => x.k));
  const top = full.reduce((a, b) => (a && a.count > b.count ? a : b), null); if (top) safe.add(top.k);
  return names.slice(0, names.length - keep).filter((k) => !safe.has(k));
}
// Nombre de notices attendu : celui de la dernière bonne copie. Une baisse installée depuis 7 nuits (ménage voulu) devient la nouvelle référence.
async function reference(store, names) {
  const full = (await infos(store, names.slice(-40))).filter((x) => x.complete === true && Number.isFinite(x.count)), good = full.filter((x) => !x.drop).pop();
  if (!good) return 0;
  const since = full.slice(full.indexOf(good) + 1);
  return since.length >= 7 && since.every((x) => x.count > 0) ? since[since.length - 1].count : good.count;
}

const parisDay = (ms) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date(ms));
async function backupHealth(store, names, now) {
  const latest = names[0] || "";
  if (!latest) return { state: "none", latest: "" };
  const day = latest.slice(7, 17);
  if (day < parisDay(now - 5 * 3600 * 1000)) return { state: "late", latest: day };
  let meta = null;
  try { const m = await store.getMetadata(latest); meta = m && m.metadata; } catch (_) { /* information facultative */ }
  if (meta && meta.complete === false) return { state: "incomplete", latest: day };
  return meta && meta.drop ? { state: "drop", latest: day, count: meta.count, before: meta.before } : { state: "ok", latest: day };
}

// Lecture directe du magasin des sauvegardes → même résultat
async function readHealth(event, now) {
  const store = require("./blobstore").openStore(event, "backups");
  const { blobs } = await store.list();
  const names = (blobs || []).map((b) => b.key).filter((k) => /^zotero-\d{4}-\d{2}-\d{2}\.json\.gz$/.test(k)).sort().reverse();
  return backupHealth(store, names, now || Date.now());
}

module.exports = { backupHealth, readHealth, dropped, toDelete, reference };
