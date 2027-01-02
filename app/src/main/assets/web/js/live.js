// Was Android ohne geöffnete App wissen muss: laufende Timer, nächste Erinnerungen, Inhalt der Widgets. Immer für alle Kinder.

import { MIN, HOUR, addDays, clock, dayShort, duration, startOfDay } from './time.js';
import { SIDE } from './labels.js';
import { FEEDS, eatsMeals } from './food.js';
import { careItems, careState, eveOf, medState } from './health.js';
import { SHELF, totalMl, warnings } from './milk.js';
import { ageOf, inNight, positionFactor, sideTotals, statusOf } from './rhythm.js';
import { widgetOf } from './widget.js';

/** @typedef {import('./store.js').Store} Store */
/** @typedef {import('./rhythm.js').Status} Status */
/** @typedef {{child:import('./rhythm.js').Child, status:Status}} Kid */

/** So lange bleibt eine fällige Erinnerung gemeldet, damit ein verspäteter Android-Alarm nicht gelöscht wird. */
const GRACE = 15 * MIN;
/** Ab hier fragt die App, ob ein Timer vergessen wurde. Annahmen, siehe docs/QUELLEN.md */
export const LONG = { night: 14 * HOUR, nap: 5 * HOUR, breast: 90 * MIN };
/** So lange gilt „läuft noch“. */
export const STILL = { sleep: 2 * HOUR, breast: 30 * MIN };

/** Zustand aller geborenen Kinder. @param {Store} store @param {number} now @returns {Kid[]} */
export const kidsOf = (store, now) => store.children.filter((c) => !ageOf(c, now).unborn).map((child) => ({ child, status: statusOf(child, store.events, now) }));

/** Soll für dieses Kind erinnert werden? Mit Geschwistern gilt ans Trinken von selbst nur im ersten Jahr. @param {Store} store @param {'sleepFor'|'feedFor'} kind @param {import('./rhythm.js').Child} child @param {number} now */
export function wants(store, kind, child, now) {
  if (store.children.length < 2) return true;
  return store.settings[kind][child.id] ?? (kind === 'sleepFor' || ageOf(child, now).weeks < 52);
}

/** "20:15", "gestern, 20:15" oder "3.2., 20:15" @param {number} t @param {number} now */
export function sinceText(t, now) {
  const today = startOfDay(now);
  if (t >= today) return clock(t);
  if (t >= startOfDay(addDays(today, -1))) return `gestern, ${clock(t)}`;
  const d = new Date(t);
  return `${d.getDate()}.${d.getMonth() + 1}., ${clock(t)}`;
}

/** Ein Timer, der vermutlich vergessen wurde, mit dem Zeitpunkt, ab dem gefragt wird. @param {Store} store @param {Kid} kid */
export function longTimer(store, { child, status }) {
  const sleep = store.runningSleep(child.id);
  const feed = store.runningFeed(child.id);
  const e = sleep ?? feed;
  if (!e) return null;
  const limit = sleep ? (status.state === 'asleep' && status.night ? LONG.night : LONG.nap) : LONG.breast;
  return { event: e, kind: /** @type {'sleep'|'breast'} */ (sleep ? 'sleep' : 'breast'), at: Math.max(e.start + limit, store.settings.stillGoing[e.id] ?? 0) };
}

/** @param {Store} store @param {Kid[]} kids @param {number} now */
export function buildLive(store, kids, now) {
  /** @type {{timers:any[], reminders:any[], due:string[], widget:any}} due: noch offene Medikamente. Gemeldete, die hier fehlen, räumt Android weg */
  const live = { timers: [], reminders: [], due: [], widget: null };
  for (const kid of kids) addKid(live, store, kid, now);
  const mine = kids.find((k) => k.child.id === store.child?.id);
  if (!mine) return live;
  live.widget = widgetOf(store, mine, now, kids.filter((k) => k !== mine).map((k) => `${k.child.name}: ${short(k.status, now, false)}`).join(', '));
  return live;
}

