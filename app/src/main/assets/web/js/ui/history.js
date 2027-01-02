import { html, useState } from '../../vendor/preact-htm.js';
import { addDays, dayName, duration, startOfDay } from '../time.js';
import { dayStats } from '../rhythm.js';
import { Choice, EventRow, useApp } from './common.js';
import { Icon } from './icons.js';

/** @type {Record<string, string[]>} */
const FILTER = { all: ['sleep', 'breast', 'bottle', 'solid', 'diaper', 'wake', 'pump', 'growth', 'temp', 'med', 'care', 'tooth', 'milestone'], sleep: ['sleep', 'wake'], feed: ['breast', 'bottle', 'solid'], diaper: ['diaper'], health: ['temp', 'med', 'growth', 'care', 'tooth', 'milestone'] };

export function History() {
  const { store, status, now, openSheet } = useApp();
  const [filter, setFilter] = useState('all');
  const [days, setDays] = useState(7);
  const child = store.child;
  if (!child) return null;
  const list = store.events.filter((e) => e.child === child.id && FILTER[filter].includes(e.type)).reverse();
  /** @type {Map<number, any[]>} */
  const groups = new Map();
  for (const e of list) {
    const d = startOfDay(e.start);
    if (!groups.has(d)) groups.set(d, []);
    groups.get(d)?.push(e);
  }
  const limit = startOfDay(addDays(now, -days + 1));
  const shown = [...groups].filter(([d]) => d >= limit);
  return html`<main class="page">
    <div class="head-row big"><h1>Verlauf</h1><button class="link" onClick=${() => openSheet({ kind: 'pick' })}><${Icon} name="plus" size=${18} />Nachtragen</button></div>
    <${Choice} label="Filter" value=${filter} onChange=${setFilter} options=${[['all', 'Alles'], ['sleep', 'Schlaf'], ['feed', 'Mahlzeiten'], ['diaper', 'Windeln'], ['health', 'Gesundheit']]} />
    ${shown.length === 0 ? html`<p class="quiet empty">In diesem Zeitraum ist nichts eingetragen. Vergessenes lässt sich oben nachtragen.</p>` : null}
    ${shown.map(([d, es]) => {
      const s = dayStats(child, store.events, d, now, status.model);
      return html`<section key=${d}><div class="head-row"><h2>${dayName(d, now)}</h2><span class="quiet small">${duration(s.sleepDay + s.sleepNight)} Schlaf, ${[s.feeds || !s.solids ? `${s.feeds}-\u2060mal getrunken` : '', s.solids ? `${s.solids}-\u2060mal gegessen` : ''].filter(Boolean).join(', ')}, ${s.wet} klein, ${s.dirty} groß${s.potty ? `, ${s.potty}-\u2060mal Töpfchen` : ''}</span></div>
        <ul class="events">${es.map((e) => html`<${EventRow} key=${e.id} e=${e} />`)}</ul></section>`;
    })}
    ${[...groups.keys()].some((d) => d < limit) ? html`<button class="link center-self" onClick=${() => setDays(days + 14)}>Ältere Tage laden</button>` : null}
  </main>`;
}
