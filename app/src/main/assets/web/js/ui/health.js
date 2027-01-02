// Gesundheit: Medikamente, Temperatur und Vorsorge. Die Regeln dazu stehen in ../health.js

import { html, useState } from '../../vendor/preact-htm.js';
import { DAY, MIN, addDays, atMinute, clock, clockOfMinutes, dateOf, dayShort, fromIsoDate, startOfDay, toIsoDate } from '../time.js';
import { careItems, careState, degrees, doseWarning, medState, partName, planText, tempHint } from '../health.js';
import { ageOf } from '../rhythm.js';
import { sinceText } from '../live.js';
import { buildReport } from '../report.js';
import { exactAlarmsAllowed, haptic, notificationsAllowed, openExactAlarmSettings, openUrl, print, requestNotifications } from '../native.js';
import { Choice, Sheet, Switch, describe, useApp, useWidth } from './common.js';
import { Badge, Icon } from './icons.js';
import { Milestones, Teeth } from './develop.js';

/** "8. Dez.", weiter weg mit Jahr @param {number} t @param {number} now */
const near = (t, now) => (Math.abs(t - now) < 180 * DAY ? new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }) : dateOf(t));
/** "20:15", "morgen, 08:00" oder "8. Dez., 08:00" @param {number} t @param {number} now */
function soon(t, now) {
  if (t < now) return sinceText(t, now);
  const d = startOfDay(t);
  if (d === startOfDay(now)) return clock(t);
  if (d === startOfDay(addDays(startOfDay(now), 1))) return `morgen, ${clock(t)}`;
  return `${near(t, now)}, ${clock(t)}`;
}

// ---------------------------------------------------------------- Medikamente

/** Offene Gabe oder nichts. @param {import('../store.js').Store} store @param {any} plan @param {any} st */
const openDose = (store, plan, st) => (st.due && store.settings.medSkip[plan.id] !== st.due ? st.due : 0);

/** Eintragen mit einem Tipp. Spricht nach den eigenen Angaben etwas dagegen, erst nachfragen. @returns {(plan:any)=>void} */
function useGive() {
  const { store, now, openSheet, toast } = useApp();
  return (plan) => {
    const p = plan.data;
    haptic();
    if (doseWarning(plan, store.events, now)) return openSheet({ kind: 'new', type: 'med', plan: plan.id });
    const e = store.add(plan.child, 'med', now, now, { plan: plan.id, name: p.name, ...(p.dose ? { dose: p.dose } : {}) });
    return toast({ text: `${p.name} eingetragen`, actions: [{ label: 'Rückgängig', run: () => store.remove(e.id) }] });
  };
}

/** Eine Erinnerung nützt nur, wenn sie erscheinen darf. */
const allowReminders = () => { if (!notificationsAllowed()) requestNotifications(); };

/** Ohne eigene Freigabe stellt Android ab Version 14 keine genauen Wecker. */
export function LateNote() {
  return exactAlarmsAllowed() ? null : html`<p class="note">Android darf Erinnerungen gerade verschieben, manchmal bis zu einer Stunde. <button class="link" onClick=${() => openExactAlarmSettings()}>Pünktlich erlauben</button></p>`;
}

/** Der Stand eines Mittels in einem Satz. @param {any} plan @param {ReturnType<typeof medState>} st @param {number} now @param {number} due */
function medLine(plan, st, now, due) {
  if (plan.data.mode === 'daily') {
    if (due) return `Offen seit ${sinceText(due, now)}`;
    const next = st.next ? `wieder ${soon(st.next, now)}` : '';
    return [st.last ? `Zuletzt ${sinceText(st.last.start, now)}` : '', next].filter(Boolean).join(', ') || 'Noch nicht gegeben';
  }
  if (!st.last) return 'Noch nicht gegeben';
  return [`Zuletzt ${sinceText(st.last.start, now)}`, st.freeAt ? `frühestens wieder ab ${soon(st.freeAt, now)}` : plan.data.gap ? 'Abstand ist um' : ''].filter(Boolean).join(', ');
}