/** Timer und Erinnerungen eines Kindes. @param {{timers:any[], reminders:any[], due:string[]}} live @param {Store} store @param {Kid} kid @param {number} now */
function addKid(live, store, kid, now) {
  const { child, status } = kid;
  const s = store.settings;
  const running = store.runningSleep(child.id);
  const feed = store.runningFeed(child.id);
  const bySleep = s.remindSleep && wants(store, 'sleepFor', child, now);
  const m = status.model;
  if (running) {
    /** @type {any} */ let afterWake = null;
    if (bySleep) {
      // Für „Aufgewacht“ direkt in der Benachrichtigung: Android rechnet damit ab dem Moment des Tippens weiter.
      const half = Math.max(8, m.wake * 0.12);
      const pos = status.state === 'asleep' && status.night ? 'first' : 'middle';
      afterWake = {
        delay: Math.max(1, Math.round(m.wake * positionFactor(pos, m.weeks) - half - s.leadMin)) * MIN,
        title: `${child.name} wird bald müde`,
        text: `Das Schlaffenster beginnt in etwa ${s.leadMin} Minuten.`,
        nightFrom: m.bed - 45,
        nightTo: m.morning - 60,
      };
    }
    live.timers.push({ kind: 'sleep', id: running.id, child: child.id, title: `${child.name} schläft`, text: `Seit ${sinceText(running.start, now)}`, base: running.start, running: true, afterWake });
  }
  if (feed) {
    const t = sideTotals(feed, now);
    const open = feed.data.segments.find((/** @type {any} */ x) => x.end == null);
    live.timers.push({
      kind: 'breast', id: feed.id, child: child.id, title: `${child.name} trinkt`,
      text: open ? SIDE[/** @type {'L'|'R'} */ (open.side)] : 'Pause',
      base: open ? now - t.L - t.R : 0, running: !!open, side: open?.side ?? null,
    });
  }
  /** @param {string} key @param {number} at @param {string} title @param {string} text @param {string} [what] */
  const remind = (key, at, title, text, what = 'show') => { if (at > now - GRACE) live.reminders.push({ key, at, child: child.id, what, title, text }); };

  if (bySleep && status.state === 'awake') {
    remind(`sleep.${child.id}`, Math.round((status.next.from - s.leadMin * MIN) / MIN) * MIN,
      status.next.kind === 'night' ? `${child.name}: bald Zeit für die Nacht` : `${child.name} wird bald müde`,
      `Schlaffenster etwa ${clock(status.next.from)} bis ${clock(status.next.to)}`);
  }
  if (s.feedHours > 0 && !feed && wants(store, 'feedFor', child, now)) {
    // Auch Brei und Essen machen satt, ein probierter Löffel nicht
    const last = store.lastOf(child.id, [...FEEDS], (e) => e.data.amount !== 'taste');
    const at = last ? last.start + s.feedHours * HOUR : 0;
    if (last && (s.feedNight || !inNight(at, m.bed, m.morning))) remind(`feed.${child.id}`, at, `${child.name}: ${eatsMeals(child, now) ? 'Zeit für die nächste Mahlzeit?' : 'Zeit zum Trinken?'}`, `Die letzte Mahlzeit begann um ${clock(last.start)}.`, 'feed');
  }
  if (s.pottyHours > 0 && child.potty && status.state === 'awake') {
    const last = store.lastOf(child.id, ['diaper']);
    const at = Math.max(last?.start ?? 0, status.since) + s.pottyHours * HOUR;
    if (!inNight(at, m.bed, m.morning)) remind(`potty.${child.id}`, at, `${child.name}: aufs Töpfchen?`, last && last.start > status.since ? `Zuletzt war etwas um ${clock(last.start)}.` : `Wach seit ${clock(status.since)}.`, 'diaper');
  }
  // Nur die nächsten: Bei vollem Gefrierschrank wären es sonst Dutzende Wecker
  if (s.milkRemind) for (const w of warnings(store.milk(child.id), now).slice(0, 4)) {
    const first = w.list[0];
    remind(`milk.${child.id}.${startOfDay(w.at)}`, w.at, `${child.name}: Milch bald verbrauchen`, w.list.length === 1
      ? `${first.ml} ml${first.place === 'thawed' ? ', aufgetaut,' : ` im ${SHELF[first.place]}`} halten noch bis ${dayShort(first.until)}, ${clock(first.until)}.`
      : `${w.list.length} Portionen, zusammen ${totalMl(w.list)} ml. Die erste hält noch bis ${dayShort(first.until)}, ${clock(first.until)}.`, 'milk');
  }
  for (const plan of store.plans(child.id)) {
    const p = plan.data;
    const st = medState(plan, store.events, now);
    const due = st.due && s.medSkip[plan.id] !== st.due ? st.due : 0;
    const tag = `med.${plan.id}`;
    if (due) live.due.push(tag);
    if (p.mode !== 'daily' || p.remind === false) continue;
    // Gleich mehrere im Voraus: Diese Erinnerungen sollen auch kommen, wenn tagelang niemand die App öffnet
    for (const at of [...(due > now - GRACE ? [due] : []), ...st.ahead]) {
      live.reminders.push({
        key: `${tag}.${at}`, tag, at, child: child.id, what: 'health', title: `${child.name}: ${p.name}`,
        text: [p.dose, `geplant für ${clock(at)}`, st.last ? `zuletzt ${sinceText(st.last.start, now)}` : ''].filter(Boolean).join(', '),
        entry: { plan: plan.id, name: p.name, ...(p.dose ? { dose: p.dose } : {}) },
      });
    }
  }
  const care = store.care(child.id);
  for (const item of careItems(child)) {
    const planned = care.get(item.key)?.data.planned;
    if (careState(item, care.get(item.key), now) !== 'planned') continue;
    remind(`care.${item.key}.${child.id}`, eveOf(planned), `Morgen: ${item.title} für ${child.name}`, `Um ${clock(planned)}. Gelbes Heft, Impfpass und Versichertenkarte einpacken.`, 'health');
  }
  const long = s.remindLong ? longTimer(store, kid) : null;
  if (long) {
    const ran = duration(long.at - long.event.start);
    remind(`long.${child.id}`, long.at, long.kind === 'sleep' ? `Schläft ${child.name} noch?` : `Trinkt ${child.name} noch?`, `Der Timer läuft seit ${ran}. Vergessen zu beenden?`);
  }
}

