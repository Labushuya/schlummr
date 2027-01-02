import { html, useState } from '../../vendor/preact-htm.js';
import { clock, stopwatch } from '../time.js';
import { sideTotals, suggestedSide } from '../rhythm.js';
import { MEAL, eatsMeals, foodName, mealAt } from '../food.js';
import { AMOUNT, BOTTLE, SIDE } from '../labels.js';
import { StockPick } from './milk.js';
import { haptic } from '../native.js';
import { Choice, Sheet, Stepper, useApp } from './common.js';
import { Glyph } from './icons.js';

/** Stillen: eine große Fläche je Seite, Tippen startet, wechselt oder pausiert. */
export function BreastSheet() {
  const { store, now, closeSheet, openSheet } = useApp();
  const id = store.child?.id ?? '';
  const feed = store.runningFeed(id);
  const next = suggestedSide(store.events, id);
  const t = feed ? sideTotals(feed, now) : { L: 0, R: 0 };
  const open = feed?.data.segments.find((/** @type {any} */ s) => s.end == null);
  const tap = (/** @type {'L'|'R'} */ side) => {
    haptic();
    if (open?.side === side && feed) store.pauseBreast(feed);
    else store.startBreast(id, side);
  };
  return html`<${Sheet} title="Stillen" tone="breast" onClose=${closeSheet}>
    <div class="sides">
      ${/** @type {const} */ (['L', 'R']).map((side) => html`<button class=${`side ${open?.side === side ? 'running' : ''} ${!feed && next === side ? 'next' : ''}`} onClick=${() => tap(side)}>
        <span>${SIDE[side]}</span>
        <b>${feed || t[side] ? stopwatch(t[side]) : html`<${Glyph} name="breast" size=${36} />`}</b>
        <small>${open?.side === side ? 'tippen für Pause' : feed ? (t[side] ? 'weiter' : 'Seite wechseln') : next === side ? 'jetzt dran' : 'starten'}</small>
      </button>`)}
    </div>
    ${feed ? html`<p class="quiet center">Begonnen um ${clock(feed.start)}${open ? '' : ', Pause'}</p>
        <button class="primary" data-tone="breast" onClick=${() => { store.finishBreast(feed); closeSheet(); }}>Fertig</button>
        <button class="link center-self" onClick=${() => { store.remove(feed.id); closeSheet(); }}>Verwerfen</button>`
      : html`<p class="quiet center">Der Timer läuft weiter, auch wenn die App zu ist.</p>
        <button class="link center-self" onClick=${() => openSheet({ kind: 'new', type: 'breast' })}>Ohne Timer eintragen</button>`}
  <//>`;
}

/** @param {{milk?:string}} p milk: Portion aus dem Vorrat */
export function BottleSheet({ milk }) {
  const { store, now, closeSheet } = useApp();
  const id = store.child?.id ?? '';
  const given = milk ? store.milk(id).find((p) => p.id === milk) : null;
  const [ml, setMl] = useState(given?.ml ?? store.settings.bottleMl);
  const [what, setWhat] = useState(given ? 'mumi' : store.settings.bottleKind);
  const [stock, setStock] = useState(given?.id ?? '');
  // Häufigste Mengen der letzten Zeit als Schnellwahl
  const usual = [...new Set([...store.events.filter((e) => e.type === 'bottle' && e.child === id).slice(-12).map((e) => e.data.ml), 60, 90, 120, 150])].slice(0, 5).sort((a, b) => a - b);
  const save = () => {
    haptic();
    const taken = what === 'mumi' && stock;
    store.add(id, 'bottle', now, now, { ml, what, ...(taken ? { milk: stock } : {}) });
    // Die Menge einer Portion ist nicht die übliche Menge
    store.set(taken ? { bottleKind: what } : { bottleMl: ml, bottleKind: what });
    closeSheet();
  };
  return html`<${Sheet} title="Flasche" tone="bottle" onClose=${closeSheet}>
    <${Stepper} label="Menge" value=${ml} step=${10} min=${5} max=${400} unit="ml" onChange=${setMl} />
    <div class="pills spread">${usual.map((u) => html`<button class=${u === ml ? 'on' : ''} onClick=${() => setMl(u)}>${u}</button>`)}</div>
    <${Choice} label="Inhalt" value=${what} onChange=${setWhat} options=${Object.entries(BOTTLE)} />
    ${what === 'mumi' ? html`<${StockPick} value=${stock} onPick=${(/** @type {any} */ p) => { setStock(p?.id ?? ''); if (p) setMl(p.ml); }} />` : null}
    <button class="primary" data-tone="bottle" onClick=${save}>${ml} ml eintragen</button>
  <//>`;
}

/** Brei, und für größere Kinder richtige Mahlzeiten. */
export function SolidSheet() {
  const { store, now, closeSheet } = useApp();
  const child = store.child;
  const id = child?.id ?? '';
  const meals = !!child && eatsMeals(child, now);
  const [meal, setMeal] = useState(() => mealAt(store.events, id, now));
  const [food, setFood] = useState('');
  const [amount, setAmount] = useState('some');
  // Zuletzt gegessen, bei Mahlzeiten zuerst, was es sonst um diese Zeit gibt
  const eaten = store.events.filter((e) => e.type === 'solid' && e.child === id && e.data.food).reverse();
  const same = (/** @type {any} */ e) => meals && e.data.meal === meal;
  const recent = [...new Set([...eaten.filter(same), ...eaten.filter((e) => !same(e))].map((e) => e.data.food))].slice(0, 6);
  const save = () => {
    haptic();
    store.add(id, 'solid', now, now, { food: food.trim(), amount, ...(meals ? { meal } : {}) });
    closeSheet();
  };
  return html`<${Sheet} title=${child ? foodName(child, now) : 'Brei'} tone="solid" onClose=${closeSheet}>
    ${meals ? html`<${Choice} label="Mahlzeit" value=${meal} onChange=${setMeal} options=${Object.entries(MEAL)} />` : null}
    <label class="field"><span>Was gab es?</span><input type="text" value=${food} placeholder=${meals ? 'zum Beispiel Nudeln' : 'zum Beispiel Karotte'} maxlength="80" onInput=${(/** @type {any} */ e) => setFood(e.target.value)} /></label>
    ${recent.length ? html`<div class="pills">${recent.map((f) => html`<button class=${f === food ? 'on' : ''} onClick=${() => setFood(f)}>${f}</button>`)}</div>` : null}
    <${Choice} label="Menge" value=${amount} onChange=${setAmount} options=${Object.entries(AMOUNT)} />
    <button class="primary" data-tone="solid" onClick=${save}>Eintragen</button>
  <//>`;
}
