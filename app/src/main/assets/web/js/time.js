// Zeit-Helfer. Alles in lokaler Zeit; Tagesgrenzen über Date, damit Sommerzeit stimmt.

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
export const WEEK = 7 * DAY;

/** @param {number} t */
export function startOfDay(t) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** @param {number} t @param {number} n */
export function addDays(t, n) {
  const d = new Date(t);
  d.setDate(d.getDate() + n);
  return d.getTime();
}

/** Minute des Tages (0..1439). @param {number} t */
export function minuteOfDay(t) {
  const d = new Date(t);
  return d.getHours() * 60 + d.getMinutes();
}

/** Zeitpunkt am selben Kalendertag wie t. @param {number} t @param {number} minutes */
export function atMinute(t, minutes) {
  const d = new Date(t);
  d.setHours(Math.floor(minutes / 60), Math.round(minutes % 60), 0, 0);
  return d.getTime();
}

/** @param {number} n */
const two = (n) => String(n).padStart(2, '0');

/** "14:05" @param {number} t */
export function clock(t) {
  const d = new Date(t);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** "19:30" aus Tagesminuten @param {number} m */
export const clockOfMinutes = (m) => `${two(Math.floor(m / 60) % 24)}:${two(Math.round(m) % 60)}`;

/** "1 h 20", "52 min", "unter 1 min" @param {number} ms */
export function duration(ms) {
  const m = Math.max(0, Math.floor(ms / MIN));
  if (m < 1) return 'unter 1 min';
  if (m < 60) return `${m} min`;
  if (m >= 48 * 60) return `${Math.floor(m / 1440)} Tagen`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${two(r)}` : `${h} h`;
}

/** Stoppuhr "3:07" oder "1:03:07" @param {number} ms */
export function stopwatch(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

const WEEKDAY = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
const LONGDAY = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });

/** @param {number} t @param {number} now */
export function dayName(t, now) {
  const d = startOfDay(t);
  if (d === startOfDay(now)) return 'Heute';
  if (d === startOfDay(addDays(startOfDay(now), -1))) return 'Gestern';
  return LONGDAY.format(t);
}
/** @param {number} t */
export const dayShort = (t) => WEEKDAY.format(t);

const DATE = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
/** "8. Dez. 2026" @param {number} t */
export const dateOf = (t) => DATE.format(t);

/** Wert für <input type="datetime-local"> @param {number} t */
export function toInput(t) {
  const d = new Date(t);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
}
/** @param {string} v */
export const fromInput = (v) => (v ? new Date(v).getTime() : NaN);

/** ISO-Datum "2026-11-02" als lokaler Tagesbeginn @param {string} iso */
export function fromIsoDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}
/** @param {number} t */
export function toIsoDate(t) {
  const d = new Date(t);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** Kalendertage zwischen zwei Zeitpunkten, unabhängig von Zeitumstellung. @param {number} a @param {number} b */
export const calendarDays = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / DAY);
