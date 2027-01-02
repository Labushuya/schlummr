import { html } from '../../vendor/preact-htm.js';
import { DAY, HOUR, MIN, clock, duration, startOfDay, stopwatch } from '../time.js';
import { ageLabel, ageOf, dayStats, planDay, sideTotals, wakeForecast } from '../rhythm.js';
import { foodName } from '../food.js';
import { SIDE } from '../labels.js';
import { STILL, longTimer, short } from '../live.js';
import { haptic } from '../native.js';
import { Choice, EventRow, describe, fromOther, toneOf, useApp, useWidth, whenLong } from './common.js';
import { Badge, Icon } from './icons.js';
import { CycleWave, Ring, WakeCard } from './ring.js';
import { QuestionCard } from './questions.js';
import { ServerCard } from './server.js';
import { UpdateCard } from './update.js';
import { CareCard, DueCard } from './health.js';
import { MilkCard } from './milk.js';
import { WHERE, placeOf, usualPlace } from '../potty.js';

export function Header() {
  const { store, now, openSheet, go, updater } = useApp();
  const child = store.child;
  const red = store.settings.theme === 'red';
  const flip = () => store.set(red ? { theme: store.settings.themeBefore ?? 'auto' } : { theme: 'red', themeBefore: store.settings.theme });
  if (!child) return null;
  const age = ageOf(child, now);
  return html`<header class="top">
    <button class="who" onClick=${() => openSheet({ kind: 'children' })} aria-label=${`${child.name}, Kind wechseln oder bearbeiten`}>
      <strong>${child.name}<${Icon} name="down" size=${16} /></strong>
      <span>${ageLabel(child, now)}${age.isCorrected ? `, korrigiert ${Math.floor(age.rhythmWeeks)} Wochen` : ''}</span>
    </button>
    <button class=${`round ${red ? 'lit' : ''}`} onClick=${flip} aria-pressed=${red} aria-label="Rotlicht für die Nacht"><${Icon} name="lamp" /></button>
    <button class=${`round ${updater.available ? 'news' : ''}`} onClick=${() => go('settings')} aria-label=${updater.available ? 'Einstellungen, Update verfügbar' : 'Einstellungen'}><${Icon} name="gear" /></button>
  </header>`;
}

/** Geschwister auf einen Blick: Wer schläft, wer wird müde? Tippen wechselt das Kind. */
function Kids() {
  const { store, kids, now } = useApp();
  if (store.children.length < 2) return null;
  return html`<div class="kids" role="radiogroup" aria-label="Kind wählen">${store.children.map((c) => {
    const st = kids.find((k) => k.child.id === c.id)?.status;
    const on = c.id === store.child?.id;
    const tired = st?.state === 'awake' && st.phase !== 'before';
    return html`<button role="radio" aria-checked=${on} class=${on ? 'on' : ''} data-swatch=${c.palette ?? 'violett'} onClick=${() => store.set({ currentChild: c.id })}>
      <b>${c.name}</b><small class=${tired ? 'now' : ''}>${st ? short(st, now) : ageLabel(c, now)}</small></button>`;
  })}</div>`;
}

/** Läuft ein Timer auffällig lange, hat ihn vermutlich jemand vergessen. */
function LongCard() {
  const { store, kids, now, openSheet } = useApp();
  const id = store.child?.id;
  const kid = kids.find((k) => k.child.id === id);
  const long = kid ? longTimer(store, kid) : null;
  if (!kid || !long || now < long.at) return null;
  const { event, kind } = long;
  const sleep = kind === 'sleep';
  const still = () => store.set({ stillGoing: { [event.id]: now + STILL[kind], ...Object.fromEntries(Object.entries(store.settings.stillGoing).filter(([k, t]) => k !== event.id && t > now)) } });
  return html`<section class="ask" aria-label="Langer Timer"><h2>${sleep ? 'Schläft' : 'Trinkt'} ${kid.child.name} noch?</h2>
    <p class="quiet">Der Timer läuft seit ${duration(now - event.start)}.</p>
    <div class="chips"><button class="go" onClick=${() => openSheet({ kind: 'edit', id: event.id, finish: true })}>Nein, Ende eintragen</button><button onClick=${still}>${sleep ? 'Ja, schläft noch' : 'Ja, trinkt noch'}</button></div></section>`;
}

