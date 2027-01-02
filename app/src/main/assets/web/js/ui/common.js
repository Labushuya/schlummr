import { html, createContext, useContext, useEffect, useRef, useState } from '../../vendor/preact-htm.js';
import { clock, dateOf, dayName, duration, startOfDay, MIN } from '../time.js';
import { AMOUNT, BOTTLE, PUMP, STOOL, TEXTURE, careTitle, cm, kg } from '../labels.js';
import { solidName } from '../food.js';
import { outName, placeOf } from '../potty.js';
import { stepTitle, toothName } from '../develop.js';
import { degrees, partName, planText } from '../health.js';
import { sideTotals } from '../rhythm.js';
import { Badge, Icon } from './icons.js';

/** @type {any} */
export const Ctx = createContext(null);
/** @returns {{store: import('../store.js').Store, now:number, status:any, kids:import('../live.js').Kid[], openSheet:(s:any)=>void, closeSheet:()=>void, go:(tab:string, part?:string)=>void, part:string, toast:(t:any)=>void, updater:any}} */
export const useApp = () => useContext(Ctx);

/** Blatt von unten. @param {any} p */
export function Sheet({ title, tone = null, children, onClose }) {
  const ref = useRef(/** @type {any} */ (null));
  useEffect(() => {
    const prev = document.activeElement;
    ref.current?.focus();
    return () => /** @type {any} */ (prev)?.focus?.();
  }, []);
  return html`<div class="scrim" onClick=${(/** @type {any} */ e) => e.target === e.currentTarget && onClose()}>
    <section class="sheet" role="dialog" aria-modal="true" aria-label=${title} tabindex="-1" ref=${ref}
      onKeyDown=${(/** @type {any} */ e) => e.key === 'Escape' && onClose()}>
      <header class="sheet-head">${tone ? html`<${Badge} tone=${tone} size=${38} />` : null}<h2>${title}</h2><button class="round" onClick=${onClose} aria-label="Schließen"><${Icon} name="close" /></button></header>
      <div class="sheet-body">${children}</div>
    </section>
  </div>`;
}

/** Auswahl nebeneinander. @param {{options:[any,any][], value:any, onChange:(v:any)=>void, label:string, pairs?:boolean}} p pairs: lange Namen zu zweit je Zeile */
export const Choice = ({ options, value, onChange, label, pairs = false }) => html`<div class=${`choice ${pairs ? 'pairs' : ''}`} role="radiogroup" aria-label=${label}>
  ${options.map(([v, text]) => html`<button role="radio" aria-checked=${v === value} class=${v === value ? 'on' : ''} onClick=${() => onChange(v)}>${text}</button>`)}
</div>`;

/** Zahl mit großen Plus-/Minus-Tasten. @param {{value:number, step:number, min:number, max:number, unit:string, onChange:(v:number)=>void, label:string, show?:(v:number)=>string}} p */
export function Stepper({ value, step, min, max, unit, onChange, label, show = String }) {
  const set = (/** @type {number} */ v) => onChange(Math.min(max, Math.max(min, v)));
  return html`<div class="stepper" role="group" aria-label=${label}>
    <button onClick=${() => set(value - step)} aria-label=${`${show(step)} ${unit} weniger`}>−</button>
    <output><b>${show(value)}</b> ${unit}</output>
    <button onClick=${() => set(value + step)} aria-label=${`${show(step)} ${unit} mehr`}>+</button>
  </div>`;
}

/** Schalter. @param {{on:boolean, onChange:(v:boolean)=>void, label:string, hint?:string}} p */
export const Switch = ({ on, onChange, label, hint }) => html`<label class="switch">
  <span>${label}${hint ? html`<small>${hint}</small>` : null}</span>
  <input type="checkbox" role="switch" checked=${on} onChange=${(/** @type {any} */ e) => onChange(e.target.checked)} />
</label>`;

/** Farbe und Zeichen eines Eintrags, überall gleich. @param {import('../rhythm.js').Event} e */
export function toneOf(e) {
  if (e.type === 'plan') return 'med';
  if (e.type === 'diaper') return e.data.wet && e.data.dirty ? 'both' : e.data.dirty ? 'dirty' : e.data.wet ? 'wet' : placeOf(e) === 'potty' ? 'potty' : 'dry';
  return e.type;
}
/** @param {string} tone */
export const glyphOf = (tone) => (tone === 'both' ? 'dirty' : tone);

