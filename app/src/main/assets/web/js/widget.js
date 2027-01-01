// Inhalt der Startbildschirm-Widgets. Hier entstehen Texte, Prognose und Zeiten, Android (Widgets.kt) zeichnet nur.
// Die Prognose hängt an der Uhr. Damit ein Widget ohne neuen Lauf richtig bleibt, enthält `steps` auch, was später gilt.

import { DAY, HOUR, MIN, atMinute, addDays, clock, duration, startOfDay } from './time.js';
import { AMOUNT, SIDE, brief } from './labels.js';
import { AHEAD, BACK } from './dial.js';
import { ageOf, dayStats, isNightSleep, planDay, sideTotals, suggestedSide, wakeForecast } from './rhythm.js';

/** @typedef {import('./store.js').Store} Store */
/** @typedef {import('./rhythm.js').Event} Event */
/** @typedef {import('./rhythm.js').Status} Status */
/**
 * Was ab `at` im Widget steht.
 * title: „Schläft seit 18:42“, top: „schläft seit“, label und value: „Aufwachen etwa“ und „06:30“,
 * tag: kurze Fassung von label, hot: jetzt ist etwas zu tun, until: Ende des Balkens oder 0
 * @typedef {{at:number, title:string, top:string, label:string, tag:string, value:string, hot:boolean, until:number}} Step
 */

/** Eine Prognose auf die Minute täuscht Genauigkeit vor. @param {number} t */
const about = (t) => clock(Math.round(t / (5 * MIN)) * 5 * MIN);
const FEEDS = /** @type {const} */ (['breast', 'bottle', 'solid']);
/** So lange zählt, was eine Familie füttert, für die Auswahl der Tasten. */
const RECENT = 14 * DAY;

/**
 * Zustand und Aussicht, jetzt und danach. @param {import('./rhythm.js').Child} child @param {Event[]} events @param {Status} status
 * @param {number} now @param {string} who leer oder der Name, wenn es Geschwister gibt @returns {Step[]}
 */
export function stepsOf(child, events, status, now, who = '') {
  const head = (/** @type {string} */ word, /** @type {number} */ since) => ({
    title: who ? `${who} ${word} seit ${clock(since)}` : `${word[0].toUpperCase()}${word.slice(1)} seit ${clock(since)}`,
    top: who ? `${who} ${word}` : `${word} seit`,
  });
  switch (status.state) {
    case 'asleep': {
      const h = head('schläft', status.since);
      const until = (/** @type {number} */ at, /** @type {number} */ to) => ({ at, ...h, label: 'Aufwachen etwa', tag: 'bis etwa', value: about(to), hot: false, until: Math.round(to) });
      const { at, dawn } = wakeForecast(child, events, status, now);
      const last = dawn ?? at;
      /** @type {Step[]} */ const out = [until(0, at)];
      if (last > at) out.push(until(Math.round(at + 15 * MIN), last));
      out.push({ at: Math.round(last + (status.night ? 30 : 10) * MIN), ...h, label: 'Länger als sonst seit', tag: 'länger seit', value: about(last), hot: false, until: 0 });
      return out;
    }
    case 'nightwake': {
      const { dawn } = wakeForecast(child, events, status, now);
      return [{ at: 0, ...head('nachts wach', status.since), label: 'Nacht bis etwa', tag: 'Nacht bis', value: about(dawn ?? now), hot: false, until: 0 }];
    }
    case 'awake': {
      const h = head('wach', status.since);
      const { next } = status;
      const night = next.kind === 'night';
      return [
        { at: 0, ...h, label: night ? 'Bettzeit etwa' : 'Einschlafen etwa', tag: night ? 'Bett etwa' : 'müde etwa', value: about(next.at), hot: false, until: Math.round(next.at) },
        { at: Math.round(next.from), ...h, label: night ? 'Jetzt ins Bett, bis' : 'Jetzt hinlegen, bis', tag: night ? 'ins Bett bis' : 'hinlegen bis', value: about(next.to), hot: true, until: Math.round(next.at) },
        { at: Math.round(next.to), ...h, label: 'Müde schon seit', tag: 'müde seit', value: about(next.from), hot: true, until: 0 },
      ];
    }
    default:
      return [{ at: 0, title: who ? `${who}: noch kein Schlaf` : 'Noch kein Schlaf', top: 'noch kein Schlaf', label: 'Tippen beim Einschlafen', tag: '', value: '', hot: false, until: 0 }];
  }
}

/** Uhrzeit, solange sie eindeutig ist, sonst der Tag: Im Widget ist nur wenig Platz. @param {number} t @param {number} now */
function when(t, now) {
  if (now - t < 20 * HOUR) return clock(t);
  if (t >= startOfDay(addDays(startOfDay(now), -1))) return 'gestern';
  const d = new Date(t);
  return `${d.getDate()}.${d.getMonth() + 1}.`;
}

/** @param {any} e */
const toneOf = (e) => (e.type !== 'diaper' ? e.type : e.data.wet && e.data.dirty ? 'both' : e.data.dirty ? 'dirty' : 'wet');
/** Dafür hat das Widget Zeichen und Tasten. @param {Event} e */
const shown = (e) => e.end != null && (['sleep', ...FEEDS].includes(e.type) || (e.type === 'diaper' && !!(e.data.wet || e.data.dirty)));
/** @param {Event} e */
const doneAt = (e) => (e.type === 'sleep' ? e.end ?? e.start : e.start);

