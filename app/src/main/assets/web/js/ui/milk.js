// Milchvorrat: abgepumpte Portionen im Kühlschrank und im Gefrierer. Die Regeln dazu stehen in ../milk.js

import { html, useState } from '../../vendor/preact-htm.js';
import { DAY, MIN, clock, dayShort, startOfDay, addDays } from '../time.js';
import { KEEPS, SHELF, totalMl } from '../milk.js';
import { haptic } from '../native.js';
import { Choice, Sheet, Stepper, useApp } from './common.js';
import { Badge, Icon } from './icons.js';
import { TimeField } from './time-input.js';

/** @typedef {import('../milk.js').Portion} Portion */

/** „heute, 14:10“, „morgen, 14:10“, „Mo., 14:10“ oder „Mo., 4. Jan.“ @param {number} t @param {number} now */
function until(t, now) {
  const d = startOfDay(t);
  const today = startOfDay(now);
  if (d === today) return `heute, ${clock(t)}`;
  if (d === startOfDay(addDays(today, 1))) return `morgen, ${clock(t)}`;
  return t - now < 6 * DAY && t > now ? `${dayShort(t).split(',')[0]}, ${clock(t)}` : dayShort(t);
}
/** @param {Portion} p @param {number} now */
export const keepLine = (p, now) => (p.until <= now ? `abgelaufen ${until(p.until, now)}` : `bis ${until(p.until, now)}`);

/** @param {{p:Portion}} p */
function PortionRow({ p }) {
  const { now, openSheet } = useApp();
  const soon = p.until - now < DAY;
  return html`<li><button class="event" onClick=${() => openSheet({ kind: 'portion', id: p.id })}><${Badge} tone="milk" outline=${p.place === 'freezer' || p.place === 'icebox'} />
    <span class="event-main"><span class="event-text"><span>${p.ml} ml</span><small>abgepumpt ${until(p.pumped, now).replace(/^heute, /, 'heute um ')}</small></span>
      <span class=${`event-when ${soon ? 'hot' : ''}`}><small>${keepLine(p, now)}</small></span></span></button></li>`;
}

/** Alles, was da ist, nach Platz. */
export function MilkSheet() {
  const { store, now, closeSheet, openSheet } = useApp();
  const child = store.child;
  if (!child) return null;
  const list = store.milk(child.id);
  const shelves = /** @type {import('../milk.js').Shelf[]} */ (['thawed', 'fridge', 'icebox', 'freezer']).map((key) => ({ key, mine: list.filter((p) => p.place === key) })).filter((x) => x.mine.length);
  return html`<${Sheet} title="Milchvorrat" tone="milk" onClose=${closeSheet}>
    ${list.length ? html`<p class="big-info">${totalMl(list).toLocaleString('de-DE')} ml in ${list.length} ${list.length === 1 ? 'Portion' : 'Portionen'}</p>` : html`<p class="quiet">Noch nichts eingelagert. Beim Abpumpen kannst du gleich angeben, wohin die Milch kommt.</p>`}
    ${shelves.map(({ key, mine }) => html`<section key=${key}><div class="head-row"><h3>${SHELF[key]}</h3><span class="quiet small">${totalMl(mine).toLocaleString('de-DE')} ml</span></div>
      <ul class="events">${mine.map((p) => html`<${PortionRow} key=${p.id} p=${p} />`)}</ul></section>`)}
    <div class="two"><button class="secondary" onClick=${() => openSheet({ kind: 'new', type: 'pump' })}>Abpumpen eintragen</button>
      <button class="secondary" onClick=${() => openSheet({ kind: 'portion' })}>Portion dazulegen</button></div>
    <p class="quiet small">Gerechnet wird mit ${KEEPS.fridge}n bei höchstens 5 °C im Kühlschrank, ${KEEPS.icebox} im Gefrierfach, ${KEEPS.freezer}n im Tiefkühler bei −18 °C und ${KEEPS.thawed} nach dem Auftauen. Das gilt für gesunde, reif geborene Babys. Für kranke oder zu früh geborene fragt eure Klinik.</p>
  <//>`;
}

