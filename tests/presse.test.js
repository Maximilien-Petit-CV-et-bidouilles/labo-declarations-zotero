const test = require('node:test');
const assert = require('node:assert');
const { FICHES, find } = require('../assets/presse-core.js');
const names = q => find(FICHES, q).map(c => c.nom.split(' ').slice(1).join(' '));

test('presse : 31 fiches, adresses officielles uniques, aucune coordonnée personnelle', () => {
  assert.equal(FICHES.length, 31);
  assert.equal(new Set(FICHES.map(c => c.url)).size, 31);
  for (const c of FICHES) { assert.match(c.url, /^https:\/\/www\.larequoi\.uvsq\.fr\/(m|mme)-[a-z-]+$/); assert.ok(c.statut); assert.equal(new Set(c.themes).size, c.themes.length); }
  assert.doesNotMatch(JSON.stringify(FICHES), /@|\d{2}[ .]\d{2}[ .]\d{2}/);
});
test('presse : une fiche sans thème reste vide', () => {
  assert.deepEqual(FICHES.filter(c => !c.themes.length).map(c => c.nom), ['Thierry Côme', 'Aimée Ngalla', 'Adrien Passant']);
});
test('presse : recherche par sujet', () => {
  assert.deepEqual(names('Santé'), ['Bartoli', 'Costin', 'Lemeur', 'Sebai']);
  assert.deepEqual(names('IA'), ['Chergui-Darif']);
  assert.deepEqual(names('intelligence artificielle'), ['Chergui-Darif']);
  assert.deepEqual(names('hôpital'), ['Costin']);
  assert.deepEqual(names('plan social'), ['Philip de St Julien']);
  assert.deepEqual(names('la gestion de crise'), ['Azzam']);
  assert.ok(names('responsabilité sociale').includes('Ait Said'));
  assert.deepEqual(names('annie bartoli'), ['Bartoli']);
  assert.deepEqual(names('RH'), names('ressources humaines'));
  assert.equal(names('').length, 31);
  assert.deepEqual(names('football'), []);
  assert.deepEqual(names('de la'), []);
});
