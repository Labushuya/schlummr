// Was Android ohne geöffnete App wissen muss: laufende Timer, nächste Erinnerung, Text fürs Widget.

import { MIN, HOUR, clock, duration } from './time.js';
import { SIDE, brief } from './labels.js';
import { sideTotals, positionFactor } from './rhythm.js';

/** @typedef {import('./store.js').Store} Store */

/** So lange bleibt eine fällige Erinnerung gemeldet, damit ein verspäteter Android-Alarm nicht gelöscht wird. */
const GRACE = 15 * MIN;

/** @param {Store} store @param {import('./rhythm.js').Status|null} status @param {number} now */
export function buildLive(store, status, now) {
  const child = store.child;
  const s = store.settings;
  /** @type {any} */
  const live = { timers: [], reminders: [], afterWake: null, widget: null };
  if (!child || !status) return live;

  const sleep = store.runningSleep(child.id);
  const feed = store.runningFeed(child.id);
  if (sleep) {
    live.timers.push({ kind: 'sleep', id: sleep.id, title: `${child.name} schläft`, text: `Seit ${clock(sleep.start)}`, base: sleep.start, running: true });
    if (s.remindSleep) {
      const m = status.model;
      // Für „Aufgewacht“ direkt in der Benachrichtigung: Android rechnet damit ab dem Moment des Tippens weiter.
      const half = Math.max(8, m.wake * 0.12);
      const pos = 'state' in status && status.state === 'asleep' && status.night ? 'first' : 'middle';
      live.afterWake = {
        delay: Math.max(1, Math.round(m.wake * positionFactor(pos, m.weeks) - half - s.leadMin)) * MIN,
        title: `${child.name} wird bald müde`,
        text: `Das Schlaffenster beginnt in etwa ${s.leadMin} Minuten.`,
        nightFrom: m.bed - 45,
        nightTo: m.morning - 60,
      };
    }
  }
  if (feed) {
    const t = sideTotals(feed, now);
    const open = feed.data.segments.find((/** @type {any} */ x) => x.end == null);
    live.timers.push({
      kind: 'breast', id: feed.id, title: `${child.name} trinkt`,
      text: open ? SIDE[/** @type {'L'|'R'} */ (open.side)] : 'Pause',
      base: open ? now - t.L - t.R : 0, running: !!open, side: open?.side ?? null,
    });
  }

  if (s.remindSleep && status.state === 'awake') {
    const at = status.next.from - s.leadMin * MIN;
    if (at > now - GRACE) {
      const night = status.next.kind === 'night';
      live.reminders.push({
        id: 1, at: Math.round(at / MIN) * MIN,
        title: night ? 'Bald Zeit für die Nacht' : `${child.name} wird bald müde`,
        text: `Schlaffenster etwa ${clock(status.next.from)} bis ${clock(status.next.to)}`,
      });
    }
  }
  if (s.feedHours > 0) {
    const last = store.lastOf(child.id, ['breast', 'bottle']);
    if (last && !feed) {
      const at = last.start + s.feedHours * HOUR;
      if (at > now - GRACE) live.reminders.push({ id: 2, at, title: `${child.name}: Zeit zum Trinken?`, text: `Die letzte Mahlzeit begann um ${clock(last.start)}.` });
    }
  }

  const lastFeed = store.lastOf(child.id, ['breast', 'bottle', 'solid']);
  const last = store.lastTouched(child.id);
  const lastAt = last ? (last.type === 'sleep' && last.end != null ? last.end : last.start) : 0;
  live.widget = {
    title: sleep ? `${child.name} schläft` : status.state === 'awake' || status.state === 'nightwake' ? `${child.name} ist wach` : child.name,
    base: sleep ? sleep.start : 'since' in status ? status.since : 0,
    text: status.state === 'awake' ? `Müde etwa ${clock(status.next.from)} bis ${clock(status.next.to)}` : lastFeed ? `Zuletzt getrunken ${clock(lastFeed.start)}` : '',
    asleep: !!sleep,
    note: last && now - lastAt < 24 * HOUR ? `Zuletzt: ${brief(last)}, ${clock(lastAt)}` : '',
    child: child.id,
    name: child.name,
  };
  return live;
}

/** Text für die Mitte des Tageskreises. @param {import('./rhythm.js').Status} st @param {number} now @returns {{top:string, big:string, sub:string, tone?:string}} */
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