/** @param {{plan:any}} p */
function MedRow({ plan }) {
  const { store, now, openSheet } = useApp();
  const give = useGive();
  const st = medState(plan, store.events, now);
  const due = openDose(store, plan, st);
  return html`<li class="med"><button class="last-main" onClick=${() => openSheet({ kind: 'plan', id: plan.id })} aria-label=${[`${plan.data.name} ändern`, plan.data.dose, medLine(plan, st, now, due)].filter(Boolean).join(', ')}><${Badge} tone="med" outline=${st.doneToday || !!st.freeAt} />
      <span><b>${plan.data.name}</b>${plan.data.dose ? html`<small>${plan.data.dose}</small>` : null}<small class=${due ? 'now' : ''}>${medLine(plan, st, now, due)}</small></span></button>
    <button class=${`give ${due ? 'go' : ''}`} onClick=${() => give(plan)}>${due ? 'Gegeben' : 'Eintragen'}</button></li>`;
}

/** Vielleicht hat das andere Handy schon etwas eingetragen, das hier noch fehlt. */
function StaleNote() {
  const { store, now } = useApp();
  const s = store.settings;
  if (!s.syncUrl || s.devices.length < 2 || (!store.syncTrouble && now - s.syncedAt < 30 * MIN)) return null;
  return html`<p class="note">Zuletzt abgeglichen ${sinceText(s.syncedAt, now)}. Frag kurz nach, ob schon etwas gegeben wurde, das hier noch fehlt.</p>`;
}

function Medicines() {
  const { store, now, openSheet } = useApp();
  const [old, setOld] = useState(false);
  const child = store.child;
  if (!child) return null;
  const all = store.plans(child.id);
  const on = all.filter((p) => medState(p, [], now).running);
  const off = all.filter((p) => !on.includes(p));
  const vitamin = !all.length && ageOf(child, now).weeks < 78;
  return html`<section><div class="head-row"><h2>Medikamente</h2><button class="link" onClick=${() => openSheet({ kind: 'plan' })}><${Icon} name="plus" size=${18} />Anlegen</button></div>
    ${on.length ? html`<${StaleNote} /><ul class="meds">${on.map((p) => html`<${MedRow} key=${p.id} plan=${p} />`)}</ul>`
      : html`<p class="quiet">Legt an, was euer Kind bekommt. Dann seht ihr beide, wann es zuletzt etwas gab, und die App erinnert ans nächste Mal.</p>`}
    ${vitamin ? html`<div class="pills"><button onClick=${() => openSheet({ kind: 'plan', name: 'Vitamin D' })}>Vitamin D anlegen</button></div>` : null}
    ${off.length ? html`<button class="link" aria-expanded=${old} onClick=${() => setOld(!old)}>${old ? 'Beendete ausblenden' : `Beendet (${off.length})`}</button>` : null}
    ${old ? html`<ul class="picklist">${off.map((p) => html`<li><button onClick=${() => openSheet({ kind: 'plan', id: p.id })}><span><b>${p.data.name}</b><small>${planText(p.data)}</small></span><${Icon} name="next" size=${20} /></button></li>`)}</ul>` : null}
  </section>`;
}

/** Fällige Medikamente auf der Startseite. */
export function DueCard() {
  const { store, now, go } = useApp();
  const give = useGive();
  const child = store.child;
  if (!child) return null;
  const open = store.plans(child.id).map((plan) => ({ plan, due: openDose(store, plan, medState(plan, store.events, now)) })).filter((x) => x.due);
  if (!open.length) return null;
  return html`<section class="card due" aria-label="Fällige Medikamente">${open.map(({ plan, due }) => html`<div key=${plan.id}>
    <button class="last-main" onClick=${() => go('health')}><${Badge} tone="med" /><span><b>${[plan.data.name, plan.data.dose].filter(Boolean).join(', ')}</b><small>Geplant für ${sinceText(due, now)}</small></span></button>
    <div class="chips"><button class="on" data-tone="med" onClick=${() => give(plan)}><${Icon} name="check" size=${18} />Gegeben</button>
      <button onClick=${() => store.set({ medSkip: { ...store.settings.medSkip, [plan.id]: due } })}>Diesmal nicht</button></div></div>`)}</section>`;
}

const HOURS = [[1, [480]], [2, [480, 1200]], [3, [480, 840, 1200]], [4, [480, 720, 960, 1200]]];
/** @param {string} v */
const whole = (v) => { const n = Number(v.trim().replace(',', '.')); return v.trim() && n > 0 ? n : undefined; };

