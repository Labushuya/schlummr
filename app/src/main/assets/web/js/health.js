// Gesundheit: Temperatur, Medikamente und Vorsorge. Reine Funktionen ohne DOM und ohne Speicher.
// Grenzwerte und Zeiträume sind belegt, siehe docs/QUELLEN.md. Mengen und Abstände von Medikamenten schlägt die App nie vor:
// Es gilt nur, was die Familie selbst aus Rezept oder Beipackzettel eingetragen hat.

import { DAY, HOUR, MIN, addDays, atMinute, calendarDays, clock, clockOfMinutes, dateOf, duration, fromIsoDate, startOfDay } from './time.js';

/** @typedef {import('./rhythm.js').Child} Child */
/** @typedef {import('./rhythm.js').Event} Event */

/** Kalendermonate dazu, am Monatsende gekürzt. @param {number} t @param {number} n */
export function addMonths(t, n) {
  const d = new Date(t);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d.getTime();
}

// ---------------------------------------------------------------- Temperatur

/** @type {Record<string, string>} */
export const SITE = { po: 'Po', ear: 'Ohr', head: 'Stirn', arm: 'Achsel' };
/** Gespeichert wird in Zehntelgrad. @param {number} c */
export const degrees = (c) => `${(c / 10).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} °C`;

/** Einordnung einer Messung. urgent: heute noch ärztlich zeigen. @param {number} c @param {string} site @param {Child} child @param {number} at @returns {{level:'ok'|'raised'|'fever'|'high', text:string, urgent:boolean}} */
export function tempHint(c, site, child, at) {
  const birth = fromIsoDate(child.birth);
  const young = at < addMonths(birth, 3);
  const small = at < addMonths(birth, 24);
  if (young && c >= 380) {
    return { level: 'fever', urgent: true, text: 'Bei Babys unter drei Monaten ist das schon Fieber und gehört gleich ärztlich untersucht, auch ohne andere Beschwerden. Ruft jetzt in der Kinderarztpraxis an, außerhalb der Sprechzeiten die 116 117.' };
  }
  const rough = young && site !== 'po' ? ' Am genauesten ist bei so kleinen Babys die Messung im Po.' : '';
  if (c >= 385) {
    return { level: c >= 390 ? 'high' : 'fever', urgent: false, text: `${c >= 390 ? 'Hohes Fieber' : 'Fieber'}. Ärztlich zeigen, wenn es länger als ${small ? 'einen Tag' : 'drei Tage'} anhält, wenn Durchfall, Erbrechen, Ausschlag oder Schmerzen dazukommen, wenn euer Kind schlecht trinkt oder teilnahmslos wirkt, oder wenn ihr euch Sorgen macht.` };
  }
  if (c >= 376) return { level: 'raised', urgent: false, text: `Erhöhte Temperatur, noch kein Fieber.${rough}` };
  return { level: 'ok', urgent: false, text: rough.trim() };
}

// ---------------------------------------------------------------- Medikamente

/**
 * Ein angelegtes Mittel steht in `data` eines Eintrags vom Typ „plan“.
 * @typedef {{name:string, dose?:string, mode:'daily'|'need', times?:number[], gap?:number, max?:number, until?:string|null, remind?:boolean, ended?:boolean}} Plan
 */

/** Gaben dieses Mittels, älteste zuerst. @param {Event} plan @param {Event[]} events */
export const dosesOf = (plan, events) => events.filter((e) => e.type === 'med' && e.child === plan.child && e.data.plan === plan.id);

/** Gilt das Mittel an diesem Tag noch? @param {Plan} p @param {number} at */
const active = (p, at) => !p.ended && (!p.until || startOfDay(at) <= fromIsoDate(p.until));
/** So viel früher als geplant zählt eine Gabe noch für die geplante Zeit. */
const EARLY = 2 * HOUR;

