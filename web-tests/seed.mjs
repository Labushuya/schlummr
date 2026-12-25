// Beispieldaten für Oberflächentests und Bildschirmfotos.
import { child, simulateBaby, rng, ev } from './helpers.mjs';
import { MIN, HOUR } from './helpers.mjs';

/** @param {number} now @param {string} birth @param {{days?:number, state?:'awake'|'asleep'|'night'}} [opt] */
export function seed(now, birth, { days = 20, state = 'awake' } = {}) {
  const c = { ...child(birth, 'kind-1'), name: 'Mila' };
  const r = rng(3);
  let events = simulateBaby(c, now, days, { wake: 1.08, nap: 0.92, nightWakes: 2 });
  // heutiger Tag
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  const t = (h, m) => day.getTime() + h * HOUR + m * MIN;
  events = events.filter((e) => e.start < t(6, 0));
  events = events.filter((e) => e.start < now - 5 * MIN);
  const latest = events.at(-1);
  if (latest) latest.end = Math.min(latest.end, t(6, 42), now - MIN);
  if (state !== 'night') {
    events.push(ev(c, 'sleep', t(8, 5), t(9, 20)), ev(c, 'sleep', t(10, 58), t(11, 40)));
    events.push(ev(c, 'sleep', t(13, 12), state === 'asleep' ? null : t(14, 21)));
  }
  const feeds = [];
  let side = 'L';
  for (let d = days; d >= 0; d--) {
    for (let k = 0; k < 9; k++) {
      const s = Math.round(day.getTime() - d * 24 * HOUR + (k * 2.6 + 0.7 + r() * 0.8) * HOUR);
      if (s > now - 40 * MIN) break;
      if (k === 6) feeds.push(ev(c, 'bottle', s, s, { ml: 80 + Math.round(r() * 5) * 10, what: 'mumi' }));
      else {
        const a = Math.round((6 + r() * 6) * MIN);
        const b = Math.round((3 + r() * 6) * MIN);
        const o = side === 'L' ? 'R' : 'L';
        feeds.push(ev(c, 'breast', s, s + a + b, { segments: [{ side, start: s, end: s + a }, { side: o, start: s + a, end: s + a + b }] }));
        side = o === 'L' ? 'R' : 'L';
      }
      if (r() > 0.25) {
        const dirty = r() < 0.4;
        feeds.push(ev(c, 'diaper', s + 26 * MIN, s + 26 * MIN, { wet: r() > 0.12 || !dirty, dirty, ...(dirty ? { color: 'yellow', texture: 'soft' } : {}) }));
      }
    }
  }
  return [c, ...events, ...feeds.filter((e) => e.start < now)];
}
/** @param {any[]} records @param {any} [kv] */
export const asStorage = (records, kv = {}) => JSON.stringify({ records: Object.fromEntries(records.map((r) => [r.id, r])), kv });