/** Zustand in wenigen Worten, für Geschwister und Widget. @param {Status} st @param {number} now @param {boolean} [ticking] Dauer statt Uhrzeit, wo die Anzeige mitläuft */
export function short(st, now, ticking = true) {
  const since = st.state !== 'unknown' ? (ticking ? duration(now - st.since) : `seit ${sinceText(st.since, now)}`) : '';
  switch (st.state) {
    case 'asleep': return `schläft ${since}`;
    case 'nightwake': return `nachts wach ${since}`;
    case 'awake': return st.phase === 'before' || !ticking ? `wach, müde ${clock(st.next.from)}` : st.phase === 'open' ? 'jetzt müde' : `müde seit ${clock(st.next.from)}`;
    default: return 'noch kein Eintrag';
  }
}

/** Text für die Mitte des Tageskreises. @param {Status} st @param {number} now @returns {{top:string, big:string, sub:string, tone?:string}} */
export function statement(st, now) {
  switch (st.state) {
    case 'asleep':
      return { top: 'schläft seit', big: duration(now - st.since), sub: '' };
    case 'nightwake':
      return { top: 'nachts wach seit', big: duration(now - st.since), sub: 'leise, dunkel, zurück ins Bett' };
    case 'awake': {
      const range = `${clock(st.next.from)} bis ${clock(st.next.to)}`;
      const big = duration(now - st.since);
      if (st.phase === 'before') return { top: 'wach seit', big, sub: st.next.kind === 'night' ? `bettreif ${range}` : `müde ${range}` };
      if (st.phase === 'open') return { top: 'wach seit', big, sub: st.next.kind === 'night' ? `jetzt ins Bett, bis ${clock(st.next.to)}` : `jetzt hinlegen, bis ${clock(st.next.to)}`, tone: 'now' };
      return { top: 'wach seit', big, sub: `länger als sonst, müde ab ${clock(st.next.from)}`, tone: 'now' };
    }
    default:
      return { top: '', big: '', sub: '' };
  }
}
