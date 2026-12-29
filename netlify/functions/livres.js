// netlify/functions/livres.js
// Livres d'un CV collé (page Import) : recherche par titre et premier auteur dans le catalogue de la BnF et dans le Sudoc (protocole SRU, sans clé). Lecture seule.
//   POST { items:[{ k, title, author }] }   (8 livres au plus)
//   → { books:{ k:[{ source, url, title, sub, year, publisher, place, isbn, edition, authors:[{ family, given }] }] }, down:[sources sans réponse] }
// Le tri (même titre, même auteur, même année) se fait dans la page. Une source en panne n'empêche pas l'autre de répondre.
const { json, limiter, sameSite } = require("./lib/guard");

const MAX = 8, tooMany = limiter(10 * 60 * 1000, 60);
const cut = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
// Seuls lettres et chiffres entrent dans la requête : aucun guillemet ni opérateur ne peut venir du CV
const plain = (v, n) => String(v || "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").slice(0, n);
const HINT = "labo-declarations-zotero (LAREQUOI, UVSQ)";

const SOURCES = {
  BnF: (t, a) => "https://catalogue.bnf.fr/api/SRU?" + new URLSearchParams({ version: "1.2", operation: "searchRetrieve", maximumRecords: "20", query: `(bib.title all "${t.join(" ")}") and (bib.author all "${a.join(" ")}")` }),
  Sudoc: (t, a) => "https://www.sudoc.abes.fr/cbs/sru/?" + new URLSearchParams({ operation: "searchRetrieve", version: "1.1", recordSchema: "unimarc", maximumRecords: "20", query: `mti=${t.filter((w) => w.length > 2).join(" ") || t.join(" ")} and aut=${a.join(" ")}` }),
};

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
// texte d'une balise : entités décodées, marques de tri des bibliothèques (caractères de contrôle autour de « Le », « La ») retirées
const textOf = (s) => String(s).replace(/<[^>]*>/g, "").replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (m, h, d, n) => { const c = h ? parseInt(h, 16) : d ? +d : 0; return c ? (c <= 0x10ffff ? String.fromCodePoint(c) : "") : ENT[n] || " "; })
  .replace(/[\u0000-\u0008\u0080-\u009f]/g, "").replace(/\s+/g, " ").trim();
const tidy = (v) => cut(v, 300).replace(/^[\s\[(]+|[\s\])/:;,]+$/g, "");

// « Éditions du Seuil (Tours, impr. Mame) » : l'imprimeur n'est pas l'éditeur
const noPrinter = (v) => v.replace(/\s*[([][^()[\]]*\bimpr(?:\.|im)[^()[\]]*[)\]]?$/i, "");

// Réponse SRU (UNIMARC en XML) → livres. Lecture tolérante au préfixe des balises (mxc:datafield, datafield).
function parse(xml, source) {
  const out = [];
  for (const [, rec] of String(xml).slice(0, 3e6).matchAll(/<(?:\w+:)?recordData\b[^>]*>([\s\S]*?)<\/(?:\w+:)?recordData>/g)) {
    const zones = [...rec.matchAll(/<(?:\w+:)?datafield\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?datafield>/g)].map(([, at, body]) => ({ tag: (at.match(/\btag=["'](\w{3})["']/) || [])[1],
      sub: [...body.matchAll(/<(?:\w+:)?subfield\b[^>]*\bcode=["'](\w)["'][^>]*>([\s\S]*?)<\/(?:\w+:)?subfield>/g)].map(([, c, t]) => [c, textOf(t)]) }));
    const get = (tags, code) => { for (const tag of tags) for (const z of zones) if (z.tag === tag) { const s = z.sub.find((x) => x[0] === code && x[1]); if (s) return s[1]; } return ""; };
    const title = tidy(get(["200"], "a")); if (!title) continue;
    const link = textOf((rec.match(/<(?:\w+:)?controlfield\b[^>]*\btag=["']003["'][^>]*>([\s\S]*?)<\//) || [])[1] || "").replace(/^http:/, "https:");
    out.push({
      source, url: /^https:\/\/(catalogue\.bnf\.fr\/ark:\/|(www\.)?sudoc\.(abes\.)?fr\/)[\w\/:.-]+$/.test(link) ? link : "",
      title, sub: tidy(get(["200"], "e")), year: +((get(["214", "210"], "d").match(/(?:19|20)\d\d/) || get(["100"], "a").slice(9, 13).match(/^(?:19|20)\d\d$/) || [0])[0]),
      publisher: noPrinter(tidy(get(["214", "210"], "c"))), place: tidy(get(["214", "210"], "a")), isbn: cut(get(["010"], "a"), 20), edition: tidy(get(["205"], "a")),
      authors: zones.filter((z) => /^70[0-2]$/.test(z.tag)).slice(0, 20).map((z) => { const s = (c) => tidy((z.sub.find((x) => x[0] === c) || [])[1]); return { family: s("a"), given: s("b") }; }).filter((a) => a.family),
    });
  }
  return out;
}

// Une source qui ne répond pas n'est plus interrogée pendant dix minutes : le visiteur n'attend pas pour rien à chaque paquet
const quiet = {}, REST = 10 * 60 * 1000, WAIT = { BnF: 6000, Sudoc: 3000 };
async function ask(source, t, a) {
  if (Date.now() - (quiet[source] || 0) < REST) throw new Error(source + " : au repos");
  try { return await query(source, t, a); } catch (e) { quiet[source] = Date.now(); throw e; }
}
async function query(source, t, a) {
  const r = await fetch(SOURCES[source](t, a), { headers: { Accept: "application/xml, text/xml", "User-Agent": HINT }, signal: AbortSignal.timeout(WAIT[source]) });
  if (!r.ok) throw new Error(source + " " + r.status);
  return parse(await r.text(), source);
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "method_not_allowed" });
  if (!sameSite(event, true)) return json(403, { error: "origine_refusee" });
  if (tooMany(event)) return json(429, { error: "rate_limited" });
  let items; try { items = JSON.parse(event.body || "{}").items; } catch (_) { items = null; }
  if (!Array.isArray(items) || !items.length || items.length > MAX) return json(400, { error: "bad_request" });
  const want = items.map((i) => ({ k: cut(i && i.k, 10), t: plain(i && i.title, 10), a: plain(i && i.author, 4) })).filter((i) => i.k && i.t.join("").length > 2 && i.a.join("").length > 1);
  const names = Object.keys(SOURCES), ok = new Set(), down = new Set(), books = {};
  await Promise.all(want.map(async (i) => {
    const got = await Promise.allSettled(names.map((s) => ask(s, i.t, i.a)));
    got.forEach((g, n) => { if (g.status === "fulfilled") ok.add(names[n]); else { down.add(names[n]); console.error("livres :", g.reason && g.reason.message); } });
    books[i.k] = got.flatMap((g) => (g.status === "fulfilled" ? g.value : []));
  }));
  if (want.length && !ok.size) return json(502, { error: "unavailable" });
  return json(200, { books, down: [...down].filter((s) => !ok.has(s)) });
};
exports.__test = { parse, quiet };
