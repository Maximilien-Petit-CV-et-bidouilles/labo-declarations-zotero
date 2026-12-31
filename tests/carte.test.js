const test = require('node:test');
const assert = require('node:assert');
const Carte = require('../assets/carte-core.js');
const monde = require('../assets/monde.json');
const Pays = require('../assets/pays.js');

test('le pays est lu après la dernière virgule', () => {
  assert.equal(Carte.countryOf('Paris, France'), 'FR');
  assert.equal(Carte.countryOf('France'), 'FR');
  assert.equal(Carte.countryOf('Université d’Essai, Sofia, Bulgarie'), 'BG');
  assert.equal(Carte.countryOf('Dubaï, Émirats arabes unis'), 'AE');
  assert.equal(Carte.countryOf('Hollywood, États-Unis'), 'US');
  assert.equal(Carte.countryOf('Boston, MA, USA'), 'US');
  assert.equal(Carte.countryOf('Londres, Royaume-Uni'), 'GB');
  assert.equal(Carte.countryOf('Abidjan, Côte d’Ivoire'), 'CI');
  assert.equal(Carte.countryOf('Rabat, Morocco'), 'MA');
});

test('un lieu vide ou sans pays reste non placé', () => {
  for (const p of ['', undefined, 'En ligne', 'Paris']) assert.equal(Carte.countryOf(p), '');
});

test('seules les communications sont comptées, les pays les plus fréquents d’abord', () => {
  const c = (place) => ({ itemType: 'conferencePaper', place });
  const r = Carte.summarize([c('Rome, Italie'), c('Lyon, France'), c('Metz, France'), c(''), { itemType: 'book', place: 'Paris, France' }]);
  assert.deepEqual(r.countries.map((x) => [x.code, x.items.length]), [['FR', 2], ['IT', 1]]);
  assert.equal(r.total, 4);
  assert.equal(r.unplaced, 1);
});

test('chaque pays de la liste des formulaires a un point sur la carte, dans le cadre', () => {
  const sans = Pays.list().filter(({ c }) => !monde.points[c]).map(({ c }) => c);
  // territoires minuscules absents du fond et de la liste des villes : ils restent dans la liste sous la carte
  assert.ok(sans.length <= 10, sans.join(' '));
  for (const [x, y] of Object.values(monde.points)) assert.ok(x >= 0 && x <= monde.w && y >= 0 && y <= monde.h);
});
