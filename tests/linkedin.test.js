'use strict';
const test = require('node:test'), assert = require('node:assert'), path = require('node:path');
const L = require('../assets/linkedin-core.js');
const ID = '7539339848420343808';

test('linkedin : les trois formes collées donnent le même post', () => {
  const urn = 'urn:li:activity:' + ID;
  for (const s of ['https://www.linkedin.com/feed/update/' + urn, 'https://www.linkedin.com/feed/update/urn%3Ali%3Aactivity%3A' + ID + '/?utm=x',
    'https://www.linkedin.com/posts/laboratoire-exemple_doctorat-activity-' + ID + '-AbCd?utm_source=share'])
    assert.equal(L.parse(s).urn, urn, s);
  assert.equal(L.parse('<iframe src="https://www.linkedin.com/embed/feed/update/urn:li:ugcPost:' + ID + '"></iframe>').urn, 'urn:li:ugcPost:' + ID);
});
test('linkedin : autres liens refusés', () => {
  for (const s of ['', 'https://exemple.fr/posts/a-activity-' + ID, 'https://www.linkedin.com/company/exemple', 'javascript:alert(1)']) assert.equal(L.parse(s), null, s);
});
test('linkedin : date lue dans le numéro', () => {
  assert.match(L.date(ID), /^2026-12-\d\d$/); assert.equal(L.date('999999999999999999'), ''); assert.equal(L.date('100000000000000'), '');
});

// ── fonctions « linkedin » et « admin-linkedin », stockage simulé ──
const ROOT = path.join(__dirname, '..'), stores = {};
require.cache[require.resolve(path.join(ROOT, 'node_modules/@netlify/blobs'))] = { id: 'x', filename: 'x', loaded: true, exports: { connectLambda() {}, getStore({ name }) {
  const m = stores[name] = stores[name] || {};
  return { async get(k) { return m[k] == null ? null : JSON.parse(m[k]); }, async setJSON(k, v) { m[k] = JSON.stringify(v); }, async delete(k) { delete m[k]; },
    async list(o) { return { blobs: Object.keys(m).filter((k) => k.startsWith((o && o.prefix) || '')).map((key) => ({ key })) }; } };
} } };
process.env.ADMIN_EMAILS = 'admin@labo.fr';
const F = (f) => path.join(ROOT, 'netlify/functions', f);
const admin = require(F('admin-linkedin.js')).handler, pub = require(F('linkedin.js')).handler;
const ctx = { clientContext: { user: { email: 'admin@labo.fr' } } };
const post = async (body, c = ctx) => { const r = await admin({ httpMethod: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify(body) }, c); return { s: r.statusCode, b: JSON.parse(r.body) }; };
const read = async () => JSON.parse((await pub({ httpMethod: 'GET', headers: {} })).body);
const lien = (id) => 'https://www.linkedin.com/feed/update/urn:li:activity:' + id;

test('admin-linkedin : connexion obligatoire, saisies refusées', async () => {
  assert.equal((await post({ lien: lien(ID), titre: 'T' }, {})).s, 401);
  assert.equal((await post({ lien: 'https://exemple.fr', titre: 'T' })).s, 422);
  assert.equal((await post({ lien: lien(ID), titre: '  ' })).s, 422);
  assert.equal((await post({ lien: lien(ID), titre: 'x'.repeat(151) })).s, 422);
  assert.deepEqual(Object.keys(stores.linkedin || {}), []);
});
test('admin-linkedin : ajout, ordre du plus récent, retrait, journal', async () => {
  await post({ lien: lien('7400000000000000000'), titre: 'Ancien' });
  await post({ lien: lien(ID), titre: 'Récent' });
  let d = await read();
  assert.deepEqual(d.posts.map((p) => p.titre), ['Récent', 'Ancien']);
  assert.deepEqual(Object.keys(d.posts[0]).sort(), ['date', 'titre', 'urn']);
  assert.equal((await post({ retirer: d.posts[0].urn })).s, 200);
  assert.deepEqual((await read()).posts.map((p) => p.titre), ['Ancien']);
  const j = Object.values(stores.journal).map((v) => JSON.parse(v));
  assert.ok(j.some((e) => e.action === 'linkedin' && e.label === 'Récent' && e.detail === 'retiré'));
});
