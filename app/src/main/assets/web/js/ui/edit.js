import { html, useState } from '../../vendor/preact-htm.js';
import { HOUR, MIN, clock, duration } from '../time.js';
import { ageOf, sideTotals } from '../rhythm.js';
import { MEAL, eatsMeals, foodName, mealAt } from '../food.js';
import { AMOUNT, BOTTLE, PUMP, STOOL, TEXTURE, TYPE, stoolHint } from '../labels.js';
import { SITE, degrees, doseWarning, tempHint } from '../health.js';
import { SHELF } from '../milk.js';
import { WHERE, placeOf, usualPlace } from '../potty.js';
import { Choice, Sheet, Stepper, glyphOf, phoneName, toneOf, useApp } from './common.js';
import { CareSheet } from './health.js';
import { MilestoneSheet, ToothSheet } from './develop.js';
import { Badge, Glyph } from './icons.js';
import { TimeField } from './time-input.js';

/** Was soll nachgetragen werden? */
export function PickSheet() {
  const { store, now, closeSheet, openSheet, go: tab } = useApp();
  const go = (/** @type {string} */ to, /** @type {string} */ part) => { closeSheet(); tab(to, part); };
  const child = store.child;
  const baby = !!child && (ageOf(child, now).weeks < 78 || store.milk(child.id).length > 0);
  const items = [['sleep', 'Schlaf', 'sleep'], ['breast', 'Stillen', 'breast'], ['bottle', 'Flasche', 'bottle'], ['solid', store.child ? foodName(store.child, now) : 'Brei', 'solid'], ['wet', child?.potty ? 'Klein, Groß' : 'Windel', 'diaper'], ['pump', 'Abpumpen', 'pump'], ['growth', 'Gewicht, Größe', 'growth'], ['wake', 'Aufgewacht', 'wake'], ['temp', 'Temperatur', 'temp'], ['med', 'Medikament', 'med'], ['tooth', 'Zahn'], ['milestone', 'Meilenstein'], ...(baby ? [['milk', 'Milchvorrat']] : [])];
  return html`<${Sheet} title="Nachtragen" onClose=${closeSheet}>
    <div class="grid3">${items.map(([tone, label, type]) => html`<button onClick=${() => (type ? openSheet({ kind: 'new', type }) : tone === 'tooth' ? go('health', 'grow') : openSheet({ kind: tone }))}><${Badge} tone=${tone} size=${58} /><b>${label}</b></button>`)}</div>
  <//>`;
}

/** @param {string} type @param {number} t */
function draft(type, t) {
  const base = { id: null, type, note: '', start: t, end: t, data: {} };
  switch (type) {
    case 'sleep': return { ...base, start: t - HOUR };
    case 'breast': return { ...base, start: t - 20 * MIN, data: { segments: [{ side: 'L', start: t - 20 * MIN, end: t - 10 * MIN }, { side: 'R', start: t - 10 * MIN, end: t }] } };
    case 'bottle': return { ...base, data: { ml: 90, what: 'pre' } };
    case 'pump': return { ...base, data: { ml: 80, side: 'B' } };
    case 'solid': return { ...base, data: { food: '', amount: 'some' } };
    case 'diaper': return { ...base, data: { wet: true, dirty: false } };
    case 'temp': return { ...base, data: { c: 370, site: 'po' } };
    case 'med': return { ...base, data: { name: '', dose: '' } };
    default: return base;
  }
}

/** Zwei große Flächen, beide dürfen an sein. @param {{data:any, onChange:(p:any)=>void}} p */
const DiaperToggle = ({ data, onChange }) => html`<div class="toggles">
  ${[['wet', 'Klein'], ['dirty', 'Groß']].map(([k, label]) => html`<button aria-pressed=${!!data[k]} class=${data[k] ? 'on' : ''} data-tone=${k} onClick=${() => onChange({ [k]: !data[k] })}><${Glyph} name=${k} size=${30} /><b>${label}</b></button>`)}
</div>`;

/** @param {{value?:string, onChange:(v:string|undefined)=>void}} p */
const StoolColors = ({ value, onChange }) => html`<div class="swatches" role="radiogroup" aria-label="Farbe">
  ${Object.entries(STOOL).map(([k, c]) => html`<button role="radio" aria-checked=${k === value} class=${k === value ? 'on' : ''} onClick=${() => onChange(k === value ? undefined : k)}>
    <svg width="34" height="34" aria-hidden="true"><circle cx="17" cy="17" r="15" fill=${c.hex} /></svg><span>${c.name}</span></button>`)}
</div>`;

