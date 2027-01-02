// Entwicklung: Zähne und Meilensteine, im Bereich „Gesundheit“. Die App hält fest und bewertet nicht.

import { html, useState } from '../../vendor/preact-htm.js';
import { atMinute, dateOf, fromIsoDate, toIsoDate } from '../time.js';
import { ageLabel } from '../rhythm.js';
import { LOWER, STEPS, TEETH, UPPER, stepTitle, stepWhen, toothKind, toothName, toothWhen } from '../develop.js';
import { haptic } from '../native.js';
import { Sheet, useApp, useWidth } from './common.js';
import { Badge, Icon } from './icons.js';

/** Ein Tag ohne Uhrzeit: heute jetzt, sonst mittags. @param {string} iso @param {number} now */
const noon = (iso, now) => (iso === toIsoDate(now) ? now : atMinute(fromIsoDate(iso), 12 * 60));
/** @param {string} day @param {any} child @param {number} now */
const dayError = (day, child, now) => (!day ? 'Bitte einen Tag eintragen.' : fromIsoDate(day) > now ? 'Der Tag liegt in der Zukunft.' : fromIsoDate(day) < fromIsoDate(child.birth) ? 'Der Tag liegt vor der Geburt.' : '');

// ---------------------------------------------------------------- Zähne

/** Breite je Zahnart: Schneidezähne schmal, Backenzähne breit. */
const WIDE = [0, 1, 0.9, 1, 1.25, 1.35];

/** Beide Zahnreihen von vorn. Jeder Zahn ist eine Taste. @param {{teeth:Map<string, any>}} p */
function Jaw({ teeth }) {
  const { openSheet } = useApp();
  const [box, width] = useWidth();
  const w = Math.min(width, 420);
  // Zähne entlang eines flachen Bogens, zu den Seiten hin etwas kleiner und höher
  const row = (/** @type {string[]} */ codes, /** @type {1|-1} */ up) => {
    const gap = 3;
    const unit = (w - gap * 9) / codes.reduce((a, c) => a + WIDE[toothKind(c)], 0);
    const high = Math.max(46, w * 0.17);
    let x = 0;
    return codes.map((code, i) => {
      const k = toothKind(code);
      const wide = unit * WIDE[k];
      const bend = ((i - 4.5) / 4.5) ** 2 * w * 0.07;
      const at = { x, y: up > 0 ? 8 + w * 0.07 - bend : bend + high + w * 0.07 + 42, wide, high: high - bend * 0.25 };
      x += wide + gap;
      return { code, k, ...at, out: teeth.has(code), up };
    });
  };
  const all = [...row(UPPER, 1), ...row(LOWER, -1)];
  const height = Math.max(0, ...all.map((t) => t.y + t.high)) + 8;
  /** Krone mit runder Kaufläche, oben zeigt sie nach unten. @param {any} t */
  const shape = (t) => {
    const r = Math.min(t.wide * 0.42, t.high * 0.3);
    const q = Math.min(t.wide * 0.3, 7);
    const [a, b] = t.up > 0 ? [t.y, t.y + t.high] : [t.y + t.high, t.y];
    const s = t.up;
    return `M${t.x + q} ${a}H${t.x + t.wide - q}Q${t.x + t.wide} ${a} ${t.x + t.wide} ${a + q * s}V${b - r * s}Q${t.x + t.wide} ${b} ${t.x + t.wide - r} ${b}H${t.x + r}Q${t.x} ${b} ${t.x} ${b - r * s}V${a + q * s}Q${t.x} ${a} ${t.x + q} ${a}Z`;
  };
  return html`<div class="jaw" ref=${box}>${w ? html`<svg width=${w} height=${height} role="group" aria-label="Milchzähne">
    ${all.map((t) => html`<path class=${`tooth ${t.out ? 'out' : ''}`} d=${shape(t)} role="button" tabindex="0" aria-pressed=${t.out} aria-label=${`${toothName(t.code)}${t.out ? ', durchgebrochen' : ''}`}
      onClick=${() => openSheet({ kind: 'tooth', code: t.code })} onKeyDown=${(/** @type {any} */ e) => (e.key === 'Enter' || e.key === ' ') && openSheet({ kind: 'tooth', code: t.code })} />`)}
    <text class="axis" x="0" y=${height / 2 + 1}>rechts</text><text class="axis" x=${w / 2} y=${height / 2 + 1} text-anchor="middle">${`${teeth.size} von ${TEETH.length}`}</text><text class="axis" x=${w} y=${height / 2 + 1} text-anchor="end">links</text>
  </svg>` : null}</div>`;
}

