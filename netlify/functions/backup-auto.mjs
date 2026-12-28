// netlify/functions/backup-auto.mjs
// Sauvegarde AUTOMATIQUE quotidienne de la bibliothèque Zotero (lecture seule côté Zotero).
// - tâche planifiée Netlify (tous les jours à 02 h 30 UTC) ; elle ne s'exécute que sur le déploiement de production ;
// - le fichier est compressé (gzip) et rangé dans Netlify Blobs (stockage privé, magasin « backups ») ;
// - on garde les 30 plus récentes ; les autres sont supprimées ;
// - chaque exécution, réussie ou non, laisse une ligne dans le journal des actions (page « Journal »).
// Téléchargement : back-office → bouton « Télécharger » à côté de « Sauvegardes automatiques » (admin-backup.js).
import zlib from "node:zlib";
// Import direct indispensable : pour une fonction .mjs, Netlify n'embarque pas un module demandé seulement par require() dans lib/blobstore.js.
import * as netlifyBlobs from "@netlify/blobs";
import all from "./lib/zotero-all.js";
import blob from "./lib/blobstore.js";
import journal from "./lib/journal.js";
import attente from "./lib/attente.js";

blob.useBlobs(netlifyBlobs);

const KEEP = 30;
const WHO = { email: "sauvegarde automatique" };

export default async function handler() {
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date());
  const name = `zotero-${day}.json.gz`;
  try {
    const apiKey = process.env.ZOTERO_API_KEY, type = process.env.ZOTERO_LIBRARY_TYPE, id = process.env.ZOTERO_LIBRARY_ID;
    if (!apiKey || !type || !id) throw new Error("configuration Zotero incomplète");
    const r = await all.fetchAll({ apiKey, libraryType: type, libraryId: id }, { timeout: 20000 });
    const json = JSON.stringify({ exportedAt: new Date().toISOString(), library: { type, id, version: r.version }, count: r.items.length, complete: r.complete, items: r.items });
    const gz = zlib.gzipSync(Buffer.from(json), { level: 9 });
    const store = blob.openStore(null, "backups");
    await store.set(name, gz.buffer.slice(gz.byteOffset, gz.byteOffset + gz.byteLength), { metadata: { complete: !!r.complete, count: r.items.length } });

    // conservation : les KEEP plus récentes
    const { blobs } = await store.list();
    const keys = (blobs || []).map((b) => b.key).filter((k) => /^zotero-\d{4}-\d{2}-\d{2}\.json\.gz$/.test(k)).sort();
    for (const old of keys.slice(0, Math.max(0, keys.length - KEEP))) await store.delete(old);

    await journal.record(null, WHO, { action: "backup", target: name, detail: `${r.items.length} notices, ${Math.round(gz.length / 1024)} Ko${r.complete ? "" : " — INCOMPLÈTE (écart avec le total Zotero)"}` });
    // ménage de la salle d'attente (refusées depuis plus de 30 jours) ; sans effet sur la sauvegarde s'il échoue
    try { await attente.purge(null); } catch (e) { console.error("backup-auto (salle d'attente) :", e && e.message); }
    return new Response("ok");
  } catch (e) {
    console.error("backup-auto :", e && e.message ? e.message : e);
    await journal.record(null, WHO, { action: "backup", target: name, detail: "ÉCHEC : " + String(e && e.message ? e.message : e).slice(0, 150) });
    return new Response("échec", { status: 500 });
  }
}

export const config = { schedule: "30 2 * * *" };
