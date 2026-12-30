import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newer } from '../app/src/main/assets/web/js/update.js';
import { parse, render, TARGET } from '../tools/changes.mjs';

test('SemVer-Vergleich', () => {
  assert.equal(newer('0.2.1', '0.2.0'), true);
  assert.equal(newer('0.10.0', '0.9.9'), true);
  assert.equal(newer('1.0.0', '0.99.99'), true);
  assert.equal(newer('v0.3.0', '0.2.9'), true);
  assert.equal(newer('0.2.0', '0.2.0'), false);
  assert.equal(newer('0.1.9', '0.2.0'), false);
  assert.equal(newer('kaputt', '0.2.0'), false);
});

test('Updates laufen nie ohne Rückfrage', () => {
  const read = (/** @type {string} */ p) => readFileSync(new URL(`../app/src/${p}`, import.meta.url), 'utf8');
  for (const p of ['github/AndroidManifest.xml', 'main/AndroidManifest.xml']) assert.doesNotMatch(read(p), /UPDATE_PACKAGES_WITHOUT_USER_ACTION/);
  const kt = read('github/kotlin/io/github/labushuya/schlummr/Updater.kt');
  assert.match(kt, /USER_ACTION_REQUIRED/);
  assert.doesNotMatch(kt, /USER_ACTION_NOT_REQUIRED/);
});

test('Changelog: App und CHANGELOG.md stimmen überein und bleiben kurz', () => {
  const md = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
  assert.equal(readFileSync(TARGET, 'utf8'), render(md), 'Bitte „npm run changes“ ausführen');
  const [latest] = parse(md);
  assert.equal(latest.version, readFileSync(new URL('../gradle.properties', import.meta.url), 'utf8').match(/^appVersion=(.+)$/m)?.[1]);
  assert.ok(latest.items.length > 0 && latest.items.length <= 8);
  for (const t of [...latest.items, ...latest.server]) assert.ok(t.length <= 150, t);
  // Verlangt die App ein Server-Update, muss dastehen, was es bringt
  const wanted = readFileSync(new URL('../app/src/main/assets/web/js/server.js', import.meta.url), 'utf8').match(/SERVER = '(.+)'/)?.[1];
  assert.ok(parse(md).find((c) => c.version === wanted)?.server.length, `CHANGELOG.md: „### Server“ fehlt bei ${wanted}`);
});