/** Geplante Zeiten von vorgestern bis übermorgen und welche davon gegeben sind. @param {Event} plan @param {Event[]} doses @param {number} now */
function schedule(plan, doses, now) {
  /** @type {Plan} */ const p = plan.data;
  /** @type {number[]} */ const slots = [];
  const times = p.mode === 'daily' ? [...(p.times ?? [])].sort((a, b) => a - b) : [];
  for (let d = -2; d <= 2; d++) {
    const day = addDays(startOfDay(now), d);
    // Vor dem Anlegen war nichts offen
    for (const m of times) if (active(p, day) && atMinute(day, m) >= plan.start) slots.push(atMinute(day, m));
  }
  const gap = DAY / Math.max(1, times.length);
  const filled = new Set();
  for (const e of doses) {
    let k = -1;
    slots.forEach((t, i) => { if (t - Math.min(EARLY, gap / 3) <= e.start) k = i; });
    // Schon gegeben und die nächste Zeit ist näher: Dann war das die nächste Gabe, nur früher
    if (k >= 0 && filled.has(slots[k]) && slots[k + 1] && e.start >= slots[k + 1] - gap / 2) k++;
    if (k >= 0) filled.add(slots[k]);
  }
  return { times, slots, filled };
}

/**
 * Stand eines Mittels. due: geplante Zeit, die dran ist und noch fehlt. ahead: was in den nächsten Tagen kommt.
 * freeAt: frühestens wieder, nach dem eigenen Abstand und der eigenen Höchstzahl.
 * @param {Event} plan @param {Event[]} events @param {number} now
 */
export function medState(plan, events, now) {
  /** @type {Plan} */ const p = plan.data;
  const doses = dosesOf(plan, events).filter((e) => e.start <= now + MIN);
  const last = doses.at(-1) ?? null;
  const today = startOfDay(now);
  const { slots, filled } = schedule(plan, doses, now);
  const latest = slots.filter((t) => t <= now).at(-1) ?? 0;
  const ahead = slots.filter((t) => t > now && !filled.has(t));
  const mine = slots.filter((t) => t >= today && t < addDays(today, 1));
  const count24 = doses.filter((e) => e.start > now - DAY).length;
  const byGap = last && p.mode === 'need' && p.gap ? last.start + p.gap * HOUR : 0;
  // Höchstzahl erreicht: frei wird es, wenn die älteste zählende Gabe einen Tag her ist
  const full = p.mode === 'need' && !!p.max && count24 >= p.max;
  const freeAt = Math.max(byGap, full ? doses[doses.length - (p.max ?? 1)].start + DAY : 0);
  return {
    running: active(p, now), last, count24, full, ahead, next: ahead[0] ?? 0,
    given: doses.filter((e) => e.start >= today).length,
    due: latest && !filled.has(latest) ? latest : 0,
    doneToday: mine.length > 0 && mine.every((t) => filled.has(t)),
    freeAt: freeAt > now ? freeAt : 0,
  };
}

/** "6,5 h" @param {number|undefined} h */
const hours = (h) => `${String(h).replace('.', ',')} h`;

/** Spricht etwas gegen eine Gabe zu dieser Zeit? Nur nach den eigenen Angaben. @param {Event} plan @param {Event[]} events @param {number} at @param {string|null} [except] Eintrag, der gerade geändert wird */
export function doseWarning(plan, events, at, except = null) {
  /** @type {Plan} */ const p = plan.data;
  // Auf die Minute genau, denn so wird auch eingegeben
  const doses = dosesOf(plan, events).filter((e) => e.id !== except).map((e) => ({ ...e, start: Math.floor(e.start / MIN) * MIN }));
  const before = doses.filter((e) => e.start <= at).at(-1);
  const ago = before ? `Zuletzt um ${clock(before.start)} gegeben, ${at - before.start < 2 * MIN ? 'also gerade eben' : `vor ${duration(at - before.start)}`}.` : '';
  if (p.mode === 'daily') {
    const { slots, filled } = schedule(plan, doses, at);
    const latest = slots.filter((t) => t <= at).at(-1);
    const day = slots.filter((t) => startOfDay(t) === startOfDay(at));
    const early = day.find((t) => t > at && !filled.has(t) && t - at <= DAY / Math.max(1, p.times?.length ?? 1) / 2);
    if (before && at - before.start < DAY && startOfDay(before.start) === startOfDay(at) && !(latest && !filled.has(latest)) && !early) return `${ago} Mehr ist für heute nicht eingeplant.`;
    return '';
  }
  if (before && p.gap && at - before.start < p.gap * HOUR) return `${ago} Ihr habt mindestens ${hours(p.gap)} Abstand eingetragen.`;
  // Nachgetragen: Auch die Gabe danach zählt
  const after = doses.find((e) => e.start > at);
  if (after && p.gap && after.start - at < p.gap * HOUR) return `Um ${clock(after.start)} steht schon die nächste Gabe. Ihr habt mindestens ${hours(p.gap)} Abstand eingetragen.`;
  const n = doses.filter((e) => e.start > at - DAY && e.start <= at).length + 1;
  if (p.max && n > p.max) return `Das wäre die ${n}. Gabe in 24 Stunden. Ihr habt höchstens ${p.max} eingetragen.`;
  return '';
}

