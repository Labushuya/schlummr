import { html, useState } from '../../vendor/preact-htm.js';
import { DAY, HOUR, MIN, addDays, dayName, dayShort, duration, startOfDay } from '../time.js';
import { ageOf, dayStats, last24h, normsAt } from '../rhythm.js';
import { Choice, useApp, useWidth } from './common.js';

const avg = (/** @type {number[]} */ xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const de = (/** @type {number} */ n) => n.toLocaleString('de-DE', { maximumFractionDigits: 1 });

/** Balken pro Tag, gestapelt. @param {{days:any[], series:{key:string, cls:string, name:string, val:(d:any)=>number}[], max:number, band?:[number,number], unit:number, sel:number, onSel:(i:number)=>void, label:string}} p */
function Bars({ days, series, max, band, unit, sel, onSel, label }) {
  const [box, width] = useWidth();
  const h = 132;
  const left = 26;
  const top = 8;
  const step = (width - left) / days.length;
  const bw = Math.min(26, Math.max(4, step * 0.62));
  const y = (/** @type {number} */ v) => top + (1 - v / max) * (h - top);
  const ticks = [];
  for (let v = 0; v <= max; v += unit) ticks.push(v);
  return html`<div class="chart" ref=${box}>${width ? html`<svg width=${width} height=${h + 20} role="img" aria-label=${label}>
    ${band ? html`<rect class="band" x=${left} width=${width - left} y=${y(band[1])} height=${y(band[0]) - y(band[1])} />` : null}
    ${ticks.map((v) => html`<g><line class="grid" x1=${left} x2=${width} y1=${y(v)} y2=${y(v)} /><text class="axis" x=${left - 6} y=${y(v) + 4} text-anchor="end">${v}</text></g>`)}
    ${days.map((d, i) => {
      let acc = 0;
      const cx = left + step * i + step / 2;
      const parts = series.filter((s) => s.val(d) > 0);
      return html`<g class=${`bar ${sel === i ? 'sel' : ''}`} onClick=${() => onSel(i)}>
        <rect class="hit" x=${left + step * i} width=${step} y="0" height=${h + 20} />
        ${parts.map((s, k) => {
          const v = s.val(d);
          const y1 = y(acc + v);
          const hh = Math.max(1, y(acc) - y1 - (k > 0 ? 2 : 0));
          acc += v;
          const last = k === parts.length - 1;
          const r = last ? Math.min(4, bw / 2, hh) : 0;
          const x0 = cx - bw / 2;
          return html`<path class=${s.cls} d=${`M${x0} ${y1 + hh}V${y1 + r}q0 ${-r} ${r} ${-r}H${x0 + bw - r}q${r} 0 ${r} ${r}V${y1 + hh}Z`} />`;
        })}
        ${days.length <= 7 || i % Math.ceil(days.length / 7) === (days.length - 1) % Math.ceil(days.length / 7) ? html`<text class="axis" x=${cx} y=${h + 16} text-anchor="middle">${days.length <= 7 ? dayShort(d.day).slice(0, 2) : `${new Date(d.day).getDate()}.`}</text>` : null}
      </g>`;
    })}
  </svg>` : null}</div>`;
}

/** Schlafraster: eine Zeile pro Tag, 0 bis 24 Uhr. @param {{days:any[], sel:number, onSel:(i:number)=>void}} p */
function Raster({ days, sel, onSel }) {
  const [box, width] = useWidth();
  const left = 48;
  const row = days.length > 14 ? 12 : 22;
  const h = days.length * row;
  const x = (/** @type {number} */ ms) => left + (ms / DAY) * (width - left);
  return html`<div class="chart" ref=${box}>${width ? html`<svg width=${width} height=${h + 20} role="img" aria-label="Schlafzeiten pro Tag von 0 bis 24 Uhr">
    ${[0, 6, 12, 18, 24].map((k) => html`<g><line class="grid" x1=${x(k * HOUR)} x2=${x(k * HOUR)} y1="0" y2=${h} /><text class="axis" x=${x(k * HOUR)} y=${h + 16} text-anchor=${k === 24 ? 'end' : 'middle'}>${k}</text></g>`)}
    ${days.map((d, i) => html`<g class=${`bar ${sel === i ? 'sel' : ''}`} onClick=${() => onSel(i)}>
      <rect class="hit" x="0" width=${width} y=${i * row} height=${row} />
      ${days.length <= 14 || i % 5 === (days.length - 1) % 5 ? html`<text class="axis" x="0" y=${i * row + row / 2 + 4}>${dayShort(d.day).split(',')[0].replace('.', '')} ${new Date(d.day).getDate()}.</text>` : null}
      ${d.spans.map((/** @type {any} */ s) => html`<rect class=${s.night ? 'night' : 'day'} x=${x(s.a - d.day)} width=${Math.max(1.5, x(s.b - d.day) - x(s.a - d.day))} y=${i * row + 2} height=${row - 4} rx="2.5" />`)}
    </g>`)}
  </svg>` : null}</div>`;
}

export function Stats() {
  const { store, status, now } = useApp();
  const [range, setRange] = useState(7);
  const [sel, setSel] = useState(/** @type {number|null} */ (null));
  const child = store.child;
  if (!child) return null;
  const today = startOfDay(now);
  const days = Array.from({ length: range }, (_, i) => dayStats(child, store.events, startOfDay(addDays(today, i - range + 1)), now, status.model));
  const first = store.events.find((e) => e.child === child.id);
  if (!first) {
    return html`<main class="page"><h1>Auswertung</h1><p class="quiet empty">Nach dem ersten vollen Tag stehen hier Schlafzeiten, Mahlzeiten und Windeln im Überblick.</p></main>`;
  }
  // Durchschnitt nur über volle Tage mit Einträgen, sonst verfälscht der angefangene Tag.
  const full = days.filter((d) => d.day < today && d.day > startOfDay(first.start) && (d.sleepDay + d.sleepNight > 0 || d.feeds > 0 || d.diapers > 0));
  const age = ageOf(child, now);
  const n = normsAt(age.rhythmWeeks);
  const i = sel != null && sel < days.length ? sel : days.length - 1;
  const d = days[i];
  const l = last24h(store.events, child.id, now);
  const total = (/** @type {any} */ x) => (x.sleepDay + x.sleepNight) / HOUR;
  const sides = full.reduce((a, x) => ({ L: a.L + x.left, R: a.R + x.right }), { L: 0, R: 0 });
  const maxFeed = Math.max(6, ...days.map((x) => x.feeds));
  const maxDiaper = Math.max(6, ...days.map((x) => x.wet + x.dirty));
  const pick = (/** @type {number} */ k) => setSel(k);

  return html`<main class="page">
    <h1>Auswertung</h1>
    <${Choice} label="Zeitraum" value=${range} onChange=${(/** @type {number} */ v) => { setRange(v); setSel(null); }} options=${[[7, '7 Tage'], [14, '14 Tage'], [30, '30 Tage']]} />

    <p class="sum">Letzte 24 Stunden: ${duration(l.sleep)} Schlaf, ${l.feeds}-mal getrunken, ${l.wet} nasse Windeln, ${l.dirty}-mal groß.
      ${age.days >= 6 && age.days < 56 ? html`<span class="quiet"> Üblich in diesem Alter: 8 bis 12 Mahlzeiten und etwa 5 bis 6 nasse Windeln. Deutlich weniger, obwohl alles eingetragen ist? Dann Hebamme oder Kinderarztpraxis anrufen.</span>` : null}</p>

    <div class="cols"><section><h2>Schlafzeiten</h2>
      <${Raster} days=${days} sel=${i} onSel=${pick} />
      <ul class="legend"><li><i class="night"></i>Nacht</li><li><i class="day"></i>Tag</li></ul></section>

    <section><h2>Schlaf pro Tag${full.length ? `, im Schnitt ${de(avg(full.map(total)))} h` : ''}</h2>
      <${Bars} label="Schlafstunden pro Tag" days=${days} max=${24} unit=${6} band=${[n.totalLo, n.totalHi]} sel=${i} onSel=${pick}
        series=${[{ key: 'n', cls: 'night', name: 'Nacht', val: (/** @type {any} */ x) => x.sleepNight / HOUR }, { key: 'd', cls: 'day', name: 'Tag', val: (/** @type {any} */ x) => x.sleepDay / HOUR }]} />
      <p class="quiet small">Das getönte Band zeigt den üblichen Bereich von ${n.totalLo} bis ${n.totalHi} Stunden.</p></section>

    <section><h2>Mahlzeiten pro Tag${full.length ? `, im Schnitt ${de(avg(full.map((x) => x.feeds)))}` : ''}</h2>
      <${Bars} label="Mahlzeiten pro Tag" days=${days} max=${Math.ceil(maxFeed / 3) * 3} unit=${3} sel=${i} onSel=${pick}
        series=${[{ key: 'b', cls: 'breast', name: 'Stillen', val: (/** @type {any} */ x) => x.breast }, { key: 'f', cls: 'bottle', name: 'Flasche', val: (/** @type {any} */ x) => x.bottles }]} />
      <ul class="legend"><li><i class="breast"></i>Stillen</li><li><i class="bottle"></i>Flasche</li></ul>
      ${sides.L + sides.R > 0 ? html`<p class="quiet small">Stillzeit links ${Math.round((sides.L / (sides.L + sides.R)) * 100)} %, rechts ${Math.round((sides.R / (sides.L + sides.R)) * 100)} %.</p>` : null}</section>

    <section><h2>Windeln pro Tag</h2>
      <${Bars} label="Windeln pro Tag" days=${days} max=${Math.ceil(maxDiaper / 3) * 3} unit=${3} sel=${i} onSel=${pick}
        series=${[{ key: 'w', cls: 'wet', name: 'Klein', val: (/** @type {any} */ x) => x.wet }, { key: 'd', cls: 'dirty', name: 'Groß', val: (/** @type {any} */ x) => x.dirty }]} />
      <ul class="legend"><li><i class="wet"></i>Klein</li><li><i class="dirty"></i>Groß</li></ul>
      <p class="quiet small">Eine Windel mit beidem zählt einmal klein und einmal groß.</p></section></div>

    <section class="pickday" aria-live="polite"><h2>${dayName(d.day, now)} im Detail</h2>
      <dl class="facts">
        <div><dt>Nachtschlaf</dt><dd>${duration(d.sleepNight)}</dd></div>
        <div><dt>Tagschlaf</dt><dd>${duration(d.sleepDay)}${d.naps ? `, ${d.naps} Nickerchen` : ''}</dd></div>
        <div><dt>Längster Schlaf</dt><dd>${d.longest ? duration(d.longest) : 'keiner'}</dd></div>
        <div><dt>Gestillt</dt><dd>${d.breast}-mal${d.left + d.right > 0 ? `, links ${Math.round(d.left / MIN)} min, rechts ${Math.round(d.right / MIN)} min` : ''}</dd></div>
        <div><dt>Flasche</dt><dd>${d.bottles}-mal${d.ml ? `, ${d.ml} ml` : ''}</dd></div>
        ${d.solids ? html`<div><dt>Brei</dt><dd>${d.solids}-mal</dd></div>` : null}
        <div><dt>Windeln</dt><dd>${d.wet} klein, ${d.dirty} groß</dd></div>
      </dl>
      <p class="quiet small">Auf einen Tag in den Diagrammen tippen, um ihn hier zu sehen.</p></section>
  </main>`;
}