/** Eine Portion: anlegen, umräumen, verbrauchen. @param {{id?:string}} props */
export function PortionSheet({ id }) {
  const { store, now, closeSheet, openSheet, toast } = useApp();
  const child = store.child;
  const p = id && child ? store.milk(child.id).find((x) => x.id === id) : null;
  const [ml, setMl] = useState(p?.ml ?? 100);
  const [count, setCount] = useState(1);
  const [place, setPlace] = useState(/** @type {import('../milk.js').Shelf} */ ('fridge'));
  const [at, setAt] = useState(Math.floor(now / MIN) * MIN);
  if (!child || (id && !p)) return null;
  const rec = id ? store.records.get(id) : null;
  const change = (/** @type {any} */ data, /** @type {string} */ text) => {
    haptic();
    const before = rec.data;
    store.update(rec.id, { data: { ...before, ...data } });
    closeSheet();
    toast({ text, actions: [{ label: 'Rückgängig', run: () => store.update(rec.id, { data: before }) }] });
  };
  if (!p) {
    const save = () => {
      haptic();
      for (let i = 0; i < count; i++) store.add(child.id, 'milk', at, at, { ml, place, at });
      closeSheet();
    };
    return html`<${Sheet} title="Portion dazulegen" tone="milk" onClose=${closeSheet}>
      <${Stepper} label="Menge" value=${ml} step=${10} min=${5} max=${500} unit="ml" onChange=${setMl} />
      <div class="field"><span>Wie viele davon?</span><${Stepper} label="Anzahl" value=${count} step=${1} min=${1} max=${20} unit=${count === 1 ? 'Portion' : 'Portionen'} onChange=${setCount} /></div>
      <${Choice} label="Platz" value=${place} onChange=${setPlace} options=${[['fridge', SHELF.fridge], ['icebox', SHELF.icebox], ['freezer', SHELF.freezer]]} />
      <${TimeField} label=${place === 'fridge' ? 'Abgepumpt' : 'Eingefroren'} value=${at} now=${now} onChange=${setAt} />
      ${at > now + MIN ? html`<p class="note" role="alert">Der Zeitpunkt liegt in der Zukunft.</p>` : null}
      <button class="primary" data-tone="milk" disabled=${at > now + MIN} onClick=${save}>Dazulegen</button>
    <//>`;
  }
  const frozen = p.place === 'freezer' || p.place === 'icebox';
  const over = p.until <= now;
  return html`<${Sheet} title=${`${p.ml} ml, ${SHELF[p.place]}`} tone="milk" onClose=${closeSheet}>
    <dl class="facts">${[['Abgepumpt', until(p.pumped, now)], ...(p.place === 'fridge' ? [] : [[frozen ? 'Eingefroren' : 'Aufgetaut', until(p.at, now)]]), [`Hält etwa ${KEEPS[p.place]}`, keepLine(p, now)]].map(([t, d]) => html`<div><dt>${t}</dt><dd>${d}</dd></div>`)}</dl>
    ${over ? html`<p class="note" role="alert">Diese Portion liegt über der empfohlenen Zeit. Im Zweifel lieber wegschütten.</p>` : null}
    <${Stepper} label="Menge" value=${ml} step=${10} min=${5} max=${500} unit="ml" onChange=${setMl} />
    ${ml !== p.ml ? html`<button class="secondary" onClick=${() => change({ ml }, 'Menge geändert')}>Menge speichern</button>` : null}
    ${frozen ? html`<button class="primary" data-tone="milk" onClick=${() => change({ place: 'thawed', at: now }, 'Aufgetaut, hält 24 Stunden')}>Auftauen</button>` : null}
    <button class=${frozen || over ? 'secondary' : 'primary'} data-tone="milk" onClick=${() => openSheet({ kind: 'bottle', milk: p.id })}>Füttern</button>
    ${p.place === 'fridge' && !over ? html`<div class="two"><button class="secondary" onClick=${() => change({ place: 'icebox', at: now }, 'Ins Gefrierfach gelegt')}>Ins Gefrierfach</button>
      <button class="secondary" onClick=${() => change({ place: 'freezer', at: now }, 'In den Tiefkühler gelegt')}>In den Tiefkühler</button></div>` : null}
    ${p.place === 'thawed' ? html`<p class="quiet small">Aufgetaute Milch nicht wieder einfrieren. Im Wasserbad auf höchstens 37 °C erwärmen, nicht in der Mikrowelle.</p>` : null}
    <div class="links"><button class="link" onClick=${() => change({ waste: now }, 'Weggeschüttet')}>Weggeschüttet</button>
      <button class="link" onClick=${() => { store.remove(p.id); closeSheet(); toast({ text: 'Portion gelöscht', actions: [{ label: 'Rückgängig', run: () => store.update(p.id, { deleted: false }) }] }); }}>Falsch eingetragen, löschen</button></div>
  <//>`;
}

/** Stand des Vorrats auf der Startseite, sobald es einen gibt. */
export function MilkCard() {
  const { store, now, openSheet } = useApp();
  const list = store.child ? store.milk(store.child.id) : [];
  if (!list.length) return null;
  const over = list.filter((p) => p.until <= now).length;
  const next = list.find((p) => p.until > now);
  return html`<section class="card" aria-label="Milchvorrat"><button class="last-main" onClick=${() => openSheet({ kind: 'milk' })}><${Badge} tone="milk" />
    <span><b>Milchvorrat, ${totalMl(list).toLocaleString('de-DE')} ml</b><small class=${over || (next && next.until - now < DAY) ? 'now' : ''}>${[over ? `${over} ${over === 1 ? 'Portion' : 'Portionen'} abgelaufen` : '', next ? `${over ? 'danach' : 'zuerst'} ${next.ml} ml ${keepLine(next, now)}` : ''].filter(Boolean).join(', ')}</small></span><${Icon} name="next" size=${20} /></button></section>`;
}

/** Auswahl aus dem Vorrat in der Flasche. @param {{value:string, onPick:(p:Portion|null)=>void}} p */
export function StockPick({ value, onPick }) {
  const { store, now } = useApp();
  const list = store.child ? store.milk(store.child.id) : [];
  // Erst was sich gleich füttern lässt, dann Gefrorenes, Abgelaufenes zuletzt
  const rank = (/** @type {Portion} */ p) => (p.until <= now ? 2 : p.place === 'thawed' || p.place === 'fridge' ? 0 : 1);
  const order = [...list].sort((a, b) => rank(a) - rank(b));
  const chosen = list.find((p) => p.id === value);
  if (!list.length) return null;
  return html`<div class="field"><span>Aus dem Vorrat?</span><div class="pills stock" role="radiogroup" aria-label="Aus dem Vorrat">
    <button role="radio" aria-checked=${!chosen} class=${chosen ? '' : 'on'} onClick=${() => onPick(null)}>Frisch</button>
    ${order.filter((p, i) => i < 4 || p === chosen).map((p) => html`<button role="radio" aria-checked=${p === chosen} class=${p === chosen ? 'on' : ''} onClick=${() => onPick(p)}><span>${p.ml} ml<small>${SHELF[p.place]}, ${keepLine(p, now)}</small></span></button>`)}</div></div>`;
}