/** Ein Mittel anlegen oder ändern. Abstände und Mengen schlägt die App nie vor. @param {{id?:string, name?:string}} p */
export function PlanSheet({ id, name = '' }) {
  const { store, now, closeSheet, toast } = useApp();
  const orig = id ? store.records.get(id) : null;
  const [p, setP] = useState(() => ({ name, dose: '', mode: 'daily', times: [480], until: null, remind: true, ...orig?.data }));
  const [text, setText] = useState({ gap: p.gap ? String(p.gap).replace('.', ',') : '', max: p.max ? String(p.max) : '' });
  if (id && !orig) return null;
  const set = (/** @type {any} */ x) => setP({ ...p, ...x });
  const daily = p.mode === 'daily';
  const gap = whole(text.gap);
  const max = whole(text.max);
  const error = !p.name.trim() ? ' ' : daily && new Set(p.times).size < p.times.length ? 'Zwei Uhrzeiten sind gleich.' : !daily && ((text.gap && !(gap && gap <= 72)) || (text.max && !(max && Number.isInteger(max) && max <= 24))) ? 'Bei Abstand und Höchstzahl bitte nur Zahlen eintragen.' : '';
  const ended = !!p.ended || (!!p.until && fromIsoDate(p.until) < startOfDay(now));
  const save = (/** @type {any} */ more = {}) => {
    const data = { name: p.name.trim(), dose: p.dose.trim(), mode: p.mode, ...(daily ? { times: [...p.times].sort((a, b) => a - b), until: p.until || null, remind: p.remind } : { gap, max }), ended: false, ...more };
    if (id) store.update(id, { data });
    else store.add(store.child?.id ?? '', 'plan', now, now, data);
    closeSheet();
    if (daily && p.remind && !data.ended) allowReminders();
  };
  const remove = () => {
    if (!id) return;
    store.remove(id);
    closeSheet();
    toast({ text: `${orig.data.name} gelöscht`, actions: [{ label: 'Rückgängig', run: () => store.update(id, { deleted: false }) }] });
  };
  return html`<${Sheet} title=${id ? 'Medikament ändern' : 'Medikament anlegen'} tone="med" onClose=${closeSheet}>
    <label class="field"><span>Name</span><input type="text" value=${p.name} maxlength="60" autocomplete="off" onInput=${(/** @type {any} */ e) => set({ name: e.target.value })} /></label>
    <label class="field"><span>Menge pro Gabe, wie auf dem Rezept</span><input type="text" value=${p.dose} maxlength="60" autocomplete="off" placeholder="Anzahl und Einheit" onInput=${(/** @type {any} */ e) => set({ dose: e.target.value })} /></label>
    <${Choice} label="Wann" value=${p.mode} onChange=${(/** @type {string} */ mode) => set({ mode })} options=${[['daily', 'Täglich'], ['need', 'Bei Bedarf']]} />
    ${daily ? html`<div class="field"><span>Wie oft am Tag?</span><${Choice} label="Wie oft am Tag" value=${p.times.length} onChange=${(/** @type {number} */ n) => set({ times: HOURS.find(([k]) => k === n)?.[1] })} options=${[[1, '1-\u2060mal'], [2, '2-\u2060mal'], [3, '3-\u2060mal'], [4, '4-\u2060mal']]} /></div>
        <div class="field"><span>Uhrzeiten</span><div class="times">${p.times.map((/** @type {number} */ m, /** @type {number} */ i) => html`<input type="time" aria-label=${`${i + 1}. Uhrzeit`} value=${clockOfMinutes(m)} onInput=${(/** @type {any} */ e) => e.target.value && set({ times: p.times.map((/** @type {number} */ x, /** @type {number} */ k) => (k === i ? Number(e.target.value.slice(0, 2)) * 60 + Number(e.target.value.slice(3, 5)) : x)) })} />`)}</div></div>
        <label class="field"><span>Letzter Tag, falls es endet</span><input type="date" value=${p.until ?? ''} onInput=${(/** @type {any} */ e) => set({ until: e.target.value || null })} /></label>
        <${Switch} label="Erinnern" hint="Zur Uhrzeit, mit der Taste „Gegeben“ in der Benachrichtigung." on=${p.remind} onChange=${(/** @type {boolean} */ remind) => set({ remind })} />
        ${p.remind ? html`<${LateNote} />` : null}
        ${/vitamin\s*d/i.test(p.name) ? html`<p class="quiet small">Empfohlen wird Vitamin D täglich bis zum zweiten Frühsommer, den euer Kind erlebt. Nehmt nur das Mittel und die Menge aus eurer Praxis, zu viel kann schaden.</p>` : null}`
      : html`<div class="two">
          <label class="field"><span>Abstand in Stunden</span><input type="text" inputmode="decimal" maxlength="4" autocomplete="off" value=${text.gap} onInput=${(/** @type {any} */ e) => setText({ ...text, gap: e.target.value })} /></label>
          <label class="field"><span>Höchstens in 24 Stunden</span><input type="text" inputmode="numeric" maxlength="2" autocomplete="off" value=${text.max} onInput=${(/** @type {any} */ e) => setText({ ...text, max: e.target.value })} /></label></div>
        <p class="quiet small">Beides steht auf dem Rezept oder im Beipackzettel und hängt vom Gewicht ab. Die App rechnet nur mit euren Angaben und schlägt nichts vor. Ohne Angabe warnt sie nicht.</p>`}
    ${error.trim() ? html`<p class="note" role="alert">${error}</p>` : null}
    <button class="primary" data-tone="med" disabled=${!!error} onClick=${() => save()}>${ended && id ? 'Speichern und wieder geben' : 'Speichern'}</button>
    ${id ? html`<div class="links">${ended ? null : html`<button class="link" onClick=${() => save({ ended: true })}>Mittel beenden</button>`}<button class="link" onClick=${remove}>Löschen</button></div>` : null}
  <//>`;
}