/** "täglich 08:00 und 20:00" @param {Plan} p */
export function planText(p) {
  if (p.mode === 'daily') return `Täglich ${(p.times ?? []).map(clockOfMinutes).join(', ')}${p.until ? `, bis ${dateOf(fromIsoDate(p.until))}` : ''}`;
  return ['Bei Bedarf', p.gap ? `mindestens ${hours(p.gap)} Abstand` : '', p.max ? `höchstens ${p.max}-mal in 24 h` : ''].filter(Boolean).join(', ');
}

// ---------------------------------------------------------------- Vorsorge

/** Lebensmonate, wie sie im gelben Heft stehen: Der 3. Lebensmonat beginnt mit zwei Monaten. @type {[string, 'day'|'week'|'month', number, number, number, number][]} */
const VISITS = [
  // Name, Einheit, Zeitraum von bis, Toleranz von bis
  ['U1', 'day', 1, 1, 1, 2],
  ['U2', 'day', 3, 10, 3, 14],
  ['U3', 'week', 4, 5, 3, 8],
  ['U4', 'month', 3, 4, 2, 4.5],
  ['U5', 'month', 6, 7, 5, 8],
  ['U6', 'month', 10, 12, 9, 14],
  ['U7', 'month', 21, 24, 20, 27],
  ['U7a', 'month', 34, 36, 33, 38],
  ['U8', 'month', 46, 48, 43, 50],
  ['U9', 'month', 60, 64, 58, 66],
];
const UNIT = { day: 'Lebenstag', week: 'Lebenswoche', month: 'Lebensmonat' };

/** @type {Record<string, string>} */
export const VACCINE = { rsv: 'RSV-Prophylaxe', rota: 'Rotaviren', hexa: '6-fach', pcv: 'Pneumokokken', menb: 'Meningokokken B', mmr: 'Masern, Mumps, Röteln', var: 'Windpocken', tdap: 'Tetanus, Diphtherie, Keuchhusten' };
/** @type {{key:string, title:string, months?:number, weeks?:number, parts:string[], early?:string[], span:number}[]} span: so viele Monate gilt der Hinweis */
const SHOTS = [
  { key: 'i6w', title: 'Impfung ab 6 Wochen', weeks: 6, parts: ['rota-1'], span: 1.5 },
  { key: 'i2m', title: 'Impfungen mit 2 Monaten', months: 2, parts: ['hexa-1', 'pcv-1', 'menb-1'], span: 2 },
  { key: 'i3m', title: 'Impfungen mit 3 Monaten', months: 3, parts: ['rota-2'], early: ['hexa-f', 'pcv-f'], span: 1 },
  { key: 'i4m', title: 'Impfungen mit 4 Monaten', months: 4, parts: ['hexa-2', 'pcv-2', 'menb-2', 'rota-3'], span: 3 },
  { key: 'i11m', title: 'Impfungen mit 11 Monaten', months: 11, parts: ['hexa-3', 'pcv-3', 'mmr-1', 'var-1'], span: 4 },
  { key: 'i12m', title: 'Impfung mit 12 Monaten', months: 12, parts: ['menb-3'], span: 4 },
  { key: 'i15m', title: 'Impfungen mit 15 Monaten', months: 15, parts: ['mmr-2', 'var-2'], span: 8 },
  { key: 'i5j', title: 'Auffrischung mit 5 bis 6 Jahren', months: 60, parts: ['tdap-1'], span: 24 },
];
/** @param {string} part "hexa-2" */
export function partName(part) {
  const [k, n] = part.split('-');
  if (k === 'rsv' || k === 'tdap') return VACCINE[k];
  if (n === 'f') return `${VACCINE[k]} (Zusatzdosis für Frühgeborene)`;
  return `${VACCINE[k]} (${n}. Dosis${part === 'rota-3' ? ', je nach Impfstoff' : ''})`;
}
/** @type {Record<string, string>} */
export const CARE = { rsv: 'RSV-Prophylaxe', ...Object.fromEntries(VISITS.map(([t]) => [t.toLowerCase(), t])), ...Object.fromEntries(SHOTS.map((s) => [s.key, s.title])) };
/** So lange vorher lohnt es sich, einen Termin zu machen. */
const AHEAD = 14 * DAY;

