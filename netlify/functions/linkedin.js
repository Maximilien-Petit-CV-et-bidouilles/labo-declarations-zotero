// netlify/functions/linkedin.js
// Liste publique des posts LinkedIn choisis. Jamais qui les a ajoutés.
const { json } = require("./lib/guard");
const { readAll } = require("./lib/linkedin");

exports.handler = async (event) => {
  if (event.httpMethod !== "GET") return json(405, { error: "method_not_allowed" });
  try {
    const posts = (await readAll(event)).map(({ urn, titre, date }) => ({ urn, titre, date }));
    const r = json(200, { posts });
    r.headers["Cache-Control"] = "public, max-age=0, must-revalidate";
    r.headers["Netlify-CDN-Cache-Control"] = "public, max-age=30";
    return r;
  } catch (e) {
    console.error("linkedin :", e && e.message ? e.message : e);
    return json(503, { error: "unavailable" });
  }
};
