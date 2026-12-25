import { html, useState } from '../../vendor/preact-htm.js';
import { clock, clockOfMinutes, fromIsoDate, toIsoDate, calendarDays, DAY } from '../time.js';
import { ageLabel, normsAt, ageOf } from '../rhythm.js';
import * as native from '../native.js';
import { Choice, Sheet, Switch, useApp } from './common.js';
import { Icon } from './icons.js';
import { UpdateSection } from './update.js';

/** @param {number|null|undefined} m */
const toTime = (m) => (m == null ? '' : clockOfMinutes(m));
/** @param {string} v */
const fromTime = (v) => (v ? Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5)) : null);

/** Eingaben für ein Kind, auch bei der Ersteinrichtung. @param {{value:any, onChange:(v:any)=>void, full?:boolean}} p */
export function ChildFields({ value, onChange, full = false }) {
  const { now } = useApp();
  const set = (/** @type {any} */ p) => onChange({ ...value, ...p });
  const early = value.birth && value.due ? calendarDays(fromIsoDate(value.birth), fromIsoDate(value.due)) : 0;
  const norm = value.birth ? normsAt(ageOf(value, now).rhythmWeeks).bed : 1170;
  return html`<label class="field"><span>Name</span><input type="text" value=${value.name ?? ''} maxlength="40" autocomplete="off" onInput=${(/** @type {any} */ e) => set({ name: e.target.value })} /></label>
    <label class="field"><span>Geburtsdatum oder errechneter Termin</span><input type="date" value=${value.birth ?? ''} max=${toIsoDate(now + 300 * DAY)} onInput=${(/** @type {any} */ e) => set({ birth: e.target.value })} /></label>
    <label class="field"><span>Zu früh geboren? Dann hier der errechnete Termin</span><input type="date" value=${value.due ?? ''} onInput=${(/** @type {any} */ e) => set({ due: e.target.value || null })} /></label>
    ${early >= 21 ? html`<p class="quiet">${Math.floor(early / 7)} Wochen zu früh: Der Rhythmus richtet sich bis zum zweiten Geburtstag nach dem korrigierten Alter.</p>` : null}
    <div class="field"><span>Farbwelt</span><div class="palettes" role="radiogroup" aria-label="Farbwelt">
      ${[['violett', 'Tiefviolett'], ['pflaume', 'Pflaume']].map(([k, l]) => html`<button role="radio" aria-checked=${(value.palette ?? 'violett') === k} class=${(value.palette ?? 'violett') === k ? 'on' : ''} data-swatch=${k} onClick=${() => set({ palette: k })}><i></i>${l}</button>`)}
    </div></div>
    ${full ? html`<div class="two">
      <label class="field"><span>Feste Bettzeit</span><input type="time" value=${toTime(value.bedtime)} onInput=${(/** @type {any} */ e) => set({ bedtime: fromTime(e.target.value) })} /></label>
      <label class="field"><span>Der Tag beginnt</span><input type="time" value=${toTime(value.morning ?? 390)} onInput=${(/** @type {any} */ e) => set({ morning: fromTime(e.target.value) })} /></label>
    </div>
    <p class="quiet small">Ohne feste Bettzeit startet die App bei ${clockOfMinutes(norm)} (nach Alter) und lernt eure übliche Zeit dazu.</p>` : null}`;
}

/** @param {any} v */
export function childError(v) {
  if (!v.name?.trim()) return 'Bitte einen Namen eintragen.';
  if (!v.birth) return 'Bitte ein Datum eintragen.';
  if (v.bedtime != null && (v.bedtime < 17 * 60 || v.bedtime > 23 * 60 + 30)) return 'Die Bettzeit sollte zwischen 17:00 und 23:30 liegen.';
  if (v.morning != null && (v.morning < 4 * 60 || v.morning > 11 * 60)) return 'Der Tagesbeginn sollte zwischen 4:00 und 11:00 liegen.';
  return '';
}

