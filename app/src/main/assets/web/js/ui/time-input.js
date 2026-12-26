// Uhrzeiten mit dem Daumen einstellen: −/+ für kleine Korrekturen, antippen für die Drehräder.

import { html, useLayoutEffect, useRef, useState } from '../../vendor/preact-htm.js';
import { DAY, MIN, addDays, atMinute, clock, dayName, fromIsoDate, minuteOfDay, startOfDay, toIsoDate } from '../time.js';

const ROW = 44;

/** Ein Rad. @param {{value:number, count:number, label:string, onChange:(v:number)=>void}} p */
function Wheel({ value, count, label, onChange }) {
  const ref = useRef(/** @type {any} */ (null));
  const timer = useRef(/** @type {any} */ (0));
  const own = useRef(value);
  useLayoutEffect(() => {
    if (ref.current && Math.round(ref.current.scrollTop / ROW) !== value) ref.current.scrollTop = value * ROW;
    own.current = value;
  }, [value]);
  const settle = () => {
    if (!ref.current) return; // Rad ist inzwischen zugeklappt
    const v = Math.max(0, Math.min(count - 1, Math.round(ref.current.scrollTop / ROW)));
    if (v !== own.current) {
      own.current = v;
      onChange(v);
    }
  };
  const key = (/** @type {any} */ e) => {
    const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!d) return;
    e.preventDefault();
    onChange((value + d + count) % count);
  };
  return html`<div class="wheel" role="spinbutton" tabindex="0" aria-label=${label} aria-valuenow=${value} aria-valuemin="0" aria-valuemax=${count - 1} ref=${ref} onKeyDown=${key}
    onScroll=${() => { clearTimeout(timer.current); timer.current = setTimeout(settle, 80); }}>
    <div class="wheel-pad"></div>
    ${Array.from({ length: count }, (_, i) => html`<button tabindex="-1" class=${i === value ? 'on' : ''} onClick=${() => onChange(i)}>${String(i).padStart(2, '0')}</button>`)}
    <div class="wheel-pad"></div>
  </div>`;
}

/**
 * @param {{label:string, value:number, now:number, onChange:(t:number)=>void, after?:number|null}} p
 * `after`: gesetzt für ein Ende. Dann gilt immer das nächste Vorkommen der Uhrzeit nach diesem Zeitpunkt, ein Datum ist unnötig.
 */
export function TimeField({ label, value, now, onChange, after = null }) {
  const [open, setOpen] = useState(false);
  const today = startOfDay(now);
  // Ohne ausdrückliche Tageswahl ist immer der letzte passende Zeitpunkt gemeint: 23:00 morgens um acht heißt gestern.
  const [day, setDay] = useState(/** @type {number|null} */ (startOfDay(value) === today || after != null ? null : startOfDay(value)));

  const resolve = (/** @type {number} */ minutes, /** @type {number|null} */ d) => {
    if (after != null) {
      const t = atMinute(after, minutes);
      return t > after ? t : atMinute(addDays(after, 1), minutes);
    }
    if (d != null) return atMinute(d, minutes);
    const t = atMinute(today, minutes);
    return t <= now + MIN ? t : atMinute(addDays(today, -1), minutes);
  };
  const m = minuteOfDay(value);
  const pick = (/** @type {number} */ minutes) => onChange(resolve(minutes, day));
  const pickDay = (/** @type {number|null} */ d) => {
    setDay(d);
    onChange(resolve(m, d));
  };
  const nudge = (/** @type {number} */ by) => onChange(Math.min(value + by * MIN, Math.floor(now / MIN) * MIN));
  const yesterday = startOfDay(addDays(today, -1));
  const vDay = startOfDay(value);

  return html`<div class=${`timefield ${open ? 'open' : ''}`}>
    <div class="timefield-row">
      <span class="label">${label}${vDay !== today ? html`<small>${dayName(value, now)}</small>` : null}</span>
      <span class="timeset">
        <button class="nudge" onClick=${() => nudge(-5)} aria-label=${`${label}: 5 Minuten früher`}>−5</button>
        <button class="time" onClick=${() => setOpen(!open)} aria-expanded=${open} aria-label=${`${label}: ${clock(value)}, ändern`}>${clock(value)}</button>
        <button class="nudge" onClick=${() => nudge(5)} aria-label=${`${label}: 5 Minuten später`}>+5</button>
      </span>
    </div>
    ${open ? html`<div class="wheels">
        <${Wheel} label="Stunde" count=${24} value=${Math.floor(m / 60)} onChange=${(/** @type {number} */ h) => pick(h * 60 + (m % 60))} />
        <b>:</b>
        <${Wheel} label="Minute" count=${60} value=${m % 60} onChange=${(/** @type {number} */ x) => pick(Math.floor(m / 60) * 60 + x)} />
      </div>
      ${after == null ? html`<div class="pills">
        <button class=${vDay === today ? 'on' : ''} onClick=${() => pickDay(null)}>Heute</button>
        <button class=${vDay === yesterday ? 'on' : ''} onClick=${() => pickDay(yesterday)}>Gestern</button>
        <label class=${`datepill ${vDay < yesterday ? 'on' : ''}`}>${vDay < yesterday ? dayName(value, now) : 'Anderer Tag'}
          <input type="date" aria-label="Anderer Tag" value=${toIsoDate(vDay)} max=${toIsoDate(now)} min=${toIsoDate(now - 1100 * DAY)} onInput=${(/** @type {any} */ e) => e.target.value && pickDay(fromIsoDate(e.target.value))} /></label>
      </div>` : null}` : null}
  </div>`;
}
