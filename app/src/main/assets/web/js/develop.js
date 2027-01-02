// Entwicklung: Milchzähne und Meilensteine. Reine Funktionen ohne DOM und ohne Speicher. Zeiträume siehe docs/QUELLEN.md
// Die App hält fest, sie bewertet nicht: kein „zu spät“, keine Hinweise auf Auffälligkeiten.

/** Zähne nach dem üblichen Zahnschema: erste Ziffer 5 oben rechts, 6 oben links, 7 unten links, 8 unten rechts, vom Kind aus gesehen. */
const KIND = /** @type {const} */ ([
  ['mittlerer Schneidezahn', 6, 8], ['seitlicher Schneidezahn', 8, 12], ['Eckzahn', 16, 20], ['erster Backenzahn', 12, 16], ['zweiter Backenzahn', 20, 30],
]);
const SIDES = /** @type {Record<string, [string, string]>} */ ({ 5: ['Oben', 'rechts'], 6: ['Oben', 'links'], 7: ['Unten', 'links'], 8: ['Unten', 'rechts'] });

/** Oben und unten, so wie man das Kind ansieht: Sein Rechts ist links im Bild. */
export const UPPER = ['55', '54', '53', '52', '51', '61', '62', '63', '64', '65'];
export const LOWER = ['85', '84', '83', '82', '81', '71', '72', '73', '74', '75'];
export const TEETH = [...UPPER, ...LOWER];

/** @param {string} code */
export const isTooth = (code) => TEETH.includes(code);
/** „Oben links, Eckzahn“ @param {string} code */
export const toothName = (code) => `${SIDES[code[0]].join(' ')}, ${KIND[Number(code[1]) - 1][0]}`;
/** Die Art: 1 Schneidezahn Mitte bis 5 hinterer Backenzahn. @param {string} code */
export const toothKind = (code) => Number(code[1]);
/** „6. bis 8. Monat“ @param {string} code */
export const toothWhen = (code) => { const [, a, b] = KIND[toothKind(code) - 1]; return `${a}. bis ${b}. Monat`; };

/**
 * Was viele Familien festhalten. Ein Zeitraum steht nur da, wo es eine große Studie gibt: Zwischen diesen Monaten können es fast alle
 * gesunden Kinder (1. bis 99. Perzentil).
 * @type {{key:string, title:string, from?:number, to?:number}[]}
 */
export const STEPS = [
  { key: 'smile', title: 'Lächelt zurück' },
  { key: 'laugh', title: 'Lacht laut' },
  { key: 'head', title: 'Hält den Kopf' },
  { key: 'grasp', title: 'Greift gezielt' },
  { key: 'roll', title: 'Dreht sich' },
  { key: 'sit', title: 'Sitzt frei', from: 3.8, to: 9.2 },
  { key: 'stand-held', title: 'Steht mit Festhalten', from: 4.8, to: 11.4 },
  { key: 'crawl', title: 'Krabbelt', from: 5.2, to: 13.5 },
  { key: 'walk-held', title: 'Geht mit Festhalten', from: 5.9, to: 13.7 },
  { key: 'stand', title: 'Steht allein', from: 6.9, to: 16.9 },
  { key: 'walk', title: 'Läuft allein', from: 8.2, to: 17.6 },
  { key: 'wave', title: 'Winkt' },
  { key: 'word', title: 'Erstes Wort' },
  { key: 'cup', title: 'Trinkt aus dem Becher' },
  { key: 'spoon', title: 'Isst mit dem Löffel' },
  { key: 'two-words', title: 'Sagt zwei Wörter zusammen' },
  { key: 'jump', title: 'Hüpft mit beiden Beinen' },
  { key: 'name', title: 'Sagt den eigenen Namen' },
  { key: 'day-dry', title: 'Tagsüber trocken' },
  { key: 'night-dry', title: 'Nachts trocken' },
];
/** @param {any} e */
export const stepTitle = (e) => e.data.title || (STEPS.find((s) => s.key === e.data.key)?.title ?? 'Meilenstein');
/** Ganze Monate, großzügig gerundet, damit der Zeitraum nicht enger aussieht, als er ist. @param {{from?:number, to?:number}} s */
export const stepWhen = (s) => (s.from && s.to ? `Fast alle Kinder zwischen ${Math.floor(s.from)} und ${Math.ceil(s.to)} Monaten` : '');
