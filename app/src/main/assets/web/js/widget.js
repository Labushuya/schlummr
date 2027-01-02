// Inhalt der Startbildschirm-Widgets. Hier entstehen Texte, Prognose und Zeiten, Android (Widgets.kt) zeichnet nur.
// Die Prognose hängt an der Uhr. Damit ein Widget ohne neuen Lauf richtig bleibt, enthält `steps` auch, was später gilt.

import { DAY, HOUR, MIN, atMinute, addDays, clock, duration, startOfDay } from './time.js';
import { FEEDS, MEAL, eatsMeals, foodName, mealPlan, solidName } from './food.js';
import { AMOUNT, SIDE, brief } from './labels.js';
import { SHELF, totalMl } from './milk.js';
import { WHERE, placeOf, usualPlace } from './potty.js';
import { AHEAD, BACK } from './dial.js';
import { ageOf, averages, dayStats, isNightSleep, planDay, sideTotals, suggestedSide, wakeForecast } from './rhythm.js';

/** @typedef {import('./store.js').Store} Store */
/** @typedef {import('./rhythm.js').Event} Event */
/** @typedef {import('./rhythm.js').Status} Status */
/**
 * Was ab `at` im Widget steht.
 * title: „Schläft seit 18:42“, top: „schläft seit“, label und value: „Aufwachen etwa“ und „06:30“,
 * tag: kurze Fassung von label, mini: noch kürzer, hot: jetzt ist etwas zu tun, until: Ende des Balkens oder 0
 * @typedef {{at:number, title:string, top:string, label:string, tag:string, mini:string, value:string, hot:boolean, until:number}} Step
 */

/** Eine Prognose auf die Minute täuscht Genauigkeit vor. @param {number} t */
const about = (t) => clock(Math.round(t / (5 * MIN)) * 5 * MIN);
/** @param {string} text @param {number} max */
const cut = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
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
      const until = (/** @type {number} */ at, /** @type {number} */ to) => ({ at, ...h, label: 'Aufwachen etwa', tag: 'bis etwa', mini: 'bis', value: about(to), hot: false, until: Math.round(to) });
      const { at, dawn } = wakeForecast(child, events, status, now);
      const last = dawn ?? at;
      /** @type {Step[]} */ const out = [until(0, at)];
      if (last > at) out.push(until(Math.round(at + 15 * MIN), last));
      out.push({ at: Math.round(last + (status.night ? 30 : 10) * MIN), ...h, label: 'Länger als sonst seit', tag: 'länger seit', mini: 'über', value: about(last), hot: false, until: 0 });
      return out;
    }
    case 'nightwake': {
      const { dawn } = wakeForecast(child, events, status, now);
      return [{ at: 0, ...head('nachts wach', status.since), label: 'Nacht bis etwa', tag: 'Nacht bis', mini: 'bis', value: about(dawn ?? now), hot: false, until: 0 }];
    }
    case 'awake': {
      const h = head('wach', status.since);
      const { next } = status;
      const night = next.kind === 'night';
      return [
        { at: 0, ...h, label: night ? 'Bettzeit etwa' : 'Einschlafen etwa', tag: night ? 'Bett etwa' : 'müde etwa', mini: night ? 'Bett' : 'müde', value: about(next.at), hot: false, until: Math.round(next.at) },
        { at: Math.round(next.from), ...h, label: night ? 'Jetzt ins Bett, bis' : 'Jetzt hinlegen, bis', tag: night ? 'ins Bett bis' : 'hinlegen bis', mini: 'bis', value: about(next.to), hot: true, until: Math.round(next.at) },
        { at: Math.round(next.to), ...h, label: 'Müde schon seit', tag: 'müde seit', mini: 'seit', value: about(next.from), hot: true, until: 0 },
      ];
    }
    default:
      return [{ at: 0, title: who ? `${who}: noch kein Schlaf` : 'Noch kein Schlaf', top: 'noch kein Schlaf', label: 'Tippen beim Einschlafen', tag: 'Tippen', mini: '', value: '', hot: false, until: 0 }];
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

/**
 * Ein Eintrag als Zeile, lang und kurz. Die Uhrzeit gilt immer, der Tag steht als Überschrift darüber.
 * @param {Event} e
 */
