import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

test('Updates laufen nie ohne Rückfrage, sonst sperrt Play Protect die App', () => {
  const read = (/** @type {string} */ p) => readFileSync(new URL(`../app/src/${p}`, import.meta.url), 'utf8');
  for (const p of ['github/AndroidManifest.xml', 'main/AndroidManifest.xml']) assert.doesNotMatch(read(p), /UPDATE_PACKAGES_WITHOUT_USER_ACTION/);
  const kt = read('github/kotlin/io/github/labushuya/schlummr/Updater.kt');
  assert.match(kt, /USER_ACTION_REQUIRED/);
  assert.doesNotMatch(kt, /USER_ACTION_NOT_REQUIRED/);
});
