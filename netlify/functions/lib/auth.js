// netlify/functions/lib/auth.js
// Authentification des fonctions du back-office (Netlify Identity).
// - 1re voie : l'identité vérifiée par Netlify lui-même (context.clientContext.user), la méthode documentée pour les fonctions.
// - 2e voie : vérification du jeton auprès de l'adresse du site elle-même (variable URL), jamais auprès d'une adresse fournie par l'appelant
//   (l'en-tête Origin ne sert plus à rien ici).
// - Sans jeton valide : refus (échec « fermé »).
// - Variable facultative ADMIN_EMAILS (adresses séparées par des virgules) : si elle est définie, seuls ces comptes sont acceptés.
const { json } = require("./guard");

const bearer = (event) => {
  const h = (event && event.headers) || {};
  const m = String(h.authorization || h.Authorization || "").match(/^Bearer\s+(\S+)$/i);
  return m ? m[1] : "";
};

async function verifyViaSite(token) {
  const base = process.env.URL || process.env.DEPLOY_PRIME_URL || "";
  if (!/^https:\/\/[^/]+/.test(base)) return null;
  const r = await fetch(base.replace(/\/$/, "") + "/.netlify/identity/user", { headers: { Authorization: "Bearer " + token } });
  if (!r.ok) return null;
  const u = await r.json();
  return u && (u.id || u.email) ? u : null;
}

// -> { user, email } ou { error: réponse HTTP prête à renvoyer }
async function requireUser(event, context) {
  const token = bearer(event);
  const refuse = () => ({ error: json(401, { error: "unauthorized", message: "Connexion requise ou session expirée : reconnectez-vous." }) });
  if (!token) return refuse();

  let user = (context && context.clientContext && context.clientContext.user) || null;
  if (!user) { try { user = await verifyViaSite(token); } catch (_) { user = null; } }
  if (!user) return refuse();

  const email = String(user.email || (user.user_metadata && user.user_metadata.email) || "").trim().toLowerCase();
  const allow = String(process.env.ADMIN_EMAILS || "").split(/[,;\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (allow.length && !allow.includes(email)) {
    return { error: json(403, { error: "forbidden", message: "Votre compte n'est pas autorisé à utiliser le back-office." }) };
  }
  return { user, email };
}

module.exports = { requireUser, bearer };