// ---------------------------------------------------------------- Temperatur

/** Die letzten drei Tage mit fester Skala, damit ein Zehntel nicht wie ein Sprung aussieht. @param {{list:any[], limit:number, now:number}} p */
function TempChart({ list, limit, now }) {
  const [box, width] = useWidth();
  const h = 150;
  const left = 30;
  const from = Math.min(list[0].start, now - DAY);
  const lo = Math.min(360, ...list.map((e) => e.data.c)) - 2;
  const hi = Math.max(395, ...list.map((e) => e.data.c)) + 3;
  const x = (/** @type {number} */ t) => left + 6 + ((t - from) / (now - from)) * (width - left - 14);
  const y = (/** @type {number} */ c) => 8 + (1 - (c - lo) / (hi - lo)) * (h - 12);
  const days = Array.from({ length: 4 }, (_, i) => startOfDay(addDays(startOfDay(now), -i)));
  return html`<div class="chart" ref=${box}>${width ? html`<svg width=${width} height=${h + 20} role="img" aria-label=${`Temperatur seit ${sinceText(from, now)}`}>
    ${[360, 370, 380, 390, 400, 410].filter((c) => c > lo && c < hi).map((c) => html`<g><line class="grid" x1=${left} x2=${width} y1=${y(c)} y2=${y(c)} /><text class="axis" x=${left - 6} y=${y(c) + 4} text-anchor="end">${c / 10}</text></g>`)}
    ${days.map((t) => {
      const [a, z] = [x(Math.max(t, from)), x(Math.min(addDays(t, 1), now))];
      // Tage ohne genug Platz bleiben ohne Namen
      return html`<g>${t > from ? html`<line class="grid" x1=${a} x2=${a} y1="4" y2=${h + 18} />` : null}${z - a > 58 ? html`<text class="axis" x=${a + (t > from ? 6 : 0)} y=${h + 16}>${t === startOfDay(now) ? 'Heute' : dayShort(t).split(',')[0]}</text>` : null}</g>`;
    })}
    <line class="limit" x1=${left} x2=${width} y1=${y(limit)} y2=${y(limit)} />
    <path class="temp-line" d=${list.map((e, i) => `${i ? 'L' : 'M'}${x(e.start).toFixed(1)} ${y(e.data.c).toFixed(1)}`).join('')} />
    ${list.map((e) => html`<circle class="temp-dot" cx=${x(e.start)} cy=${y(e.data.c)} r="5" />`)}
  </svg>` : null}</div>`;
}