/** @typedef {{key:string, kind:'u'|'shot', title:string, when:string, from:number, to:number, last:number, parts:string[]}} Care */

/** Alle Untersuchungen und Impfungen eines Kindes nach Datum. `last` ist der letzte Tag, an dem es noch geht oder sinnvoll ist. @param {Child} child @returns {Care[]} */
export function careItems(child) {
  const birth = fromIsoDate(child.birth);
  const early = child.due ? calendarDays(birth, fromIsoDate(child.due)) > 21 : false;
  /** Beginn der n. Lebenszeiteinheit. @param {'day'|'week'|'month'} unit @param {number} n */
  const start = (unit, n) => (unit === 'day' ? addDays(birth, n - 1) : unit === 'week' ? addDays(birth, (n - 1) * 7) : addMonths(birth, n - 1));
  /** @param {'day'|'week'|'month'} unit @param {number} n */
  const end = (unit, n) => {
    const whole = Math.floor(n);
    const next = addDays(start(unit, whole + 1), whole === n ? 0 : 15);
    return addDays(next, -1);
  };
  /** @type {Care[]} */ const out = VISITS.map(([title, unit, a, b, ta, tb]) => ({
    key: title.toLowerCase(), kind: 'u', title, when: title === 'U1' ? 'Direkt nach der Geburt' : a === b ? `${a}. ${UNIT[unit]}` : `${a}. bis ${b}. ${UNIT[unit]}`,
    from: start(unit, a), to: end(unit, b), last: end(unit, tb), parts: [],
  }));
  for (const s of SHOTS) {
    const from = s.weeks ? addDays(birth, s.weeks * 7) : addMonths(birth, s.months ?? 0);
    const last = addDays(from, Math.round(s.span * 30.4));
    out.push({ key: s.key, kind: 'shot', title: s.title, when: 'Empfehlung der STIKO', from, to: last, last, parts: [...s.parts, ...(early ? s.early ?? [] : [])] });
  }
  // Zwischen April und September Geborene bekommen den RSV-Schutz im Herbst, alle anderen gleich nach der Geburt
  const b = new Date(birth);
  const summer = b.getMonth() >= 3 && b.getMonth() <= 8;
  const rsv = summer ? new Date(b.getFullYear(), 9, 1).getTime() : birth;
  const spring = new Date(b.getFullYear() + (b.getMonth() >= 3 ? 1 : 0), 2, 31).getTime();
  out.push({ key: 'rsv', kind: 'shot', title: CARE.rsv, when: summer ? 'Im Herbst vor der ersten RSV-Saison' : 'Möglichst bald nach der Geburt', from: rsv, to: spring, last: spring, parts: ['rsv-1'] });
  return out.sort((x, y) => x.from - y.from || (x.kind === 'u' ? -1 : 1));
}

/** @typedef {'done'|'skip'|'planned'|'waiting'|'open'|'later'|'past'} CareState waiting: Der Termin ist vorbei, aber nicht abgehakt */
/** @param {Care} item @param {any} rec Eintrag vom Typ „care“ oder nichts @param {number} now @returns {CareState} */
export function careState(item, rec, now) {
  const d = rec?.data ?? {};
  if (d.done) return 'done';
  if (d.skip) return 'skip';
  if (d.planned) return d.planned > now ? 'planned' : 'waiting';
  if (now < item.from - AHEAD) return 'later';
  return now < item.last + DAY ? 'open' : 'past';
}

/** Zeitpunkt für die Erinnerung an einen Termin: am Vorabend um 18 Uhr. @param {number} planned */
export const eveOf = (planned) => atMinute(addDays(startOfDay(planned), -1), 18 * 60);
