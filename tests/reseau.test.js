const test = require('node:test');
const assert = require('node:assert');
const R = require('../assets/reseau-core.js');

const liens = [{ a: 0, b: 1, w: 3 }, { a: 1, b: 2, w: 1 }, { a: 3, b: 4, w: 2 }];
const d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

test('réseau : même données, même dessin, sans valeur aberrante', () => {
  const P = R.layout(7, liens, 1.2);
  assert.deepStrictEqual(P, R.layout(7, liens, 1.2));
  assert.strictEqual(P.length, 7);
  assert.ok(P.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
});

test('réseau : ceux qui publient ensemble sont plus proches', () => {
  const P = R.layout(5, liens, 1);
  assert.ok(d(P[0], P[1]) < d(P[0], P[3]));
  assert.ok(d(P[3], P[4]) < d(P[4], P[2]));
});

test('réseau : tout tient dans le cadre demandé', () => {
  const P = R.fit(R.layout(40, liens, 0.6), 320, 480, 40, 30);
  assert.ok(P.every((p) => p.x >= 40 - 1e-6 && p.x <= 280 + 1e-6 && p.y >= 30 - 1e-6 && p.y <= 450 + 1e-6));
  assert.deepStrictEqual(R.fit([], 300, 300, 10, 10), []);
  assert.deepStrictEqual(R.fit([{ x: 5, y: 5 }], 300, 200, 10, 10), [{ x: 150, y: 100 }]);
});
