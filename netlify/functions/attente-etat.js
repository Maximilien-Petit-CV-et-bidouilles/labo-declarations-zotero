// netlify/functions/attente-etat.js
// La salle d'attente est-elle allumée ?   GET → { on }   Libre : les pages annoncent aux visiteurs que leur envoi sera relu.
const { json, limiter, sameSite } = require("./lib/guard");
const A = require("./lib/attente");
const tooMany = limiter(10 * 60 * 1000, 200);

exports.handler = async (event) => {
  if ((event.httpMethod || "GET") !== "GET") return json(405, { error: "method_not_allowed" });
  if (!sameSite(event)) return json(403, { error: "origine_refusee" });
  if (tooMany(event)) return json(429, { error: "rate_limited" });
  return json(200, { on: (await A.state(event)).on });
};
