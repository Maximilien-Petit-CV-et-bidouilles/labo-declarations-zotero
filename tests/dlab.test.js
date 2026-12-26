// Tests automatiques (node --test) : bloc [DLAB], dictionnaires DDRS et axes.
// Aucune donnée réelle, aucun appel réseau.
const test = require("node:test");
const assert = require("node:assert/strict");
const { upsertDLAB, parseFlags, normalizeBool } = require("../netlify/functions/admin-update-status.js").__test;
const DDRS = require("../assets/ddrs-core.js");
const AXES = require("../assets/axes-core.js");

test("upsertDLAB crée le bloc s'il n'existe pas et garde le reste", () => {
  const out = upsertDLAB("Declarant: Test\nNote libre", { hal_done: "yes" });
  assert.match(out, /Declarant: Test/);
  assert.match(out, /Note libre/);
  assert.match(out, /\[DLAB\]\nhal_done: yes\n\[\/DLAB\]/);
});

test("upsertDLAB ne modifie que les lignes demandées", () => {
  const base = "Declarant: A\n\n[DLAB]\nhal_create: yes\naxes: PICMAP\nhal_id: hal-123\n[/DLAB]\n";
  const out = upsertDLAB(base, { axes: "OCSO" });
  assert.equal(parseFlags(out).axes, "OCSO");
  assert.equal(parseFlags(out).hal_create, "yes");
  assert.equal(parseFlags(out).hal_id, "hal-123");
  assert.match(out, /^Declarant: A/);
});

test("upsertDLAB supprime une ligne avec null et est idempotent", () => {
  const base = "[DLAB]\nddrs: yes\naxes: none\n[/DLAB]";
  const once = upsertDLAB(base, { ddrs: null });
  assert.equal(parseFlags(once).ddrs, undefined);
  assert.equal(parseFlags(once).axes, "none");
  assert.equal(upsertDLAB(once, { ddrs: null }), once);
});

test("upsertDLAB conserve le texte situé après le bloc", () => {
  const out = upsertDLAB("[DLAB]\na: 1\n[/DLAB]\n\nTexte après", { b: "2" });
  assert.match(out, /Texte après/);
  assert.equal(parseFlags(out).b, "2");
});

test("normalizeBool", () => {
  assert.ok(typeof normalizeBool === "function");
});

test("DDRS : repère des titres FR et EN, ignore les faux positifs", () => {
  const m = DDRS.build();
  assert.ok(m.match("Responsabilité sociale des entreprises et performance").length > 0);
  assert.ok(m.match("Corporate social responsibility and climate change").length > 0);
  assert.equal(m.match("Avantage concurrentiel durable des PME").length, 0);
  assert.equal(m.match("Modèles de gestion des stocks").length, 0);
});

test("DDRS.state : décision de l'administration prioritaire", () => {
  assert.deepEqual(
    [DDRS.state("yes", []).on, DDRS.state("yes", []).kind],
    [true, "added"]
  );
  assert.equal(DDRS.state("no", ["rse"]).on, false);
  assert.equal(DDRS.state(undefined, ["rse"]).kind, "suggested");
  assert.equal(DDRS.state(undefined, []).kind, "none");
});

test("AXES : parse et ordre canonique", () => {
  assert.deepEqual(AXES.ORDER, ["PICMAP", "MOPTIS", "OCSO"]);
  assert.ok(Array.isArray(AXES.parse("OCSO,PICMAP")));
  assert.equal(AXES.parse("none").length, 0);
});
