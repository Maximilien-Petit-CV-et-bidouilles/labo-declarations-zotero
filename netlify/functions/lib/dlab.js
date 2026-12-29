// Lecture et mise à jour du bloc [DLAB]…[/DLAB] du champ Extra de Zotero.
// Source unique : public-suivi, admin-items et admin-update-status passent par ici.
// (La construction du bloc à la création est dans lib/zotero-item.js : sanitizeExtra.)

const OPEN = "[DLAB]";
const CLOSE = "[/DLAB]";

// Position du bloc, ou null s'il est absent ou mal formé
function locate(extra) {
  const s = String(extra || "");
  const start = s.indexOf(OPEN);
  const end = s.indexOf(CLOSE);
  if (start === -1 || end === -1 || end <= start) return null;
  return { s, start, end };
}

// { clé: valeur } ; à clé répétée, la dernière ligne l'emporte
function parseFlags(extra) {
  const flags = {};
  const loc = locate(extra);
  if (!loc) return flags;
  loc.s.slice(loc.start + OPEN.length, loc.end).split("\n").forEach((line) => {
    const i = line.indexOf(":");                      // pas de regex : temps linéaire quelle que soit la ligne
    if (i <= 0) return;
    const k = line.slice(0, i).trim();
    if (k) flags[k] = line.slice(i + 1).trim();
  });
  return flags;
}

// Met à jour (ou ajoute) uniquement les lignes demandées ; valeur null = supprimer la ligne.
// Tout le reste du champ est conservé tel quel.
function upsertDLAB(extra, edits) {
  const s = String(extra || "");
  const loc = locate(s);
  let before = s, lines = [], after = "";
  if (loc) {
    before = s.slice(0, loc.start);
    after = s.slice(loc.end + CLOSE.length);
    lines = s.slice(loc.start + OPEN.length, loc.end).split("\n").map((l) => l.replace(/\r$/, ""));
    while (lines.length && !lines[0].trim()) lines.shift();
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  }
  const keyOf = (l) => { const i = l.indexOf(":"); return i === -1 ? null : l.slice(0, i).trim(); };
  for (const [k, v] of Object.entries(edits || {})) {
    let idx = -1;                                      // clé répétée : la dernière ligne l'emporte (comme parseFlags)
    lines.forEach((l, n) => { if (keyOf(l) === k) idx = n; });
    if (v === null || v === undefined) { for (let n = lines.length - 1; n >= 0; n--) if (keyOf(lines[n]) === k) lines.splice(n, 1); continue; }
    if (idx !== -1) {
      lines[idx] = `${k}: ${v}`;
      for (let n = idx - 1; n >= 0; n--) if (keyOf(lines[n]) === k) lines.splice(n, 1);   // doublons précédents supprimés
    } else lines.push(`${k}: ${v}`);
  }
  const parts = [];
  if (before.trim()) parts.push(before.trimEnd());
  parts.push(`${OPEN}\n${lines.join("\n")}\n${CLOSE}`);
  if (after.trim()) parts.push(after.trimStart());
  return parts.join("\n\n").trim() + "\n";
}

// Lignes du bloc montrées au public ; toute autre ligne, ajoutée à la main ou par un envoi trafiqué, reste dans Zotero
const PUBLIC = new Set(["hal_create", "hal_done", "hal_done_date", "hal_id", "comms_publish", "comms_done", "comms_done_date", "comms_link", "axes", "axes_auto", "ddrs", "carbon_mode", "carbon_km", "carbon_persons", "carbon_kg", "carbon_kg_max", "carbon_approx"]);
const publicFlags = (extra) => Object.fromEntries(Object.entries(parseFlags(extra)).filter(([k]) => PUBLIC.has(k)));

module.exports = { parseFlags, publicFlags, upsertDLAB };
