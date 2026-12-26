// netlify/functions/admin-update-status.js
// Back-office : marque une demande « HAL » ou « Communication » comme faite (ou à refaire) dans le bloc [DLAB] du champ Extra.
// - réservé aux comptes connectés (lib/auth.js) ;
// - seules les lignes hal_done / comms_done (et leur date de traitement) sont touchées : le reste du champ Extra est conservé tel quel
//   (casse, ordre, lignes libres) ;
// - on n'enregistre que la DATE de traitement, jamais l'adresse de la personne : le bloc est lisible par la page Suivi publique ;
// - écriture protégée par la version de la notice (If-Unmodified-Since-Version) : une modification concurrente donne un conflit clair.

const { json, limiter } = require("./lib/guard");
const { record } = require("./lib/journal");
const { requireUser } = require("./lib/auth");

const tooMany = limiter(60000, 60);
const KEY_RE = /^[A-Za-z0-9]{8}$/;
const AXES = ["PICMAP", "MOPTIS", "OCSO"];
const DONE_FIELDS = { hal_done: "hal_done_date", comms_done: "comms_done_date" };

exports.handler = async (event, context) => {
  try {
    if (event.httpMethod !== "POST") return json(405, { error: "method_not_allowed", message: "Méthode non autorisée." });

    const auth = await requireUser(event, context);
    if (auth.error) return auth.error;
    if (tooMany(event)) return json(429, { error: "rate_limited", message: "Trop de requêtes : patientez une minute." });

    const apiKey = process.env.ZOTERO_API_KEY;
    const libraryType = process.env.ZOTERO_LIBRARY_TYPE;
    const libraryId = process.env.ZOTERO_LIBRARY_ID;
    if (!apiKey || !libraryType || !libraryId) return json(500, { error: "config", message: "Configuration Zotero incomplète côté serveur." });

    let body;
    try { body = JSON.parse(event.body || "{}"); } catch (_) { return json(400, { error: "bad_request", message: "Requête illisible." }); }
    const key = String((body && body.key) || "").trim();
    if (!KEY_RE.test(key)) return json(400, { error: "bad_request", message: "Identifiant de notice invalide." });

    // le front envoie { key, patch: { hal_done | comms_done } } (ou directement { key, hal_done })
    const patch = body.patch && typeof body.patch === "object" ? body.patch : {};
    const updates = {};
    for (const f of Object.keys(DONE_FIELDS)) {
      const v = normalizeBool(String((patch[f] !== undefined ? patch[f] : body[f]) || "").trim());
      if (v) updates[f] = v;
    }
    // thème DDRS : yes (confirmé / ajouté), no (écarté) ou auto (retour au repérage automatique : la ligne est supprimée)
    let ddrs = null;
    if (patch.ddrs !== undefined || body.ddrs !== undefined) {
      const raw = String(patch.ddrs !== undefined ? patch.ddrs : body.ddrs).trim().toLowerCase();
      ddrs = raw === "auto" ? "auto" : normalizeBool(raw);
      if (!ddrs) return json(400, { error: "bad_request", message: "Valeur DDRS invalide." });
    }
    // axes : liste « PICMAP,OCSO » (ou « none ») ; ordre canonique, valeurs inconnues refusées. Poser les axes met fin aux suggestions (axes_auto retiré).
    // axes_auto : « no » = suggestions automatiques écartées pour cette notice ; « auto » = on les autorise de nouveau.
    let axes = null, axesAuto = null;
    const rawAxes = patch.axes !== undefined ? patch.axes : body.axes;
    if (rawAxes !== undefined) {
      const list = Array.isArray(rawAxes) ? rawAxes : String(rawAxes).split(/[,;|\s]+/).filter(Boolean);
      const up = list.map((x) => String(x).trim().toUpperCase()).filter((x) => x && x !== "NONE");
      if (up.some((x) => !AXES.includes(x))) return json(400, { error: "bad_request", message: "Axe inconnu." });
      axes = AXES.filter((x) => up.includes(x)).join(",") || "none";
    }
    const rawAuto = patch.axes_auto !== undefined ? patch.axes_auto : body.axes_auto;
    if (rawAuto !== undefined) {
      axesAuto = String(rawAuto).trim().toLowerCase();
      if (axesAuto !== "no" && axesAuto !== "auto") return json(400, { error: "bad_request", message: "Valeur invalide." });
    }
    if (!Object.keys(updates).length && !ddrs && axes === null && !axesAuto) return json(400, { error: "bad_request", message: "Aucune modification demandée." });

    const itemUrl = `https://api.zotero.org/${libraryType}/${libraryId}/items/${key}`;
    const headers = { "Zotero-API-Key": apiKey, "Zotero-API-Version": "3" };

    const getRes = await fetch(itemUrl, { headers, signal: AbortSignal.timeout(12000) });
    const getRaw = await getRes.text();
    if (!getRes.ok) return zoteroError("lecture", getRes.status, getRaw);

    const item = JSON.parse(getRaw);
    const version = item && item.data && item.data.version;
    if (!version) return json(502, { error: "upstream", message: "Réponse Zotero inattendue : réessayez." });

    const current = parseFlags(item.data.extra || "");
    const edits = {};
    for (const [f, v] of Object.entries(updates)) {
      edits[f] = v;
      // date de traitement : posée au passage à « fait » (conservée si déjà fait), retirée au retour à « à faire »
      edits[DONE_FIELDS[f]] = v === "yes" ? (current[f] === "yes" && current[DONE_FIELDS[f]] ? current[DONE_FIELDS[f]] : todayParis()) : null;
    }
    if (ddrs) edits.ddrs = ddrs === "auto" ? null : ddrs;
    if (axes !== null) { edits.axes = axes; if (axesAuto === null) edits.axes_auto = null; }
    if (axesAuto) edits.axes_auto = axesAuto === "no" ? "no" : null;
    item.data.extra = upsertDLAB(item.data.extra || "", edits);

    const putRes = await fetch(itemUrl, {
      method: "PUT",
      headers: { ...headers, "Content-Type": "application/json", "If-Unmodified-Since-Version": String(version) },
      body: JSON.stringify(item.data), signal: AbortSignal.timeout(12000) });
    const putText = await putRes.text();
    if (!putRes.ok) return zoteroError("écriture", putRes.status, putText);

    await record(event, auth, {
      action: "status", target: key, label: item.data.title,
      detail: Object.entries(updates).map(([f, v]) => `${f} : ${current[f] || "—"} → ${v}`)
        .concat(ddrs ? [`ddrs : ${current.ddrs || "auto"} → ${ddrs}`] : [])
        .concat(axes !== null ? [`axes : ${current.axes || "—"} → ${axes}`] : [])
        .concat(axesAuto ? [`suggestions d'axes : ${current.axes_auto === "no" ? "écartées" : "actives"} → ${axesAuto === "no" ? "écartées" : "actives"}`] : []).join(" ; "),
    });
    return json(200, { ok: true, flags: parseFlags(item.data.extra) });
  } catch (err) {
    console.error("admin-update-status :", err && err.message ? err.message : err);
    return json(502, { error: "upstream", message: "Erreur lors de l'échange avec Zotero : réessayez dans quelques instants." });
  }
};

