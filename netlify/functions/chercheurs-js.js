// netlify/functions/chercheurs-js.js
// Sert « /chercheurs.js » (voir _redirects) : la liste des chercheurs sous la même forme qu'avant (« const CHERCHEURS = [...] »),
// pour que les pages n'aient rien à changer. Source : version courante enregistrée par l'administration, sinon liste de secours.
// Cette fonction répond toujours 200 : en cas de panne du stockage, la liste de secours est servie.

const { publicList } = require("./lib/chercheurs");

exports.handler = async (event) => {
  if (event.httpMethod !== "GET" && event.httpMethod !== "HEAD") return { statusCode: 405, headers: { Allow: "GET, HEAD" }, body: "" };
  const { list, source } = await publicList(event);
  // champs publics seulement ; « actif » et « variantes » servent aux pages (menus, reconnaissance des signatures)
  const out = list.map((c) => ({
    nom: c.nom, idref: c.idref || "", orcid: c.orcid || "", idhal: c.idhal || "", hal: c.hal || "", scholar: c.scholar || "", cairn: c.cairn || "",
    actif: c.actif !== false, depart: c.depart || "", variantes: Array.isArray(c.variantes) ? c.variantes : [],
  }));
  const body = "// Liste des chercheurs du laboratoire (générée par le site, source : " + source + ")\nconst CHERCHEURS = " + JSON.stringify(out) + ";\n";
  return {
    statusCode: 200,
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=60",
      "Netlify-CDN-Cache-Control": "public, max-age=60, stale-while-revalidate=600",
    },
    body: event.httpMethod === "HEAD" ? "" : body,
  };
};
