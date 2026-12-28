/* Page « Envois à valider » : ressemblances d'une notice en attente avec Zotero et avec les autres notices en attente.
   Fonctions pures, testables hors navigateur. Même jugement que la page Import (hal-status.js). */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const words = (t) => new Set(norm(t).split(' ').filter((w) => w.length > 3));
  const doiOf = (v) => String(v || '').trim().toLowerCase().replace(/^https?:\/\/(?:dx\.)?doi\.org\//, '');
  const yearOf = (v) => +((String(v || '').match(/(?:19|20)\d\d/) || [0])[0]);

  // list : [{ id, title, date, doi, type }] → Map(id → { sure, z }) ; sure : même DOI, ou même titre, même type et année voisine
  function find(items, list) {
    const byDoi = new Map(), inv = new Map(), out = new Map();
    list.forEach((z, i) => { if (z.doi) byDoi.set(doiOf(z.doi), (byDoi.get(doiOf(z.doi)) || []).concat(z)); words(z.title).forEach((w) => { (inv.get(w) || inv.set(w, []).get(w)).push(i); }); });
    items.forEach((x) => {
      const same = x.doi && (byDoi.get(doiOf(x.doi)) || []).find((z) => z.id !== x.id); if (same) { out.set(x.id, { sure: true, z: same }); return; }
      const n = new Map(); words(x.title).forEach((w) => (inv.get(w) || []).forEach((i) => n.set(i, (n.get(i) || 0) + 1)));
      let best = null;
      [...n].filter(([i, c]) => list[i].id !== x.id && (c >= 2 || norm(list[i].title) === norm(x.title))).sort((a, b) => b[1] - a[1]).slice(0, 40).forEach(([i]) => {
        const z = list[i], j = root.HalStatus.judge({ title: x.title, date: x.date }, { title: z.title, year: yearOf(z.date) }), v = j === 'sure' ? 2 : j === 'prob' ? 1 : 0;
        if (v && (!best || v > best.v)) best = { v, z };
      });
      if (best) out.set(x.id, { sure: best.v === 2 && best.z.type === x.type, z: best.z });
    });
    return out;
  }
  // « Dupont, Marie ; Martin, Paul » ↔ [{ firstName, lastName }]
  const people = (l) => (l || []).map((a) => [a.lastName, a.firstName].filter(Boolean).join(', ')).join(' ; ');
  const readPeople = (t) => String(t || '').split(';').map((p) => { const i = p.indexOf(','); return i < 0 ? { lastName: p.trim(), firstName: '' } : { lastName: p.slice(0, i).trim(), firstName: p.slice(i + 1).trim() }; }).filter((a) => a.lastName || a.firstName);
  // envoi (heure et envoi dans l'identifiant) → [{ lot, at, from, by, essai, items }]
  function lots(items) {
    const m = new Map(); items.forEach((x) => { const k = x.id.slice(0, 22); if (!m.has(k)) m.set(k, { lot: k, at: x.at, from: x.from, by: x.by, essai: !!x.essai, items: [] }); m.get(k).items.push(x); });
    return [...m.values()];
  }

  const api = { find, people, readPeople, lots };
  if (node) module.exports = api;
  root.AttenteCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