function Temperature() {
  const { store, now, openSheet } = useApp();
  const child = store.child;
  if (!child) return null;
  const all = store.events.filter((e) => e.child === child.id && e.type === 'temp');
  const last = all.at(-1);
  const list = all.filter((e) => e.start > now - 3 * DAY);
  const fresh = last && now - last.start < DAY;
  const hint = fresh ? tempHint(last.data.c, last.data.site, child, last.start) : null;
  const limit = tempHint(380, 'po', child, now).urgent ? 380 : 385;
  return html`<section><div class="head-row"><h2>Temperatur</h2><button class="link" onClick=${() => openSheet({ kind: 'new', type: 'temp' })}><${Icon} name="plus" size=${18} />Messung</button></div>
    ${!last ? html`<p class="quiet">Noch nichts gemessen.</p>`
      : !list.length ? html`<p class="quiet">Zuletzt ${degrees(last.data.c)} am ${dateOf(last.start)}.</p>`
      : html`<button class="reading" onClick=${() => openSheet({ kind: 'edit', id: last.id })} aria-label=${`${degrees(last.data.c)} ändern`}><b>${degrees(last.data.c)}</b><small>${[sinceText(last.start, now), describe(last, now).detail].filter(Boolean).join(', ')}</small></button>
        ${hint?.text ? html`<p class=${hint.level === 'fever' || hint.level === 'high' ? 'note' : 'quiet'} role=${hint.urgent ? 'alert' : null}>${hint.text}</p>` : null}
        ${list.length > 1 ? html`<${TempChart} list=${list} limit=${limit} now=${now} /><p class="quiet small">Die letzten drei Tage. Gestrichelt: ab hier zählt es ${limit === 380 ? 'unter drei Monaten ' : ''}als Fieber.</p>` : null}`}
  </section>`;
}

// ---------------------------------------------------------------- Vorsorge

/** Alle Untersuchungen und Impfungen mit Stand. @param {import('../store.js').Store} store @param {any} child @param {number} now */
function careList(store, child, now) {
  const recs = store.care(child.id);
  return careItems(child).map((item) => { const rec = recs.get(item.key); return { item, rec, state: careState(item, rec, now) }; });
}
/** @param {import('../health.js').Care} item @param {any} rec @param {string} state @param {number} now */
function careLine(item, rec, state, now) {
  switch (state) {
    case 'done': return near(rec.data.done, now);
    case 'planned': return `Termin ${soon(rec.data.planned, now)}`;
    case 'waiting': return 'War der Termin schon?';
    case 'skip': return 'Nicht vorgesehen';
    case 'later': return `ab ${near(item.from, now)}`;
    case 'past': return 'Nicht eingetragen';
    default: return item.kind === 'u' && now >= startOfDay(item.to) + DAY ? `nur noch bis ${near(item.last, now)}` : now < item.from ? `ab ${near(item.from, now)}` : item.kind === 'u' ? `bis ${near(item.to, now)}` : 'jetzt empfohlen';
  }
}

/** @param {{x:{item:import('../health.js').Care, rec:any, state:string}}} p */
function CareRow({ x: { item, rec, state } }) {
  const { now, openSheet } = useApp();
  const hot = state === 'open' || state === 'waiting' || state === 'planned';
  return html`<li><button class="event" onClick=${() => openSheet({ kind: 'care', careKey: item.key })}>
    <span class=${`badge ${hot || state === 'done' ? '' : 'outline'}`} data-tone="care" aria-hidden="true">${state === 'done' ? html`<${Icon} name="check" />` : item.kind === 'u' ? html`<b>${item.title}</b>` : html`<${Icon} name="shot" />`}</span>
    <span class="event-main"><span class="event-text"><span>${item.title}</span><small>${item.kind === 'u' ? item.when : item.parts.map((p) => partName(p).replace(/ \(\d\. Dosis.*/, '')).filter((p) => p !== item.title).join(', ') || item.when}</small></span>
      <span class=${`event-when ${state === 'waiting' ? 'hot' : ''}`}><small>${careLine(item, rec, state, now)}</small></span></span></button></li>`;
}