function zoteroError(step, status, text) {
  console.error(`admin-update-status : Zotero ${step} ${status} : ${String(text || "").slice(0, 300)}`);
  if (status === 412) return json(409, { error: "conflict", message: "Cette notice a été modifiée ailleurs entre-temps. La liste va être rechargée : recommencez ensuite." });
  if (status === 404) return json(404, { error: "not_found", message: "Notice introuvable dans Zotero (supprimée ?)." });
  if (status === 429) return json(429, { error: "rate_limited", message: "Zotero est surchargé : réessayez dans quelques secondes." });
  if (status === 403 || status === 401) return json(502, { error: "zotero_forbidden", message: "Zotero refuse l'accès : la clé API du serveur doit être vérifiée." });
  return json(502, { error: "upstream", message: "Zotero a renvoyé une erreur : réessayez dans quelques instants." });
}

function normalizeBool(v) {
  const x = String(v || "").toLowerCase();
  if (x === "yes" || x === "true" || x === "oui") return "yes";
  if (x === "no" || x === "false" || x === "non") return "no";
  return "";
}

function todayParis() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

// Valeurs du bloc [DLAB] (même lecture que public-suivi)
function parseFlags(extra) {
  const s = String(extra || "");
  const start = s.indexOf("[DLAB]"), end = s.indexOf("[/DLAB]");
  const flags = {};
  if (start === -1 || end === -1 || end <= start) return flags;
  s.slice(start + 6, end).split("\n").forEach((line) => {
    const m = line.match(/^\s*([^:]+?)\s*:\s*(.*?)\s*$/);
    if (m && m[1]) flags[m[1].trim()] = m[2].trim();
  });
  return flags;
}

// Met à jour (ou ajoute) uniquement les lignes demandées ; valeur null = supprimer la ligne. Tout le reste est conservé tel quel.
function upsertDLAB(extra, edits) {
  const s = String(extra || "");
  const start = s.indexOf("[DLAB]"), end = s.indexOf("[/DLAB]");
  let before = s, lines = [], after = "";
  if (start !== -1 && end !== -1 && end > start) {
    before = s.slice(0, start);
    after = s.slice(end + 7);
    lines = s.slice(start + 6, end).split("\n").map((l) => l.replace(/\r$/, ""));
    while (lines.length && !lines[0].trim()) lines.shift();
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  }
  const keyOf = (l) => { const i = l.indexOf(":"); return i === -1 ? null : l.slice(0, i).trim(); };
  for (const [k, v] of Object.entries(edits || {})) {
    const idx = lines.findIndex((l) => keyOf(l) === k);
    if (v === null || v === undefined) { if (idx !== -1) lines.splice(idx, 1); continue; }
    if (idx !== -1) lines[idx] = `${k}: ${v}`; else lines.push(`${k}: ${v}`);
  }
  const parts = [];
  if (before.trim()) parts.push(before.trimEnd());
  parts.push(`[DLAB]\n${lines.join("\n")}\n[/DLAB]`);
  if (after.trim()) parts.push(after.trimStart());
  return parts.join("\n\n").trim() + "\n";
}

module.exports.__test = { upsertDLAB, parseFlags, normalizeBool };
