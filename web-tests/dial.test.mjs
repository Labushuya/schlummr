import test from 'node:test';
import assert from 'node:assert/strict';
import { angleOf, polar, sector, span, spread, BADGE_R, BACK, AHEAD } from '../app/src/main/assets/web/js/dial.js';
import { HOUR, MIN } from '../app/src/main/assets/web/js/time.js';

const at = (s) => new Date(s).getTime();
const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) < e, `${a} statt ${b}`);

test('Mittag oben, 18 Uhr rechts, Mitternacht unten, 6 Uhr links', () => {
  near(polar(angleOf(at('2026-12-25T12:00')), 100)[1], 80);
  near(polar(angleOf(at('2026-12-25T18:00')), 100)[0], 280);
  near(polar(angleOf(at('2026-12-25T00:00')), 100)[1], 280);
  near(polar(angleOf(at('2026-12-25T06:00')), 100)[0], 80);
});

test('Der Kreis zeigt genau einen Umlauf', () => assert.equal(BACK + AHEAD, 24 * HOUR));

test('Ringstücke: gültige Pfade, auch winzig, über Mitternacht und sehr lang', () => {
  for (const [a, b] of [['12:00', '12:01'], ['22:00', '23:59'], ['01:00', '23:00']]) {
    const d = span(at(`2026-12-25T${a}`), at(`2026-12-25T${b}`), 116, 142);
    assert.match(d, /^M[\d. -]+A.*Z$/);
    assert.ok(!d.includes('NaN'));
  }
  assert.match(sector(0, 5, 116, 142), /A142 142 0 1 1/);
  assert.ok(!sector(0, 7, 116, 142).includes('NaN'));
});

test('Symbole überdecken sich nicht und behalten die Reihenfolge', () => {
  const from = at('2026-12-25T00:00');
  const to = from + BACK;
  const perMs = (2 * Math.PI * BADGE_R) / (24 * HOUR);
  const times = [0, 1, 2, 30, 31, 200, 500, 505, 510, 515, 890, 895, 899].map((m) => ({ start: from + m * MIN }));
  const r = spread(times, from, to);
  for (let i = 1; i < r.length; i++) assert.ok((r[i].at - r[i - 1].at) * perMs >= 26.4, `Abstand ${i}`);
  assert.ok(r[0].at >= from - 1 && r.at(-1).at <= to + 1);
  assert.equal(spread([{ start: from + 300 * MIN }], from, to)[0].at, from + 300 * MIN);
  const many = Array.from({ length: 40 }, (_, i) => ({ start: from + i * 5 * MIN }));
  const m = spread(many, from, to);
  for (let i = 1; i < m.length; i++) assert.ok(m[i].at > m[i - 1].at);
  assert.ok(m[0].at >= from - 1000 && m.at(-1).at <= to + 1000);
});