/** Einheitliche Beschreibung eines Eintrags. @param {import('../rhythm.js').Event} e @param {number} now */
export function describe(e, now) {
  const tone = toneOf(e);
  const base = { tone, glyph: glyphOf(tone), when: clock(e.start), detail: '' };
  switch (e.type) {
    case 'sleep':
      return { ...base, title: e.end == null ? 'Schläft' : `Schlaf, ${duration(e.end - e.start)}`, when: e.end == null ? `seit ${clock(e.start)}` : `${clock(e.start)} bis ${clock(e.end)}` };
    case 'breast': {
      const t = sideTotals(e, now);
      const parts = [];
      if (t.L >= 30_000) parts.push(`links ${Math.max(1, Math.round(t.L / MIN))} min`);
      if (t.R >= 30_000) parts.push(`rechts ${Math.max(1, Math.round(t.R / MIN))} min`);
      return { ...base, title: 'Gestillt', detail: parts.join(', ') };
    }
    case 'bottle':
      return { ...base, title: `Flasche, ${e.data.ml} ml`, detail: BOTTLE[e.data.what] ?? '' };
    case 'solid':
      return { ...base, title: [solidName(e), e.data.food].filter(Boolean).join(', '), detail: AMOUNT[e.data.amount] ?? '' };
    case 'diaper':
      return { ...base, title: outName(e), detail: [e.data.color && STOOL[e.data.color]?.name, e.data.texture && TEXTURE[e.data.texture]].filter(Boolean).join(', ') };
    case 'pump':
      return { ...base, title: `Abgepumpt, ${e.data.ml} ml`, detail: PUMP[e.data.side] ?? '' };
    case 'growth':
      return { ...base, title: [e.data.g && kg(e.data.g), e.data.mm && cm(e.data.mm)].filter(Boolean).join(', ') || 'Gemessen', detail: e.data.head ? `Kopfumfang ${cm(e.data.head)}` : '' };
    case 'temp':
      return { ...base, title: degrees(e.data.c), detail: { po: 'im Po', ear: 'im Ohr', head: 'an der Stirn', arm: 'unter der Achsel' }[/** @type {'po'} */ (e.data.site)] ?? '' };
    case 'med':
      return { ...base, title: e.data.name || 'Medikament', detail: e.data.dose ?? '' };
    case 'plan':
      return { ...base, title: /** @type {any} */ (e).data.name, detail: planText(/** @type {any} */ (e).data) };
    case 'care':
      return { ...base, title: careTitle(e), when: '', detail: e.data.done ? (e.data.got ?? []).map(partName).join(', ') : e.data.planned ? `Termin am ${dateOf(e.data.planned)}, ${clock(e.data.planned)}` : e.data.skip ? 'Nicht vorgesehen' : '' };
    case 'tooth':
      return { ...base, title: 'Neuer Zahn', when: '', detail: toothName(e.data.tooth) };
    case 'milestone':
      return { ...base, title: stepTitle(e), when: '', detail: 'Meilenstein' };
    default:
      return { ...base, title: 'Aufgewacht' };
  }
}

/** Uhrzeit, bei älteren Einträgen mit Tag davor. @param {import('../rhythm.js').Event} e @param {number} now */
export function whenLong(e, now) {
  const { when } = describe(e, now);
  const at = e.end ?? (e.type === 'sleep' || e.type === 'breast' ? now : e.start);
  return at < startOfDay(now) || !when ? [dayName(at, now), when].filter(Boolean).join(', ') : when;
}

/** @param {import('../store.js').Store} store @param {string} [id] */
export const phoneName = (store, id) => (id === store.settings.deviceId ? 'Dieses Handy' : store.settings.devices.find((d) => d.id === id)?.name || 'Anderes Handy');
/** Name des anderen Handys, wenn der Eintrag von dort kommt. @param {import('../store.js').Store} store @param {any} e */
export const fromOther = (store, e) => (e.by && e.by !== store.settings.deviceId ? store.settings.devices.find((d) => d.id === e.by)?.name ?? '' : '');

/** @param {{e:import('../rhythm.js').Event, ago?:boolean}} p */
export function EventRow({ e, ago = false }) {
  const { store, now, openSheet } = useApp();
  const d = describe(e, now);
  const who = fromOther(store, e);
  const small = [d.detail, e.note].filter(Boolean).join('. ');
  return html`<li><button class="event" onClick=${() => openSheet({ kind: 'edit', id: e.id })}>
    <${Badge} tone=${d.tone} name=${d.glyph} />
    <span class="event-main"><span class="event-text"><span>${d.title}</span>${small ? html`<small>${small}</small>` : null}${who ? html`<small class="who-by"><${Icon} name="phone" size=${14} />${who}</small>` : null}</span>
    <span class="event-when">${d.when}${ago && d.when && now - e.start < 86_400_000 ? html`<small>${now - (e.end ?? e.start) < MIN ? 'gerade' : `vor ${duration(now - (e.end ?? e.start))}`}</small>` : null}</span></span>
  </button></li>`;
}

/** Breite eines Elements beobachten. @returns {[any, number]} */
export function useWidth() {
  const ref = useRef(/** @type {any} */ (null));
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const o = new ResizeObserver(([x]) => setW(Math.round(x.contentRect.width)));
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return [ref, w];
}
