const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const h = fs.readFileSync(path.join(__dirname, '..', '_headers'), 'utf8');

test('CSP bloquante : directives sans risque pour les pages', () => {
  const m = h.match(/^\s*Content-Security-Policy: (.+)$/m);
  assert.ok(m, 'en-tête bloquant présent');
  for (const d of ["object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'self'"])
    assert.ok(m[1].includes(d), d);
  assert.ok(!/script-src|default-src/.test(m[1]), 'script-src reste en observation');
});

test('CSP complète toujours en observation', () => {
  assert.match(h, /Content-Security-Policy-Report-Only: default-src/);
});
