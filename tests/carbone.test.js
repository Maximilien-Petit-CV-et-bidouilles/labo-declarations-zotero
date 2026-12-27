const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const C = require("../assets/carbon-core.js");
const { sanitizeExtra } = require("../netlify/functions/lib/zotero-item.js");
const data = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "assets", "carbon-villes.json"), "utf8"));
const est = (country, city, mode = "inconnu", persons = 1) => C.estimate({ data, country, city, mode, persons });

test("distance Guyancourt - Lyon et ordre de grandeur", () => {
  const e = est("FR", "Lyon", "train");
  assert.ok(e.km > 380 && e.km < 410, "km " + e.km);
  assert.ok(e.kg > 2 && e.kg < 10, "train aller-retour : quelques kg, " + e.kg);
  const a = est("FR", "Lyon", "avion");
  assert.ok(a.kg > 150 && a.kg < 300, "avion " + a.kg);
});

test("long courrier : plusieurs tonnes aller-retour, proportionnel aux personnes", () => {
  const e = est("US", "New York", "avion");
  assert.ok(e.km > 5700 && e.km < 5900);
  assert.ok(e.kg > 1500 && e.kg < 2500, "kg " + e.kg);
  assert.ok(Math.abs(est("US", "New York", "avion", 3).kg - 3 * e.kg) < 1e-6);
});

test("mode inconnu : fourchette ; mode à distance : zéro", () => {
  const e = est("FR", "Lyon");
  assert.equal(e.range, true);
  assert.ok(e.kg < e.kgMax);
  assert.equal(e.minMode, "train");
  const t = est("JP", "Tokyo");
  assert.equal(t.range, false);               // seul l'avion est plausible
  assert.equal(est("FR", "Lyon", "aucun").kg, 0);
});

test("noms français, accents, quartiers ; ville inconnue = capitale signalée ; pays inconnu = null", () => {
  assert.equal(est("IT", "Venise").place, "venice");
  assert.equal(est("ES", "Séville").place, "sevilla");
  assert.equal(est("FR", "LYON 3e").place, "lyon");
  assert.equal(est("FR", "Gif-sur-Yvette").approx, false);
  const x = est("MA", "Village inconnu");
  assert.equal(x.approx, true);
  assert.equal(est("ZZ", "x"), null);
});

test("mode suggéré et format", () => {
  assert.equal(C.suggestMode(20, "FR"), "commun");
  assert.equal(C.suggestMode(800, "DE"), "train");
  assert.equal(C.suggestMode(800, "MA"), "avion");
  assert.equal(C.format(0), "0 kg CO₂e");
  assert.equal(C.format(5.64), "5,6 kg CO₂e");
  assert.equal(C.format(450), "450 kg CO₂e");
  assert.equal(C.format(1850), "1,9 t CO₂e");
});

test("lignes DLAB : entiers seulement, acceptées par le serveur, rien d'autre", () => {
  const e = est("FR", "Lyon", "inconnu", 2);
  const block = "[DLAB]\nhal_create: yes\ncomms_publish: no\naxes: none\n" + C.dlabLines(e).join("\n") + "\n[/DLAB]";
  const out = sanitizeExtra("Declarant: A\n\n" + block);
  for (const l of C.dlabLines(e)) assert.ok(out.includes(l), l);
  const evil = sanitizeExtra("[DLAB]\ncarbon_mode: avion\ncarbon_km: 3e9\ncarbon_persons: 1\ncarbon_kg: 5\n[/DLAB]");
  assert.doesNotMatch(evil, /carbon/);
  assert.doesNotMatch(sanitizeExtra("[DLAB]\ncarbon_mode: <b>\ncarbon_km: 3\ncarbon_persons: 1\ncarbon_kg: 5\n[/DLAB]"), /carbon/);
});

test("fichier de villes : France et capitales présentes, taille raisonnable", () => {
  assert.ok(data.c.FR.v.length > 400);
  assert.ok(Object.keys(data.c).length > 200);
  assert.ok(fs.statSync(path.join(__dirname, "..", "assets", "carbon-villes.json")).size < 500000);
});

test("cohérence avec GES 1point5 : avion +95 km, facteurs de train par cas, voiture seule pas supérieure à l'avion en France", () => {
  const lyon = est("FR", "Lyon", "avion");
  assert.ok(Math.abs(lyon.kg - ((lyon.km + 95) * 258 * 2) / 1000) < 0.5);                 // < 1000 km : 258 g, distance + 95 km
  const tgv = est("FR", "Lyon", "train");
  assert.ok(Math.abs(tgv.kg - (tgv.km * 1.2 * 3 * 2) / 1000) < 0.2);                      // France, 200 km et plus : 3 g
  const court = est("FR", "Versailles", "train");                                           // moins de 200 km : 18 g
  assert.ok(Math.abs(court.kg - (court.km * 1.2 * 18 * 2) / 1000) < 0.2);
  const lon = est("GB", "Londres", "train");                                                // trajet mixte France / étranger : 16 g
  assert.ok(Math.abs(lon.kg - (lon.km * 1.2 * 16 * 2) / 1000) < 0.2);
  for (const v of ["Lyon", "Marseille", "Toulouse", "Strasbourg"]) {
    const a = est("FR", v, "avion").kg, c = est("FR", v, "voiture").kg;
    assert.ok(c <= a, v + " : voiture " + c + " <= avion " + a);
  }
});

test("pas de train, voiture ni autocar au-delà de l'océan ou hors des pays reliés par voie terrestre", () => {
  for (const m of ["train", "voiture", "commun"]) {
    const e = est("US", "New York", m);
    assert.equal(e.impossible, true, m);
    assert.deepEqual(C.dlabLines(e), []);
  }
  assert.equal(est("JP", "Tokyo", "train").impossible, true);
  assert.equal(est("DE", "Berlin", "train").impossible, undefined);
  assert.ok(est("US", "New York", "avion").kg > 1500);
  assert.equal(est("US", "New York", "inconnu").range, false);
});