/** Fünf farbige Tasten. Windeln sind mit einem Tipp eingetragen, korrigiert wird danach in der Karte darunter. */
export function QuickBar() {
  const { store, now, openSheet } = useApp();
  const id = store.child?.id ?? '';
  const feed = store.runningFeed(id);
  const last = (/** @type {(e:any)=>boolean} */ ok) => store.events.filter((e) => e.child === id && ok(e)).at(-1);
  const ago = (/** @type {any} */ e) => (!e ? '–' : now - e.start < MIN ? 'gerade' : now - e.start < 3 * DAY ? html`<i>vor </i>${now - e.start < 10 * HOUR ? duration(now - e.start) : now - e.start < 2 * DAY ? `${Math.floor((now - e.start) / HOUR)} h` : '2 Tagen'}` : 'lange her');
  const diaper = (/** @type {boolean} */ wet, /** @type {boolean} */ dirty) => () => {
    haptic();
    const where = usualPlace(store.events, store.child);
    store.add(id, 'diaper', now, now, { wet, dirty, ...(where ? { where } : {}) });
  };
  const items = [
    { tone: 'breast', label: 'Stillen', sub: feed ? 'läuft' : ago(last((e) => e.type === 'breast')), run: () => openSheet({ kind: 'breast' }), on: !!feed },
    { tone: 'bottle', label: 'Flasche', sub: ago(last((e) => e.type === 'bottle')), run: () => openSheet({ kind: 'bottle' }) },
    { tone: 'solid', label: store.child ? foodName(store.child, now) : 'Brei', sub: ago(last((e) => e.type === 'solid')), run: () => openSheet({ kind: 'solid' }) },
    { tone: 'wet', label: 'Klein', sub: ago(last((e) => e.type === 'diaper' && e.data.wet)), run: diaper(true, false) },
    { tone: 'dirty', label: 'Groß', sub: ago(last((e) => e.type === 'diaper' && e.data.dirty)), run: diaper(false, true) },
  ];
  return html`<div class="quick" role="group" aria-label="Eintragen">${items.map((i) => html`<button class=${i.on ? 'on' : ''} onClick=${i.run}>
    <${Badge} tone=${i.tone} size=${54} /><b>${i.label}</b><small>${i.sub}</small></button>`)}</div>`;
}

/** Läuft gerade ein Stilltimer, lässt er sich direkt hier bedienen. @param {{feed:any}} p */
function FeedCard({ feed }) {
  const { store, now, openSheet } = useApp();
  const t = sideTotals(feed, now);
  const seg = feed.data.segments.find((/** @type {any} */ s) => s.end == null);
  const other = seg?.side === 'L' ? 'R' : 'L';
  return html`<section class="last live" aria-label="Stilltimer">
    <button class="last-main" onClick=${() => openSheet({ kind: 'breast' })}><${Badge} tone="breast" />
      <span><b>${seg ? `${SIDE[/** @type {'L'} */ (seg.side)]} ${stopwatch(t[/** @type {'L'} */ (seg.side)])}` : 'Pause'}</b><small>Stillen seit ${clock(feed.start)}, zusammen ${stopwatch(t.L + t.R)}</small></span></button>
    <div class="chips">
      ${seg ? html`<button onClick=${() => store.switchSide(feed, other)}><${Icon} name="swap" size=${18} />${SIDE[other]}</button>
        <button onClick=${() => store.pauseBreast(feed)}>Pause</button>` : html`<button onClick=${() => store.switchSide(feed, feed.data.segments.at(-1).side)}>Weiter</button>`}
      <button class="strong" onClick=${() => store.finishBreast(feed)}><${Icon} name="check" size=${18} />Fertig</button>
    </div></section>`;
}