function CarePlan() {
  const { store, now } = useApp();
  const [more, setMore] = useState(false);
  const [past, setPast] = useState(false);
  const child = store.child;
  if (!child) return null;
  const list = careList(store, child, now);
  const hot = ['waiting', 'planned', 'open'].flatMap((s) => list.filter((x) => x.state === s));
  const later = list.filter((x) => x.state === 'later');
  const rest = list.filter((x) => ['done', 'skip', 'past'].includes(x.state)).reverse();
  return html`<section><div class="head-row"><h2>Vorsorge und Impfungen</h2></div>
    ${hot.length ? html`<ul class="events">${hot.map((x) => html`<${CareRow} key=${x.item.key} x=${x} />`)}</ul>` : html`<p class="quiet">Gerade steht nichts an.</p>`}
    ${later.length ? html`<h3>Als Nächstes</h3><ul class="events">${(more ? later : later.slice(0, 2)).map((x) => html`<${CareRow} key=${x.item.key} x=${x} />`)}</ul>
      ${later.length > 2 ? html`<button class="link" aria-expanded=${more} onClick=${() => setMore(!more)}>${more ? 'Weniger zeigen' : `Alle ${later.length} zeigen`}</button>` : null}` : null}
    ${rest.length ? html`<button class="link" aria-expanded=${past} onClick=${() => setPast(!past)}>${past ? 'Vergangene ausblenden' : `Erledigt und vergangen (${rest.length})`}</button>
      ${past ? html`<ul class="events">${rest.map((x) => html`<${CareRow} key=${x.item.key} x=${x} />`)}</ul>` : null}` : null}
    <p class="quiet small">Zeiträume nach <button class="link inline" onClick=${() => openUrl('https://www.g-ba.de/richtlinien/15/')}>Kinder-Richtlinie</button> und <button class="link inline" onClick=${() => openUrl('https://www.rki.de/DE/Aktuelles/Publikationen/Epidemiologisches-Bulletin/2026/04_26.pdf?__blob=publicationFile&v=3')}>Impfkalender der STIKO</button>, Stand 2026. Was für euer Kind passt, sagt die Kinderarztpraxis.</p>
  </section>`;
}

/** Hinweis auf der Startseite: Termin steht an, war gerade oder sollte gemacht werden. */
export function CareCard() {
  const { store, now, go, openSheet } = useApp();
  const child = store.child;
  if (!child) return null;
  const list = careList(store, child, now).filter((x) => x.item.key !== 'u1');
  const asked = list.find((x) => x.state === 'waiting');
  if (asked) return html`<section class="ask" aria-label="Vorsorge"><h2>War ${asked.item.kind === 'u' ? 'die ' : ''}${asked.item.title} schon?</h2>
    <p class="quiet">Der Termin war ${sinceText(asked.rec.data.planned, now)}.</p>
    <div class="chips"><button class="go" onClick=${() => openSheet({ kind: 'care', careKey: asked.item.key, as: 'done' })}>Ja, eintragen</button><button onClick=${() => openSheet({ kind: 'care', careKey: asked.item.key, as: 'planned' })}>Neuer Termin</button></div></section>`;
  const next = list.filter((x) => x.state === 'planned' && x.rec.data.planned < addDays(startOfDay(now), 2)).sort((a, b) => a.rec.data.planned - b.rec.data.planned)[0];
  if (next) return html`<section class="card" aria-label="Vorsorge"><button class="last-main" onClick=${() => openSheet({ kind: 'care', careKey: next.item.key })}><${Badge} tone="care" /><span><b>${next.item.title}</b><small>${startOfDay(next.rec.data.planned) === startOfDay(now) ? 'Heute' : 'Morgen'} um ${clock(next.rec.data.planned)}. Gelbes Heft, Impfpass und Versichertenkarte einpacken.</small></span></button></section>`;
  // Eigene Termine zeigt die App immer, nur das Nachfragen lässt sich abschalten
  if (!store.settings.careHints) return null;
  const snooze = store.settings.careSnooze;
  const open = list.filter((x) => x.state === 'open' && !(snooze[`${child.id}.${x.item.key}`] > now));
  if (!open.length) return null;
  const later = () => store.set({ careSnooze: { ...Object.fromEntries(Object.entries(snooze).filter(([, t]) => t > now)), ...Object.fromEntries(open.map((x) => [`${child.id}.${x.item.key}`, now + 14 * DAY])) } });
  return html`<section class="card" aria-label="Vorsorge"><button class="last-main" onClick=${() => go('health')}><${Badge} tone="care" /><span><b>${open.slice(0, 2).map((x) => x.item.title).join(', ')}</b><small>${open.length > 2 ? `und ${open.length - 2} weitere. ` : ''}Schon einen Termin gemacht?</small></span></button>
    <div class="chips"><button onClick=${() => (open.length === 1 ? openSheet({ kind: 'care', careKey: open[0].item.key, as: 'planned' }) : go('health'))}>${open.length === 1 ? 'Termin eintragen' : 'Ansehen'}</button><button onClick=${later}>In zwei Wochen fragen</button></div></section>`;
}

