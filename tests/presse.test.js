const test = require('node:test');
const assert = require('node:assert');
const { FICHES, FORMATS, REFUS, medias, byFormat, find } = require('../assets/presse-core.js');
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
test('presse : six formats acceptés par défaut, sauf refus notés', () => {
  assert.deepEqual(medias({ refus: [] }), { oui: Object.values(FORMATS), non: [] });
  assert.deepEqual(medias({ refus: ['video', 'tv'] }).non, ['Plateau TV', 'Vidéo en ligne']);
  const L = [{ refus: [] }, { refus: ['tv'] }];
  assert.deepEqual(byFormat(L, 'tv'), [L[0]]);
  assert.equal(byFormat(L, '').length, 2);
  const slugs = FICHES.map(c => c.url.split('/').pop());
  for (const [slug, r] of Object.entries(REFUS)) {
    assert.ok(slugs.includes(slug), slug);
    assert.ok(r.length && r.every(f => FORMATS[f]) && new Set(r).size === r.length, slug + ' : format inconnu ou en double');
  }
});