export function Teeth() {
  const { store } = useApp();
  const child = store.child;
  if (!child) return null;
  const teeth = store.teeth(child.id);
  const last = [...teeth.values()].sort((a, b) => b.start - a.start)[0];
  return html`<section><div class="head-row"><h2>Zähne</h2></div>
    <${Jaw} teeth=${teeth} />
    <p class="quiet">${last ? `Zuletzt am ${dateOf(last.start)}: ${toothName(last.data.tooth)}.` : 'Tippe auf einen Zahn, sobald er durchbricht.'}</p>
    <p class="quiet small">Links und rechts vom Kind aus. Meist kommen die unteren mittleren Schneidezähne zuerst, mit etwa zweieinhalb Jahren sind alle 20 da. Reihenfolge und Zeit sind bei jedem Kind anders.</p></section>`;
}

/** @param {{code:string}} p */
export function ToothSheet({ code }) {
  const { store, now, closeSheet, toast } = useApp();
  const child = store.child;
  const rec = child ? store.teeth(child.id).get(code) : null;
  const [day, setDay] = useState(toIsoDate(rec?.start ?? now));
  const [note, setNote] = useState(rec?.note ?? '');
  if (!child) return null;
  const error = dayError(day, child, now);
  const save = () => { haptic(); store.saveOnce(child.id, 'tooth', code, noon(day, now), note.trim()); closeSheet(); };
  const remove = () => {
    store.remove(rec.id);
    closeSheet();
    toast({ text: 'Zahn gelöscht', actions: [{ label: 'Rückgängig', run: () => store.update(rec.id, { deleted: false }) }] });
  };
  return html`<${Sheet} title=${toothName(code)} tone="tooth" onClose=${closeSheet}>
    <p class="quiet">Kommt meist im ${toothWhen(code)}.</p>
    <label class="field"><span>Zum ersten Mal gesehen</span><input type="date" value=${day} max=${toIsoDate(now)} onInput=${(/** @type {any} */ e) => setDay(e.target.value)} /></label>
    <label class="field"><span>Notiz</span><input type="text" value=${note} maxlength="300" onInput=${(/** @type {any} */ e) => setNote(e.target.value)} /></label>
    ${error ? html`<p class="note" role="alert">${error}</p>` : null}
    <button class="primary" data-tone="tooth" disabled=${!!error} onClick=${save}>${rec ? 'Speichern' : 'Zahn ist da'}</button>
    ${rec ? html`<button class="link center-self" onClick=${remove}>Doch nicht da, löschen</button>` : null}
  <//>`;
}

// ---------------------------------------------------------------- Meilensteine