/** Eine Untersuchung oder ein Impftermin. @param {{careKey:string, as?:string}} p */
export function CareSheet({ careKey, as }) {
  const { store, now, closeSheet } = useApp();
  const child = store.child;
  const item = child ? careItems(child).find((i) => i.key === careKey) : null;
  const rec = child ? store.care(child.id).get(careKey) : null;
  const d = rec?.data ?? {};
  const [mode, setMode] = useState(as ?? (d.done ? 'done' : d.skip ? 'skip' : d.planned ? 'planned' : 'open'));
  const [day, setDay] = useState(toIsoDate(d.planned ?? addDays(now, 7)));
  const [time, setTime] = useState(clock(d.planned ?? atMinute(now, 9 * 60)));
  const [done, setDone] = useState(toIsoDate(d.done ?? Math.min(now, d.planned ?? now)));
  const [got, setGot] = useState(/** @type {string[]} */ (d.got ?? (item?.parts.filter((p) => p !== 'rota-3') ?? [])));
  const [note, setNote] = useState(rec?.note ?? '');
  if (!child || !item) return null;
  const at = mode === 'planned' && day && time ? atMinute(fromIsoDate(day), Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))) : 0;
  const error = mode === 'planned' ? (!at ? 'Bitte Tag und Uhrzeit eintragen.' : at < now ? 'Dieser Termin liegt in der Vergangenheit. War er schon? Dann wähle „Erledigt“.' : '')
    : mode === 'done' ? (!done ? 'Bitte einen Tag eintragen.' : fromIsoDate(done) > now ? 'Der Tag liegt in der Zukunft.' : fromIsoDate(done) < fromIsoDate(child.birth) ? 'Der Tag liegt vor der Geburt.' : '') : '';
  const save = () => {
    const when = mode === 'done' ? (done === toIsoDate(now) ? now : atMinute(fromIsoDate(done), 12 * 60)) : null;
    store.saveCare(child.id, item.key, { planned: at || null, done: when, skip: mode === 'skip', got: mode === 'done' && item.parts.length ? got : undefined, note: note.trim() });
    closeSheet();
    if (at) allowReminders();
  };
  const u = item.kind === 'u';
  return html`<${Sheet} title=${item.title} tone="care" onClose=${closeSheet}>
    ${u ? html`<p>${item.when}${item.key === 'u1' ? '.' : `: ${dateOf(item.from)} bis ${dateOf(item.to)}. Mit Toleranz spätestens bis ${dateOf(item.last)}.`}</p>`
      : html`<div><p>${item.key === 'rsv' ? `${item.when}, ab ${dateOf(item.from)}. Ist die Mutter in der Schwangerschaft gegen RSV geimpft worden, ist sie meist nicht nötig. Fragt in der Praxis.` : `Empfohlen ab ${dateOf(item.from)}:`}</p>
          ${item.key === 'rsv' || mode === 'done' ? null : html`<ul class="notes">${item.parts.map((p) => html`<li>${partName(p)}</li>`)}</ul>`}</div>`}
    <${Choice} label="Stand" value=${mode} onChange=${setMode} options=${[['open', 'Offen'], ['planned', 'Termin'], ['done', 'Erledigt'], ['skip', 'Entfällt']]} />
    ${mode === 'planned' ? html`<div class="two"><label class="field"><span>Tag</span><input type="date" value=${day} min=${toIsoDate(now)} onInput=${(/** @type {any} */ e) => setDay(e.target.value)} /></label>
        <label class="field"><span>Uhrzeit</span><input type="time" value=${time} onInput=${(/** @type {any} */ e) => setTime(e.target.value)} /></label></div>
      <p class="quiet small">Am Abend davor erinnert euch die App.</p>` : null}
    ${mode === 'done' ? html`<label class="field"><span>Wann war es?</span><input type="date" value=${done} max=${toIsoDate(now)} onInput=${(/** @type {any} */ e) => setDone(e.target.value)} /></label>
      ${item.parts.length > 1 ? html`<div class="checks"><span class="label">Was wurde geimpft?</span>${item.parts.map((p) => html`<label class="switch"><span>${partName(p)}</span><input type="checkbox" role="switch" checked=${got.includes(p)} onChange=${(/** @type {any} */ e) => setGot(item.parts.filter((x) => (x === p ? e.target.checked : got.includes(x))))} /></label>`)}</div>` : null}` : null}
    <label class="field"><span>${mode === 'done' ? 'Ergebnis oder Notiz' : 'Fragen für den Termin'}</span><input type="text" value=${note} maxlength="300" onInput=${(/** @type {any} */ e) => setNote(e.target.value)} /></label>
    ${error ? html`<p class="note" role="alert">${error}</p>` : null}
    <button class="primary" data-tone="care" disabled=${!!error} onClick=${save}>Speichern</button>
  <//>`;
}

