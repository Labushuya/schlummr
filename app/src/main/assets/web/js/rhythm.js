// Rhythmus-Engine: Alter -> Richtwerte -> gelernte Werte -> Prognose.
// Reine Funktionen ohne DOM und ohne Speicher, damit alles testbar bleibt.
// Herkunft der Zahlen: docs/QUELLEN.md

import { placeOf } from './potty.js';
import { MIN, HOUR, DAY, WEEK, startOfDay, addDays, atMinute, minuteOfDay, fromIsoDate, calendarDays } from './time.js';

/**
 * @typedef {{id:string, kind:'child', name:string, birth:string, due?:string|null,
 *   bedtime?:number|null, morning?:number|null, palette?:'violett'|'pflaume', food?:'brei'|'essen'|null, potty?:boolean, updatedAt:number, deleted?:boolean}} Child
 * @typedef {{side:'L'|'R', start:number, end:number|null}} Segment
 * @typedef {{id:string, kind:'event', child:string, type:'sleep'|'breast'|'bottle'|'solid'|'diaper'|'wake'|'pump'|'growth'|'temp'|'med'|'care'|'plan'|'milk'|'tooth'|'milestone',
 *   start:number, end:number|null, data:any, note?:string, by?:string, updatedAt:number, deleted?:boolean}} Event
 */

// ---------------------------------------------------------------- Alter

/** Ab so vielen Wochen zu früh wird mit korrigiertem Alter gerechnet. */
const PRETERM_WEEKS = 3;
/** Bis zu diesem Alter wird korrigiert. */
const CORRECT_UNTIL_WEEKS = 104;

/** @param {Child} child @param {number} at */
export function ageOf(child, at) {
  const birth = fromIsoDate(child.birth);
  const days = calendarDays(birth, at);
  let corrected = days;
  let isCorrected = false;
  if (child.due) {
    const early = calendarDays(birth, fromIsoDate(child.due));
    if (early >= PRETERM_WEEKS * 7 && days < CORRECT_UNTIL_WEEKS * 7) {
      corrected = days - early;
      isCorrected = true;
    }
  }
  return { days, weeks: days / 7, rhythmWeeks: Math.max(0, corrected / 7), isCorrected, unborn: days < 0 };
}

/** Vollendete Lebensmonate. @param {Child} child @param {number} at */
export function monthsOf(child, at) {
  const b = new Date(fromIsoDate(child.birth));
  const n = new Date(at);
  const months = (n.getFullYear() - b.getFullYear()) * 12 + n.getMonth() - b.getMonth();
  // Am 31. geboren: In kürzeren Monaten ist der letzte Tag der Monatstag
  const due = Math.min(b.getDate(), new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate());
  return n.getDate() < due ? months - 1 : months;
}

/** @param {Child} child @param {number} at */
export function ageLabel(child, at) {
  const { days } = ageOf(child, at);
  const w = (/** @type {number} */ n) => `${n} ${n === 1 ? 'Woche' : 'Wochen'}`;
  const d = (/** @type {number} */ n) => `${n} ${n === 1 ? 'Tag' : 'Tage'}`;
  if (days < 0) {
    const n = -days;
    return n >= 14 ? `noch ${w(Math.floor(n / 7))}` : `noch ${d(n)}`;
  }
  if (days < 7) return d(days);
  if (days < 26 * 7) {
    const r = days % 7;
    return r ? `${w(Math.floor(days / 7))}, ${d(r)}` : w(days / 7);
  }
  const months = monthsOf(child, at);
  if (months < 24) return `${months} Monate`;
  const y = Math.floor(months / 12);
  const m = months % 12;
  return m ? `${y} Jahre, ${m} ${m === 1 ? 'Monat' : 'Monate'}` : `${y} Jahre`;
}

// ---------------------------------------------------------------- Richtwerte

/**
 * Stützstellen in Wochen; dazwischen wird linear interpoliert.
 * wake: Wachphase in Minuten [von, bis]
 * nap:  typische Dauer eines Nickerchens in Minuten
 * cycle: Länge eines Schlafzyklus in Minuten
 * active: Anteil aktiver Schlaf (REM) am Zyklus
 * bed: übliche Zeit für den Nachtschlaf in Tagesminuten
 */
