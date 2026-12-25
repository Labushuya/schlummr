export * from '../app/src/main/assets/web/js/time.js';
import { MIN, addDays, atMinute, startOfDay } from '../app/src/main/assets/web/js/time.js';
import { ageOf, normsAt, positionFactor } from '../app/src/main/assets/web/js/rhythm.js';

export const ageCheck = true;
let n = 0;
export const child = (birth, id = 'k1') => ({ id, kind: 'child', name: 'Test', birth, updatedAt: 1 });
export const ev = (c, type, start, end, data = {}, deleted = false) => ({ id: `e${++n}`, kind: 'event', child: c.id, type, start, end, data, deleted, updatedAt: 1 });

/** Zufallszahlen mit festem Startwert, damit Tests reproduzierbar sind. */
export function rng(seed = 7) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/** Baut plausible Schlafdaten für die letzten `days` Tage. */
export function simulateBaby(c, now, days, { wake = 1, nap = 1, bed = null, nightWakes = 2 } = {}) {
  const r = rng();
  const out = [];
  for (let d = days; d >= 1; d--) {
    const day = startOfDay(addDays(now, -d));
    const w = ageOf(c, day).rhythmWeeks;
    const norms = normsAt(w);
    const bedAt = atMinute(day, bed ?? norms.bed);
    let t = atMinute(day, 390 + r() * 30);
    let first = true;
    for (let i = 0; i < 9; i++) {
      const len = norms.wake * wake * positionFactor(first ? 'first' : 'middle', w) * (0.9 + r() * 0.2) * MIN;
      const s = t + len;
      const e = s + norms.nap * nap * (0.85 + r() * 0.3) * MIN;
      if (e > bedAt - norms.wake * wake * 0.8 * MIN) break;
      out.push(ev(c, 'sleep', Math.round(s), Math.round(e)));
      t = e;
      first = false;
    }
    let s = bedAt + (r() - 0.5) * 20 * MIN;
    const end = atMinute(addDays(day, 1), 390);
    for (let k = 0; k < nightWakes; k++) {
      const e = s + (end - s) / (nightWakes + 1 - k) - 10 * MIN;
      out.push(ev(c, 'sleep', Math.round(s), Math.round(e)));
      s = e + 25 * MIN;
    }
    out.push(ev(c, 'sleep', Math.round(s), Math.round(Math.min(end, now - MIN))));
  }
  return out;
}
