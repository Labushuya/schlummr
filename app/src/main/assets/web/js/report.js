// Bericht für die Praxis als eigenständige HTML-Seite. Gedruckt wird sie in einer eigenen WebView ohne JavaScript und ohne Netz.

import { addDays, clock, dateOf, duration, fromIsoDate, startOfDay } from './time.js';
import { SITE, careItems, careState, degrees, dosesOf, partName, planText } from './health.js';
import { foodName, solidName } from './food.js';
import { outName } from './potty.js';
import { TEETH, stepTitle, toothName } from './develop.js';
import { ageLabel, averages, dayStats, noted, statusOf } from './rhythm.js';
import { STOOL, TYPE, careTitle, cm, kg } from './labels.js';

/** Alles, was jemand eingetippt hat, geht hier durch. @param {any} s */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Ab so vielen Tagen steht je Woche eine Zeile. */
const WEEKLY = 31;
const num = (/** @type {number} */ n, digits = 1) => n.toLocaleString('de-DE', { maximumFractionDigits: digits });
const short = (/** @type {number} */ t) => new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
const stamp = (/** @type {number} */ t) => `${short(t)} ${clock(t)}`;

/** @param {string[]} head @param {(string|number)[][]} rows Zellen sind schon maskiert @param {boolean} [wrap] erste Spalte darf umbrechen */
const table = (head, rows, wrap = false) => `<table${wrap ? ' class="wrap"' : ''}><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
/** @param {string} title @param {string} body */
const part = (title, body) => (body ? `<section><h2>${title}</h2>${body}</section>` : '');

const CSS = `@page{size:A4;margin:16mm 15mm}*{box-sizing:border-box}body{margin:0;font:10.5pt/1.4 sans-serif;color:#1c1722}
header{display:flex;justify-content:space-between;align-items:flex-end;gap:12mm;border-bottom:2pt solid #6b55ae;padding-bottom:3mm}
h1{font-size:19pt;line-height:1.15;margin:0}header p{margin:1mm 0 0}header div:last-child{text-align:right;white-space:nowrap}
h2{font-size:12.5pt;margin:7mm 0 2mm;break-after:avoid}p{margin:0 0 2mm}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th{text-align:left;font-weight:600;border-bottom:1pt solid #1c1722;padding:1mm 4mm 1mm 0;vertical-align:bottom}
td{border-bottom:.5pt solid #c9c0d2;padding:1mm 4mm 1mm 0;vertical-align:top}tr{break-inside:avoid}thead{display:table-header-group}td:first-child{white-space:nowrap}.wrap td:first-child{white-space:normal}
dl{display:flex;flex-wrap:wrap;margin:4mm 0 0;gap:3mm 0}dl div{width:25%}dt{font-size:9.5pt;color:#594e66}dd{margin:0;font-size:13.5pt;font-weight:600}
ul{margin:0;padding-left:5mm}footer{margin-top:9mm;padding-top:2mm;border-top:.5pt solid #c9c0d2;font-size:9pt;color:#594e66}`;

/** @param {import('./store.js').Store} store @param {any} child @param {number} days @param {number} now @param {string} version @returns {string} */
export function buildReport(store, child, days, now, version) {
  const today = startOfDay(now);
  const from = startOfDay(addDays(today, 1 - days));
  const all = store.events.filter((e) => e.child === child.id);
  const list = all.filter((e) => (e.end ?? now) >= from);
  const model = statusOf(child, store.events, now).model;
  const stats = Array.from({ length: days }, (_, i) => dayStats(child, list, startOfDay(addDays(from, i)), now, model));
  const { mean, full } = averages(stats, all, child.id, now);
  const of = (/** @type {string} */ type) => list.filter((e) => e.type === type && e.start >= from);
  const show = (/** @type {number|null} */ v, /** @type {(v:number)=>string} */ f) => (v == null ? '–' : f(v));

  const sleep = mean('sleep', (d) => d.sleepDay + d.sleepNight);
  const ml = mean('food', (d) => d.ml);
  const sum = (/** @type {'potty'|'missed'|'filled'} */ k) => stats.reduce((a, d) => a + d[k], 0);
  const potty = sum('potty') || sum('missed') ? [['Ins Töpfchen', `${sum('potty')} von ${sum('potty') + sum('missed') + sum('filled')}`]] : [];
  const overview = `<dl>${[['Schlaf am Tag', show(sleep, (v) => duration(v))], ['Mahlzeiten am Tag', show(mean('food', (d) => d.feeds + d.solids), (v) => num(v))], [child.potty ? 'Klein, groß am Tag' : 'Windeln klein, groß', `${show(mean('diaper', (d) => d.wet), (v) => num(v))} / ${show(mean('diaper', (d) => d.dirty), (v) => num(v))}`], ['Aus der Flasche', ml ? `${num(ml, 0)} ml` : 'keine'], ...potty]
    .map(([t, d]) => `<div><dt>${t}</dt><dd>${d}</dd></div>`).join('')}</dl><p style="margin-top:2mm">${full.length ? `Durchschnitt aus ${full.length} ganzen Tagen mit Einträgen. Tage, an denen von einer Art nichts eingetragen ist, zählen dort nicht mit.` : 'Noch kein ganzer Tag mit Einträgen.'}</p>`;

  const head = ['', 'Nacht', 'Tag', 'Gestillt', 'Flasche', foodName(child, now), 'Klein', 'Groß'];
  const cells = (/** @type {any[]} */ ds) => {
    const m = ds.length > 1 ? averages(ds, all, child.id, now).mean : (/** @type {any} */ _, /** @type {(d:any)=>number} */ f) => f(ds[0]);
    const time = (/** @type {number|null} */ v) => (v ? duration(v) : '');
    const n = (/** @type {'food'|'diaper'} */ kind, /** @type {string} */ k) => { const v = m(kind, (/** @type {any} */ d) => d[k]); return v ? num(v) : ''; };
    const bottles = n('food', 'bottles');
    return [time(m('sleep', (d) => d.sleepNight)), time(m('sleep', (d) => d.sleepDay)), n('food', 'breast'), bottles ? `${bottles} (${num(m('food', (d) => d.ml) ?? 0, 0)} ml)` : '', n('food', 'solids'), n('diaper', 'wet'), n('diaper', 'dirty')];
  };
  /** @type {(string|number)[][]} */ const rows = [];
  if (days <= WEEKLY) for (const d of [...stats].reverse()) { if (noted(d)) rows.push([`${new Date(d.day).toLocaleDateString('de-DE', { weekday: 'short' })} ${short(d.day)}${d.day === today ? ', bisher' : ''}`, ...cells([d])]); }
  else for (let i = stats.length; i > 0; i -= 7) {
    const week = stats.slice(Math.max(0, i - 7), i).filter((d) => full.includes(d));
    if (week.length) rows.push([`${short(week[0].day)} bis ${short(week[week.length - 1].day)}`, ...cells(week)]);
  }

  const temps = of('temp').reverse().map((e) => [stamp(e.start), degrees(e.data.c), SITE[e.data.site] ?? '', esc(e.note)]);
  const meds = store.plans(child.id).map((p) => ({ p, doses: dosesOf(p, list).filter((e) => e.start >= from) })).filter(({ p, doses }) => doses.length || !p.data.ended)
    .map(({ p, doses }) => [`${esc(p.data.name)}${p.data.dose ? `, ${esc(p.data.dose)}` : ''}`, esc(planText(p.data)), String(doses.length), doses.length ? (p.data.mode === 'need' && doses.length <= 12 ? doses.map((e) => stamp(e.start)).join(', ') : `zuletzt ${stamp(doses[doses.length - 1].start)}`) : '']);
  const known = new Set(store.plans(child.id).map((p) => p.id));
  for (const e of of('med')) if (!known.has(e.data.plan)) meds.push([[e.data.name, e.data.dose].filter(Boolean).map(esc).join(', '), 'Einzeln eingetragen', '1', stamp(e.start)]);
  const growth = all.filter((e) => e.type === 'growth').slice(-8).reverse().map((e) => [dateOf(e.start), e.data.g ? kg(e.data.g) : '', e.data.mm ? cm(e.data.mm) : '', e.data.head ? cm(e.data.head) : '']);
  const care = store.care(child.id);
  const items = careItems(child);
  const done = items.filter((i) => care.get(i.key)?.data.done).sort((a, b) => care.get(b.key).data.done - care.get(a.key).data.done)
    .map((i) => { const r = care.get(i.key); return [dateOf(r.data.done), i.title, (r.data.got ?? []).map(partName).join(', '), esc(r.note)]; });
  const ask = items.filter((i) => { const r = care.get(i.key); return r?.note && !r.data.done && careState(i, r, now) !== 'skip'; }).map((i) => `<li>${esc(care.get(i.key).note)} (${i.title})</li>`).join('');
  const odd = of('diaper').filter((e) => ['pale', 'red', 'black'].includes(e.data.color)).reverse().map((e) => [stamp(e.start), `Stuhl ${STOOL[e.data.color].name}`, esc(e.note)]);
  const teeth = store.teeth(child.id);
  const newest = [...teeth.values()].filter((e) => e.start >= from).map((e) => toothName(e.data.tooth));
  const steps = all.filter((e) => e.type === 'milestone').slice(-15).reverse().map((e) => [dateOf(e.start), ageLabel(child, e.start), esc(stepTitle(e)), esc(e.note)]);
  const growing = [teeth.size ? `<p>${teeth.size} von ${TEETH.length} Milchzähnen eingetragen${newest.length ? `, neu im Zeitraum: ${newest.join('; ')}` : ''}.</p>` : '', steps.length ? table(['Tag', 'Alter', 'Meilenstein', 'Notiz'], steps) : ''].join('');
  const notes = list.filter((e) => e.note && e.start >= from && !['temp', 'care', 'milestone'].includes(e.type) && !(e.type === 'diaper' && ['pale', 'red', 'black'].includes(e.data.color))).reverse()
    .map((e) => [stamp(e.start), e.type === 'care' ? careTitle(e) : e.type === 'solid' ? solidName(e) : e.type === 'diaper' ? outName(e) : TYPE[/** @type {'sleep'} */ (e.type)], esc(e.note)]);

  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Bericht für ${esc(child.name)}</title><style>${CSS}</style></head><body>
<header><div><h1>${esc(child.name)}</h1><p>geboren am ${dateOf(fromIsoDate(child.birth))}, ${ageLabel(child, now)} alt${child.due ? `, errechneter Termin ${dateOf(fromIsoDate(child.due))}` : ''}</p></div>
<div><b>${short(from)} bis ${dateOf(now)}</b><p>${days} Tage</p></div></header>
${overview}
${part('Fragen an die Praxis', ask && `<ul>${ask}</ul>`)}
${part('Auffälliger Stuhl', odd.length ? table(['Zeit', 'Was', 'Notiz'], odd) : '')}
${part('Temperatur', temps.length ? table(['Zeit', 'Temperatur', 'Gemessen', 'Notiz'], temps) : '')}
${part('Medikamente', meds.length ? table(['Mittel', 'Plan', 'Gaben', 'Wann'], meds, true) : '')}
${part('Gewicht und Größe', growth.length ? table(['Tag', 'Gewicht', 'Größe', 'Kopfumfang'], growth) : '')}
${part('Entwicklung', growing)}
${part(days <= WEEKLY ? 'Tag für Tag' : 'Woche für Woche, Durchschnitt je Tag', rows.length ? table(head, rows) : '<p>Im Zeitraum ist nichts eingetragen.</p>')}
${part('Untersuchungen und Impfungen', done.length ? table(['Tag', 'Termin', 'Geimpft', 'Notiz'], done) : '')}
${part('Notizen', notes.length ? table(['Zeit', 'Eintrag', 'Notiz'], notes) : '')}
<footer>Von den Eltern in schlummr ${esc(version)} eingetragen, erstellt am ${dateOf(now)} um ${clock(now)}. Keine ärztliche Bewertung.</footer></body></html>`;
}