// ---------------------------------------------------------------- Bericht

/** Zusammenfassung für die Praxis, gedruckt oder als PDF. */
export function ReportSheet() {
  const { store, now, closeSheet, toast, updater } = useApp();
  const days = store.settings.reportDays;
  const child = store.child;
  if (!child) return null;
  const run = async () => {
    const title = `schlummr-${child.name.replace(/[^\p{L}\d-]+/gu, '-')}-${toIsoDate(now)}`;
    try {
      await print(title, buildReport(store, child, days, now, updater.current));
      closeSheet();
    } catch {
      toast({ text: 'Auf diesem Handy lässt sich gerade nichts drucken.' });
    }
  };
  return html`<${Sheet} title="Bericht für die Praxis" onClose=${closeSheet}>
    <p>Schlaf, Trinken, Windeln, Temperatur, Medikamente, Gewicht, Impfungen, Entwicklung und eure Notizen auf wenigen Seiten.</p>
    <div class="field"><span>Zeitraum</span><${Choice} label="Zeitraum" value=${days} onChange=${(/** @type {number} */ reportDays) => store.set({ reportDays })} options=${[[7, '7 Tage'], [14, '14 Tage'], [30, '30 Tage'], [90, '90 Tage']]} /></div>
    <button class="primary with-icon" onClick=${run}><${Icon} name="print" />Drucken oder als PDF</button>
    <p class="quiet small">Im nächsten Schritt wählst du oben deinen Drucker oder „Als PDF speichern“. Der Bericht entsteht auf diesem Handy und geht nur dorthin, wo du ihn hinschickst.</p>
  <//>`;
}

/** Ist auf dem Tab etwas offen? @param {import('../store.js').Store} store @param {number} now */
export function healthOpen(store, now) {
  const child = store.child;
  if (!child || ageOf(child, now).unborn) return false;
  return store.plans(child.id).some((p) => openDose(store, p, medState(p, store.events, now)));
}

export function Health() {
  const { store, now, openSheet, part: first } = useApp();
  const [part, setPart] = useState(first || 'care');
  const child = store.child;
  if (!child) return null;
  if (ageOf(child, now).unborn) return html`<main class="page"><h1>Gesundheit</h1><p class="quiet empty">Nach der Geburt stehen hier Vorsorgetermine, Impfungen, Medikamente, Temperatur, Zähne und Meilensteine.</p></main>`;
  return html`<main class="page">
    <div class="head-row big"><h1>Gesundheit</h1><button class="link" onClick=${() => openSheet({ kind: 'report' })}><${Icon} name="print" size=${20} />Bericht</button></div>
    <${Choice} label="Bereich" value=${part} onChange=${setPart} options=${[['care', 'Gesundheit'], ['grow', 'Entwicklung']]} />
    ${part === 'grow' ? html`<div class="cols health"><div class="pane"><${Teeth} /></div><div class="pane"><${Milestones} /></div></div>` : html`<div class="cols health"><div class="pane"><${Medicines} /><${Temperature} /></div><${CarePlan} /></div>`}
  </main>`;
}