const ANCHORS = [
  { w: 0, wake: [30, 45], nap: 75, cycle: 50, active: 0.5, bed: 1320 },
  { w: 3, wake: [30, 60], nap: 72, cycle: 50, active: 0.5, bed: 1305 },
  { w: 5.5, wake: [45, 75], nap: 70, cycle: 50, active: 0.49, bed: 1275 },
  { w: 8, wake: [60, 90], nap: 68, cycle: 51, active: 0.47, bed: 1245 },
  { w: 11.5, wake: [75, 105], nap: 65, cycle: 52, active: 0.43, bed: 1215 },
  { w: 15, wake: [80, 120], nap: 63, cycle: 53, active: 0.4, bed: 1200 },
  { w: 19.5, wake: [90, 135], nap: 63, cycle: 54, active: 0.37, bed: 1185 },
  { w: 24, wake: [120, 150], nap: 66, cycle: 55, active: 0.34, bed: 1170 },
  { w: 28, wake: [150, 180], nap: 70, cycle: 56, active: 0.33, bed: 1170 },
  { w: 35, wake: [150, 205], nap: 80, cycle: 57, active: 0.32, bed: 1170 },
  { w: 41, wake: [165, 225], nap: 80, cycle: 58, active: 0.31, bed: 1170 },
  { w: 52, wake: [190, 240], nap: 75, cycle: 60, active: 0.3, bed: 1170 },
  { w: 63, wake: [210, 270], nap: 90, cycle: 62, active: 0.29, bed: 1170 },
  { w: 78, wake: [250, 350], nap: 115, cycle: 65, active: 0.27, bed: 1175 },
  { w: 104, wake: [300, 360], nap: 105, cycle: 70, active: 0.25, bed: 1185 },
  { w: 156, wake: [330, 420], nap: 90, cycle: 78, active: 0.24, bed: 1200 },
];

/** Nickerchen pro Tag [von, bis] bis zur angegebenen Woche; null = noch kein Muster. */
const NAPS = [
  { until: 4, naps: null },
  { until: 8.7, naps: [4, 6] },
  { until: 13, naps: [4, 5] },
  { until: 17.4, naps: [3, 5] },
  { until: 21.7, naps: [3, 4] },
  { until: 26, naps: [3, 3] },
  { until: 34.8, naps: [2, 3] },
  { until: 56.5, naps: [2, 2] },
  { until: 82.6, naps: [1, 2] },
  { until: 104.4, naps: [1, 1] },
  { until: Infinity, naps: [0, 1] },
];

/** Empfohlene Schlafdauer pro 24 h in Stunden. */
const TOTAL = [
  { until: 17.4, hours: [14, 17] },
  { until: 52.2, hours: [12, 16] },
  { until: 156.5, hours: [11, 14] },
  { until: Infinity, hours: [10, 13] },
];

/** @param {number} a @param {number} b @param {number} f */
const mix = (a, b, f) => a + (b - a) * f;

/** Richtwerte für ein (ggf. korrigiertes) Alter in Wochen. @param {number} weeks */
export function normsAt(weeks) {
  const w = Math.max(0, weeks);
  let i = ANCHORS.findIndex((a) => a.w > w);
  if (i === -1) i = ANCHORS.length;
  const a = ANCHORS[Math.max(0, i - 1)];
  const b = ANCHORS[Math.min(ANCHORS.length - 1, i)];
  const f = b.w === a.w ? 0 : (w - a.w) / (b.w - a.w);
  const naps = NAPS.find((n) => w < n.until)?.naps ?? null;
  const total = /** @type {number[]} */ (TOTAL.find((n) => w < n.until)?.hours);
  return {
    weeks: w,
    wakeLo: mix(a.wake[0], b.wake[0], f),
    wakeHi: mix(a.wake[1], b.wake[1], f),
    wake: mix((a.wake[0] + a.wake[1]) / 2, (b.wake[0] + b.wake[1]) / 2, f),
    nap: mix(a.nap, b.nap, f),
    cycle: mix(a.cycle, b.cycle, f),
    active: mix(a.active, b.active, f),
    bed: Math.round(mix(a.bed, b.bed, f)),
    naps,
    totalLo: total[0],
    totalHi: total[1],
  };
}