/** @param {{id?:string}} p */
export function ChildSheet({ id }) {
  const { store, closeSheet } = useApp();
  const [v, setV] = useState(() => (id ? { ...store.records.get(id) } : { name: '', birth: '' }));
  const [sure, setSure] = useState(false);
  const error = childError(v);
  return html`<${Sheet} title=${id ? v.name || 'Kind' : 'Weiteres Kind'} onClose=${closeSheet}>
    <${ChildFields} value=${v} onChange=${setV} full=${true} />
    ${error && v.name && v.birth ? html`<p class="note" role="alert">${error}</p>` : null}
    <button class="primary" disabled=${!!error} onClick=${() => { const c = store.saveChild({ ...v, name: v.name.trim() }); store.set({ currentChild: c.id }); closeSheet(); }}>Speichern</button>
    ${id ? (sure
      ? html`<p class="note">Alle Einträge von ${v.name} werden gelöscht, auch auf dem zweiten Handy. Das lässt sich nur über eine Sicherung zurückholen.</p>
          <button class="primary danger" onClick=${() => { store.deleteChild(id); closeSheet(); }}>${v.name} endgültig löschen</button>`
      : html`<button class="link center-self" onClick=${() => setSure(true)}>Kind und Einträge löschen</button>`) : null}
  <//>`;
}

export function ChildrenSheet() {
  const { store, now, closeSheet, openSheet } = useApp();
  return html`<${Sheet} title="Kinder" onClose=${closeSheet}>
    <ul class="picklist">${store.children.map((c) => html`<li class="kid">
      <button onClick=${() => { store.set({ currentChild: c.id }); closeSheet(); }}><span><b>${c.name}</b><small>${ageLabel(c, now)}</small></span>${c.id === store.child?.id ? html`<${Icon} name="check" />` : null}</button>
      <button class="link" onClick=${() => openSheet({ kind: 'child', id: c.id })} aria-label=${`${c.name} bearbeiten`}>Bearbeiten</button></li>`)}</ul>
    <button class="link" onClick=${() => openSheet({ kind: 'child' })}><${Icon} name="plus" size=${18} />Weiteres Kind</button>
  <//>`;
}

export function SyncSheet() {
  const { store, now, closeSheet } = useApp();
  const [url, setUrl] = useState(store.settings.syncUrl);
  const [token, setToken] = useState(store.settings.syncToken);
  const bad = url && !/^https?:\/\/[^\s/]+/.test(url.trim()) ? 'Die Adresse beginnt mit http:// oder https://' : '';
  const s = store.syncState;
  return html`<${Sheet} title="Abgleich zwischen Handys" onClose=${closeSheet}>
    <p>Beide Handys sprechen mit einem kleinen Server bei euch zu Hause, zum Beispiel auf dem Raspberry Pi. Ohne Server bleibt alles nur auf diesem Handy.</p>
    <label class="field"><span>Adresse</span><input type="url" inputmode="url" placeholder="http://raspberrypi:8787" value=${url} autocomplete="off" autocapitalize="off" onInput=${(/** @type {any} */ e) => setUrl(e.target.value)} /></label>
    <label class="field"><span>Zugangsschlüssel (SCHLUMMR_TOKEN)</span><input type="text" value=${token} autocomplete="off" autocapitalize="off" spellcheck=${false} onInput=${(/** @type {any} */ e) => setToken(e.target.value)} /></label>
    ${bad ? html`<p class="note">${bad}</p>` : null}
    ${s === 'error' ? html`<p class="note" role="alert">${store.syncError === '401' ? 'Der Server lehnt den Zugangsschlüssel ab.' : 'Der Server ist gerade nicht erreichbar. Einträge bleiben hier und werden später abgeglichen.'}</p>` : null}
    ${s === 'idle' && store.settings.syncedAt ? html`<p class="quiet">Zuletzt abgeglichen um ${clock(store.settings.syncedAt)}.</p>` : null}
    <button class="primary" disabled=${!!bad || !url.trim() || !token.trim() || s === 'busy'} onClick=${() => store.connect(url, token)}>${s === 'busy' ? 'Verbinde' : 'Verbinden und abgleichen'}</button>
    ${store.settings.syncUrl ? html`<button class="link center-self" onClick=${() => { store.connect('', ''); setUrl(''); setToken(''); }}>Abgleich beenden</button>` : null}
  <//>`;
}

