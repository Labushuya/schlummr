import { html, render, useEffect, useLayoutEffect, useMemo, useRef, useState } from '../vendor/preact-htm.js';
import { DAY, MIN, minuteOfDay, toIsoDate } from './time.js';
import { Store } from './store.js';
import { ageOf, statusOf } from './rhythm.js';
import { buildLive, kidsOf } from './live.js';
import { UpdateService } from './update.js';
import * as native from './native.js';
import { Ctx, useApp } from './ui/common.js';
import { R0, R1, sector } from './dial.js';
import { Icon } from './ui/icons.js';
import { Today } from './ui/home.js';
import { BottleSheet, BreastSheet, SolidSheet } from './ui/feed.js';
import { EditSheet, PickSheet } from './ui/edit.js';
import { History } from './ui/history.js';
import { RhythmView } from './ui/rhythm-view.js';
import { Stats } from './ui/stats.js';
import { BackupSheet, ChildFields, ChildSheet, ChildrenSheet, LookSheet, RemindSheet, Settings, SyncSheet, childError } from './ui/settings.js';
import { DeviceSheet, ServerSheet } from './ui/server.js';
import { MilestoneSheet, ToothSheet } from './ui/develop.js';
import { MilkSheet, PortionSheet } from './ui/milk.js';
import { CareSheet, Health, PlanSheet, ReportSheet, healthOpen } from './ui/health.js';
import { AppSheet, NewsSheet, UpdateCard, changesSince } from './ui/update.js';
import { WidgetsSheet } from './ui/widgets.js';

// Für Tests und Bildschirmfotos lässt sich die Uhr verstellen.
/** @type {any} */ const w = globalThis;
const clockNow = () => Date.now() + (w.__schlummrOffset ?? 0);

const store = new Store(clockNow);
store.load();
if (!native.isAndroid) w.__schlummrStore = store;
native.hooks.onRecords = (recs) => store.adopt(recs);

/** @type {() => void} */ let rerender = () => {};
const updater = new UpdateService(store, () => rerender());

const TABS = [['today', 'Heute'], ['history', 'Verlauf'], ['health', 'Gesundheit'], ['rhythm', 'Rhythmus'], ['stats', 'Auswertung']];

function Welcome() {
  const { openSheet, go, updater } = useApp();
  const [v, setV] = useState({ name: '', birth: toIsoDate(clockNow()), palette: 'violett' });
  useLayoutEffect(() => { document.documentElement.dataset.palette = v.palette; }, [v.palette]);
  const error = childError(v);
  return html`<main class="page welcome">
    <div class="welcome-top"><button class=${`round ${updater.available ? 'news' : ''}`} onClick=${() => go('settings')} aria-label=${updater.available ? 'Einstellungen, Update verfügbar' : 'Einstellungen'}><${Icon} name="gear" /></button></div>
    <svg class="welcome-ring" viewBox="0 0 360 200" aria-hidden="true"><g><circle class="track" cx="180" cy="180" r="129" stroke-width="26" />${[[-1.35, 0.5], [-0.55, 0.34], [0.3, 0.42], [1.05, 0.9]].map(([a, s]) => html`<path class="arc" d=${sector(a, s, R0, R1)} />`)}</g></svg>
    <${UpdateCard} />
    <h1>Schlaf, Trinken und Windeln an einem Ort</h1>
    <p>Aus Alter und Einträgen schätzt schlummr, wann euer Kind wieder müde wird. Alles bleibt auf diesem Handy.</p>
    <${ChildFields} value=${v} onChange=${setV} />
    <button class="primary" disabled=${!!error} onClick=${() => { store.saveChild({ ...v, name: v.name.trim() }); native.requestNotifications(); }}>Los geht’s</button>
    <button class="secondary" onClick=${() => openSheet({ kind: 'sync', first: true })}>Mit einem anderen Handy verbinden</button>
    <button class="link center-self" onClick=${async () => { try { const t = await native.importFile(); if (t) store.restore(t); } catch { /* falsche Datei: Seite bleibt stehen */ } }}>Vorhandene Sicherung einlesen</button>
  </main>`;
}