/** Grobe Entwicklungsabschnitte für den Text im Rhythmus-Bereich. @param {number} weeks */
export function stageAt(weeks) {
  const stages = [6, 13, 26, 39, 56, 82];
  const i = stages.findIndex((s) => weeks < s);
  return i === -1 ? stages.length : i;
}

// ---------------------------------------------------------------- Zyklen

/**
 * Phasen eines Zyklus als Anteile. Bis etwa zum dritten Monat schlafen Babys über den
 * aktiven Schlaf ein, danach zunehmend über leichten und ruhigen Schlaf.
 * @param {number} weeks
 * @returns {{key:'active'|'light'|'quiet', share:number, depth:number}[]}
 */
export function phasesAt(weeks) {
  const { active } = normsAt(weeks);
  if (weeks < 13) {
    return [
      { key: 'active', share: active, depth: 0.3 },
      { key: 'quiet', share: 1 - active - 0.06, depth: 1 },
      { key: 'light', share: 0.06, depth: 0.12 },
    ];
  }
  const light1 = 0.14;
  const light2 = 0.1;
  return [
    { key: 'light', share: light1, depth: 0.45 },
    { key: 'quiet', share: 1 - active - light1 - light2, depth: 1 },
    { key: 'light', share: light2, depth: 0.5 },
    { key: 'active', share: active, depth: 0.25 },
  ];
}

/** Wo im Zyklus steckt ein Schlaf gerade (Modellwert)? @param {number} weeks @param {number} start @param {number} at */
export function cycleAt(weeks, start, at) {
  const len = normsAt(weeks).cycle * MIN;
  const elapsed = Math.max(0, at - start);
  const index = Math.floor(elapsed / len);
  const phases = phasesAt(weeks);
  let t = start + index * len;
  let phase = phases[phases.length - 1];
  let phaseEnd = t + len;
  for (const p of phases) {
    const end = t + p.share * len;
    if (at < end) {
      phase = p;
      phaseEnd = end;
      break;
    }
    t = end;
  }
  // Erster Übergang in den ruhigen Schlaf: meist der leichteste Moment zum Ablegen.
  let q = start;
  for (const p of phases) {
    if (p.key === 'quiet') break;
    q += p.share * len;
  }
  return { number: index + 1, length: len, phase: phase.key, phaseEnd, cycleEnd: start + (index + 1) * len, settledAt: q, phases };
}

// ---------------------------------------------------------------- Tag und Nacht

/** @param {Child} child */
export const morningOf = (child) => child.morning ?? 390; // 06:30

/** Liegt der Zeitpunkt in der Nacht? @param {number} t @param {number} bed @param {number} morning */
export function inNight(t, bed, morning) {
  const m = minuteOfDay(t);
  return m >= bed - 45 || m < morning - 60;
}

/**
 * Nachtschlaf oder Nickerchen?
 * @param {Event} s @param {number} bed @param {number} morning @param {number} now
 */
export function isNightSleep(s, bed, morning, now) {
  if (inNight(s.start, bed, morning)) return true;
  const end = s.end ?? now;
  const dur = end - s.start;
  if (dur < 3 * HOUR) return false;
  const nightStart = atMinute(s.start, bed);
  const nightEnd = atMinute(addDays(s.start, 1), morning);
  const overlap = Math.min(end, nightEnd) - Math.max(s.start, nightStart);
  return overlap > dur / 2;
}

// ---------------------------------------------------------------- Lernen

/** Beginnt mit diesem Schlaf die Nacht? @param {Event[]} list nach Beginn sortiert @param {number} i @param {number} bed @param {number} morning @param {number} now */
function firstOfNight(list, i, bed, morning, now) {
  const before = list[i - 1];
  return !before || before.end == null || list[i].start - before.end > 4 * HOUR || !isNightSleep(before, bed, morning, now);
}

