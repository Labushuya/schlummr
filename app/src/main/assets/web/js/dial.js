// Geometrie des Tageskreises: 24 Stunden, Mittag oben, Mitternacht unten. Reine Funktionen, siehe web-tests/dial.test.mjs

import { HOUR, MIN } from './time.js';

export const SIZE = 360;
export const C = SIZE / 2;
/** Ring für den Schlaf */
export const R0 = 116;
export const R1 = 142;
/** Mittelpunkte der Symbole außen */
export const BADGE_R = 163;
export const BADGE_SIZE = 12.5;

/** So viel Vergangenheit und Zukunft zeigt der Kreis. Zusammen genau ein Umlauf. */
export const BACK = 15 * HOUR;
export const AHEAD = 9 * HOUR;

/** Winkel eines Zeitpunkts im Bogenmaß, 0 = oben (12 Uhr mittags), im Uhrzeigersinn. @param {number} t */
export function angleOf(t) {
  const d = new Date(t);
  const m = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
  return ((m - 720) / 1440) * 2 * Math.PI;
}

/** @param {number} a @param {number} r @returns {[number, number]} */
export const polar = (a, r) => [C + r * Math.sin(a), C - r * Math.cos(a)];

const f = (/** @type {number} */ n) => n.toFixed(2);

/**
 * Ringstück mit leicht gerundeten Ecken. Anfang und Ende sitzen genau auf der Uhrzeit.
 * @param {number} a0 Startwinkel @param {number} sweep Winkel im Uhrzeigersinn @param {number} r0 @param {number} r1 @param {number} [corner]
 */
export function sector(a0, sweep, r0, r1, corner = 7) {
  const s = Math.min(Math.max(sweep, 0.012), 2 * Math.PI - 0.001);
  const a1 = a0 + s;
  const c = Math.min(corner, (s * r0) / 2, (r1 - r0) / 2);
  const o = c / r1;
  const i = c / r0;
  const p = (/** @type {number} */ a, /** @type {number} */ r) => polar(a, r).map(f).join(' ');
  const big1 = s - 2 * o > Math.PI ? 1 : 0;
  const big0 = s - 2 * i > Math.PI ? 1 : 0;
  return `M${p(a0 + o, r1)}A${r1} ${r1} 0 ${big1} 1 ${p(a1 - o, r1)}Q${p(a1, r1)} ${p(a1, r1 - c)}L${p(a1, r0 + c)}Q${p(a1, r0)} ${p(a1 - i, r0)}A${r0} ${r0} 0 ${big0} 0 ${p(a0 + i, r0)}Q${p(a0, r0)} ${p(a0, r0 + c)}L${p(a0, r1 - c)}Q${p(a0, r1)} ${p(a0 + o, r1)}Z`;
}

/** Ringstück zwischen zwei Zeitpunkten. @param {number} from @param {number} to @param {number} r0 @param {number} r1 @param {number} [corner] */
export const span = (from, to, r0, r1, corner) => sector(angleOf(from), ((to - from) / (24 * HOUR)) * 2 * Math.PI, r0, r1, corner);

/**
 * Verteilt Symbole so, dass sie sich nicht überdecken und in der richtigen Reihenfolge bleiben.
 * Arbeitet auf der Zeitachse des sichtbaren Umlaufs, damit nichts über den Nahtpunkt rutscht.
 * @template {{start:number}} T
 * @param {T[]} items aufsteigend nach Zeit @param {number} from @param {number} to @param {number} [gapPx] Abstand der Mittelpunkte
 * @returns {{item:T, at:number}[]} `at` ist der Zeitpunkt, an dem das Symbol gezeichnet wird
 */
export function spread(items, from, to, gapPx = 26.5) {
  const perMs = (2 * Math.PI * BADGE_R) / (24 * HOUR);
  const gap = Math.min(gapPx / perMs, items.length > 1 ? (to - from) / (items.length - 1) : Infinity);
  const at = items.map((i) => i.start);
  // Blöcke zusammenfassen und mittig über ihren echten Zeiten ausrichten
  /** @type {{sum:number, n:number, first:number}[]} */
  const blocks = [];
  for (let k = 0; k < at.length; k++) {
    let b = { sum: at[k], n: 1, first: k };
    for (;;) {
      const prev = blocks[blocks.length - 1];
      if (!prev) break;
      const prevEnd = prev.sum / prev.n + ((prev.n - 1) / 2) * gap;
      const start = b.sum / b.n - ((b.n - 1) / 2) * gap;
      if (start - prevEnd >= gap) break;
      blocks.pop();
      b = { sum: prev.sum + b.sum, n: prev.n + b.n, first: prev.first };
    }
    blocks.push(b);
  }
  const out = [];
  let min = from;
  for (const b of blocks) {
    const width = (b.n - 1) * gap;
    const s = Math.max(min, b.sum / b.n - width / 2);
    for (let k = 0; k < b.n; k++) out.push(s + k * gap);
    min = s + width + gap;
  }
  // Falls hinten zu eng: von rechts zurückschieben
  let max = to;
  for (let k = out.length - 1; k >= 0; k--) {
    if (out[k] > max) out[k] = max;
    max = out[k] - gap;
  }
  return items.map((item, k) => ({ item, at: out[k] }));
}

export { MIN };
