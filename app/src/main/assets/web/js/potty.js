// Klein und Groß: in die Windel, ins Töpfchen oder daneben. Der Ort steht am Eintrag, die Art bleibt „diaper“,
// so stimmen nasse und volle Windeln, Erinnerungen und ältere Handys weiter. Reine Funktionen ohne DOM und ohne Speicher.

/** @typedef {import('./rhythm.js').Child} Child */
/** @typedef {import('./rhythm.js').Event} Event */
/** @typedef {'potty'|'diaper'|'missed'} Place */

/** @type {Record<Place, string>} */
export const WHERE = { potty: 'Töpfchen', diaper: 'Windel', missed: 'Daneben' };

/** Ohne Angabe war es die Windel. @param {any} e @returns {Place} */
export const placeOf = (e) => (e.data.where in WHERE ? e.data.where : 'diaper');

/** Womit „Klein“ und „Groß“ eintragen: wie beim letzten Mal, „daneben“ ist nie eine Vorgabe. @param {Event[]} events @param {Child|null} child @returns {Place|undefined} ohne Töpfchen nichts */
export function usualPlace(events, child) {
  if (!child?.potty) return undefined;
  const last = events.filter((e) => e.type === 'diaper' && e.child === child.id && (e.data.where === 'potty' || e.data.where === 'diaper')).at(-1);
  return last?.data.where ?? 'potty';
}

/** „Windel klein“, „Töpfchen klein und groß“, „Töpfchen, nichts gekommen“. @param {any} e */
export function outName(e) {
  const place = placeOf(e);
  const { wet, dirty } = e.data;
  const what = wet && dirty ? 'klein und groß' : dirty ? 'groß' : wet ? 'klein' : place === 'potty' ? 'nichts gekommen' : place === 'diaper' ? 'trocken' : '';
  return [WHERE[place], what].filter(Boolean).join(place === 'missed' || (place === 'potty' && !wet && !dirty) ? ', ' : ' ');
}