/** Gewichteter Median. @param {{v:number,w:number}[]} xs */
export function weightedMedian(xs) {
  const s = [...xs].sort((a, b) => a.v - b.v);
  const half = s.reduce((n, x) => n + x.w, 0) / 2;
  let acc = 0;
  for (const x of s) {
    acc += x.w;
    if (acc >= half) return x.v;
  }
  return s.length ? s[s.length - 1].v : NaN;
}

/** Erste Wachphase am Tag ist meist kürzer, die letzte vor der Nacht länger. */
const POSITION = { first: 0.9, middle: 1, last: 1.12 };
/** @param {'first'|'middle'|'last'} pos @param {number} weeks */
export const positionFactor = (pos, weeks) => (weeks < 12 ? 1 : POSITION[pos]);

/** @param {number} x @param {number} lo @param {number} hi */
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/** @param {Event[]} events @param {string} childId */
export function sleepsOf(events, childId) {
  return events
    .filter((e) => e.type === 'sleep' && e.child === childId && !e.deleted)
    .sort((a, b) => a.start - b.start);
}

/**
 * Leitet aus den letzten 14 Tagen ab, wie dieses Kind vom Richtwert abweicht.
 * Gelernt wird das Verhältnis zum Altersrichtwert, damit Gelerntes mitwächst.
 * @param {Child} child @param {Event[]} events @param {number} now
 */
export function learn(child, events, now) {
  const morning = morningOf(child);
  const { rhythmWeeks } = ageOf(child, now);
  const norms = normsAt(rhythmWeeks);
  const from = now - 14 * DAY;
  const list = sleepsOf(events, child.id).filter((s) => s.start >= from);

  // Bettzeit: erster Nachtschlaf je Abend
  let bed = child.bedtime ?? norms.bed;
  /** @type {{v:number,w:number}[]} */
  const beds = [];
  if (child.bedtime == null) {
    /** @type {Map<number, number>} */
    const perEvening = new Map();
    for (const s of list) {
      const m = minuteOfDay(s.start);
      if (m < 17 * 60 + 30) continue;
      if (!isNightSleep(s, norms.bed, morning, now)) continue;
      const key = startOfDay(s.start);
      if (!perEvening.has(key)) perEvening.set(key, m);
    }
    for (const [d, m] of perEvening) beds.push({ v: m, w: 0.5 ** ((now - d) / (5 * DAY)) });
    if (beds.length >= 2) {
      const trust = beds.length / (beds.length + 3);
      bed = Math.round(mix(norms.bed, weightedMedian(beds), trust));
    }
  }

  /** @type {{v:number,w:number}[]} */ const wakes = [];
  /** @type {{v:number,w:number}[]} */ const naps = [];
  /** @type {{v:number,w:number}[]} */ const dawns = [];
  /** Wie lange ein Stück Nachtschlaf dauert: das erste am Abend und die danach. @type {{first:{v:number,w:number}[], later:{v:number,w:number}[]}} */
  const stretches = { first: [], later: [] };
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (s.end == null) continue;
    const ageThen = ageOf(child, s.start).rhythmWeeks;
    const then = normsAt(ageThen);
    const weight = 0.5 ** ((now - s.start) / (4 * DAY));
    const night = isNightSleep(s, bed, morning, now);
    if (!night) {
      const r = (s.end - s.start) / MIN / then.nap;
      if (r > 0.1 && r < 3.2) naps.push({ v: r, w: weight });
    }
    const next = list[i + 1];
    if (night) {
      stretches[firstOfNight(list, i, bed, morning, now) ? 'first' : 'later'].push({ v: (s.end - s.start) / MIN, w: weight });
      const m = minuteOfDay(s.end);
      if (m > morning - 120 && m < morning + 180 && (!next || next.start - s.end > 4 * HOUR || !isNightSleep(next, bed, morning, now))) dawns.push({ v: m, w: weight });
    }
    if (!next) continue;
    const gap = (next.start - s.end) / MIN;
    if (gap < 12 || gap > then.wakeHi * 2.2) continue; // kurz aufgewacht bzw. vermutlich nicht eingetragen
    const nextNight = isNightSleep(next, bed, morning, now);
    if (inNight(s.end, bed, morning) && nextNight) continue; // Wachphase in der Nacht
    const pos = nextNight ? 'last' : night ? 'first' : 'middle';
    wakes.push({ v: gap / positionFactor(pos, ageThen) / then.wake, w: weight });
  }

  /** @param {{v:number,w:number}[]} xs @param {number} k */
  const ratio = (xs, k) => {
    if (xs.length < 3) return 1;
    const trust = xs.length / (xs.length + k);
    return clamp(mix(1, weightedMedian(xs), trust), 0.6, 1.6);
  };
  /** Mittlere Dauer, erst ab drei Nächten. @param {{v:number,w:number}[]} xs */
  const typical = (xs) => (xs.length < 3 ? null : weightedMedian(xs));
  const wakeRatio = ratio(wakes, 6);
  const napRatio = ratio(naps, 5);
  return {
    norms,
    weeks: rhythmWeeks,
    bed,
    morning,
    // Wann die Nacht wirklich endet. Eine eingestellte Zeit gilt wie eingestellt.
    dawn: child.morning == null && dawns.length >= 2 ? Math.round(mix(morning, weightedMedian(dawns), dawns.length / (dawns.length + 3))) : morning,
    stretch: { first: typical(stretches.first), later: typical(stretches.later) },
    wake: norms.wake * wakeRatio,
    nap: clamp(norms.nap * napRatio, 25, 180),
    wakeSamples: wakes.length,
    napSamples: naps.length,
    ownWake: wakes.length >= 3 ? weightedMedian(wakes) * norms.wake : null,
    ownNap: naps.length >= 3 ? weightedMedian(naps) * norms.nap : null,
  };
}
/** @typedef {ReturnType<typeof learn>} Model */

