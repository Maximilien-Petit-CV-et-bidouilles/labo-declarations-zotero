const test = require('node:test');
const assert = require('node:assert');
const { FICHES, FORMATS, merge, medias, byFormat, find } = require('../assets/presse-core.js');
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
});
test('presse : réglages appliqués par-dessus les fiches', () => {
  const [a, b, c] = FICHES.map(x => x.slug);
  const l = merge({ [a]: { masque: true }, [b]: { themes: ['Nouveau'], refus: ['tv'] }, inconnu: { masque: true } });
  assert.equal(l.length, 30); assert.equal(l[0].slug, b); assert.deepEqual(l[0].themes, ['Nouveau']); assert.deepEqual(medias(l[0]).non, ['Plateau TV']);
  assert.equal(l[1].slug, c); assert.equal(FICHES[1].refus.length, 0);
});

// ── fonctions « presse » et « admin-presse », stockage simulé ──
const path = require('path'); const F = p => path.join(__dirname, '..', 'netlify', 'functions', p);
process.env.ADMIN_EMAILS = 'a@b.fr';
const stores = {}; let down = false;
require.cache[require.resolve('@netlify/blobs')] = { id: 'x', filename: 'x', loaded: true, exports: { connectLambda() {}, getStore({ name }) {
  const m = (stores[name] = stores[name] || {}), g = () => { if (down) throw new Error('panne'); };
  return { async get(k) { g(); return m[k] ? JSON.parse(m[k]) : null; }, async setJSON(k, v) { g(); m[k] = JSON.stringify(v); }, async list(o) { g(); return { blobs: Object.keys(m).filter(k => k.startsWith(o.prefix)).map(key => ({ key })) }; } };
} } };
const admin = require(F('admin-presse.js')).handler, pub = require(F('presse.js')).handler;
const call = async (body, email = 'a@b.fr', auth = 'Bearer t') => { const r = await admin({ httpMethod: body ? 'POST' : 'GET', headers: { authorization: auth }, body: body && JSON.stringify(body) }, { clientContext: { user: { email } } }); return { s: r.statusCode, d: JSON.parse(r.body) }; };
const read = async () => { const r = await pub({ httpMethod: 'GET', headers: {} }); return { s: r.statusCode, d: JSON.parse(r.body), h: r.headers }; };
const slug = 'm-philippe-accard', full = o => Object.assign({ slug, themes: ['Un'], refus: [], masque: false, seen: '' }, o);

test('admin-presse : connexion obligatoire', async () => {
  assert.equal((await call(null, 'a@b.fr', '')).s, 401); assert.equal((await call(full(), 'x@y.fr')).s, 403);
  assert.deepEqual((await call()).d, { fiches: {} }); assert.deepEqual((await read()).d, { fiches: {} });
});
test('admin-presse : saisies refusées, rien n’est enregistré', async () => {
  for (const o of [{ refus: ['toString'] }, { refus: ['cirque'] }, { themes: 'x' }, { masque: 'non' }, { themes: Array.from({ length: 11 }, (_, i) => 'T' + i) }, { themes: ['x'.repeat(151)] }]) assert.equal((await call(full(o))).s, 422, JSON.stringify(o).slice(0, 60));
  assert.equal((await call(full({ slug: 'inconnu' }))).s, 404); assert.deepEqual(Object.keys(stores.presse || {}), []);
});
test('admin-presse : enregistrement, page publique, conflit, journal, retrait', async () => {
  let r = await call(full({ themes: [' Un  thème ', 'un thème', '', 'Deux'], refus: ['video', 'tv'] }));
  assert.equal(r.s, 200); assert.deepEqual(r.d.fiche.themes, ['Un thème', 'Deux']); assert.deepEqual(r.d.fiche.refus, ['tv', 'video']);
  let p = await read(); assert.deepEqual(p.d.fiches[slug], { themes: ['Un thème', 'Deux'], refus: ['tv', 'video'] });
  assert.doesNotMatch(JSON.stringify(p.d), /@/);
  assert.equal((await call(full())).s, 409, 'fiche modifiée entre-temps');
  assert.equal((await call(full({ seen: '9999', masque: true }))).s, 200, 'lecture en retard : pas de faux conflit');
  p = await read(); assert.deepEqual(p.d.fiches[slug], { masque: true });
  const j = Object.values(stores.journal).map(x => JSON.parse(x)); assert.equal(j.length, 2);
  assert.ok(j.some(e => e.action === 'presse' && e.label === 'Philippe Accard' && /thèmes modifiés/.test(e.detail) && /Plateau TV/.test(e.detail))); assert.ok(j.some(e => /retiré de la page/.test(e.detail)));
});
test('presse : panne ou fiche illisible → 503, jamais les réglages par défaut', async () => {
  down = true; assert.equal((await read()).s, 503); down = false;
  const keep = stores.presse['f/' + slug]; stores.presse['f/' + slug] = '{"themes":"?"}'; assert.equal((await read()).s, 503); stores.presse['f/' + slug] = keep;
  assert.equal((await read()).s, 200);
});
