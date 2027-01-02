import { html, useState } from '../../vendor/preact-htm.js';
import { DAY, HOUR, MIN, addDays, dayName, dayShort, duration, startOfDay } from '../time.js';
import { ageOf, averages, dayStats, last24h, normsAt } from '../rhythm.js';
import { eatsMeals, foodName } from '../food.js';
import { cm, kg } from '../labels.js';
import { Choice, useApp, useWidth } from './common.js';

const de = (/** @type {number} */ n) => n.toLocaleString('de-DE', { maximumFractionDigits: 1 });

/** Balken pro Tag, gestapelt. @param {{days:any[], series:{key:string, cls:string, name:string, val:(d:any)=>number}[], max:number, band?:[number,number], unit:number, sel:number, onSel:(i:number)=>void, label:string}} p */
function Bars({ days, series, max, band, unit, sel, onSel, label }) {
  const [box, width] = useWidth();
  const h = 132;
  const left = max >= 100 ? 34 : 26;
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

/** Verlauf einer Messung über die Zeit. @param {{points:{t:number, v:number}[], show:(v:number)=>string, label:string}} p */
function Line({ points, show, label }) {
  const [box, width] = useWidth();
  const h = 120;
  const pad = 14;
  const t0 = points[0].t;
  const t1 = Math.max(points[points.length - 1].t, t0 + DAY);
  const lo = Math.min(...points.map((p) => p.v));
  const hi = Math.max(...points.map((p) => p.v));
  const x = (/** @type {number} */ t) => pad + ((t - t0) / (t1 - t0)) * (width - 2 * pad);
  const y = (/** @type {number} */ v) => 26 + (1 - (hi === lo ? 0.5 : (v - lo) / (hi - lo))) * (h - 58);
  const day = (/** @type {number} */ t) => new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
  const last = points[points.length - 1];
  return html`<div class="chart" ref=${box}>${width ? html`<svg width=${width} height=${h + 20} role="img" aria-label=${label}>
    <line class="grid" x1="0" x2=${width} y1=${h} y2=${h} />
    ${points.length > 1 ? html`<path class="growth-line" d=${points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join('')} />` : null}
    ${points.map((p) => html`<circle class="growth-dot" cx=${x(p.t)} cy=${y(p.v)} r="4.5" />`)}
    ${points.length > 1 ? html`<text class="axis" x=${x(t0)} y=${y(points[0].v) + (points[1].v >= points[0].v ? 20 : -11)} text-anchor="start">${show(points[0].v)}</text><text class="axis" x="0" y=${h + 16}>${day(t0)}</text>` : null}
    <text class="axis strong" x=${points.length > 1 ? x(last.t) : x(t0)} y=${y(last.v) - 11} text-anchor=${points.length > 1 ? 'end' : 'start'}>${show(last.v)}</text>
    <text class="axis" x=${width} y=${h + 16} text-anchor="end">${day(last.t)}</text>
  </svg>` : null}</div>`;
}

/** Gewicht, Größe und Kopfumfang, unabhängig vom gewählten Zeitraum. */
function Growth() {
  const { store, openSheet } = useApp();
  const list = store.events.filter((e) => e.child === store.child?.id && e.type === 'growth');
  if (!list.length) return null;
  const of = (/** @type {string} */ k) => list.filter((e) => e.data[k]).map((e) => ({ t: e.start, v: e.data[k] }));
  const [g, mm, head] = [of('g'), of('mm'), of('head')];
  const [a, b] = g.slice(-2);
  const diff = b ? b.v - a.v : 0;
  const span = b ? Math.max(1, Math.round((b.t - a.t) / DAY)) : 0;
  return html`<section><div class="head-row"><h2>Gewicht und Größe</h2><button class="link" onClick=${() => openSheet({ kind: 'new', type: 'growth' })}>Neue Messung</button></div>
    ${g.length ? html`<${Line} points=${g} show=${kg} label="Gewicht im Verlauf" />` : null}
    ${b ? html`<p>${diff >= 0 ? '+' : '−'}${Math.abs(diff).toLocaleString('de-DE')} g in ${span} ${span === 1 ? 'Tag' : 'Tagen'}</p>` : null}
    ${mm.length ? html`<${Line} points=${mm} show=${cm} label="Größe im Verlauf" />` : null}
    ${head.length ? html`<p>Kopfumfang zuletzt ${cm(head[head.length - 1].v)}</p>` : null}
    <p class="quiet small">Die App zeigt nur den Verlauf. Ob er passt, sehen Hebamme und Kinderarztpraxis an den Kurven im gelben U-Heft.</p></section>`;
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
  const { mean, full } = averages(days, store.events, child.id, now);
  const mid = (/** @type {number|null} */ v) => (v == null ? '' : `, im Schnitt ${de(v)}`);
  const ate = days.some((x) => x.solids);
  const drank = days.some((x) => x.feeds);
  const meals = eatsMeals(child, now);
  const age = ageOf(child, now);
  const n = normsAt(age.rhythmWeeks);
  const i = sel != null && sel < days.length ? sel : days.length - 1;
  const d = days[i];
  const l = last24h(store.events, child.id, now);
  const total = (/** @type {any} */ x) => (x.sleepDay + x.sleepNight) / HOUR;
  const sides = full.reduce((a, x) => ({ L: a.L + x.left, R: a.R + x.right }), { L: 0, R: 0 });
  const maxFeed = Math.max(6, ...days.map((x) => x.feeds + x.solids));
  const maxDiaper = Math.max(6, ...days.map((x) => x.wet + x.dirty));
  const [hits, missed, filled] = /** @type {const} */ (['potty', 'missed', 'filled']).map((k) => days.reduce((a, x) => a + x[k], 0));
  const pumped = full.filter((x) => x.pumps);
  const maxPump = Math.max(200, Math.ceil(Math.max(...days.map((x) => x.pumped)) / 200) * 200);
  const pick = (/** @type {number} */ k) => setSel(k);

  return html`<main class="page">
    <h1>Auswertung</h1>
    <${Choice} label="Zeitraum" value=${range} onChange=${(/** @type {number} */ v) => { setRange(v); setSel(null); }} options=${[[7, '7 Tage'], [14, '14 Tage'], [30, '30 Tage']]} />

    <p class="sum">Letzte 24 Stunden: ${duration(l.sleep)} Schlaf, ${l.feeds || !l.solids ? html`${l.feeds}-\u2060mal getrunken, ` : null}${l.solids ? html`${l.solids}-\u2060mal gegessen, ` : null}${child.potty ? html`${l.wet}-\u2060mal klein` : `${l.wet} nasse Windeln`}, ${l.dirty}-\u2060mal groß.
      ${age.days >= 6 && age.days < 56 ? html`<span class="quiet"> Üblich in diesem Alter: 8 bis 12 Mahlzeiten und etwa 5 bis 6 nasse Windeln. Deutlich weniger, obwohl alles eingetragen ist? Dann Hebamme oder Kinderarztpraxis anrufen.</span>` : null}</p>

    <div class="cols"><section><h2>Schlafzeiten</h2>
      <${Raster} days=${days} sel=${i} onSel=${pick} />
      <ul class="legend"><li><i class="night"></i>Nacht</li><li><i class="day"></i>Tag</li></ul></section>

    <section><h2>Schlaf pro Tag${mid(mean('sleep', total))}${mean('sleep', total) == null ? '' : ' h'}</h2>
      <${Bars} label="Schlafstunden pro Tag" days=${days} max=${24} unit=${6} band=${[n.totalLo, n.totalHi]} sel=${i} onSel=${pick}
        series=${[{ key: 'n', cls: 'night', name: 'Nacht', val: (/** @type {any} */ x) => x.sleepNight / HOUR }, { key: 'd', cls: 'day', name: 'Tag', val: (/** @type {any} */ x) => x.sleepDay / HOUR }]} />
      <p class="quiet small">Das getönte Band zeigt den üblichen Bereich von ${n.totalLo} bis ${n.totalHi} Stunden.</p></section>

    <section><h2>Mahlzeiten pro Tag${mid(mean('food', (x) => x.feeds + x.solids))}</h2>
      <${Bars} label="Mahlzeiten pro Tag" days=${days} max=${Math.ceil(maxFeed / 3) * 3} unit=${3} sel=${i} onSel=${pick}
        series=${[{ key: 'b', cls: 'breast', name: 'Stillen', val: (/** @type {any} */ x) => x.breast }, { key: 'f', cls: 'bottle', name: 'Flasche', val: (/** @type {any} */ x) => x.bottles }, { key: 's', cls: 'solid', name: foodName(child, now), val: (/** @type {any} */ x) => x.solids }]} />
      <ul class="legend">${drank || !ate ? html`<li><i class="breast"></i>Stillen</li><li><i class="bottle"></i>Flasche</li>` : null}${ate ? html`<li><i class="solid"></i>${foodName(child, now)}</li>` : null}</ul>
      ${sides.L + sides.R > 0 ? html`<p class="quiet small">Stillzeit links ${Math.round((sides.L / (sides.L + sides.R)) * 100)} %, rechts ${Math.round((sides.R / (sides.L + sides.R)) * 100)} %.</p>` : null}</section>

    <section><h2>${child.potty ? 'Klein und Groß' : 'Windeln'} pro Tag</h2>
      <${Bars} label=${child.potty ? 'Klein und Groß pro Tag' : 'Windeln pro Tag'} days=${days} max=${Math.ceil(maxDiaper / 3) * 3} unit=${3} sel=${i} onSel=${pick}
        series=${[{ key: 'w', cls: 'wet', name: 'Klein', val: (/** @type {any} */ x) => x.wet }, { key: 'd', cls: 'dirty', name: 'Groß', val: (/** @type {any} */ x) => x.dirty }]} />
      <ul class="legend"><li><i class="wet"></i>Klein</li><li><i class="dirty"></i>Groß</li></ul>
      <p class="quiet small">${child.potty ? 'Beides auf einmal' : 'Eine Windel mit beidem'} zählt einmal klein und einmal groß.</p></section>

    ${hits + missed > 0 ? html`<section><h2>Töpfchen</h2>
      <${Bars} label="Wohin es ging, pro Tag" days=${days} max=${Math.ceil(Math.max(6, ...days.map((x) => x.potty + x.filled + x.missed)) / 3) * 3} unit=${3} sel=${i} onSel=${pick}
        series=${[{ key: 'p', cls: 'potty', name: 'Töpfchen', val: (/** @type {any} */ x) => x.potty }, { key: 'w', cls: 'dry', name: 'Windel', val: (/** @type {any} */ x) => x.filled }, { key: 'm', cls: 'missed', name: 'Daneben', val: (/** @type {any} */ x) => x.missed }]} />
      <ul class="legend"><li><i class="potty"></i>Töpfchen</li><li><i class="dry"></i>Windel</li><li><i class="missed"></i>Daneben</li></ul>
      <p>In ${range} Tagen ${hits} von ${hits + missed + filled}-\u2060mal ins Töpfchen${missed ? `, ${missed}-\u2060mal daneben` : ''}.</p></section>` : null}

    ${days.some((x) => x.pumps) ? html`<section><h2>Abgepumpt pro Tag${pumped.length ? `, im Schnitt ${Math.round(pumped.reduce((a, x) => a + x.pumped, 0) / pumped.length)} ml` : ''}</h2>
      <${Bars} label="Abgepumpte Milch pro Tag in ml" days=${days} max=${maxPump} unit=${maxPump / 2} sel=${i} onSel=${pick} series=${[{ key: 'p', cls: 'pump', name: 'Abgepumpt', val: (/** @type {any} */ x) => x.pumped }]} /></section>` : null}
    <${Growth} /></div>

    <section class="pickday" aria-live="polite"><h2>${dayName(d.day, now)} im Detail</h2>
      <dl class="facts">
        <div><dt>Nachtschlaf</dt><dd>${duration(d.sleepNight)}</dd></div>
        <div><dt>Tagschlaf</dt><dd>${duration(d.sleepDay)}${d.naps ? `, ${d.naps} Nickerchen` : ''}</dd></div>
        <div><dt>Längster Schlaf</dt><dd>${d.longest ? duration(d.longest) : 'keiner'}</dd></div>
        ${drank || !meals ? html`<div><dt>Gestillt</dt><dd>${d.breast}-\u2060mal${d.left + d.right > 0 ? `, links ${Math.round(d.left / MIN)} min, rechts ${Math.round(d.right / MIN)} min` : ''}</dd></div>
        <div><dt>Flasche</dt><dd>${d.bottles}-\u2060mal${d.ml ? `, ${d.ml} ml` : ''}</dd></div>` : null}
        ${d.solids || meals ? html`<div><dt>${foodName(child, d.day)}</dt><dd>${d.solids}-\u2060mal</dd></div>` : null}
        ${d.pumps ? html`<div><dt>Abgepumpt</dt><dd>${d.pumps}-\u2060mal, ${d.pumped} ml</dd></div>` : null}
        <div><dt>${child.potty ? 'Klein und Groß' : 'Windeln'}</dt><dd>${d.wet} klein, ${d.dirty} groß</dd></div>
        ${d.potty || d.missed ? html`<div><dt>Töpfchen</dt><dd>${d.potty}-\u2060mal${d.missed ? `, ${d.missed}-\u2060mal daneben` : ''}</dd></div>` : null}
      </dl>
      <p class="quiet small">Auf einen Tag in den Diagrammen tippen, um ihn hier zu sehen.</p></section>
  </main>`;
}
