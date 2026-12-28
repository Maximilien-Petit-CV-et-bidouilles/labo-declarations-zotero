// Deux périodes (évaluation depuis 2024, archives avant) : tri, contrôle allégé, collecte bornée, lecture d'une grande bibliothèque.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const P = require('../assets/periode-core.js');
const QC = require('../controle-qualite.js');
const F = (p) => path.join(__dirname, '..', 'netlify', 'functions', p);

test('période : 2024 et après, sans date, avant', () => {
  assert.equal(P.START, 2024);
  for (const d of ['2024', '2024-01-01', '15/06/2025', 'juin 2026', '', undefined, 's. d.']) assert.equal(P.isArchive({ date: d }), false, String(d));
  for (const d of ['2023', '2023-12-31', '31/12/2023', 'juin 1998']) assert.equal(P.isArchive({ date: d }), true, d);
  assert.deepEqual(['', 'all', 'eval', 'arch', '2023', '2024'].map(v => P.match({ date: '2023-05' }, v)), [true, true, false, true, true, false]);
  assert.equal(P.match({ date: '' }, 'eval'), true); assert.equal(P.match({ date: '' }, 'arch'), false);
});
test('contrôle : avant 2024, seul l’indispensable est signalé ; depuis 2024, rien ne change', () => {
  const it = (date, o) => Object.assign({ itemType: 'journalArticle', title: 'Un titre inventé', date, creators: [{ creatorType: 'author', firstName: 'J.', lastName: 'Fictif' }] }, o);
  const codes = (x, all) => (QC.check([x], all || [x])[0] || { codes: [] }).codes.map(c => c.code);
  assert.deepEqual(codes(it('2023')), []);
  for (const c of ['venue', 'language', 'nodoi', 'noissn', 'firstname']) assert.ok(codes(it('2024')).includes(c), c);
  assert.deepEqual(codes(it('2019', { title: '', creators: [] })), ['title', 'authors']);
  const a = it('2019'), b = it('2019'); assert.deepEqual(codes(a, [a, b]), ['dup']);
});
test('collecte : HAL et OpenAlex bornés à 2023', async () => {
  process.env.ADMIN_EMAILS = 'a@b.fr'; const urls = [], old = global.fetch;
  global.fetch = async (u) => { urls.push(decodeURIComponent(String(u)).replace(/\+/g, ' ')); return { ok: true, status: 200, json: async () => ({ response: { docs: [], numFound: 0 }, results: [], meta: { count: 0 } }) }; };
  const go = (f, q) => require(F(f)).handler({ httpMethod: 'GET', headers: { authorization: 'Bearer t' }, queryStringParameters: q }, { clientContext: { user: { email: 'a@b.fr' } } });
  try {
    const h = { field: 'authIdHal_s', value: 'jean-fictif', from: '1950' }, o = { orcid: '0000-0002-1825-0097', from: '1950' };
    for (const to of ['2023', undefined, '2023] OR *']) { assert.equal((await go('admin-hal-author.js', { ...h, to })).statusCode, 200); assert.equal((await go('admin-openalex-author.js', { ...o, to })).statusCode, 200); }
  } finally { global.fetch = old; }
  assert.match(urls[0], /\[1950 TO 2023\]/); assert.match(urls[1], /to_publication_date:2023-12-31/);
  for (const u of [urls[2], urls[4]]) assert.match(u, /\[1950 TO \*\]/);
  for (const u of [urls[3], urls[5]]) assert.doesNotMatch(u, /to_publication_date/);
});
test('IdRef : bornes de la période', () => {
  const I = require('../assets/idref-core.js'), d = (id, y) => ({ citation: `FICTIF Jean. Un titre inventé. ${y}.`, referentiel: 'hal', id, URI: '', URL: '' });
  const j = { sudoc: { result: { role: [{ unimarcCode: '070', roleName: 'Auteur', doc: [d('hal-01111111', 2022), d('hal-02222222', 2025)] }] } } };
  assert.deepEqual(I.docs(j, 1950, 2023).hal, ['hal-01111111']); assert.deepEqual(I.docs(j, 2024).hal, ['hal-02222222']);
});
test('1 500 notices : tout est lu, quatre pages à la fois au plus', async () => {
  const { fetchAll } = require(F('lib/zotero-all.js')), old = global.fetch, N = 1500; let now = 0, peak = 0;
  global.fetch = async (u) => {
    peak = Math.max(peak, ++now); await new Promise(r => setTimeout(r, 40)); now--;
    const s = +new URL(u).searchParams.get('start'), items = Array.from({ length: Math.min(100, N - s) }, (_, i) => ({ key: 'K' + (s + i), data: { key: 'K' + (s + i) } }));
    return { ok: true, status: 200, text: async () => JSON.stringify(items), headers: { get: h => h === 'Total-Results' ? String(N) : h === 'Link' && s + 100 < N ? '<x>; rel="next"' : h === 'Last-Modified-Version' ? '7' : null } };
  };
  try {
    const t = Date.now(), r = await fetchAll({ apiKey: 'k', libraryType: 'users', libraryId: '1' });
    assert.equal(r.items.length, N); assert.equal(r.complete, true); assert.equal(r.version, '7'); assert.equal(r.items[1499].key, 'K1499');
    assert.equal(peak, 4); assert.ok(Date.now() - t < 15 * 40, 'plus rapide que page après page');
  } finally { global.fetch = old; }
});