/** Der zuletzt eingegebene oder geänderte Eintrag. Typische Vertipper sind hier mit einem Tipp behoben. */
export function LastCard() {
  const { store, now, openSheet, toast } = useApp();
  const id = store.child?.id ?? '';
  const feed = store.runningFeed(id);
  if (feed) return html`<${FeedCard} feed=${feed} />`;
  const e = store.lastTouched(id);
  if (!e) return html`<section class="last empty"><p class="quiet">Hier steht immer dein letzter Eintrag. Vertippt? Dann änderst du ihn genau hier.</p></section>`;
  const d = describe(e, now);
  const age = now - e.updatedAt;
  const at = Math.floor(now / MIN) * MIN;
  const data = (/** @type {any} */ p) => store.update(e.id, { data: { ...e.data, ...p } });

  /** Zeit verschieben: beim beendeten Schlaf das Ende, sonst der ganze Eintrag. */
  const move = (/** @type {number} */ min) => () => {
    const by = min * MIN;
    if (e.type === 'sleep' && e.end != null) return store.update(e.id, { end: Math.max(e.start + MIN, Math.min(at, e.end + by)) });
    const floor = e.type === 'sleep' ? store.prevSleepEnd(e) : 0;
    const start = Math.max(floor, Math.min(at, e.start + by));
    const real = start - e.start;
    /** @type {any} */ const patch = { start, end: e.end == null ? null : e.end + real };
    if (e.type === 'breast') patch.data = { ...e.data, segments: e.data.segments.map((/** @type {any} */ s) => ({ ...s, start: s.start + real, end: s.end == null ? null : s.end + real })) };
    return store.update(e.id, patch);
  };
  const what = e.type === 'sleep' ? (e.end == null ? 'Beginn' : 'Ende') : 'Zeit';
  const remove = () => {
    store.remove(e.id);
    toast({ text: `${d.title} gelöscht`, actions: [{ label: 'Rückgängig', run: () => store.update(e.id, { deleted: false }) }] });
  };
  return html`<section class="last" aria-label="Letzter Eintrag">
    <div class="last-row"><button class="last-main" onClick=${() => openSheet({ kind: 'edit', id: e.id })}><${Badge} tone=${d.tone} name=${d.glyph} />
      <span><b>${d.title}</b><small>${[whenLong(e, now), d.detail, fromOther(store, e) && `von ${fromOther(store, e)}`, age < 2 * MIN ? 'gerade gespeichert' : ''].filter(Boolean).join(', ')}</small></span></button>
      <button class="round" onClick=${() => openSheet({ kind: 'edit', id: e.id })} aria-label="Eintrag ändern"><${Icon} name="edit" size=${22} /></button>
      <button class="round" onClick=${remove} aria-label="Eintrag löschen"><${Icon} name="trash" size=${22} /></button></div>
    ${['growth', 'care', 'tooth', 'milestone'].includes(e.type) ? null : html`<div class="chips">
      <button onClick=${move(-5)} aria-label=${`${what} 5 Minuten früher`}>−5 min</button>
      <button onClick=${move(5)} disabled=${(e.type === 'sleep' && e.end != null ? e.end : e.start) >= at} aria-label=${`${what} 5 Minuten später`}>+5 min</button>
      ${e.type === 'diaper' ? html`<button aria-pressed=${!!e.data.wet} class=${e.data.wet ? 'on' : ''} data-tone="wet" disabled=${e.data.wet && !e.data.dirty && placeOf(e) !== 'potty'} onClick=${() => data({ wet: !e.data.wet })}>Klein</button>
        <button aria-pressed=${!!e.data.dirty} class=${e.data.dirty ? 'on' : ''} data-tone="dirty" disabled=${e.data.dirty && !e.data.wet && placeOf(e) !== 'potty'} onClick=${() => data({ dirty: !e.data.dirty })}>Groß</button>` : null}
      ${e.type === 'bottle' || e.type === 'pump' ? html`<button onClick=${() => data({ ml: Math.max(5, e.data.ml - 10) })}>−10 ml</button><button onClick=${() => data({ ml: e.data.ml + 10 })}>+10 ml</button>` : null}
      ${e.type === 'temp' ? html`<button onClick=${() => data({ c: e.data.c - 1 })}>−0,1 °C</button><button onClick=${() => data({ c: e.data.c + 1 })}>+0,1 °C</button>` : null}
      ${e.type === 'breast' ? html`<button onClick=${() => store.swapSides(e)}><${Icon} name="swap" size=${18} />Seiten tauschen</button>` : null}
      ${e.type === 'sleep' && e.end != null && now - e.end < 3 * HOUR && !store.runningSleep(id) ? html`<button onClick=${() => store.update(e.id, { end: null })}>Schläft weiter</button>` : null}
    </div>
    ${e.type === 'diaper' && (store.child?.potty || e.data.where) ? html`<${Choice} label="Wo?" value=${placeOf(e)} onChange=${(/** @type {string} */ where) => data({ where })} options=${Object.entries(WHERE)} />` : null}`}</section>`;
}

function Cycle() {
  const { status } = useApp();
  const [box, width] = useWidth();
  if (status.state !== 'asleep') return null;
  const c = status.cycle;
  const settle = c.number === 1 && c.phase !== 'quiet' && c.phaseEnd <= c.settledAt;
  return html`<section class="cycle"><h2>${c.number}. Schlafzyklus</h2>
    <div ref=${box}>${width ? html`<${CycleWave} width=${width} />` : null}</div>
    <div class="cycle-ends"><span>${clock(c.cycleEnd - c.length)}</span><span>${clock(c.cycleEnd)}</span></div>
    <p class="quiet">${settle
      ? `Zum Ablegen besser bis etwa ${clock(c.settledAt)} warten, dann beginnt meist der ruhige Schlaf.`
      : `Gegen ${clock(c.cycleEnd)} endet der Zyklus. Viele Babys wachen dann kurz auf und schlafen weiter.`}</p></section>`;
}

