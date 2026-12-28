// netlify/functions/lib/zotero-all.js
// Lecture de TOUTE la bibliothèque Zotero, de façon fiable.
// - tri par date d'ajout (immuable) : une notice modifiée pendant la lecture ne change plus de page, donc ni trou ni doublon ;
// - doublons éliminés par clé ;
// - le total annoncé par Zotero (Total-Results) est comparé au nombre de notices reçues ; si l'écart persiste après une nouvelle
//   tentative, le résultat est marqué « incomplet » au lieu d'être présenté comme complet.
const API = "https://api.zotero.org";
const PAGE = 100;

const pause = (ms) => new Promise((res) => setTimeout(res, ms));

async function page(cfg, start, timeout, itemType, trashed) {
  const url = new URL(`${API}/${cfg.libraryType}/${cfg.libraryId}/items`);
  url.searchParams.set("format", "json");
  url.searchParams.set("include", "data");
  url.searchParams.set("start", String(start));
  url.searchParams.set("limit", String(PAGE));
  url.searchParams.set("sort", "dateAdded");
  url.searchParams.set("direction", "asc");
  if (itemType) url.searchParams.set("itemType", itemType);
  if (trashed) url.searchParams.set("includeTrashed", "1");       // corbeille comprise (page Restaurer)
  let r, text;
  for (let essai = 1; ; essai++) {                 // jusqu'à 3 essais sur 429, 5xx ou coupure réseau
    try {
      r = await fetch(url.toString(), { headers: { "Zotero-API-Key": cfg.apiKey, "Zotero-API-Version": "3" }, signal: AbortSignal.timeout(timeout) });
      text = await r.text();
    } catch (e) {
      if (essai >= 3) throw e;
      await pause(500 * essai);
      continue;
    }
    if (r.ok) break;
    if ((r.status === 429 || r.status >= 500) && essai < 3) {
      const ra = parseInt((r.headers && (r.headers.get("Retry-After") || r.headers.get("Backoff"))) || "", 10);
      await pause(Math.min(Number.isFinite(ra) ? ra * 1000 : 500 * essai, 4000));
      continue;
    }
    throw new Error(`Zotero ${r.status}: ${text.slice(0, 200)}`);
  }
  const total = parseInt(r.headers.get("Total-Results") || "", 10);
  return { items: JSON.parse(text), hasMore: (r.headers.get("Link") || "").includes('rel="next"'), total: Number.isFinite(total) ? total : null, version: r.headers.get("Last-Modified-Version") };
}

async function once(cfg, opts) {
  const timeout = (opts && opts.timeout) || 15000, max = (opts && opts.max) || 20000;
  const seen = new Map();
  const read = (at) => page(cfg, at, timeout, opts && opts.itemType, opts && opts.trashed);
  const keep = (p) => p.items.forEach((z) => { const k = z && (z.key || (z.data && z.data.key)); if (k) seen.set(k, z); });
  const first = await read(0), total = first.total;
  keep(first);
  if (first.hasMore && first.items.length === PAGE && total != null) {
    // total connu : pages suivantes par quatre à la fois, sinon une grande bibliothèque dépasserait le temps accordé à la fonction
    const starts = [], pages = []; let next = 0;
    for (let s = PAGE; s < Math.min(total, max); s += PAGE) starts.push(s);
    const lane = async () => { while (next < starts.length) { const i = next++; pages[i] = await read(starts[i]); } };
    await Promise.all(Array.from({ length: Math.min(4, starts.length) }, lane));
    pages.forEach(keep);
  } else {
    let p = first, start = first.items.length;
    for (let guard = 0; guard < 500 && p.hasMore && p.items.length && start < max; guard++) { p = await read(start); keep(p); start += p.items.length; }
  }
  return { items: [...seen.values()], total, version: first.version };
}

// -> { items, total, version, complete }
async function fetchAll(cfg, opts) {
  let r = await once(cfg, opts);
  if (r.total != null && r.items.length !== r.total) r = await once(cfg, opts);   // 2e lecture : la bibliothèque a pu changer pendant la 1re
  return { ...r, complete: r.total == null || r.items.length === r.total };
}

module.exports = { fetchAll };
