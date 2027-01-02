import { html, useMemo } from '../../vendor/preact-htm.js';
import { HOUR, MIN, atMinute, addDays, clock, duration, startOfDay } from '../time.js';
import { isNightSleep, planDay } from '../rhythm.js';
import { AHEAD, BACK, BADGE_R, BADGE_SIZE, C, R0, R1, SIZE, angleOf, polar, span, spread } from '../dial.js';
import { statement } from '../live.js';
import { haptic } from '../native.js';
import { describe, toneOf, glyphOf, useApp } from './common.js';
import { Icon, glyphShape } from './icons.js';

const PHASE = { active: 'unruhiger Schlaf', light: 'leichter Schlaf', quiet: 'tiefer Schlaf' };

/** @param {{x:number, y:number, size:number, name:string}} p */
const At = ({ x, y, size, name }) => html`<g transform=${`translate(${(x - size / 2).toFixed(2)} ${(y - size / 2).toFixed(2)}) scale(${(size / 24).toFixed(4)})`} fill="currentColor">${glyphShape(name)}</g>`;

/** Der Tag als Kreis: innen der Schlaf, außen Trinken und Windeln, in der Mitte das Jetzt. */
export function Ring() {
  const { store, status, now, openSheet } = useApp();
  const child = store.child;
  const minute = Math.floor(now / MIN);
  const from = now - BACK;
  const to = now + AHEAD;

  const v = useMemo(() => {
    if (!child) return null;
    const mine = store.events.filter((e) => e.child === child.id);
    const sleeps = mine.filter((e) => e.type === 'sleep' && (e.end ?? now) > from).map((e) => ({ e, a: Math.max(from, e.start), b: Math.max(e.end ?? now, e.start + MIN), night: isNightSleep(e, status.model.bed, status.model.morning, now) }));
    const plan = planDay(status, now).map((p) => ({ ...p, a: p.running ? now : p.from, b: Math.min(to - 5 * MIN, p.to ?? to) })).filter((p) => p.b - p.a > 3 * MIN && p.a < to);
    const marks = spread(mine.filter((e) => ['breast', 'bottle', 'solid', 'diaper'].includes(e.type) && e.start > from && e.start <= now), from, now - 25 * MIN);
    return { sleeps, plan, marks };
  }, [store.version, minute, child?.id]);
  if (!child || !v) return null;

  // Nachtanteil der Bahn
  const bed = atMinute(startOfDay(now), status.model.bed);
  const dawn = atMinute(addDays(startOfDay(now), 1), status.model.morning);
  const win = status.state === 'awake' && status.next.to > now ? status.next : null;
  const nowA = angleOf(now);
  const open = (/** @type {any} */ e) => () => openSheet({ kind: 'edit', id: e.id });

  return html`<div class="ring">
    <svg viewBox=${`0 0 ${SIZE} ${SIZE}`} role="group" aria-label="Die letzten 15 und die nächsten 9 Stunden als Kreis">
      <circle class="track" cx=${C} cy=${C} r=${(R0 + R1) / 2} stroke-width=${R1 - R0} />
      <path class="track-night" d=${span(bed, dawn, R0, R1, 0)} />
      ${Array.from({ length: 24 }, (_, h) => { const a = ((h - 12) / 24) * 2 * Math.PI; const [x, y] = polar(a, R0 - 8); return h % 6 === 0 ? null : html`<circle class="tick" cx=${x} cy=${y} r="1.1" />`; })}
      ${[[12, 0], [18, 0], [0, 0], [6, 0]].map(([h]) => { const [x, y] = polar(((h - 12) / 24) * 2 * Math.PI, R0 - 12); return html`<text class="hour" x=${x} y=${y + 4} text-anchor="middle">${h}</text>`; })}
      ${win ? html`<path class="window" d=${span(Math.max(now, win.from), win.to, R0 - 3, R1 + 3, 9)} />` : null}
      ${v.plan.map((p) => html`<g class=${`plan ${p.kind}`}><path d=${span(p.a, p.b, R0 + 2, R1 - 2)} /></g>`)}
      ${v.sleeps.map(({ e, a, b, night }) => {
        const mid = polar(angleOf((a + b) / 2), (R0 + R1) / 2);
        return html`<g key=${e.id} class=${`slept ${night ? 'night' : 'nap'} ${e.end == null ? 'live' : ''}`} role="button" aria-label=${`${describe(e, now).title}, ${describe(e, now).when}`} onClick=${open(e)}>
          <path d=${span(a, b, R0, R1)} />${b - a > 38 * MIN ? html`<${At} x=${mid[0]} y=${mid[1]} size=${17} name="sleep" />` : null}</g>`;
      })}
      ${v.marks.map(({ item: e, at }) => {
        const tone = toneOf(e);
        const a = angleOf(at);
        const [x, y] = polar(a, BADGE_R);
        const [x1, y1] = polar(angleOf(e.start), R1 + 1);
        const [x2, y2] = polar(a, BADGE_R - BADGE_SIZE);
        return html`<g key=${e.id} class="mark" data-tone=${tone} role="button" aria-label=${`${describe(e, now).title}, ${clock(e.start)}`} onClick=${open(e)}>
          <line x1=${x1} y1=${y1} x2=${x2} y2=${y2} />
          <circle class="hit" cx=${x} cy=${y} r="16" />
          <circle class="disc" cx=${x} cy=${y} r=${BADGE_SIZE} />
          ${tone === 'both' ? html`<path class="half" d=${`M${x} ${y - BADGE_SIZE}A${BADGE_SIZE} ${BADGE_SIZE} 0 0 0 ${x} ${y + BADGE_SIZE}Z`} />` : null}
          <${At} x=${x} y=${y} size=${15.5} name=${glyphOf(tone)} /></g>`;
      })}
      ${(() => { const [x1, y1] = polar(nowA, R0 - 6); const [x2, y2] = polar(nowA, R1 + 6); const [x, y] = polar(nowA, R1 + 11); return html`<g class="hand"><line x1=${x1} y1=${y1} x2=${x2} y2=${y2} /><circle cx=${x} cy=${y} r="5.5" /></g>`; })()}
    </svg>
    <${Center} />
  </div>`;
}

