// netlify/functions/lib/linkedin.js
// Posts LinkedIn choisis dans le back-office (Netlify Blobs, un enregistrement par post : clé « p/<numéro> »).
const { parse, date } = require("../../../assets/linkedin-core.js");
const { openStore } = require("./blobstore");

const MAX_TITRE = 150;
const store = (event) => openStore(event, "linkedin");
const clean = (v) => String(v == null ? "" : v).replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();

// → { ok:true, post } ou { ok:false, message }
function validate(src) {
  const p = parse(src && src.lien), titre = clean(src && src.titre);
  if (!p) return { ok: false, message: "Lien non reconnu : collez le lien d’un post LinkedIn." };
  if (!titre) return { ok: false, message: "Donnez un titre à ce post." };
  if (titre.length > MAX_TITRE) return { ok: false, message: "Titre trop long (" + MAX_TITRE + " caractères au plus)." };
  return { ok: true, post: { id: p.id, urn: p.urn, titre, date: date(p.id) } };
}

// Du plus récent au plus ancien (le numéro du post croît avec le temps). Un enregistrement illisible est laissé de côté.
async function readAll(event) {
  const st = store(event);
  const { blobs } = await st.list({ prefix: "p/" });
  const got = await Promise.all((blobs || []).map((b) => st.get(b.key, { type: "json" })));
  return got.filter((v) => v && parse(v.urn) && parse(v.urn).id === v.id)
    .sort((a, b) => b.id.padStart(20, "0").localeCompare(a.id.padStart(20, "0")));
}

module.exports = { MAX_TITRE, store, validate, readAll };
