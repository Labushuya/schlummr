// Essen und Trinken: Wie heißt es, welche Mahlzeit ist gerade dran? Reine Funktionen ohne DOM und ohne Speicher.

import { HOUR, addDays, minuteOfDay, startOfDay } from './time.js';
import { monthsOf } from './rhythm.js';

/** @typedef {import('./rhythm.js').Child} Child */
/** @typedef {import('./rhythm.js').Event} Event */
/** @typedef {'breakfast'|'lunch'|'dinner'|'snack'} Meal */

/** Alles, was satt macht. */
export const FEEDS = /** @type {const} */ (['breast', 'bottle', 'solid']);

/** Ab hier isst ein Kind meist am Familientisch mit, siehe docs/QUELLEN.md. Je Kind umstellbar. */
const FAMILY_MONTHS = 12;
/** Isst das Kind zu dieser Zeit richtige Mahlzeiten statt Brei? @param {Child} child @param {number} at */
export const eatsMeals = (child, at) => (child.food ? child.food === 'essen' : monthsOf(child, at) >= FAMILY_MONTHS);
/** So heißt die Taste. @param {Child} child @param {number} at */
export const foodName = (child, at) => (eatsMeals(child, at) ? 'Essen' : 'Brei');

/** Kurz für Tasten und Listen. @type {Record<string,string>} */
export const MEAL = { breakfast: 'Frühstück', lunch: 'Mittag', dinner: 'Abend', snack: 'Snack' };
/** @param {string} meal */
export const mealName = (meal) => (meal === 'lunch' || meal === 'dinner' ? `${MEAL[meal]}essen` : MEAL[meal] ?? 'Essen');

/** Übliche Zeiten in Tagesminuten, dazwischen ist es ein Snack. Annahme, siehe docs/QUELLEN.md @type {[Meal, number, number][]} */
const TIMES = [['breakfast', 300, 630], ['lunch', 660, 870], ['dinner', 1020, 1260]];
/** @param {number} at @returns {Meal} */
const byClock = (at) => TIMES.find(([, from, to]) => minuteOfDay(at) >= from && minuteOfDay(at) < to)?.[0] ?? 'snack';

/** Welche Mahlzeit ist es vermutlich? Steht sie für den Tag schon da, ist es ein Snack. @param {Event[]} events @param {string} child @param {number} at @returns {Meal} */
export function mealAt(events, child, at) {
  const meal = byClock(at);
  const day = startOfDay(at);
  return events.some((e) => e.type === 'solid' && e.child === child && !e.deleted && e.data.meal === meal && e.start >= day && e.start < addDays(day, 1)) ? 'snack' : meal;
}

/** Ab wann welche Mahlzeit dran ist, für Tasten im Widget, die ohne die App eintragen. @param {Event[]} events @param {string} child @param {number} now @returns {[number, Meal][]} */
export function mealPlan(events, child, now) {
  /** @type {[number, Meal][]} */ const out = [[0, mealAt(events, child, now)]];
  for (let d = 0; d < 3; d++) {
    const day = new Date(startOfDay(addDays(now, d)));
    for (const m of TIMES.flatMap(([, from, to]) => [from, to])) {
      const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, m).getTime();
      if (at <= now || at > now + 48 * HOUR) continue;
      const meal = mealAt(events, child, at);
      if (meal !== out[out.length - 1][1]) out.push([at, meal]);
    }
  }
  return out;
}

/** Ein Eintrag mit seinem Namen: „Mittagessen“, oder „Brei“ ohne Mahlzeit. @param {Event} e */
export const solidName = (e) => (e.data.meal ? mealName(e.data.meal) : 'Brei');