function line(e) {
  const tone = toneOf(e);
  if (e.type === 'sleep') {
    const long = duration(/** @type {number} */ (e.end) - e.start);
    return { tone, text: `${long} geschlafen`, short: long, when: `bis ${clock(/** @type {number} */ (e.end))}` };
  }
  const time = clock(e.start);
  if (e.type === 'solid') {
    const short = MEAL[e.data.meal] ?? 'Brei';
    // Ein langes Gericht soll nicht die ganze Zeile auf das kurze Wort schrumpfen
    const food = cut(e.data.food ?? '', 26);
    return { tone, text: !food ? `${solidName(e)}, ${AMOUNT[e.data.amount] ?? 'etwas'}` : e.data.meal ? `${short}: ${food}` : food, short, when: time };
  }
  const text = brief(e);
  const short = e.type === 'bottle' ? `${e.data.ml} ml` : tone === 'both' ? 'beides' : tone === 'dirty' ? 'groß' : tone === 'wet' ? 'klein' : 'gestillt';
  return { tone, text: text[0].toUpperCase() + text.slice(1), short, when: time };
}

/** So weit reicht der Tagesverlauf: heute und gestern. */
const LOG = 40;

/** Einträge von heute und gestern, neueste zuerst, mit Überschrift je Tag. @param {Event[]} done @param {number} now */
function logOf(done, now) {
  const today = startOfDay(now);
  const yesterday = startOfDay(addDays(today, -1));
  /** @type {any[]} */ const out = [];
  let day = today;
  for (const e of done) {
    const t = doneAt(e);
    if (t < yesterday || out.length >= LOG) break;
    if (t < day) {
      out.push({ head: 'Gestern' });
      day = yesterday;
    }
    out.push(line(e));
  }
  return out;
}

/**
 * Seit wann ist was her? Kurz für wenig Platz: Trinken, Windel, Schlaf. Mit mehr Platz nach Art getrennt.
 * @param {Event[]} done neueste zuerst @param {Status} status @param {number} now @param {boolean} feeding @param {string} food Brei oder Essen @param {boolean} potty Klein und Groß gehen nicht mehr nur in die Windel
 */
function agoOf(done, status, now, feeding, food, potty) {
  const last = (/** @type {(e:Event)=>boolean} */ ok) => done.find((e) => e.type !== 'sleep' && ok(e));
  const item = (/** @type {Event|undefined} */ e, /** @type {string} */ label, /** @type {string} */ text) => (e ? [{ tone: toneOf(e), label, at: e.start, day: now - e.start < 20 * HOUR ? '' : when(e.start, now), text: [text, clock(e.start)].filter(Boolean).join(', ') }] : []);
  const ml = (/** @type {Event|undefined} */ e) => (e?.type === 'bottle' ? `${e.data.ml} ml` : '');
  const feed = last((e) => FEEDS.includes(/** @type {any} */ (e.type)));
  const diaper = last((e) => e.type === 'diaper');
  // Läuft das Stillen gerade, wäre „zuletzt getrunken“ falsch
  const fed = feeding ? [] : item(feed, feed?.type === 'solid' ? 'Gegessen' : 'Getrunken', ml(feed));
  const sleep = 'since' in status && status.since !== undefined ? [{ tone: status.state === 'asleep' ? 'sleep' : 'wake', label: status.state === 'asleep' ? 'Schläft' : 'Wach', at: status.since, day: '', text: `seit ${clock(status.since)}` }] : [];
  const kind = (/** @type {string} */ type, /** @type {string} */ label) => {
    const e = last((x) => x.type === type || (x.type === 'diaper' && x.data[type]));
    return item(e && e.type === 'diaper' ? { ...e, data: { [type]: true } } : e, label, ml(e));
  };
  return {
    few: [...fed, ...item(diaper, diaper ? WHERE[placeOf(diaper)] : '', diaper && toneOf(diaper) === 'both' ? 'beides' : diaper?.data.dirty ? 'groß' : 'klein'), ...sleep],
    more: [...(feeding ? [] : kind('breast', 'Stillen')), ...kind('bottle', 'Flasche'), ...kind('solid', food), ...kind('wet', potty ? 'Klein' : 'Windel klein'), ...kind('dirty', potty ? 'Groß' : 'Windel groß'), ...sleep],
  };
}

const WEEKDAY = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/** Die letzten sieben Tage, heute zuletzt. @param {import('./rhythm.js').Child} child @param {Event[]} mine @param {Status} status @param {number} now */
function weekOf(child, mine, status, now) {
  const today = startOfDay(now);
  const near = mine.filter((e) => (e.end ?? now) > addDays(today, -7));
  const stats = Array.from({ length: 7 }, (_, i) => dayStats(child, near, startOfDay(addDays(today, i - 6)), now, status.model));
  const days = stats.map((s, i) => {
    // Läuft gerade ein Schlaf, ändert sich heute jede Minute. Auf Viertelstunden reicht für einen Balken.
    const min = (/** @type {number} */ ms) => (i === 6 ? Math.round(ms / (15 * MIN)) * 15 : Math.round(ms / MIN));
    return { day: WEEKDAY[new Date(s.day).getDay()], night: min(s.sleepNight), nap: min(s.sleepDay), feeds: s.feeds + s.solids, diapers: s.diapers, potty: s.potty };
  });
  const mean = averages(stats, mine, child.id, now).mean('sleep', (d) => d.sleepDay + d.sleepNight);
  return { days, mean: mean == null ? '' : duration(mean) };
}

