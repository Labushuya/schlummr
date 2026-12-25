import { html } from '../../vendor/preact-htm.js';
import { clockOfMinutes, dayName, fromIsoDate, startOfDay } from '../time.js';
import { describe, useApp } from './common.js';
import { Badge, Icon } from './icons.js';

/** @param {import('../store.js').Store} store @param {string} [id] */
export const phoneName = (store, id) => (id === store.settings.deviceId ? 'Dieses Handy' : store.settings.devices.find((d) => d.id === id)?.name || 'Anderes Handy');

/** Ein Stand zum Antippen. @param {{who:string, rec:any, onPick:()=>void}} p */
function Option({ who, rec, onPick }) {
  const { now } = useApp();
  if (rec.deleted) return html`<button class="option" onClick=${onPick}><span class="plain"><${Icon} name="trash" /></span><span><small>${who}</small><b>Gelöscht</b></span></button>`;
  if (rec.kind === 'child') return html`<button class="option" onClick=${onPick}><span><small>${who}</small><b>${rec.name}</b>
    <small>geboren ${new Date(fromIsoDate(rec.birth)).toLocaleDateString('de-DE')}${rec.bedtime != null ? `, Bettzeit ${clockOfMinutes(rec.bedtime)}` : ''}</small></span></button>`;
  const d = describe(rec, now);
  return html`<button class="option" onClick=${onPick}><${Badge} tone=${d.tone} name=${d.glyph} size=${38} />
    <span><small>${who}</small><b>${d.title}</b><small>${[rec.start < startOfDay(now) ? `${dayName(rec.start, now)}, ${d.when}` : d.when, d.detail, rec.note].filter(Boolean).join(', ')}</small></span></button>`;
}

/** Rückfrage, wenn zwei Handys Verschiedenes sagen. Immer nur eine auf einmal. */
export function QuestionCard() {
  const { store, toast } = useApp();
  const q = store.questions[0];
  if (!q) return null;
  const more = store.questions.length - 1;
  const { a, b } = q;
  const done = (/** @type {()=>void} */ run, /** @type {string} */ text) => () => { run(); toast({ text }); };
  const body = {
    twin: () => html`<h2>${a.name} ist doppelt angelegt</h2>
      <p class="quiet">Beide Handys haben das Kind selbst angelegt. Beim Zusammenlegen bleiben alle Einträge erhalten.</p>
      <div class="chips"><button class="go" onClick=${done(() => store.joinChildren(a.id, b.id), `${a.name} ist zusammengelegt`)}>Zusammenlegen</button>
        <button onClick=${() => store.keepBoth(a, b)}>Sind zwei Kinder</button></div>`,
    clash: () => html`<h2>Zwei Stände, welcher stimmt?</h2>
      <p class="quiet">${a.kind === 'child' ? 'Die Angaben wurden' : 'Der Eintrag wurde'} auf beiden Handys verschieden geändert.</p>
      <div class="options"><${Option} who="Dieses Handy" rec=${a} onPick=${done(() => store.settle(a.id, a), 'Übernommen')} />
        <${Option} who="Anderes Handy" rec=${b} onPick=${done(() => store.settle(a.id, b), 'Übernommen')} /></div>`,
    double: () => {
      const both = a.type === 'diaper' && (a.data.wet || b.data.wet) && (a.data.dirty || b.data.dirty) && !(a.data.wet === b.data.wet && a.data.dirty === b.data.dirty);
      return html`<h2>Doppelt eingetragen?</h2>
        <p class="quiet">Zwei Handys, fast dieselbe Zeit. Tippe auf den Eintrag, der bleiben soll.</p>
        <div class="options"><${Option} who=${phoneName(store, a.by)} rec=${a} onPick=${done(() => store.joinEvents(a, b), 'Zusammengelegt')} />
          <${Option} who=${phoneName(store, b.by)} rec=${b} onPick=${done(() => store.joinEvents(b, a), 'Zusammengelegt')} /></div>
        <div class="chips">${both ? html`<button onClick=${done(() => store.joinEvents(a, b, { ...b.data, ...a.data, wet: true, dirty: true }), 'Zusammengelegt')}>Eine Windel, klein und groß</button>` : null}
          <button onClick=${() => store.keepBoth(a, b)}>Beides stimmt</button></div>`;
    },
  }[q.kind]();
  return html`<section class="ask" aria-label="Rückfrage zum Abgleich">${body}${more ? html`<p class="quiet small">Danach noch ${more} ${more === 1 ? 'Frage' : 'Fragen'}</p>` : null}</section>`;
}
