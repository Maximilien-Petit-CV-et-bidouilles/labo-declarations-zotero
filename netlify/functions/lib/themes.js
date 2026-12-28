// Repérage DDRS et axes : le résumé est lu ici, seuls les mots repérés partent vers le navigateur (réponse légère).
// Partagé par public-suivi (Suivi) et admin-items (Admin), pour que les deux pages proposent la même chose.
const DDRS = require("../../../assets/ddrs-core.js");
const AXES = require("../../../assets/axes-core.js");
const ddrs = DDRS.build(), axes = AXES.build();

function motsDuResume(text) {
  const t = String(text || "").slice(0, 6000);
  return t ? { ddrs: DDRS.twice(ddrs.all(t)), axes: axes.all(t) } : undefined;
}
const motsCles = (tags) => (Array.isArray(tags) ? tags : []).map((t) => (t && t.tag) || "").filter((t) => t && !/^HALID:/i.test(t));

module.exports = { motsDuResume, motsCles };
