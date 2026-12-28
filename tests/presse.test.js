const test = require('node:test');
const assert = require('node:assert');
const { FICHES, FORMATS, REPONSES, medias, byFormat, find } = require('../assets/presse-core.js');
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
test('presse : préférences médias, sans rien supposer', () => {
  assert.deepEqual(medias({ medias: null }), { oui: [], attente: Object.values(FORMATS), non: [] });
  assert.deepEqual(medias({ medias: { oui: ['radio', 'presse'], non: ['tv'] } }), { oui: ['Interview presse écrite', 'Radio, podcast'], attente: ['Vidéo en ligne', 'Article, tribune', 'Conférence ou débat grand public'], non: ['Plateau TV'] });
  const L = [{ medias: null }, { medias: { non: ['tv'] } }, { medias: { oui: ['tv'] } }];
  assert.deepEqual(byFormat(L, 'tv'), [L[2], L[0]]);
  assert.equal(byFormat(L, '').length, 3);
  const slugs = FICHES.map(c => c.url.split('/').pop());
  for (const [slug, r] of Object.entries(REPONSES)) {
    assert.ok(slugs.includes(slug), slug);
    const all = [...(r.oui || []), ...(r.non || [])];
    assert.ok(all.length && all.every(f => FORMATS[f]), slug + ' : format inconnu');
    assert.equal(new Set(all).size, all.length, slug + ' : accepté et refusé à la fois');
  }
});
