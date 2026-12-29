// netlify/functions/lib/tex.js
// Lignes « tex.nom: valeur » du champ Extra (convention Better BibTeX, lues par X2HAL et par l'export du site).
const KEY = /^\s*tex\.([A-Za-z0-9_-]+)\s*:([^]*)$/;      // valeur nettoyée par trim() : une expression qui retire elle-même les espaces de fin peut bloquer le site sur une ligne piégée

// → { nom: valeur } ; une ligne sans valeur compte comme absente
function parseTex(extra) {
  const out = {};
  String(extra || "").split("\n").forEach((line) => { const m = line.match(KEY); const v = m && m[2].trim(); if (v) out[m[1].toLowerCase()] = v; });
  return out;
}

// edits : { nom: valeur } ; valeur null = retirer la ligne. Tout le reste du champ est conservé tel quel.
function setTex(extra, edits) {
  const names = Object.keys(edits);
  const lines = String(extra || "").split("\n").filter((l) => { const m = l.match(KEY); return !(m && names.includes(m[1].toLowerCase())); });
  const add = names.filter((k) => edits[k] !== null).map((k) => `tex.${k}: ${edits[k]}`);
  let at = -1; lines.forEach((l, i) => { if (KEY.test(l)) at = i; });
  if (at >= 0) { lines.splice(at + 1, 0, ...add); return lines.join("\n").trimEnd(); }
  return [lines.join("\n").trimEnd(), add.join("\n")].filter(Boolean).join("\n\n");
}

module.exports = { parseTex, setTex };