/** Ganz am Anfang fehlt der Bezugspunkt für die Vorhersage. */
export function WakeCard() {
  const { store, status, now, openSheet } = useApp();
  if (status.state !== 'unknown') return null;
  const mark = (/** @type {number} */ min) => store.add(store.child?.id ?? '', 'wake', now - min * MIN, now - min * MIN);
  return html`<section class="last wake"><h2>Seit wann ist ${store.child?.name} wach?</h2>
    <div class="chips"><button onClick=${() => mark(0)}>gerade</button><button onClick=${() => mark(30)}>30 min</button><button onClick=${() => mark(60)}>1 h</button><button onClick=${() => openSheet({ kind: 'new', type: 'wake' })}>Uhrzeit</button></div></section>`;
}

/** Mitte des Kreises: Zustand in einem Blick und die wichtigste Taste. Ihr Auge zeigt, was gerade ist: zu beim Schlafen, offen beim Wachsein. Was der Tipp einträgt, steht daneben. */
function Center() {
  const { store, status, now } = useApp();
  const id = store.child?.id ?? '';
  const asleep = status.state === 'asleep';
  const say = statement(status, now);
  const press = () => {
    haptic();
    if (asleep) store.stopSleep(id);
    else store.startSleep(id);
  };
  if (status.state === 'unknown') {
    return html`<div class="ring-center"><p>Noch nichts eingetragen</p>
      <button class="main-btn" onClick=${press}><${Icon} name="wake" size=${24} />Schläft ein</button></div>`;
  }
  return html`<div class="ring-center" aria-live="polite">
    <p>${say.top}</p>
    <h1>${say.big}</h1>
    <p class=${`sub ${say.tone ?? ''}`}>${asleep && status.cycle ? `${PHASE[/** @type {'quiet'} */ (status.cycle.phase)]} bis ${clock(status.cycle.phaseEnd)}` : say.sub}</p>
    <button class=${`main-btn ${asleep ? 'awake' : ''}`} onClick=${press}><${Icon} name=${asleep ? 'sleep' : 'wake'} size=${24} />${asleep ? 'Aufgewacht' : 'Schläft ein'}</button>
  </div>`;
}

/** Der laufende Zyklus als Welle mit Position. @param {{width:number}} p */
export function CycleWave({ width }) {
  const { status, now } = useApp();
  const c = status.cycle;
  const h = 62;
  const start = c.cycleEnd - c.length;
  const nodes = [{ f: 0, d: 0.05 }];
  let f = 0;
  for (const p of c.phases) {
    nodes.push({ f: f + p.share / 2, d: p.depth });
    f += p.share;
  }
  nodes.push({ f: 1, d: 0.05 });
  const depth = (/** @type {number} */ q) => {
    const i = Math.max(1, nodes.findIndex((n) => n.f >= q));
    const a = nodes[i - 1];
    const b = nodes[i];
    const k = (q - a.f) / (b.f - a.f || 1);
    return a.d + (b.d - a.d) * k * k * (3 - 2 * k);
  };
  const y = (/** @type {number} */ d) => 7 + d * (h - 16);
  const N = 60;
  const line = Array.from({ length: N + 1 }, (_, i) => `${i ? 'L' : 'M'}${((i / N) * width).toFixed(1)} ${y(depth(i / N)).toFixed(1)}`).join('');
  const q = Math.min(1, (now - start) / c.length);
  return html`<svg width=${width} height=${h} aria-hidden="true"><path class="wave-fill" d=${`${line}L${width} 0L0 0Z`} /><path class="wave" d=${line} /><circle class="wave-dot" cx=${q * width} cy=${y(depth(q))} r="7" /></svg>`;
}
export { HOUR, duration };
