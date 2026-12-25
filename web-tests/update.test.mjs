import test from 'node:test';
import assert from 'node:assert/strict';
import { newer } from '../app/src/main/assets/web/js/update.js';

test('SemVer-Vergleich', () => {
  assert.equal(newer('0.2.1', '0.2.0'), true);
  assert.equal(newer('0.10.0', '0.9.9'), true);
  assert.equal(newer('1.0.0', '0.99.99'), true);
  assert.equal(newer('v0.3.0', '0.2.9'), true);
  assert.equal(newer('0.2.0', '0.2.0'), false);
  assert.equal(newer('0.1.9', '0.2.0'), false);
  assert.equal(newer('kaputt', '0.2.0'), false);
});
