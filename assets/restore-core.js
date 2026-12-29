// Comparaison d'une sauvegarde Zotero avec la bibliothèque actuelle (admin-restaurer.html). Aucune écriture, aucun réseau.
(function (root) {
  // champs qui changent sans que personne n'ait rien corrigé
  const SKIP = new Set(['key', 'version', 'dateAdded', 'dateModified', 'relations', 'lastRead', 'md5', 'mtime', 'deleted']);
  // jamais remis : le type (ses champs changeraient) et ce qui décrit un fichier joint
  const FIXED = new Set([...SKIP, 'itemType', 'parentItem', 'linkMode', 'contentType', 'charset', 'filename', 'path', 'numPages']);
  const canRevert = (field) => !FIXED.has(field) && /^[A-Za-z]{2,40}$/.test(field);
  const LABEL = { itemType: 'Type', title: 'Titre', creators: 'Auteurs', date: 'Date', publicationTitle: 'Revue', bookTitle: 'Ouvrage', conferenceName: 'Colloque', proceedingsTitle: 'Actes', publisher: 'Éditeur', institution: 'Institution', place: 'Lieu', eventPlace: 'Lieu du colloque', volume: 'Volume', issue: 'Numéro', pages: 'Pages', series: 'Collection éditoriale', edition: 'Édition', DOI: 'DOI', ISBN: 'ISBN', ISSN: 'ISSN', url: 'Adresse', language: 'Langue', abstractNote: 'Résumé', extra: 'Extra', tags: 'Étiquettes', collections: 'Collections', note: 'Note', parentItem: 'Notice liée', filename: 'Fichier', accessDate: 'Consulté le', shortTitle: 'Titre abrégé', citationKey: 'Clé de citation', rights: 'Droits', libraryCatalog: 'Catalogue' };
  const dataOf = (x) => (x && x.data) || x || {};
  const person = (c) => (c.name || [c.firstName, c.lastName].filter(Boolean).join(' ')).trim() + (c.creatorType && c.creatorType !== 'author' ? ' (' + c.creatorType + ')' : '');
  function show(field, v) {
    if (v == null || v === false) return '';
    if (field === 'creators') return (v || []).map(person).join(' ; ');
    if (field === 'tags') return (v || []).map((t) => (t && t.tag) || '').filter(Boolean).sort().join(' ; ');
    if (Array.isArray(v)) return v.map(String).sort().join(' ; ');
    if (typeof v === 'object') return JSON.stringify(v);
    return String(v).replace(/\r\n/g, '\n').trim();
  }
  function diff(before, now) {
    return [...new Set([...Object.keys(before), ...Object.keys(now)])].filter((f) => !SKIP.has(f)).map((f) => ({ field: f, label: LABEL[f] || f, before: show(f, before[f]), now: show(f, now[f]) })).filter((x) => x.before !== x.now);
  }
  const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const doi = (d) => String(d || '').trim().toLowerCase().replace(/^https?:\/\/(?:dx\.)?doi\.org\//, '');
  const isFile = (d) => d.itemType === 'attachment' && /^imported/.test(d.linkMode || '');       // le PDF ou la capture n'est pas dans la sauvegarde

  // Texte du fichier → { ok, data } ou { ok:false, message }
  function read(text) {
    let b; try { b = JSON.parse(text); } catch (_) { return { ok: false, message: 'Ce fichier n’est pas une sauvegarde lisible.' }; }
    const items = b && Array.isArray(b.items) ? b.items.map(dataOf).filter((d) => d.key && d.itemType) : [];
    if (!b || !b.library || !b.library.id || !items.length) return { ok: false, message: 'Ce fichier n’est pas une sauvegarde de ce site.' };
    return { ok: true, data: { at: b.exportedAt || '', library: { type: String(b.library.type), id: String(b.library.id) }, complete: b.complete !== false, items } };
  }

  // lib = { items: notices actuelles, corbeille comprise (deleted:1) }
  // → { deleted:[{ data, state:'trash'|'gone', kids, files, can, twin }], modified:[{ data, now, diff }], added:[data], same:n }
  function compare(backup, current) {
    const now = new Map(current.map(dataOf).map((d) => [d.key, d])), was = new Map(backup.map((d) => [d.key, d]));
    const live = [...now.values()].filter((d) => !d.deleted), tops = live.filter((d) => !d.parentItem);
    const byDoi = new Map(), byTitle = new Map();
    tops.forEach((d) => { if (doi(d.DOI)) byDoi.set(doi(d.DOI), d); if (norm(d.title).length > 11) byTitle.set(norm(d.title), d); });
    const missing = (d) => { const n = now.get(d.key); return !n ? 'gone' : n.deleted ? 'trash' : ''; };
    const kidsOf = new Map(); backup.forEach((d) => { if (d.parentItem) kidsOf.set(d.parentItem, (kidsOf.get(d.parentItem) || []).concat(d)); });
    const out = { deleted: [], modified: [], added: tops.filter((d) => !was.has(d.key)), same: 0 };
    backup.forEach((d) => {
      const state = missing(d);
      if (!state) { const x = diff(d, now.get(d.key)); if (x.length) { const n = now.get(d.key), sameType = n.itemType === d.itemType; out.modified.push({ data: d, now: n, diff: x.map((f) => ({ ...f, can: sameType && canRevert(f.field) })) }); } else out.same++; return; }
      if (d.parentItem) {
        const p = was.get(d.parentItem); if (p && missing(p)) return;                                   // comptée avec sa notice
        out.deleted.push({ data: d, state, kids: [], files: 0, can: state === 'trash' || (!isFile(d) && now.has(d.parentItem)), twin: null }); return;
      }
      const kids = state === 'gone' ? (kidsOf.get(d.key) || []).filter((k) => !now.has(k.key)) : [];
      out.deleted.push({ data: d, state, kids: kids.filter((k) => !isFile(k)), files: kids.filter(isFile).length, can: true, twin: (doi(d.DOI) && byDoi.get(doi(d.DOI))) || byTitle.get(norm(d.title)) || null });
    });
    return out;
  }
  // Bibliothèque actuelle lue par morceaux : get(start) → { library, items, total, version, next } ; onStep(lues, total) pour l'avancement.
  // Si elle change pendant la lecture (version ou total différents, réponse 409), ou s'il manque une notice, tout est relu : sinon des notices sembleraient supprimées à tort.
  async function readAll(get, onStep) {
    for (let essai = 0; essai < 3; essai++) {
      const seen = new Map(); let start = 0, first = null, moved = false;
      while (start != null && !moved) {
        let p; try { p = await get(start); } catch (e) { if (e && e.status === 409) { moved = true; break; } throw e; }
        first = first || p; moved = p.version !== first.version || p.total !== first.total || (p.next != null && !(p.next > start));
        p.items.map(dataOf).forEach((d) => seen.set(d.key, d)); if (onStep && !moved) onStep(seen.size, first.total); start = p.next;
      }
      if (!moved && (first.total == null || seen.size === first.total)) return { library: first.library, items: [...seen.values()] };
    }
    throw new Error('La bibliothèque change en ce moment, ou n’a pas pu être lue en entier : la comparaison serait fausse. Réessayez dans quelques minutes.');
  }
  const api = { read, readAll, compare, diff, show, canRevert, LABEL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.RestoreCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