// ---------------------------------------------------------------- Zustand und Prognose

/** Letzter bekannter Moment des Aufwachens. @param {Event[]} events @param {string} childId @param {number} now */
export function lastWake(events, childId, now) {
  /** @type {{at:number, sleep:Event|null}|null} */
  let best = null;
  for (const e of events) {
    if (e.child !== childId || e.deleted) continue;
    const at = e.type === 'sleep' ? e.end : e.type === 'wake' ? e.start : null;
    if (at == null || at > now + MIN) continue;
    if (!best || at > best.at) best = { at, sleep: e.type === 'sleep' ? e : null };
  }
  return best;
}

/** @param {number} center @param {number} wake Minuten */
function windowAround(center, wake) {
  const half = Math.max(8, wake * 0.12) * MIN;
  return { from: center - half, to: center + half };
}

/**
 * Nächste Bettzeit ab t. @param {number} t @param {Model} m
 */
export function nextBedtime(t, m) {
  const today = atMinute(t, m.bed);
  // Kurz nach Mitternacht gehört man noch zum Vorabend.
  return minuteOfDay(t) < m.morning - 60 ? atMinute(addDays(t, -1), m.bed) : today;
}

/**
 * Prognose für eine Wachphase, die bei `wakeAt` begann.
 * @param {Model} m @param {number} wakeAt @param {'first'|'middle'} pos @param {number|null} prevNapMs
 * @returns {{kind:'nap'|'night', at:number, from:number, to:number, wake:number}}
 */
export function nextSleep(m, wakeAt, pos, prevNapMs) {
  // Nach einem Mini-Nickerchen (weniger als drei Viertel eines Zyklus) wird das Kind eher früher müde.
  const short = prevNapMs != null && prevNapMs < 0.75 * m.norms.cycle * MIN ? 0.85 : 1;
  const wake = m.wake * short;
  const at = wakeAt + wake * positionFactor(pos, m.weeks) * MIN;
  const bed = nextBedtime(wakeAt, m);
  if (at >= bed - 0.5 * wake * MIN) {
    const natural = wakeAt + wake * positionFactor('last', m.weeks) * MIN;
    const nightAt = clamp(natural, Math.max(wakeAt + 0.6 * wake * MIN, bed - 40 * MIN), Math.max(bed + 45 * MIN, wakeAt + 0.6 * wake * MIN));
    return { kind: 'night', at: nightAt, ...windowAround(nightAt, wake), wake };
  }
  return { kind: 'nap', at, ...windowAround(at, wake), wake };
}

