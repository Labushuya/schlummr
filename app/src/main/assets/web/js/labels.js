// Gemeinsame Bezeichnungen für Oberfläche und Export.

import { solidName } from './food.js';
import { outName } from './potty.js';
import { stepTitle } from './develop.js';
import { CARE, degrees, partName } from './health.js';

/** @type {Record<string,string>} */
export const BOTTLE = { pre: 'Säuglingsmilch', mumi: 'Muttermilch', other: 'Anderes' };
/** @type {Record<string,string>} */
export const AMOUNT = { taste: 'probiert', some: 'etwas', lots: 'viel' };
/** @type {Record<string,string>} */
export const TEXTURE = { liquid: 'flüssig', soft: 'breiig', firm: 'fest' };
export const SIDE = { L: 'Links', R: 'Rechts' };
/** Beim Abpumpen. @type {Record<string,string>} */
export const PUMP = { L: 'Links', B: 'Beide', R: 'Rechts' };
/** Brei oder Essen steht hier nicht fest, siehe nameOf(). */
export const TYPE = { sleep: 'Schlaf', breast: 'Stillen', bottle: 'Flasche', solid: 'Brei', diaper: 'Windel', wake: 'Aufgewacht', pump: 'Abpumpen', growth: 'Gewicht und Größe', temp: 'Temperatur', med: 'Medikament', care: 'Vorsorge', tooth: 'Zahn', milestone: 'Meilenstein' };

const num = (/** @type {number} */ n, /** @type {number} */ digits) => n.toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: digits });
/** @param {number} g */
export const kg = (g) => `${(g / 1000).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} kg`;
/** @param {number} mm */
export const cm = (mm) => `${num(mm / 10, 1)} cm`;

/** @param {any} e */
export const careTitle = (e) => CARE[e.data.key] ?? 'Vorsorge';
/** Was dabei gemacht wurde. @param {any} e */
export const careText = (e) => [careTitle(e), ...(e.data.got ?? []).map(partName)].join('; ');

/** Ein Eintrag in zwei, drei Wörtern, fürs Widget. @param {any} e */
export function brief(e) {
  switch (e.type) {
    case 'sleep': return e.end == null ? 'eingeschlafen' : 'aufgewacht';
    case 'breast': return 'gestillt';
    case 'bottle': return `Flasche ${e.data.ml} ml`;
    case 'solid': return solidName(e);
    case 'diaper': return outName(e);
    case 'pump': return `abgepumpt ${e.data.ml} ml`;
    case 'growth': return 'gemessen';
    case 'temp': return degrees(e.data.c);
    case 'med': return e.data.name;
    case 'care': return careTitle(e);
    case 'tooth': return 'neuer Zahn';
    case 'milestone': return stepTitle(e);
    default: return 'aufgewacht';
  }
}

/** Stuhlfarben mit Anzeige-Farbton. @type {Record<string,{name:string,hex:string}>} */
export const STOOL = {
  yellow: { name: 'gelb', hex: '#D9A62B' },
  ochre: { name: 'ocker', hex: '#B07A2A' },
  green: { name: 'grün', hex: '#6B7A2E' },
  brown: { name: 'braun', hex: '#6E4522' },
  black: { name: 'schwarz', hex: '#1E1B16' },
  pale: { name: 'hell, weißlich', hex: '#E9DFC6' },
  red: { name: 'mit Blut', hex: '#A3211B' },
};

/** Hinweis zu auffälligen Farben. @param {string|undefined} color @param {number} ageDays */
export function stoolHint(color, ageDays) {
  if (color === 'pale') return 'Heller oder weißlicher Stuhl kann auf eine Erkrankung der Leber hinweisen. Zeigt die Windel innerhalb von 24 Stunden in der Kinderarztpraxis und vergleicht mit der Stuhlfarbkarte im gelben U-Heft.';
  if (color === 'red') return 'Blut im Stuhl bitte noch heute ärztlich abklären. Hebt die Windel auf oder macht ein Foto.';
  if (color === 'black' && ageDays > 5) return 'In den ersten Lebenstagen ist schwarzer Stuhl normal (Kindspech). Später kann er auf eine Blutung hinweisen: bitte noch heute ärztlich abklären.';
  return '';
}