/** Gewicht, Größe und Kopfumfang. Eingegeben wird mit Komma, gespeichert in Gramm und Millimetern. */
const GROWTH = /** @type {const} */ ([['g', 'Gewicht in Gramm', 1, 300, 30_000, 'zum Beispiel 5420'], ['mm', 'Größe in cm', 10, 250, 1300, 'zum Beispiel 58,5'], ['head', 'Kopfumfang in cm', 10, 200, 600, 'zum Beispiel 39,5']]);
/** @param {{data:any, onChange:(p:any)=>void}} p */
function GrowthFields({ data, onChange }) {
  const [text, setText] = useState(() => Object.fromEntries(GROWTH.map(([k, , f]) => [k, data[k] ? String(data[k] / f).replace('.', ',') : ''])));
  const type = (/** @type {string} */ k, /** @type {number} */ f, /** @type {string} */ v) => {
    setText({ ...text, [k]: v });
    const n = Number(v.trim().replace(',', '.'));
    onChange({ [k]: v.trim() === '' ? undefined : Math.round(n * f) });
  };
  return html`${GROWTH.map(([k, label, f, , , hint]) => html`<label class="field"><span>${label}</span><input type="text" inputmode="decimal" autocomplete="off" maxlength="7" placeholder=${hint} value=${text[k]} onInput=${(/** @type {any} */ x) => type(k, f, x.target.value)} /></label>`)}`;
}
/** @param {{e:any, onChange:(p:any)=>void}} p */
function TempFields({ e, onChange }) {
  const { store } = useApp();
  const { c, site } = e.data;
  const hint = store.child ? tempHint(c, site, store.child, e.start) : null;
  return html`<div class="temp"><${Stepper} label="Temperatur" value=${c} step=${1} min=${340} max=${425} unit="°C" show=${(/** @type {number} */ v) => degrees(v).replace(' °C', '')} onChange=${(/** @type {number} */ v) => onChange({ c: v })} />
      <input type="range" min="350" max="415" value=${c} aria-label="Temperatur grob einstellen" onInput=${(/** @type {any} */ x) => onChange({ c: Number(x.target.value) })} /></div>
    <${Choice} label="Gemessen" value=${site} onChange=${(/** @type {string} */ v) => onChange({ site: v })} options=${Object.entries(SITE)} />
    ${hint?.text ? html`<p class=${hint.level === 'fever' || hint.level === 'high' ? 'note' : 'quiet'} role=${hint.urgent ? 'alert' : null}>${hint.text}</p>` : null}`;
}

/** Welches Mittel? Angelegte zum Antippen, alles andere mit Namen. @param {{e:any, onChange:(p:any)=>void}} p */
function MedFields({ e, onChange }) {
  const { store, now } = useApp();
  const plans = store.plans(e.child).filter((p) => !p.data.ended || p.id === e.data.plan);
  const plan = plans.find((p) => p.id === e.data.plan);
  const warn = plan ? doseWarning(plan, store.events, Math.min(e.start, now), e.id) : '';
  return html`${plans.length ? html`<div class="pills" role="radiogroup" aria-label="Mittel">${plans.map((p) => html`<button role="radio" aria-checked=${p === plan} class=${p === plan ? 'on' : ''} onClick=${() => onChange({ plan: p.id, name: p.data.name, dose: p.data.dose ?? '' })}>${p.data.name}</button>`)}
      <button role="radio" aria-checked=${!plan} class=${plan ? '' : 'on'} onClick=${() => plan && onChange({ plan: undefined, name: '', dose: '' })}>Anderes</button></div>` : null}
    ${plan ? null : html`<label class="field"><span>Name</span><input type="text" value=${e.data.name} maxlength="60" autocomplete="off" onInput=${(/** @type {any} */ x) => onChange({ name: x.target.value })} /></label>`}
    <label class="field"><span>Menge</span><input type="text" value=${e.data.dose ?? ''} maxlength="60" autocomplete="off" onInput=${(/** @type {any} */ x) => onChange({ dose: x.target.value })} /></label>
    ${warn ? html`<p class="note" role="alert">${warn}</p>` : null}`;
}
/** Noch nichts eingetragen: Speichern geht nicht, aber ohne Ermahnung. */
const EMPTY = ' ';
/** @param {any} data */
function growthError(data) {
  const given = GROWTH.filter(([k]) => data[k] !== undefined);
  if (!given.length) return EMPTY;
  const bad = given.find(([k, , , lo, hi]) => !(data[k] >= lo && data[k] <= hi));
  return bad ? `Stimmt der Wert bei „${bad[1]}“?` : '';
}