function Toast({ toast, close }) {
  const [text, setText] = useState(toast.text);
  useEffect(() => {
    const t = setTimeout(close, 7000);
    return () => clearTimeout(t);
  }, [toast, text]);
  return html`<div class="toast" role="status"><span>${text}</span>${(toast.actions ?? []).map((/** @type {any} */ a) => html`<button onClick=${() => { const r = a.run(); if (a.keep) setText(r ?? text); else close(); }}>${a.label}</button>`)}</div>`;
}

function App() {
  const [, bump] = useState(0);
  rerender = () => bump((n) => n + 1);
  const [now, setNow] = useState(clockNow());
  const [tab, setTab] = useState('today');
  const [part, setPart] = useState('');
  const [sheet, setSheet] = useState(/** @type {any} */ (null));
  const [toast, setToast] = useState(/** @type {any} */ (null));
  const [systemDark, setSystemDark] = useState(native.systemDark());
  const child = store.child;

  useEffect(() => store.subscribe(() => { bump((n) => n + 1); setNow(clockNow()); }), []);
  useEffect(() => native.watchSystemDark(setSystemDark), []);

  // Takt: im Sekundentakt nur, solange ein Stilltimer sichtbar ist
  const ticking = !!(child && store.runningFeed(child.id));
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) setNow(clockNow()); }, ticking ? 1000 : 10_000);
    return () => clearInterval(t);
  }, [ticking]);

  // Abgleich: beim Öffnen und dann jede halbe Minute, solange die App sichtbar ist
  useEffect(() => {
    store.visible = () => !document.hidden;
    const wake = () => {
      setNow(clockNow());
      if (!store.syncTrouble) store.misses = 0;
      store.sync();
      updater.auto();
    };
    native.hooks.onResume = wake;
    const vis = () => { if (!document.hidden) wake(); };
    document.addEventListener('visibilitychange', vis);
    const t = setInterval(() => { if (!document.hidden) store.sync(); }, 30_000);
    store.sync();
    updater.auto();
    if (native.isAndroid && store.settings.seenVersion !== updater.current) {
      const since = store.settings.seenVersion;
      if (since && changesSince(since, updater.current).length) setSheet({ kind: 'news', since });
      else if (since) setToast({ text: `Aktualisiert auf Version ${updater.current}`, key: 'v' });
      store.set({ seenVersion: updater.current });
    }
    return () => { document.removeEventListener('visibilitychange', vis); clearInterval(t); };
  }, []);

  const nav = useRef(/** @type {any} */ ({}));
  nav.current = { sheet, tab };
  useEffect(() => {
    native.hooks.onBack = () => {
      if (nav.current.sheet) { setSheet(null); return true; }
      if (nav.current.tab !== 'today') { setTab('today'); return true; }
      return false;
    };
    native.hooks.onInvite = (url, token) => setSheet({ kind: 'sync', first: !store.child, invite: { url, token } });
    native.hooks.onShortcut = (what, id) => {
      // Aus einer Benachrichtigung heraus: gleich zum richtigen Kind
      if (id && id !== store.child?.id && store.children.some((k) => k.id === id)) store.set({ currentChild: id });
      const c = store.child;
      if (!c) return;
      setTab(what === 'health' ? 'health' : 'today');
      if (what === 'health') setSheet(null);
      if (what === 'show' || what === 'health') return;
      if (what === 'sleep') { if (store.runningSleep(c.id)) store.stopSleep(c.id); else store.startSleep(c.id); }
      else if (what === 'diaper') setSheet({ kind: 'new', type: 'diaper' });
      else if (what === 'milk') setSheet({ kind: 'milk' });
      else setSheet({ kind: store.lastOf(c.id, ['breast', 'bottle'])?.type === 'bottle' ? 'bottle' : 'breast' });
    };
    native.ready();
  }, []);

  const minute = Math.floor(now / MIN);
  const born = child && !ageOf(child, now).unborn;
  const kids = useMemo(() => kidsOf(store, now), [store.version, minute]);
  const status = useMemo(() => (child ? kids.find((k) => k.child.id === child.id)?.status ?? statusOf(child, store.events, now) : null), [kids, child?.id]);

  // Android über Timer, Erinnerungen und Widget informieren
  const live = JSON.stringify(buildLive(store, kids, clockNow()));
  const stable = live.replace(/"base":\d+/g, (m) => `"base":${Math.round(Number(m.slice(7)) / 1500)}`);
  useEffect(() => native.setLive(JSON.parse(live)), [stable]);

  // Darstellung
  const s = store.settings;
  const night = status && (minuteOfDay(now) >= status.model.bed || minuteOfDay(now) < status.model.morning - 30);
  const theme = s.theme === 'red' || (s.redAtNight && night && born) ? 'red' : s.theme === 'auto' ? (systemDark ? 'dark' : 'light') : s.theme;
  const palette = child?.palette ?? 'violett';
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.palette = palette;
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    native.setBars(theme !== 'light', bg);
  }, [theme, palette]);
  useLayoutEffect(() => { document.documentElement.style.setProperty('--fit', String(1 / native.textScale())); });
  useLayoutEffect(() => { document.querySelector('.scroll')?.scrollTo(0, 0); }, [tab]);

  const ctx = { store, now, status, kids, openSheet: setSheet, closeSheet: () => setSheet(null), go: (/** @type {string} */ to, /** @type {string} */ part = '') => { setTab(to); setPart(part); }, part, toast: (/** @type {any} */ t) => setToast({ ...t, key: Math.random() }), updater };
  const S = sheet && { breast: BreastSheet, bottle: BottleSheet, solid: SolidSheet, edit: EditSheet, new: EditSheet, pick: PickSheet, children: ChildrenSheet, child: ChildSheet, sync: SyncSheet, backup: BackupSheet, remind: RemindSheet, look: LookSheet, app: AppSheet, news: NewsSheet, server: ServerSheet, device: DeviceSheet, plan: PlanSheet, care: CareSheet, tooth: ToothSheet, milestone: MilestoneSheet, milk: MilkSheet, portion: PortionSheet, report: ReportSheet, widgets: WidgetsSheet }[/** @type {'edit'} */ (sheet.kind)];
  const open = S ? html`<${S} key=${`${sheet.kind}${sheet.id ?? ''}${sheet.type ?? ''}${sheet.careKey ?? ''}${sheet.plan ?? ''}${sheet.code ?? ''}${sheet.stepKey ?? ''}${sheet.milk ?? ''}${sheet.invite?.token ?? ''}`} ...${sheet} />` : null;
  // Noch kein Kind: Startseite, die Einstellungen sind trotzdem erreichbar
  if (!child) return html`<${Ctx.Provider} value=${ctx}><div class="scroll alone">${tab === 'settings' ? html`<${Settings} />` : html`<${Welcome} />`}</div>
    ${toast ? html`<footer class="foot bare"><${Toast} key=${toast.key} toast=${toast} close=${() => setToast(null)} /></footer>` : null}${open}<//>`;

  const views = { today: Today, history: History, health: Health, rhythm: RhythmView, stats: Stats, settings: Settings };
  const View = /** @type {any} */ (views)[tab];
  const dueNow = healthOpen(store, now);
  return html`<${Ctx.Provider} value=${ctx}>
    <div class="scroll"><${View} key=${tab === 'rhythm' ? child.id : tab} /></div>
    <footer class="foot">
      ${toast ? html`<${Toast} key=${toast.key} toast=${toast} close=${() => setToast(null)} />` : null}
      <nav class="tabs">${TABS.map(([k, l]) => html`<button class=${tab === k ? 'on' : ''} aria-current=${tab === k ? 'page' : null} aria-label=${k === 'health' && dueNow ? `${l}, etwas ist offen` : null} onClick=${() => { setTab(k); setPart(''); }}><span class=${k === 'health' && dueNow ? 'dot' : ''}><${Icon} name=${k} /></span><span>${l}</span></button>`)}</nav>
    </footer>
    ${open}
  <//>`;
}

render(html`<${App} />`, /** @type {any} */ (document.getElementById('app')));
export { DAY };