/**
 * Alles, was die Oberfläche über „jetzt“ wissen muss.
 * @param {Child} child @param {Event[]} events @param {number} now
 */
export function statusOf(child, events, now) {
  const model = learn(child, events, now);
  const sleeps = sleepsOf(events, child.id);
  const running = sleeps.filter((s) => s.end == null).at(-1) ?? null;
  if (running) {
    const night = isNightSleep(running, model.bed, model.morning, now);
    return { state: /** @type {const} */ ('asleep'), model, sleep: running, night, since: running.start, cycle: cycleAt(model.weeks, running.start, now) };
  }
  const wake = lastWake(events, child.id, now);
  if (!wake || now - wake.at > 16 * HOUR) return { state: /** @type {const} */ ('unknown'), model };
  const prevNight = !wake.sleep || isNightSleep(wake.sleep, model.bed, model.morning, now);
  // Nachts wach: letzter Schlaf war Nachtschlaf und es ist noch Nacht.
  if (wake.sleep && prevNight && inNight(now, model.bed, model.morning) && inNight(wake.at, model.bed, model.morning)) {
    return { state: /** @type {const} */ ('nightwake'), model, since: wake.at };
  }
  const prevNap = wake.sleep && !prevNight && wake.sleep.end != null ? wake.sleep.end - wake.sleep.start : null;
  const next = nextSleep(model, wake.at, prevNight ? 'first' : 'middle', prevNap);
  const phase = now < next.from ? 'before' : now <= next.to ? 'open' : 'over';
  return { state: /** @type {const} */ ('awake'), model, since: wake.at, next, phase };
}
/** @typedef {ReturnType<typeof statusOf>} Status */

/**
 * Wann wacht das Kind vermutlich auf? Beim Nickerchen nach üblicher Dauer. In der Nacht nach der üblichen Länge eines
 * Schlafstücks, höchstens bis zum üblichen Morgen. Ohne Eintragungen vom nächtlichen Wachwerden bleibt der Morgen.
 * @param {Child} child @param {Event[]} events @param {Status} status @param {number} now
 * @returns {{at:number, dawn:number|null}} dawn: Ende der Nacht, am Tag null
 */
export function wakeForecast(child, events, status, now) {
  const m = status.model;
  const since = status.state === 'asleep' ? status.since : now;
  if (status.state !== 'nightwake' && !(status.state === 'asleep' && status.night)) return { at: since + m.nap * MIN, dawn: null };
  const today = atMinute(since, m.dawn);
  const dawn = today > since + 30 * MIN ? today : atMinute(addDays(since, 1), m.dawn);
  if (status.state !== 'asleep') return { at: dawn, dawn };
  const list = sleepsOf(events, child.id);
  const i = list.findIndex((s) => s.id === status.sleep.id);
  const usual = m.stretch[firstOfNight(list, i, m.bed, m.morning, now) ? 'first' : 'later'];
  const at = usual ? since + usual * MIN : dawn;
  return { at: at > dawn - 45 * MIN ? dawn : at, dawn };
}

/**
 * Plan bis zum Nachtschlaf: vermutete Nickerchen und Bettzeit.
 * @param {Status} status @param {number} now
 * @returns {{kind:'nap'|'night', from:number, to:number|null, running?:boolean}[]}
 */
