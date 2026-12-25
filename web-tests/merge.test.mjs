import test from 'node:test';
import assert from 'node:assert/strict';
import { looksDouble, looksTwin, merge3, sameContent } from '../app/src/main/assets/web/js/merge.js';

const MIN = 60_000;
const T = Date.parse('2026-12-25T12:00:00Z');
const base = { id: 'a', kind: 'event', child: 'k', type: 'sleep', start: T, end: T + 40 * MIN, data: {}, note: '', updatedAt: 10 };
const edit = (p, at = 20, b = base) => ({ ...b, ...p, updatedAt: at });

test('Verschiedene Felder geändert: beides bleibt, keine Frage', () => {
  const { rec, clash } = merge3(base, edit({ note: 'Trage' }), edit({ end: T + 70 * MIN }, 30));
  assert.equal(clash, false);
  assert.equal(rec.note, 'Trage');
  assert.equal(rec.end, T + 70 * MIN);
});

test('Dasselbe Feld verschieden geändert: neuer Stand gilt, aber es wird gefragt', () => {
  const { rec, clash } = merge3(base, edit({ end: T + 60 * MIN }, 40), edit({ end: T + 90 * MIN }, 30));
  assert.equal(clash, true);
  assert.equal(rec.end, T + 60 * MIN);
});

test('Beide beenden denselben Schlaf fast gleichzeitig: keine Frage', () => {
  const open = { ...base, end: null };
  const { rec, clash } = merge3(open, edit({ end: T + 40 * MIN }, 20, open), edit({ end: T + 43 * MIN }, 21, open));
  assert.equal(clash, false);
  assert.equal(rec.end, T + 43 * MIN);
});

test('Löschen: unverändert bleibt gelöscht, geändert bleibt erhalten und wird gefragt', () => {
  const gone = edit({ deleted: true }, 50);
  assert.deepEqual([merge3(base, gone, edit({}, 30)).rec.deleted, merge3(base, gone, edit({}, 30)).clash], [true, false]);
  const kept = merge3(base, gone, edit({ note: 'wichtig' }, 30));
  assert.equal(kept.rec.deleted, undefined);
  assert.equal(kept.clash, true);
  assert.equal(merge3(base, { ...gone, mergedInto: 'b' }, edit({ note: 'x' }, 90)).rec.deleted, true);
});

test('Einzelangaben einer Windel und unmögliche Zeiten', () => {
  const d = { ...base, type: 'diaper', end: T, data: { wet: true, dirty: false } };
  const { rec, clash } = merge3(d, edit({ data: { wet: true, dirty: true } }, 20, d), edit({ data: { wet: true, dirty: false, color: 'gelb' } }, 30, d));
  assert.deepEqual([rec.data, clash], [{ wet: true, dirty: true, color: 'gelb' }, false]);
  assert.equal(merge3(base, edit({ start: T + 35 * MIN }), edit({ end: T + 10 * MIN }, 30)).clash, true);
});

test('Stillen: Zeiten und Seiten bleiben zusammen', () => {
  const f = { ...base, type: 'breast', end: null, data: { segments: [{ side: 'L', start: T, end: null }] } };
  const done = edit({ end: T + 9 * MIN, data: { segments: [{ side: 'L', start: T, end: T + 9 * MIN }] } }, 20, f);
  const { rec, clash } = merge3(f, done, edit({ note: 'müde' }, 30, f));
  assert.equal(clash, false);
  assert.deepEqual([rec.end, rec.data.segments[0].end, rec.note], [T + 9 * MIN, T + 9 * MIN, 'müde']);
});

test('Unbekannte Felder neuerer Versionen gehen nicht verloren', () => {
  const { rec } = merge3(base, edit({ note: 'x' }), edit({ data: { neu: 1 }, extra: 5 }, 30));
  assert.deepEqual([rec.note, rec.data.neu, rec.extra], ['x', 1, 5]);
  assert.ok(sameContent({ ...base, note: null, deleted: false }, base));
});

test('Doppelte Einträge nur von verschiedenen Handys, Zwillinge nur bei gleichem Namen', () => {
  const w = (by, min, p = {}) => ({ id: by + min, kind: 'event', child: 'k', type: 'diaper', start: T + min * MIN, end: T + min * MIN, data: { wet: true }, by, updatedAt: 1, ...p });
  assert.equal(looksDouble(w('A', 0), w('B', 4), T), true);
  assert.equal(looksDouble(w('A', 0), w('A', 4), T), false);
  assert.equal(looksDouble(w('A', 0), w('B', 25), T), false);
  assert.equal(looksDouble(w('A', 0), w('B', 4, { distinct: ['A0'] }), T), false);
  const s = (by, a, b) => ({ ...w(by, a), type: 'sleep', end: T + b * MIN });
  assert.equal(looksDouble(s('A', 0, 60), s('B', 5, 62), T + 99 * MIN), true);
  assert.equal(looksDouble(s('A', 0, 60), s('B', 58, 120), T + 200 * MIN), false);
  const k = (id, name, birth) => ({ id, name, birth });
  assert.equal(looksTwin(k('1', 'Mila', '2026-12-01'), k('2', 'mila ', '2026-12-01')), true);
  assert.equal(looksTwin(k('1', 'Mila', '2026-12-01'), k('2', 'Jonas', '2026-12-01')), false);
});