export function Milestones() {
  const { store, openSheet } = useApp();
  const [more, setMore] = useState(false);
  const child = store.child;
  if (!child) return null;
  const list = store.events.filter((e) => e.child === child.id && e.type === 'milestone').reverse();
  const open = STEPS.filter((s) => !list.some((e) => e.data.key === s.key));
  return html`<section><div class="head-row"><h2>Meilensteine</h2><button class="link" onClick=${() => openSheet({ kind: 'milestone' })}><${Icon} name="plus" size=${18} />Eigener</button></div>
    ${list.length ? html`<ul class="events steps">${list.map((e) => html`<li key=${e.id}><button class="event" onClick=${() => openSheet({ kind: 'milestone', id: e.id })}><${Badge} tone="milestone" />
        <span class="event-main"><span class="event-text"><span>${stepTitle(e)}</span><small>${[`mit ${ageLabel(child, e.start).replace(/Monate$/, 'Monaten').replace(/Jahre\b/, 'Jahren')}`, e.note].filter(Boolean).join('. ')}</small></span><span class="event-when"><small>${dateOf(e.start)}</small></span></span></button></li>`)}</ul>`
      : html`<p class="quiet">Das erste Lächeln, die ersten Schritte: Tippe an, was euer Kind gerade zum ersten Mal kann.</p>`}
    ${open.length ? html`<div class="pills">${(more ? open : open.slice(0, 5)).map((s) => html`<button onClick=${() => openSheet({ kind: 'milestone', stepKey: s.key })}>${s.title}</button>`)}</div>
      ${open.length > 5 ? html`<button class="link" aria-expanded=${more} onClick=${() => setMore(!more)}>${more ? 'Weniger zeigen' : `Alle ${open.length} zeigen`}</button>` : null}` : null}
    <p class="quiet small">Jedes Kind hat sein eigenes Tempo, manche lassen Krabbeln ganz aus. Seid ihr unsicher, fragt bei der nächsten U-Untersuchung.</p></section>`;
}

/** @param {{id?:string, stepKey?:string}} p */
export function MilestoneSheet({ id, stepKey }) {
  const { store, now, closeSheet, toast } = useApp();
  const child = store.child;
  const rec = id ? store.records.get(id) : null;
  const key = rec?.data.key ?? stepKey;
  const step = STEPS.find((s) => s.key === key);
  const [title, setTitle] = useState(rec?.data.title ?? '');
  const [day, setDay] = useState(toIsoDate(rec?.start ?? now));
  const [note, setNote] = useState(rec?.note ?? '');
  if (!child || (id && !rec)) return null;
  const error = dayError(day, child, now);
  const save = () => {
    haptic();
    const at = noon(day, now);
    if (step && !rec) store.saveOnce(child.id, 'milestone', step.key, at, note.trim());
    else if (rec) store.update(rec.id, { start: at, end: at, note: note.trim(), data: step ? rec.data : { ...rec.data, title: title.trim() } });
    else store.add(child.id, 'milestone', at, at, { title: title.trim() }, note.trim());
    closeSheet();
  };
  const remove = () => {
    store.remove(rec.id);
    closeSheet();
    toast({ text: 'Meilenstein gelöscht', actions: [{ label: 'Rückgängig', run: () => store.update(rec.id, { deleted: false }) }] });
  };
  const when = step ? stepWhen(step) : '';
  return html`<${Sheet} title=${step?.title ?? (rec ? 'Meilenstein ändern' : 'Eigener Meilenstein')} tone="milestone" onClose=${closeSheet}>
    ${step ? null : html`<label class="field"><span>Was war es?</span><input type="text" value=${title} maxlength="60" autocomplete="off" placeholder="zum Beispiel Erstes Mal im Meer" onInput=${(/** @type {any} */ e) => setTitle(e.target.value)} /></label>`}
    ${when ? html`<p class="quiet">${when}, laut einer Studie der WHO.</p>` : null}
    <label class="field"><span>Wann war es?</span><input type="date" value=${day} max=${toIsoDate(now)} onInput=${(/** @type {any} */ e) => setDay(e.target.value)} /></label>
    <label class="field"><span>Notiz</span><input type="text" value=${note} maxlength="300" onInput=${(/** @type {any} */ e) => setNote(e.target.value)} /></label>
    ${error ? html`<p class="note" role="alert">${error}</p>` : null}
    <button class="primary" data-tone="milestone" disabled=${!!error || (!step && !title.trim())} onClick=${save}>Speichern</button>
    ${rec ? html`<button class="link center-self" onClick=${remove}>Löschen</button>` : null}
  <//>`;
}