export function planDay(status, now) {
  const m = status.model;
  /** @type {{kind:'nap'|'night', from:number, to:number|null, running?:boolean}[]} */
  const out = [];
  /** @type {number} */ let wakeAt;
  /** @type {'first'|'middle'} */ let pos = 'middle';
  /** @type {number|null} */ let prevNap = null;
  if (status.state === 'asleep') {
    if (status.night) return [{ kind: 'night', from: status.since, to: null, running: true }];
    const end = Math.max(status.since + m.nap * MIN, now + 5 * MIN);
    out.push({ kind: 'nap', from: status.since, to: end, running: true });
    wakeAt = end;
  } else if (status.state === 'awake') {
    wakeAt = status.since;
  } else return [];

  for (let i = 0; i < 12; i++) {
    let n = i === 0 && status.state === 'awake' ? status.next : nextSleep(m, wakeAt, pos, prevNap);
    let at = n.at;
    if (i === 0 && status.state === 'awake' && at < now) at = now + 5 * MIN; // überfällig: ab jetzt weiterrechnen
    if (n.kind === 'night') {
      out.push({ kind: 'night', from: at, to: null });
      break;
    }
    const bed = nextBedtime(wakeAt, m);
    const latestEnd = bed - 0.65 * m.wake * MIN;
    let end = at + m.nap * MIN;
    if (end > latestEnd) end = latestEnd;
    if (end - at < 20 * MIN) {
      // Für ein weiteres Nickerchen bleibt keine Zeit mehr: etwas früher in die Nacht.
      out.push({ kind: 'night', from: Math.max(at, bed - 45 * MIN), to: null });
      break;
    }
    out.push({ kind: 'nap', from: at, to: end });
    prevNap = null;
    pos = 'middle';
    wakeAt = end;
  }
  return out;
}

// ---------------------------------------------------------------- Auswertung

/**
 * Kennzahlen pro Kalendertag.
 * @param {Child} child @param {Event[]} events @param {number} day Tagesbeginn @param {number} now @param {Model} model
 */
export function dayStats(child, events, day, now, model) {
  const end = startOfDay(addDays(day, 1));
  /** @type {{a:number,b:number,night:boolean}[]} */
  const spans = [];
  const r = { day, sleepDay: 0, sleepNight: 0, naps: 0, longest: 0, feeds: 0, breast: 0, left: 0, right: 0, bottles: 0, ml: 0, solids: 0, wet: 0, dirty: 0, diapers: 0, potty: 0, missed: 0, filled: 0, outs: 0, pumps: 0, pumped: 0, spans };
  /** @type {Event[]} */ const sleeps = [];
  for (const e of events) {
    // Geht die Uhr des anderen Handys vor, ist sein Eintrag noch nicht passiert
    if (e.child !== child.id || e.deleted || e.start > now + MIN) continue;
    if (e.type === 'sleep') {
      if (e.start < end && (e.end ?? now) > day) sleeps.push(e);
      continue;
    }
    if (e.start < day || e.start >= end) continue;
    if (e.type === 'breast') {
      r.feeds++;
      r.breast++;
      const s = sideTotals(e, now);
      r.left += s.L;
      r.right += s.R;
    } else if (e.type === 'bottle') {
      r.feeds++;
      r.bottles++;
      r.ml += e.data.ml || 0;
    } else if (e.type === 'solid') {
      r.solids++;
    } else if (e.type === 'pump') {
      r.pumps++;
      r.pumped += e.data.ml || 0;
    } else if (e.type === 'diaper') {
      // Klein und Groß zählen überall, Windeln nur, wenn es eine war. Im Töpfchen, daneben, volle Windel: nur mit Ergebnis
      const place = placeOf(e);
      const any = e.data.wet || e.data.dirty;
      r.outs++;
      if (place === 'diaper') r.diapers++;
      if (any) r[place === 'diaper' ? 'filled' : place]++;
      if (e.data.wet) r.wet++;
      if (e.data.dirty) r.dirty++;
    }
  }
  // Haben zwei Handys denselben Schlaf eingetragen, zählt die gemeinsame Zeit nur einmal
  let upTo = day;
  for (const e of sleeps.sort((x, y) => x.start - y.start)) {
    const a = Math.max(upTo, e.start);
    const b = Math.min(end, e.end ?? now, now);
    r.longest = Math.max(r.longest, (e.end ?? now) - e.start);
    if (b <= a) continue;
    const night = isNightSleep(e, model.bed, model.morning, now);
    if (night) r.sleepNight += b - a;
    else {
      r.sleepDay += b - a;
      if (e.start >= upTo) r.naps++;
    }
    r.spans.push({ a, b, night });
    upTo = b;
  }
  return r;
}
/** @typedef {ReturnType<typeof dayStats>} DayStats */