/** Anlegen und Ändern in einem Blatt. @param {{id?:string, type?:string, finish?:boolean, plan?:string}} p */
export function EditSheet(p) {
  const rec = useApp().store.records.get(p.id ?? '');
  // Was einen Tag und keine Uhrzeit hat, hat ein eigenes Blatt
  if (rec?.type === 'care') return html`<${CareSheet} careKey=${rec.data.key} />`;
  if (rec?.type === 'tooth') return html`<${ToothSheet} code=${rec.data.tooth} />`;
  if (rec?.type === 'milestone') return html`<${MilestoneSheet} id=${rec.id} />`;
  return html`<${EventSheet} ...${p} />`;
}

/** finish: Timer beenden und dabei das Ende einstellen. plan: angelegtes Medikament. @param {{id?:string, type?:string, finish?:boolean, plan?:string}} p */
function EventSheet({ id, type, finish = false, plan }) {
  const { store, now, closeSheet, toast } = useApp();
  const orig = id ? store.records.get(id) : null;
  const [e, setE] = useState(() => {
    if (orig && finish && orig.end == null) {
      const end = Math.max(orig.start + MIN, Math.floor(now / MIN) * MIN);
      if (orig.type !== 'breast') return { ...orig, end };
      // Beim Stillen zählt die übliche Dauer: Der vergessene Rest wäre keine Mahlzeit
      const segments = orig.data.segments.map((/** @type {any} */ s) => (s.end == null ? { ...s, end: Math.min(end, s.start + 10 * MIN) } : s));
      return { ...orig, end: segments.at(-1)?.end ?? end, data: { ...orig.data, segments } };
    }
    if (orig) return orig;
    const d = { ...draft(type ?? 'sleep', Math.floor(now / MIN) * MIN), child: store.child?.id };
    if (type === 'solid' && store.child && eatsMeals(store.child, d.start)) return { ...d, data: { ...d.data, meal: mealAt(store.events, d.child ?? '', d.start) } };
    if (type === 'diaper' && store.child?.potty) return { ...d, data: { ...d.data, where: usualPlace(store.events, store.child) } };
    // Mit den letzten Angaben beginnen, bei der Temperatur nur mit der Stelle
    const last = type === 'pump' || type === 'temp' ? store.lastOf(d.child ?? '', [type]) : null;
    if (type === 'temp') return { ...d, data: { ...d.data, site: last?.data.site ?? d.data.site } };
    const med = type === 'med' ? store.records.get(plan ?? '') ?? store.plans(d.child ?? '').find((x) => !x.data.ended) : null;
    if (med) return { ...d, data: { plan: med.id, name: med.data.name, dose: med.data.dose ?? '' } };
    return last ? { ...d, data: { ...last.data } } : d;
  });
  const t0 = e.type === 'breast' ? sideTotals(e, now) : { L: 0, R: 0 };
  const [mins, setMins] = useState({ L: Math.round(t0.L / MIN), R: Math.round(t0.R / MIN) });
  const [touched, setTouched] = useState(false);
  const [picked, setPicked] = useState(false);
  const [shelf, setShelf] = useState(store.settings.milkPlace);
  if (id && !orig) return null;
  const data = (/** @type {any} */ p) => setE({ ...e, data: { ...e.data, ...p } });

  const live = e.end == null;
  const isSleep = e.type === 'sleep';
  let error = '';
  if (e.start > now + MIN) error = 'Der Beginn liegt in der Zukunft.';
  else if (isSleep && !live) {
    if (e.end > now + MIN) error = `${clock(e.end)} Uhr liegt noch in der Zukunft.`;
    else if (e.end - e.start > 18 * HOUR) error = 'Das wären mehr als 18 Stunden am Stück. Stimmen Tag und Uhrzeit?';
  }
  if (!error && isSleep) {
    const o = store.overlapping(e.child, e.start, e.end, e.id);
    if (o) error = `Überschneidet sich mit dem Schlaf von ${clock(o.start)} bis ${o.end ? clock(o.end) : 'jetzt'}.`;
  }
  if (!error && e.type === 'breast' && !live && mins.L + mins.R <= 0) error = 'Bitte mindestens eine Minute angeben.';

  if (!error && e.type === 'growth') error = growthError(e.data);
  if (!error && e.type === 'med' && !e.data.name?.trim()) error = EMPTY;

  const setStart = (/** @type {number} */ start) => {
    // Beim Nachtragen passt sich die Mahlzeit der Uhrzeit an, bis jemand selbst eine wählt
    if (!id && e.type === 'solid' && e.data.meal && !picked) return setE({ ...e, start, data: { ...e.data, meal: mealAt(store.events, e.child, start) } });
    if (!isSleep || live) return setE({ ...e, start });
    // Ende bleibt dieselbe Uhrzeit, aber immer nach dem Beginn
    let end = e.end;
    while (end <= start) end += 24 * HOUR;
    while (end - 24 * HOUR > start) end -= 24 * HOUR;
    return setE({ ...e, start, end });
  };
  const save = () => {
    const rec = { ...e, note: (e.note ?? '').trim() };
    if (!isSleep && rec.type !== 'breast') rec.end = rec.start;
    if (rec.type === 'med') rec.data = { ...rec.data, name: rec.data.name.trim(), dose: (rec.data.dose ?? '').trim() };
    if (rec.type === 'breast' && !live && (touched || finish || rec.start !== orig?.start)) {
      const first = rec.data.segments[0]?.side ?? 'L';
      let t = rec.start;
      const segs = [];
      for (const side of first === 'L' ? ['L', 'R'] : ['R', 'L']) {
        const m = mins[/** @type {'L'|'R'} */ (side)] * MIN;
        if (m > 0) segs.push({ side, start: t, end: t + m });
        t += m;
      }
      rec.data = { ...rec.data, segments: segs };
      rec.end = t;
    }
    if (id) store.update(id, { start: rec.start, end: rec.end, data: rec.data, note: rec.note });
    else {
      const made = store.add(rec.child, rec.type, rec.start, rec.end, rec.data, rec.note);
      if (rec.type === 'pump') {
        // Menge und Uhrzeit holt sich die Portion vom Abpumpen, so bleibt beides auch nach einer Korrektur gleich
        if (shelf) store.add(rec.child, 'milk', rec.start, rec.start, { pump: made.id, place: shelf, at: rec.start });
        store.set({ milkPlace: shelf });
      }
    }
    closeSheet();
  };
  const remove = () => {
    if (!id) return;
    store.remove(id);
    closeSheet();
    toast({ text: 'Eintrag gelöscht', actions: [{ label: 'Rückgängig', run: () => store.update(id, { deleted: false }) }] });
  };
  const kid = store.records.get(e.child);
  const meals = e.type === 'solid' && (!!e.data.meal || (!!kid && eatsMeals(kid, e.start)));
  const potty = e.type === 'diaper' && (!!kid?.potty || !!e.data.where);
  const portion = e.type === 'pump' && id ? store.milk(e.child).find((p) => store.records.get(p.id).data.pump === id) : null;
  const name = meals ? 'Essen' : potty ? 'Klein und Groß' : TYPE[/** @type {'sleep'} */ (e.type)];
  const tone = toneOf(e);
  const hint = e.type === 'diaper' && e.data.dirty && store.child ? stoolHint(e.data.color, ageOf(store.child, now).days) : '';

  return html`<${Sheet} title=${finish ? `${name} beenden` : id ? `${name} ändern` : `${name} ${e.type === 'temp' || e.type === 'med' ? 'eintragen' : 'nachtragen'}`} tone=${glyphOf(tone)} onClose=${closeSheet}>
    ${e.type === 'diaper' ? html`<${DiaperToggle} data=${e.data} onChange=${data} />` : null}
    ${potty ? html`<${Choice} label="Wo?" value=${placeOf(e)} onChange=${(/** @type {string} */ where) => data({ where })} options=${Object.entries(WHERE)} />
      ${placeOf(e) === 'potty' && !e.data.wet && !e.data.dirty ? html`<p class="quiet small">Gesessen, aber nichts gekommen. Auch das lässt sich festhalten.</p>` : null}` : null}
    <${TimeField} label=${isSleep ? 'Eingeschlafen' : e.type === 'breast' ? 'Beginn' : 'Uhrzeit'} value=${e.start} now=${now} onChange=${setStart} />
    ${isSleep ? live
      ? html`<p class="quiet">Schläft noch, bisher ${duration(now - e.start)}.</p>`
      : html`<${TimeField} label="Aufgewacht" value=${e.end} now=${now} after=${e.start} onChange=${(/** @type {number} */ end) => setE({ ...e, end })} />
          ${error ? null : html`<p class="big-info">${duration(e.end - e.start)} Schlaf</p>`}` : null}
    ${e.type === 'breast' && !live ? html`<div class="two">
        ${/** @type {const} */ (['L', 'R']).map((s) => html`<div><span class="label">${s === 'L' ? 'Links' : 'Rechts'}</span><${Stepper} label=${s === 'L' ? 'Links' : 'Rechts'} value=${mins[s]} step=${1} min=${0} max=${90} unit="min" onChange=${(/** @type {number} */ v) => { setTouched(true); setMins({ ...mins, [s]: v }); }} /></div>`)}
      </div>` : null}
    ${e.type === 'bottle' ? html`<${Stepper} label="Menge" value=${e.data.ml} step=${10} min=${5} max=${400} unit="ml" onChange=${(/** @type {number} */ ml) => data({ ml })} />
      <${Choice} label="Inhalt" value=${e.data.what} onChange=${(/** @type {string} */ what) => data(what === 'mumi' ? { what } : { what, milk: undefined })} options=${Object.entries(BOTTLE)} />` : null}
    ${e.type === 'pump' ? html`<${Stepper} label="Menge" value=${e.data.ml} step=${10} min=${5} max=${500} unit="ml" onChange=${(/** @type {number} */ ml) => data({ ml })} />
      <${Choice} label="Seite" value=${e.data.side} onChange=${(/** @type {string} */ side) => data({ side })} options=${Object.entries(PUMP)} />
      ${id ? (portion ? html`<p class="quiet small">Liegt im Vorrat: ${SHELF[portion.place]}. Ändert ihr Menge oder Uhrzeit, ändert sich die Portion mit.</p>` : null)
        : html`<div class="field"><span>Aufheben?</span><${Choice} label="Aufheben" pairs=${true} value=${shelf} onChange=${setShelf} options=${[['', 'Nein'], ['fridge', SHELF.fridge], ['icebox', SHELF.icebox], ['freezer', SHELF.freezer]]} /></div>`}` : null}
    ${e.type === 'temp' ? html`<${TempFields} e=${e} onChange=${data} />` : null}
    ${e.type === 'med' ? html`<${MedFields} e=${e} onChange=${data} />` : null}
    ${e.type === 'growth' ? html`<${GrowthFields} data=${e.data} onChange=${data} />` : null}
    ${meals ? html`<${Choice} label="Mahlzeit" value=${e.data.meal} onChange=${(/** @type {string} */ meal) => { setPicked(true); data({ meal }); }} options=${Object.entries(MEAL)} />` : null}
    ${e.type === 'solid' ? html`<label class="field"><span>Was gab es?</span><input type="text" value=${e.data.food} maxlength="80" onInput=${(/** @type {any} */ x) => data({ food: x.target.value })} /></label>
      <${Choice} label="Menge" value=${e.data.amount} onChange=${(/** @type {string} */ amount) => data({ amount })} options=${Object.entries(AMOUNT)} />` : null}
    ${e.type === 'diaper' && e.data.dirty ? html`<${StoolColors} value=${e.data.color} onChange=${(/** @type {any} */ color) => data({ color })} />
      ${hint ? html`<p class="note" role="alert">${hint}</p>` : null}
      <${Choice} label="Beschaffenheit" value=${e.data.texture} onChange=${(/** @type {string} */ texture) => data({ texture })} options=${Object.entries(TEXTURE)} />` : null}
    <label class="field"><span>Notiz</span><input type="text" value=${e.note ?? ''} maxlength="300" onInput=${(/** @type {any} */ x) => setE({ ...e, note: x.target.value })} /></label>
    ${error && error !== EMPTY ? html`<p class="note" role="alert">${error}</p>` : null}
    <button class="primary" data-tone=${tone === 'both' || tone === 'dry' || tone === 'potty' ? 'wet' : tone} disabled=${!!error} onClick=${save}>Speichern</button>
    ${id && e.by && store.settings.devices.length > 1 ? html`<p class="quiet small center">Eingetragen von: ${phoneName(store, e.by)}</p>` : null}
    ${id ? html`<button class="link center-self" onClick=${remove}>Eintrag löschen</button>` : null}
  <//>`;
}