export function Settings() {
  const { store, now, openSheet, go, toast } = useApp();
  const s = store.settings;
  const child = store.child;
  const stamp = toIsoDate(now);
  const save = async (/** @type {string} */ name, /** @type {string} */ mime, /** @type {string} */ text) => {
    try {
      if (await native.exportFile(name, mime, text)) toast({ text: `${name} gespeichert` });
    } catch {
      toast({ text: 'Die Datei konnte nicht gespeichert werden.' });
    }
  };
  const restore = async () => {
    try {
      const text = await native.importFile();
      if (text == null) return;
      const n = store.restore(text);
      toast({ text: n ? `${n} Einträge übernommen` : 'Alles war schon vorhanden.' });
    } catch {
      toast({ text: 'Diese Datei ist keine Sicherung von schlummr.' });
    }
  };
  const remind = (/** @type {any} */ patch) => {
    store.set(patch);
    if (!native.notificationsAllowed()) native.requestNotifications();
  };
  return html`<main class="page">
    <div class="head-row big"><h1>Einstellungen</h1><button class="round" onClick=${() => go('today')} aria-label="Schließen"><${Icon} name="close" /></button></div>

    <section><h2>Kinder</h2>
      <ul class="picklist">${store.children.map((c) => html`<li><button onClick=${() => openSheet({ kind: 'child', id: c.id })}><span><b>${c.name}</b><small>${ageLabel(c, now)}</small></span><${Icon} name="next" size=${20} /></button></li>`)}</ul>
      <button class="link" onClick=${() => openSheet({ kind: 'child' })}><${Icon} name="plus" size=${18} />Weiteres Kind</button></section>

    <section><h2>Darstellung</h2>
      <${Choice} label="Darstellung" value=${s.theme} onChange=${(/** @type {string} */ theme) => store.set({ theme })} options=${[['auto', 'System'], ['light', 'Hell'], ['dark', 'Dunkel'], ['red', 'Rotlicht']]} />
      <${Switch} label="Rotlicht nachts automatisch" hint="Von der Bettzeit bis zum Morgen. Rotes, dunkles Licht blendet beim nächtlichen Stillen am wenigsten." on=${s.redAtNight} onChange=${(/** @type {boolean} */ redAtNight) => store.set({ redAtNight })} /></section>

    <section><h2>Erinnerungen</h2>
      <${Switch} label="Vor dem Schlaffenster" on=${s.remindSleep} onChange=${(/** @type {boolean} */ remindSleep) => remind({ remindSleep })} />
      ${s.remindSleep ? html`<${Choice} label="Vorlauf" value=${s.leadMin} onChange=${(/** @type {number} */ leadMin) => store.set({ leadMin })} options=${[[5, '5 min'], [10, '10 min'], [15, '15 min'], [20, '20 min']]} />` : null}
      <p class="label">Ans Trinken erinnern, gerechnet ab Beginn der letzten Mahlzeit</p>
      <${Choice} label="Trinken" value=${s.feedHours} onChange=${(/** @type {number} */ feedHours) => remind({ feedHours })} options=${[[0, 'Aus'], [2.5, '2,5 h'], [3, '3 h'], [3.5, '3,5 h'], [4, '4 h']]} />
      ${native.notificationsAllowed() ? null : html`<p class="note">Benachrichtigungen sind für schlummr ausgeschaltet. <button class="link" onClick=${() => native.requestNotifications()}>Erlauben</button></p>`}
      ${native.exactAlarmsAllowed() ? null : html`<p class="note">Android darf Erinnerungen gerade um einige Minuten verzögern. <button class="link" onClick=${() => native.openExactAlarmSettings()}>Pünktlich erlauben</button></p>`}</section>

    <section><h2>Abgleich</h2>
      <ul class="picklist"><li><button onClick=${() => openSheet({ kind: 'sync' })}><span><b>Zweites Handy</b><small>${s.syncUrl ? (store.syncState === 'error' ? 'Server nicht erreichbar' : s.syncedAt ? `Zuletzt um ${clock(s.syncedAt)}` : 'Verbunden') : 'Nicht eingerichtet'}</small></span><${Icon} name="next" size=${20} /></button></li></ul></section>

    <section><h2>Sicherung</h2>
      <ul class="picklist">
        <li><button onClick=${() => save(`schlummr-${stamp}.json`, 'application/json', store.backup())}><span><b>Alles sichern</b><small>Eine Datei mit allen Kindern und Einträgen</small></span></button></li>
        <li><button onClick=${restore}><span><b>Sicherung einlesen</b><small>Führt zusammen, überschreibt nichts Neueres</small></span></button></li>
        ${child ? html`<li><button onClick=${() => save(`schlummr-${child.name.replace(/[^\p{L}\d-]+/gu, '-')}-${stamp}.csv`, 'text/csv', store.csv(child.id))}><span><b>Tabelle für ${child.name}</b><small>CSV für Excel, Hebamme oder Kinderarzt</small></span></button></li>` : null}
      </ul></section>
    <${UpdateSection} />
    <p class="quiet small">Keine Werbung, kein Konto, keine Cloud. Quelltext unter GPL-3.0 auf <button class="link inline" onClick=${() => native.openUrl('https://github.com/Labushuya/schlummr')}>github.com/Labushuya/schlummr</button></p>
  </main>`;
}