/** Uhrzeit, wo es auf Stunden ankommt, sonst der Tag. Immer mit Datum statt „morgen“, das Widget steht tagelang. @param {import('./milk.js').Portion} p */
function limit(p) {
  const d = new Date(p.until);
  return p.place === 'freezer' || p.place === 'icebox' ? `${d.getDate()}.${d.getMonth() + 1}.` : `${WEEKDAY[d.getDay()]} ${clock(p.until)}`;
}
/** Milchvorrat: alles zusammen, je Platz und die Portionen, die zuerst weg müssen. @param {import('./milk.js').Portion[]} list */
function milkOf(list) {
  const shelves = /** @type {import('./milk.js').Shelf[]} */ (['thawed', 'fridge', 'icebox', 'freezer']).map((key) => ({ key, mine: list.filter((p) => p.place === key) })).filter((x) => x.mine.length);
  return {
    total: totalMl(list),
    shelves: shelves.map(({ key, mine }) => ({ name: SHELF[key], ml: totalMl(mine), n: mine.length })),
    rows: list.slice(0, 20).map((p) => ({ tone: 'pump', text: `${p.ml} ml, ${SHELF[p.place]}`, short: `${p.ml} ml`, when: `bis ${limit(p)}`, until: p.until })),
  };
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
  const weeks = ageOf(child, now).weeks;
  // Brei beginnt frühestens mit dem fünften Monat, siehe docs/QUELLEN.md
  const meals = eatsMeals(child, now);
  const usual = weeks < 17 && !meals ? FEEDS.slice(0, 2) : meals ? [...FEEDS].reverse() : FEEDS;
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
  const fed = lastFeed?.type === 'bottle' ? `${lastFeed.data.ml} ml, ` : lastFeed?.type === 'breast' && side ? `${SIDE[side].toLowerCase()} dran, ` : lastFeed?.data.meal ? `${MEAL[lastFeed.data.meal]}, ` : '';
  const facts = [
    lastFeed ? { tone: lastFeed.type, text: fed + times[lastFeed.type] } : null,
    times.wet ? { tone: 'wet', text: times.wet } : null,
    times.dirty ? { tone: 'dirty', text: times.dirty } : null,
  ].filter(Boolean);

  const done = mine.filter(shown).sort((a, b) => doneAt(b) - doneAt(a));
  const today = startOfDay(now);
  // Nickerchen von heute und die letzte Nacht, ohne den laufenden Schlaf
  const sleeps = done.filter((e) => e.type === 'sleep' && doneAt(e) >= today);
  const past = dayStats(child, done, today, now, status.model);
  const before = past.sleepDay + past.sleepNight;

  const s = dayStats(child, store.events, today, now, status.model);
  const slept = s.sleepDay + s.sleepNight;
  const ate = s.solids ? `${s.solids}-mal gegessen` : '';
  const drank = s.feeds ? `${s.feeds}-mal getrunken` : '';
  const sum = [slept >= MIN && status.state !== 'asleep' ? `${duration(slept)} geschlafen` : '', ...(meals ? [ate, drank] : [drank, ate]), s.potty ? `${s.potty}-mal Töpfchen` : '', s.diapers ? `${s.diapers} ${s.diapers === 1 ? 'Windel' : 'Windeln'}` : ''].filter(Boolean).join(', ');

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
    recent: logOf(done, now),
    ago: agoOf(done, status, now, !!feed, foodName(child, now), !!child.potty),
    nights: {
      sum: before >= MIN ? `${status.state === 'asleep' ? 'Davor heute' : 'Heute'} ${duration(before)}` : '',
      rows: sleeps.slice(0, 8).map((e) => ({ text: `${clock(e.start)} bis ${clock(/** @type {number} */ (e.end))}`, short: clock(e.start), when: duration(/** @type {number} */ (e.end) - e.start) })),
    },
    week: weekOf(child, mine, status, now),
    feeds,
    // Name der Taste und, bei Mahlzeiten, ab wann welche dran ist
    food: foodName(child, now),
    meals: meals ? mealPlan(mine, child.id, now).map(([at, meal]) => [at, meal, MEAL[meal]]) : [],
    // Mit Töpfchen fragen „Klein“ und „Groß“ nach dem Ort. Ohne Platz dafür gilt der letzte
    places: child.potty ? Object.entries(WHERE) : [],
    place: usualPlace(mine, child) ?? '',
    milk: milkOf(store.milk(child.id)),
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