/** Tagesverlauf: oben, was vermutlich kommt, darunter, was war. */
function DayList() {
  const { store, status, now, openSheet } = useApp();
  const child = store.child;
  if (!child) return null;
  const today = startOfDay(now);
  const s = dayStats(child, store.events, today, now, status.model);
  const plan = planDay(status, now).filter((p) => !p.running).reverse();
  const list = store.events.filter((e) => e.child === child.id && (e.end ?? now) >= today).reverse();
  const wakes = status.state === 'asleep' ? wakeForecast(child, store.events, status, now).at : 0;
  let n = s.naps + plan.filter((p) => p.kind === 'nap').length;
  return html`<section class="day">
    <div class="head-row"><h2>Heute</h2><button class="link" onClick=${() => openSheet({ kind: 'pick' })}><${Icon} name="plus" size=${18} />Nachtragen</button></div>
    <p class="sum">${!list.length ? 'Heute ist noch nichts eingetragen.' : html`${duration(s.sleepDay + s.sleepNight)} geschlafen, ${s.feeds || !s.solids ? `${s.feeds}-\u2060mal getrunken, ` : ''}${s.solids ? `${s.solids}-\u2060mal gegessen, ` : ''}${s.wet}-\u2060mal klein, ${s.dirty}-\u2060mal groß${s.potty ? `, ${s.potty}-\u2060mal Töpfchen` : ''}`}</p>
    <ul class="events line">
      ${plan.map((p) => html`<li class="future"><div class="event"><${Badge} tone="sleep" outline=${true} />
        <span class="event-main"><span class="event-text"><span>${p.kind === 'night' ? 'Nachtschlaf' : `${n--}. Nickerchen`}</span><small>${p.to ? `etwa ${duration(p.to - p.from)}` : 'vermutlich'}</small></span><span class="event-when">etwa ${clock(p.from)}</span></span></div></li>`)}
      ${wakes > now ? html`<li class="future"><div class="event"><${Badge} tone="sleep" name="wake" outline=${true} />
        <span class="event-main"><span class="event-text"><span>Aufwachen</span><small>vermutlich</small></span><span class="event-when">etwa ${clock(Math.round(wakes / (5 * MIN)) * 5 * MIN)}</span></span></div></li>` : null}
      ${(plan.length || wakes > now) && list.length ? html`<li class="now-line"><span>Jetzt, ${clock(now)}</span></li>` : null}
      ${list.map((e) => html`<${EventRow} key=${e.id} e=${e} ago=${true} />`)}
    </ul>
    <p class="quiet small">${status.model.wakeSamples >= 3
      ? `Vorhersage aus eurem Verlauf (${status.model.wakeSamples} Wachphasen in 14 Tagen) und dem Alter.`
      : 'Vorhersage noch nach Alter. Mit jedem eingetragenen Schlaf wird sie genauer.'}</p>
  </section>`;
}

export function Today() {
  const { store, now, openSheet, go } = useApp();
  const child = store.child;
  if (!child) return null;
  if (ageOf(child, now).unborn) {
    const n = Math.max(0, -ageOf(child, now).days);
    return html`<main class="page"><${Header} /><${Kids} /><${UpdateCard} />
      <div class="say"><h1>Noch ${n} ${n === 1 ? 'Tag' : 'Tage'} bis zum Termin</h1>
        <p>Nach der Geburt trägst du hier das Geburtsdatum ein. Dann rechnet die App ab dem ersten Tag mit.</p></div>
      <div class="pills"><button onClick=${() => openSheet({ kind: 'child', id: child.id })}>Geburtsdatum eintragen</button>
        <button onClick=${() => go('rhythm')}>Schlaf nach Wochen ansehen</button></div>
    </main>`;
  }
  return html`<main class="page home">
    <div class="pane"><${Header} /><${Kids} /><${UpdateCard} /><${LongCard} /><${Ring} /><${WakeCard} /><${QuickBar} /><${DueCard} /><${ServerCard} /><${QuestionCard} /><${LastCard} /><${MilkCard} /><${CareCard} /><${Cycle} /></div>
    <div class="pane"><${DayList} /></div>
  </main>`;
}
export { toneOf };
