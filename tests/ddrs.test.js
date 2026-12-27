// Dictionnaire DDRS : cas réels relevés sur les titres du laboratoire (décembre 2026) + faux positifs connus.
const test = require("node:test");
const assert = require("node:assert/strict");
const D = require("../assets/ddrs-core.js");
const m = D.build();
const hit = (t) => m.match(t).length > 0;

test("titres à repérer", () => {
  [
    "The impact of lifestyle on environmental factors: An empirical analysis of French citizens’ behaviour towards environment",
    "Responsible Innovation in Public Organizations: Dialogical Ethics",
    "European Corporate Responsibility Between Accountability and Competitiveness. The Regulatory Ambivalence of the European Union",
    "La gamification citoyenne au secours de l'écofatigue",
    "Adoption des mobilités urbaines innovantes : le rôle de la sensibilité écoresponsable du citoyen",
    "Le décalage entre discours et mise en œuvre de la RSU : constat et facteurs explicatifs",
    "A Systematic Review with Bibliometric Analysis of Food Waste Research in Contemporary Hospitality",
    "Chapitre 2. Le lobbying responsable : mirage ou catalyseur ?",
    "Valorisation des entreprises sociales : fin des méthodes traditionnelles et perspectives d’évolution ?",
    "Les coulisses du leadership partagé : jeux de pouvoir dans les organisations à but non lucratif",
    "Everyday ethics in the hospital sector: The case of physician-managers",
    "Enseignants-chercheurs et « lanceurs d’alerte » : les spécificités d’une mobilisation coûteuse",
    "Gestion de la diversité et inclusion en entreprise",
  ].forEach((t) => assert.ok(hit(t), t));
});

test("titres à NE PAS repérer", () => {
  [
    "Diversité des approches participatives en management public",
    "Politics, Environment of EU and Organizations, Which Resilience?",
    "Sustainable competitive advantage in global markets",
    "The influence of stakeholders in the process of accepting or rejecting social innovations",
    "Social innovation through design in hospitals",
    "L’engagement des salariés : quelle contribution à la performance d’une mutuelle ?",
    "Les capacités créatives des organisations : origine et cadre conceptuel",
  ].forEach((t) => assert.ok(!hit(t), t));
});

test("chapitre : à défaut du titre, titre de l'ouvrage (marqué « (ouvrage) ») ; jamais pour un article", () => {
  const ch = { itemType: "bookSection", title: "Introduction", bookTitle: "Management durable : des raisons d'espérer ?" };
  assert.deepEqual(D.forItem(m, ch), ["durable (ouvrage)"]);
  assert.deepEqual(D.forItem(m, { ...ch, itemType: "journalArticle" }), []);
  assert.deepEqual(D.forItem(m, { ...ch, title: "La finance durable" }), ["finance durable"]);   // le titre l'emporte
});