/** Eine Zeile unter „Zuletzt“. @param {Event} e @param {number} now */
function line(e, now) {
  const text = brief(e);
  if (e.type === 'sleep') return { tone: 'sleep', text: `${duration((e.end ?? now) - e.start)} geschlafen`, when: `bis ${when(e.end ?? now, now)}` };
  if (e.type === 'solid') return { tone: 'solid', text: e.data.food || `Brei, ${AMOUNT[e.data.amount] ?? 'etwas'}`, when: when(e.start, now) };
  return { tone: toneOf(e), text: text[0].toUpperCase() + text.slice(1), when: when(e.start, now) };
}

/** @param {Store} store @param {import('./live.js').Kid} kid @param {number} now @param {string} others Zustand der Geschwister */
export function widgetOf(store, { child, status }, now, others) {
  const mine = store.events.filter((e) => e.child === child.id && e.start <= now + MIN);
  const feed = store.runningFeed(child.id);
  const open = feed?.data.segments.find((/** @type {any} */ s) => s.end == null);
  const totals = feed ? sideTotals(feed, now) : { L: 0, R: 0 };
  const from = now - BACK;
  const to = now + AHEAD;
  const { bed, morning } = status.model;

  // Vorn steht, womit in den letzten zwei Wochen gefüttert wurde. Wie viele Tasten passen, entscheidet das Widget.
  const used = FEEDS.map((type) => ({ type, n: mine.filter((e) => e.type === type && e.start > now - RECENT).length })).filter((f) => f.n).sort((a, b) => b.n - a.n).map((f) => f.type);
  const usual = ageOf(child, now).weeks < 52 ? FEEDS : [...FEEDS].reverse();
  const feeds = [...used, ...usual.filter((type) => !used.includes(type))];

  const last = (/** @type {(e:Event)=>boolean} */ ok) => mine.filter((e) => e.end != null && ok(e)).at(-1);
  const lastFeed = last((e) => FEEDS.includes(/** @type {any} */ (e.type)));
  const bottle = last((e) => e.type === 'bottle')?.data;
  // Wann zuletzt, unter jeder Taste
  /** @type {Record<string,string>} */ const times = {};
  for (const key of [...FEEDS, 'wet', 'dirty']) {
    const e = last((x) => x.type === key || (x.type === 'diaper' && x.data[key]));
    if (e) times[key] = when(e.start, now);
  }
  const side = suggestedSide(store.events, child.id);
  const fed = lastFeed?.type === 'bottle' ? `${lastFeed.data.ml} ml, ` : lastFeed?.type === 'breast' && side ? `${SIDE[side].toLowerCase()} dran, ` : '';
  const facts = [
    lastFeed ? { tone: lastFeed.type, text: fed + times[lastFeed.type] } : null,
    times.wet ? { tone: 'wet', text: times.wet } : null,
    times.dirty ? { tone: 'dirty', text: times.dirty } : null,
  ].filter(Boolean);

  const s = dayStats(child, store.events, startOfDay(now), now, status.model);
  const slept = s.sleepDay + s.sleepNight;
  const sum = [slept >= MIN && status.state !== 'asleep' ? `${duration(slept)} geschlafen` : '', s.feeds ? `${s.feeds}-mal getrunken` : '', s.diapers ? `${s.diapers} ${s.diapers === 1 ? 'Windel' : 'Windeln'}` : ''].filter(Boolean).join(', ');

  const round = (/** @type {number} */ t) => Math.round(t / (5 * MIN)) * 5 * MIN;
  const steps = stepsOf(child, store.events, status, now, store.children.length > 1 ? child.name : '');
  return {
    child: child.id,
    who: store.children.length > 1 ? child.name : '',
    palette: child.palette ?? 'violett',
    asleep: status.state === 'asleep',
    since: 'since' in status ? status.since : 0,
    steps,
    others,
    sum: sum ? `Heute ${sum}` : '',
    facts,
    times,
    // Was gerade läuft, steht schon oben
    recent: mine.filter(shown).sort((a, b) => doneAt(b) - doneAt(a)).slice(0, 5).map((e) => line(e, now)),
    feeds,
    feed: feed ? { id: feed.id, side: open?.side ?? null, other: open ? SIDE[open.side === 'L' ? 'R' : /** @type {'L'} */ ('L')] : '', title: open ? `Trinkt ${SIDE[/** @type {'L'} */ (open.side)].toLowerCase()}` : 'Stillen, Pause', base: open ? now - totals.L - totals.R : 0, held: open ? 0 : totals.L + totals.R } : null,
    side: side ?? '',
    bottle: { ml: bottle?.ml ?? store.settings.bottleMl, what: bottle?.what ?? store.settings.bottleKind },
    // Für Kreis und Band
    night: [atMinute(startOfDay(now), bed), atMinute(addDays(startOfDay(now), 1), morning)],
    slept: mine.filter((e) => e.type === 'sleep' && (e.end ?? now) > from).map((e) => [e.start, e.end ?? 0, isNightSleep(e, bed, morning, now) ? 1 : 0]),
    plan: planDay(status, now).map((p) => [p.running ? 0 : round(p.from), p.to ? round(p.to) : p.running ? round(steps.find((x) => x.until > now)?.until ?? to) : 0, p.kind === 'night' ? 1 : 0]),
    window: status.state === 'awake' ? [round(status.next.from), round(status.next.to)] : null,
    marks: mine.filter((e) => (shown(e) || e.id === feed?.id) && e.type !== 'sleep' && e.start > from).map((e) => [e.start, toneOf(e)]),
  };
}
