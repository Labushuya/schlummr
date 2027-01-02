// Milchvorrat: was wo liegt und bis wann es hält. Reine Funktionen ohne DOM und ohne Speicher. Zeiten siehe docs/QUELLEN.md

import { DAY, HOUR, atMinute, addDays, minuteOfDay, startOfDay } from './time.js';

/** @typedef {'fridge'|'icebox'|'freezer'|'thawed'} Shelf */
/** Eine Portion, die noch da ist. @typedef {{id:string, ml:number, place:Shelf, pumped:number, at:number, until:number}} Portion */

/** @type {Record<Shelf, string>} */
export const SHELF = { fridge: 'Kühlschrank', icebox: 'Gefrierfach', freezer: 'Tiefkühler', thawed: 'Aufgetaut' };
/** @type {Record<Shelf, string>} */
export const KEEPS = { fridge: '3 Tage', icebox: '2 Wochen', freezer: '6 Monate', thawed: '24 Stunden' };

/** Kalendermonate später, vom 31. August auf den letzten Februartag. @param {number} t @param {number} n */
function addMonths(t, n) {
  const d = new Date(t);
  const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate();
  return new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), last), d.getHours(), d.getMinutes()).getTime();
}

/** Im Kühlschrank zählt ab dem Abpumpen, sonst ab dem Einfrieren oder Auftauen. @param {Shelf} place @param {number} pumped @param {number} at seit wann es dort liegt */
export function keepsUntil(place, pumped, at) {
  switch (place) {
    case 'fridge': return pumped + 3 * DAY;
    case 'icebox': return addDays(Math.max(pumped, at), 14);
    case 'freezer': return addMonths(Math.max(pumped, at), 6);
    default: return Math.max(pumped, at) + 24 * HOUR;
  }
}

/** Was noch da ist, ohne Gefüttertes und Weggeschüttetes. @param {Map<string, any>} records @param {string} child @param {(r:any)=>boolean} valid @returns {Portion[]} was zuerst weg muss, steht vorn */
export function stockOf(records, child, valid) {
  /** @type {Set<string>} */ const fed = new Set();
  for (const r of records.values()) if (r.type === 'bottle' && !r.deleted && r.data?.milk) fed.add(r.data.milk);
  /** @type {Portion[]} */ const out = [];
  for (const r of records.values()) {
    if (r.type !== 'milk' || r.child !== child || r.deleted || r.data?.waste || fed.has(r.id) || !valid(r)) continue;
    // Menge und Uhrzeit kommen vom Abpumpen, solange niemand die Portion selbst geändert hat. Ohne das Abpumpen gibt es sie nicht.
    const pump = r.data.pump ? records.get(r.data.pump) : null;
    if (r.data.pump && (!pump || pump.deleted)) continue;
    const ml = r.data.ml ?? pump?.data.ml;
    const pumped = pump?.start ?? r.start;
    if (!(ml > 0)) continue;
    const at = Math.max(pumped, r.data.at);
    out.push({ id: r.id, ml, place: r.data.place, pumped, at, until: keepsUntil(r.data.place, pumped, at) });
  }
  return out.sort((a, b) => a.until - b.until || a.pumped - b.pumped);
}

/** @param {Portion[]} list */
export const totalMl = (list) => list.reduce((a, p) => a + p.ml, 0);

/** So lange vorher lohnt sich ein Hinweis. @type {Record<Shelf, number>} */
const AHEAD = { thawed: 4 * HOUR, fridge: 12 * HOUR, icebox: 2 * DAY, freezer: 14 * DAY };
/** Wann an diese Portion erinnert wird, immer zwischen 8 und 20 Uhr und nie später als nötig. @param {Portion} p */
export function warnAt(p) {
  const t = p.until - AHEAD[p.place];
  const m = minuteOfDay(t);
  if (m >= 480 && m <= 1200) return t;
  return atMinute(m < 480 ? addDays(startOfDay(t), -1) : t, 18 * 60);
}
/** Portionen mit demselben Hinweistag zusammen, die nächsten zuerst. @param {Portion[]} list @param {number} now @returns {{at:number, list:Portion[]}[]} */
export function warnings(list, now) {
  /** @type {Map<number, {at:number, list:Portion[]}>} */ const days = new Map();
  for (const p of list) {
    if (p.until <= now) continue;
    const at = warnAt(p);
    const day = startOfDay(at);
    const g = days.get(day);
    if (g) { g.at = Math.min(g.at, at); g.list.push(p); } else days.set(day, { at, list: [p] });
  }
  return [...days.values()].sort((a, b) => a.at - b.at);
}