/** Was an einem Tag dasteht. Ein Tag ohne Schlafeintrag heißt nicht, dass das Kind nicht geschlafen hat. @type {Record<'sleep'|'food'|'diaper', (d:DayStats)=>boolean>} */
const NOTED = { sleep: (d) => d.sleepDay + d.sleepNight > 0, food: (d) => d.feeds + d.solids > 0, diaper: (d) => d.outs > 0 };
const DAILY = ['sleep', 'breast', 'bottle', 'solid', 'diaper'];

/**
 * Durchschnitt je Tag, überall gleich gerechnet: Auswertung, Bericht und Widget. Der laufende Tag und der erste Tag mit
 * Einträgen sind angefangen und zählen nicht, ebenso Tage, an denen von dieser Art nichts eingetragen ist.
 * @param {DayStats[]} days @param {Event[]} events @param {string} child @param {number} now
 */
export function averages(days, events, child, now) {
  const today = startOfDay(now);
  const begun = events.reduce((t, e) => (e.child === child && !e.deleted && DAILY.includes(e.type) ? Math.min(t, e.start) : t), Infinity);
  const full = days.filter((d) => d.day < today && d.day > startOfDay(Math.min(begun, now)));
  return {
    /** @param {'sleep'|'food'|'diaper'} kind @param {(d:DayStats)=>number} value @returns {number|null} */
    mean(kind, value) {
      const on = full.filter(NOTED[kind]);
      return on.length ? on.reduce((a, d) => a + value(d), 0) / on.length : null;
    },
    /** Ganze Tage, an denen überhaupt etwas steht */
    full: full.filter((d) => NOTED.sleep(d) || NOTED.food(d) || NOTED.diaper(d)),
  };
}
/** Steht an diesem Tag etwas? @param {DayStats} d */
export const noted = (d) => NOTED.sleep(d) || NOTED.food(d) || NOTED.diaper(d);

/** Stillzeit je Seite in ms. @param {Event} e @param {number} now */
export function sideTotals(e, now) {
  const t = { L: 0, R: 0 };
  for (const s of /** @type {Segment[]} */ (e.data.segments ?? [])) t[s.side] += Math.max(0, (s.end ?? now) - s.start);
  return t;
}

/** Welche Seite ist als Nächstes dran? Die, mit der zuletzt nicht begonnen bzw. weniger getrunken wurde.
 * @param {Event[]} events @param {string} childId @returns {'L'|'R'|null} */
export function suggestedSide(events, childId) {
  const last = events
    .filter((e) => e.type === 'breast' && e.child === childId && !e.deleted && e.end != null)
    .sort((a, b) => b.start - a.start)[0];
  const segs = /** @type {Segment[]} */ (last?.data.segments ?? []);
  if (!segs.length) return null;
  return segs[segs.length - 1].side === 'L' ? 'R' : 'L';
}

/** Zähler der letzten 24 Stunden. @param {Event[]} events @param {string} childId @param {number} now */
export function last24h(events, childId, now) {
  const r = { feeds: 0, solids: 0, wet: 0, dirty: 0, sleep: 0 };
  const from = now - DAY;
  let upTo = from;
  for (const e of [...events].sort((a, b) => a.start - b.start)) {
    if (e.child !== childId || e.deleted) continue;
    if (e.type === 'sleep') {
      const end = Math.min(now, e.end ?? now);
      r.sleep += Math.max(0, end - Math.max(upTo, e.start));
      upTo = Math.max(upTo, end);
    }
    if (e.start < from || e.start > now) continue;
    if (e.type === 'breast' || e.type === 'bottle') r.feeds++;
    if (e.type === 'solid') r.solids++;
    if (e.type === 'diaper') {
      if (e.data.wet) r.wet++;
      if (e.data.dirty) r.dirty++;
    }
  }
  return r;
}

export { WEEK };
