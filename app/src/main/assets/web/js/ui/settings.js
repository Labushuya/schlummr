import { html, useEffect, useState } from '../../vendor/preact-htm.js';
import { clock, clockOfMinutes, dayName, duration, fromIsoDate, toIsoDate, calendarDays, DAY } from '../time.js';
import { ageLabel, normsAt, ageOf } from '../rhythm.js';
import * as native from '../native.js';
import { LateNote } from './health.js';
import { Choice, Sheet, Switch, phoneName, useApp } from './common.js';
import { Icon } from './icons.js';
import { newer } from '../update.js';
import { encode } from '../../vendor/qr.js';
import { serverHints } from '../server.js';
import { wants } from '../live.js';
import { HintBody, ServerSwitch } from './server.js';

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
    <div class="field"><span>Beikost heißt</span>
      <${Choice} label="Beikost heißt" value=${value.food ?? 'auto'} onChange=${(/** @type {string} */ v) => set({ food: v === 'auto' ? null : v })} options=${[['auto', 'Nach Alter'], ['brei', 'Brei'], ['essen', 'Essen']]} />
      <p class="quiet small">„Essen“ unterscheidet Frühstück, Mittag, Abend und Snack. Nach Alter wechselt die Taste am ersten Geburtstag, in der App und in den Widgets.</p></div>
    <${Switch} label="Töpfchen" hint="Klein und Groß fragen dann, wo es landete: Töpfchen, Windel oder daneben. Auch in den Widgets." on=${!!value.potty} onChange=${(/** @type {boolean} */ potty) => set({ potty })} />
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
  const [join, setJoin] = useState(/** @type {any} */ (null));
  const others = id ? store.children.filter((c) => c.id !== id) : [];
  const error = childError(v);
  return html`<${Sheet} title=${id ? v.name || 'Kind' : 'Weiteres Kind'} onClose=${closeSheet}>
    <${ChildFields} value=${v} onChange=${setV} full=${true} />
    ${error && v.name && v.birth ? html`<p class="note" role="alert">${error}</p>` : null}
    <button class="primary" disabled=${!!error} onClick=${() => { const c = store.saveChild({ ...v, name: v.name.trim() }); store.set({ currentChild: c.id }); closeSheet(); }}>Speichern</button>
    ${join ? html`<p class="note">Alle Einträge von ${v.name} und ${join.name} gehören danach zu einem Kind. Das lässt sich nicht rückgängig machen.</p>
        <button class="primary" onClick=${() => { store.joinChildren(id ?? '', join.id); closeSheet(); }}>${v.name} und ${join.name} zusammenlegen</button>`
      : others.map((c) => html`<button class="link center-self" onClick=${() => setJoin(c)}>Doppelt angelegt? Mit ${c.name} zusammenlegen</button>`)}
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

/** „Heute“ mitten im Satz. @param {string} day */
const lower = (day) => day.replace(/^(Heute|Gestern)/, (x) => x.toLowerCase());

/** Was schiefging: kurz für die Zeile, lang fürs Blatt. @type {Record<string, [string, string]>} */
const TROUBLE = {
  401: ['Zugangsschlüssel stimmt nicht', 'Der Server lehnt den Zugangsschlüssel ab.'],
  foreign: ['Nicht euer Server', 'Unter dieser Adresse antwortet nicht euer Server. In einem fremden WLAN ist das normal. Deine Einträge gehen dort nicht heraus.'],
  storage: ['Kein Platz auf dem Server', 'Der Server kann gerade nichts speichern. Einträge bleiben hier und werden später abgeglichen.'],
  database: ['Server erneuert sich', 'Der Server hat seine Datenbank erneuert und holt sich gleich alles von den Handys.'],
};

/** Warum eine Anfrage scheiterte, in Worten. @param {string} why Name der Ausnahme oder HTTP-Status */
export function missText(why) {
  if (why === 'foreign') return 'ein anderes Gerät hat geantwortet';
  if (why === 'UnknownHostException') return 'der Name in der Adresse wurde nicht gefunden';
  if (why === 'ConnectException' || why === 'NoRouteToHostException') return 'keine Verbindung möglich';
  if (why === 'SocketTimeoutException') return 'keine Antwort';
  return /^\d+$/.test(why) ? `Antwort ${why}` : 'die Verbindung ist abgerissen';
}

/** Zustand des Abgleichs in einem Satz. @param {import('../store.js').Store} store */
function syncLine(store) {
  const s = store.settings;
  if (!s.syncUrl) return 'Nicht eingerichtet';
  const wait = store.dirty.size ? `${store.dirty.size} ${store.dirty.size === 1 ? 'Eintrag wartet' : 'Einträge warten'}` : '';
  if (store.syncTrouble) return [TROUBLE[store.syncTrouble]?.[0] ?? 'Server nicht erreichbar', wait].filter(Boolean).join(', ');
  const ask = store.questions.length;
  return [s.syncedAt ? `Abgeglichen um ${clock(s.syncedAt)}` : 'Verbindet', ask ? `${ask} ${ask === 1 ? 'Frage' : 'Fragen'} offen` : wait].filter(Boolean).join(', ');
}

/** Alle Handys am Server, mit Version: So fällt auf, wenn eines hinterherhinkt. */
function Devices() {
  const { store, now, updater, openSheet } = useApp();
  const s = store.settings;
  if (!s.syncUrl || !s.devices.length) return null;
  const other = s.devices.filter((d) => d.id !== s.deviceId && now - d.seen < 14 * DAY);
  const ahead = other.find((d) => newer(d.app, updater.current));
  const behind = other.find((d) => newer(updater.current, d.app));
  return html`<div class="field"><span>Verbundene Handys</span><ul class="picklist devices">${s.devices.map((d) => {
      const own = d.id === s.deviceId;
      const text = html`<span><b>${d.name || phoneName(store, d.id)}</b><small>${own && d.name ? 'dieses Handy, ' : ''}Version ${d.app}, zuletzt ${lower(dayName(d.seen, now))} um ${clock(d.seen)}</small></span>`;
      return html`<li>${own || !s.syncSealed ? html`<div class="device"><${Icon} name="phone" />${text}</div>` : html`<button class="device" onClick=${() => openSheet({ kind: 'device', id: d.id })}><${Icon} name="phone" />${text}<${Icon} name="next" size=${20} /></button>`}</li>`;
    })}</ul></div>
    ${ahead ? html`<p class="note">${phoneName(store, ahead.id)} nutzt schon ${ahead.app}. Bitte aktualisiere auch dieses Handy.</p>`
      : behind ? html`<p class="note">${phoneName(store, behind.id)} nutzt noch ${behind.app}. Bitte dort aktualisieren.</p>` : null}`;
}

/** Immer dunkel auf hell, sonst erkennt ihn nicht jede Kamera. @param {{text:string}} p */
function QrCode({ text }) {
  const { data, size } = encode(text, { ecc: 'M', border: 3 });
  const path = data.map((/** @type {boolean[]} */ row, /** @type {number} */ y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : '')).join('')).join('');
  return html`<svg class="qr" viewBox=${`0 0 ${size} ${size}`} role="img" aria-label="QR-Code zum Verbinden" shape-rendering="crispEdges"><rect width=${size} height=${size} fill="#ffffff" /><path d=${path} fill="#1c1722" /></svg>`;
}
/** @param {string} url @param {string} token */
export const inviteLink = (url, token) => `${url.replace(/\/+$/, '')}/verbinden#${encodeURIComponent(token)}`;

/** Android hält Apps im Hintergrund gern an. */
function BatteryNote() {
  return native.batteryFree() ? null : html`<p class="note">Android darf schlummr im Hintergrund anhalten, dann kommt manches zu spät. Stell die App dort auf „Nicht optimieren“. Bei HONOR und Huawei zusätzlich unter Akku, App-Start. <button class="link" onClick=${native.openBatterySettings}>Akku-Einstellungen</button></p>`;
}

/** @param {{first?:boolean, invite?:{url:string, token:string}}} p */
export function SyncSheet({ first = false, invite }) {
  const { store, now, closeSheet } = useApp();
  const st = store.settings;
  const [url, setUrl] = useState(invite?.url ?? st.syncUrl);
  const [token, setToken] = useState(invite?.token ?? st.syncToken);
  const [name, setName] = useState(st.deviceName);
  const [code, setCode] = useState(false);
  const [edit, setEdit] = useState(!!invite || !st.syncUrl);
  const bad = url && !/^https?:\/\/[^\s/]+/.test(url.trim()) ? 'Die Adresse beginnt mit http:// oder https://' : '';
  const s = store.syncState;
  const on = !!st.syncUrl;
  const same = on && url.trim() === st.syncUrl && token.trim() === st.syncToken;
  const trouble = store.syncTrouble;
  const misses = st.syncMisses.filter((m) => m.at > now - DAY);
  const good = on && !trouble && !!st.syncedAt;
  const off = Math.round(Math.abs(store.clockOff) / 60_000);
  const rename = () => { if (name.trim() !== st.deviceName) { store.set({ deviceName: name.trim() }); store.sync(); } };
  // Auf dem zweiten Handy: Sobald das Kind da ist, kann es losgehen
  useEffect(() => { if (first && store.child) closeSheet(); }, [first && !!store.child]);
  useEffect(() => { if (good && same) setEdit(false); }, [good && same]);
  const nameField = html`<label class="field"><span>Dieses Handy heißt</span><input type="text" placeholder="zum Beispiel Mamas Handy" maxlength="30" value=${name} autocomplete="off" onInput=${(/** @type {any} */ e) => setName(e.target.value)} onBlur=${rename} /></label>`;
  return html`<${Sheet} title="Zwei Handys" onClose=${closeSheet}>
    ${good ? html`<p class="ok"><${Icon} name="check" size=${20} />${syncLine(store)}</p>`
      : on && !invite && !first ? null : html`<p class="quiet">${invite ? 'Die Angaben kommen vom anderen Handy. Gib diesem Handy noch einen Namen und tippe auf Verbinden.' : first ? 'Am schnellsten: Auf dem ersten Handy Einstellungen, Zwei Handys, „QR-Code zeigen“ und den Code hier mit der Kamera scannen. Oder dieselben Angaben eintragen.' : 'Beide Handys sprechen mit einem kleinen Server bei euch zu Hause, zum Beispiel auf dem Raspberry Pi. Ohne Server bleibt alles nur auf diesem Handy.'}</p>`}
    ${trouble ? html`<p class="note" role="alert">${TROUBLE[trouble]?.[1] ?? `Der Server ist gerade nicht erreichbar: ${missText(trouble)}. Einträge bleiben hier und werden später abgeglichen.`}</p>` : null}
    ${good && first && !store.child ? html`<p class="note">Verbunden, aber auf dem Server ist noch kein Kind. Verbinde zuerst das andere Handy.</p>` : null}
    ${on ? serverHints(store, now).filter((h) => h.id !== 'key').map((h) => html`<section class="ask in" aria-label=${h.title}><h2>${h.title}</h2><${HintBody} h=${h} /></section>`) : null}
    ${on && off >= 3 ? html`<p class="note">Die Uhr dieses Handys geht etwa ${duration(off * 60_000)} ${store.clockOff > 0 ? 'vor' : 'nach'}. Schalte in Android die automatische Uhrzeit ein, sonst passen eure Zeiten nicht zusammen.</p>` : null}

    ${edit ? html`${nameField}
      <label class="field"><span>Adresse des Servers</span><input type="url" inputmode="url" placeholder="http://raspberrypi:8787" value=${url} autocomplete="off" autocapitalize="off" onInput=${(/** @type {any} */ e) => setUrl(e.target.value)} /></label>
      <label class="field"><span>Zugangsschlüssel (SCHLUMMR_TOKEN)</span><input type="text" value=${token} autocomplete="off" autocapitalize="off" spellcheck=${false} onInput=${(/** @type {any} */ e) => setToken(e.target.value)} /></label>
      ${bad ? html`<p class="note">${bad}</p>` : null}
      <button class="primary" disabled=${!!bad || !url.trim() || !token.trim() || s === 'busy'} onClick=${() => { store.set({ deviceName: name.trim() }); if (same) store.sync(true); else store.connect(url, token); }}>Verbinden und abgleichen</button>`
      : html`${st.server?.join ? (code
          ? html`<div class="field"><span>Mit der Kamera des anderen Handys scannen. Es muss im selben WLAN sein.</span><${QrCode} text=${inviteLink(st.syncUrl, st.syncToken)} /></div>
              <p class="quiet small">Der Code enthält euren Zugangsschlüssel. Zeig ihn nur Leuten, die mitlesen dürfen.</p>`
          : html`<button class="primary with-icon" onClick=${() => setCode(true)}><${Icon} name="qr" />QR-Code zeigen</button>`)
          : null}
        <${Devices} />
        ${nameField}
        <${Switch} label="Auch bei geschlossener App abgleichen" hint="Etwa alle 15 Minuten, solange der Server erreichbar ist. So stimmen Timer und Erinnerungen auf beiden Handys." on=${st.syncBackground} onChange=${(/** @type {boolean} */ syncBackground) => { store.set({ syncBackground }); native.plan(); }} />
        ${st.syncBackground ? html`<${BatteryNote} />` : null}
        <${ServerSwitch} />
        ${st.server?.version ? html`<p class="quiet small">Server ${st.server.version}, ${st.syncSealed ? 'verschlüsselt' : 'unverschlüsselt'}${st.server.saved ? `, zuletzt gesichert ${lower(dayName(st.server.saved, now))} um ${clock(st.server.saved)}` : ''}.</p>` : null}
        ${st.serverHints && misses.length ? html`<p class="quiet small">${misses.length === 1 ? 'Ein Aussetzer' : `${misses.length} Aussetzer`} in 24 Stunden, zuletzt um ${clock(misses[misses.length - 1].at)}: ${missText(misses[misses.length - 1].why)}.</p>` : null}
        <button class="secondary" disabled=${s === 'busy'} onClick=${() => store.sync(true)}>Jetzt abgleichen</button>
        <div class="links"><button class="link" onClick=${() => setEdit(true)}>Serverdaten ändern</button>
          <button class="link" onClick=${() => { store.connect('', ''); setUrl(''); setToken(''); setEdit(true); }}>Abgleich beenden</button></div>`}
  <//>`;
}

/** Tägliche Sicherung in einen Ordner. */
export function BackupSheet() {
  const { now, closeSheet, toast } = useApp();
  const [b, setB] = useState(() => native.backupState());
  const run = (/** @type {()=>Promise<boolean>} */ f) => async () => {
    try {
      const ok = await f();
      setB(native.backupState());
      if (ok) toast({ text: 'Gesichert' });
    } catch {
      toast({ text: 'Dieser Ordner lässt sich nicht verwenden. Bitte einen anderen wählen.' });
    }
  };
  return html`<${Sheet} title="Automatisch sichern" onClose=${closeSheet}>
    <p class="quiet">Einmal am Tag landet eine Sicherung in einem Ordner deiner Wahl. Die letzten 14 bleiben liegen. Einlesen kannst du sie in den Einstellungen.</p>
    ${b.on ? html`<p class="ok"><${Icon} name="check" size=${20} />Ordner „${b.name}“${b.at ? `, zuletzt ${lower(dayName(b.at, now))} um ${clock(b.at)}` : ''}</p>
      ${b.error ? html`<p class="note" role="alert">Die letzte Sicherung hat nicht geklappt. Gibt es den Ordner noch? Wähle ihn sonst neu aus.</p>` : null}
      <button class="secondary" onClick=${run(native.backupNow)}>Jetzt sichern</button>
      <div class="links"><button class="link" onClick=${run(native.chooseBackupFolder)}>Anderer Ordner</button>
        <button class="link" onClick=${() => { native.backupOff(); setB(native.backupState()); }}>Ausschalten</button></div>`
      : html`<button class="primary" onClick=${run(native.chooseBackupFolder)}>Ordner auswählen</button>
        <p class="quiet small">Leg dafür am besten einen eigenen Ordner an, zum Beispiel „schlummr“ in deinen Dokumenten.</p>`}
  <//>`;
}

/** @param {any} patch @param {import('../store.js').Store} store */
function remind(store, patch) {
  store.set(patch);
  if (!native.notificationsAllowed()) native.requestNotifications();
}

/** Bei Geschwistern: für wen? @param {{kind:'sleepFor'|'feedFor', label:string}} p */
function ForWhom({ kind, label }) {
  const { store, now } = useApp();
  if (store.children.length < 2) return null;
  return html`<div class="pills" role="group" aria-label=${label}>${store.children.map((c) => {
    const on = wants(store, kind, c, now);
    return html`<button aria-pressed=${on} class=${on ? 'on' : ''} onClick=${() => store.set({ [kind]: { ...store.settings[kind], [c.id]: !on } })}>${c.name}</button>`;
  })}</div>`;
}

export function RemindSheet() {
  const { store, closeSheet } = useApp();
  const s = store.settings;
  return html`<${Sheet} title="Erinnerungen" onClose=${closeSheet}>
    ${native.notificationsAllowed() ? null : html`<p class="note">Benachrichtigungen sind für schlummr ausgeschaltet. <button class="link" onClick=${() => native.requestNotifications()}>Erlauben</button></p>`}
    <${LateNote} />
    ${s.remindSleep || s.feedHours > 0 ? html`<${BatteryNote} />` : null}
    <${Switch} label="Vor dem Schlaffenster" hint="Damit genug Zeit zum Einschlafen bleibt." on=${s.remindSleep} onChange=${(/** @type {boolean} */ remindSleep) => remind(store, { remindSleep })} />
    ${s.remindSleep ? html`<${Choice} label="Vorlauf" value=${s.leadMin} onChange=${(/** @type {number} */ leadMin) => store.set({ leadMin })} options=${[[5, '5 min'], [10, '10 min'], [15, '15 min'], [20, '20 min']]} />
      <${ForWhom} kind="sleepFor" label="Vor dem Schlaffenster erinnern für" />` : null}
    <div class="field"><span>An die nächste Mahlzeit erinnern, gerechnet ab Beginn der letzten</span>
      <${Choice} label="Nächste Mahlzeit" value=${s.feedHours} onChange=${(/** @type {number} */ feedHours) => remind(store, { feedHours })} options=${[[0, 'Aus'], [2.5, '2,5 h'], [3, '3 h'], [3.5, '3,5 h'], [4, '4 h']]} /></div>
    ${s.feedHours > 0 ? html`<${ForWhom} kind="feedFor" label="An die nächste Mahlzeit erinnern für" />
      <${Switch} label="Auch nachts daran erinnern" hint="Von der Bettzeit bis zum Morgen. Soll euer Kind nachts geweckt werden, lass es an." on=${s.feedNight} onChange=${(/** @type {boolean} */ feedNight) => store.set({ feedNight })} />` : null}
    ${store.children.some((c) => c.potty) ? html`<div class="field"><span>Ans Töpfchen erinnern, gerechnet ab dem letzten Mal oder dem Aufwachen</span>
      <${Choice} label="Töpfchen" value=${s.pottyHours} onChange=${(/** @type {number} */ pottyHours) => remind(store, { pottyHours })} options=${[[0, 'Aus'], [1, '1 h'], [1.5, '1,5 h'], [2, '2 h'], [3, '3 h']]} /></div>` : null}
    ${store.children.some((c) => store.milk(c.id).length) ? html`<${Switch} label="Bevor Milch im Vorrat zu alt wird" hint="Rechtzeitig vorher, beim Tiefkühler zwei Wochen." on=${s.milkRemind} onChange=${(/** @type {boolean} */ milkRemind) => remind(store, { milkRemind })} />` : null}
    <${Switch} label="An Vorsorge und Impfungen denken" hint="Zeigt auf „Heute“, welche Untersuchung oder Impfung ansteht." on=${s.careHints} onChange=${(/** @type {boolean} */ careHints) => store.set({ careHints })} />
    <${Switch} label="Nach vergessenen Timern fragen" hint="Wenn Schlaf oder Stillen ungewöhnlich lange läuft." on=${s.remindLong} onChange=${(/** @type {boolean} */ remindLong) => remind(store, { remindLong })} />
    <p class="quiet small">Medikamente erinnern zu ihrer Uhrzeit, Termine am Abend davor. Beides steht unter „Gesundheit“.</p>
  <//>`;
}

const THEMES = /** @type {[string, string][]} */ ([['auto', 'System'], ['light', 'Hell'], ['dark', 'Dunkel'], ['red', 'Rotlicht']]);

export function LookSheet() {
  const { store, closeSheet } = useApp();
  const s = store.settings;
  return html`<${Sheet} title="Aussehen" onClose=${closeSheet}>
    <${Choice} label="Darstellung" value=${s.theme} onChange=${(/** @type {string} */ theme) => store.set({ theme })} options=${THEMES} />
    <${Switch} label="Rotlicht nachts automatisch" hint="Von der Bettzeit bis zum Morgen. Rotes, dunkles Licht blendet beim nächtlichen Stillen am wenigsten." on=${s.redAtNight} onChange=${(/** @type {boolean} */ redAtNight) => store.set({ redAtNight })} />
    <p class="quiet small">Tiefviolett oder Pflaume stellst du beim Kind ein.</p>
  <//>`;
}

/** Zeile in den Einstellungen: Zeichen, Name und darunter der jetzige Stand. @param {{icon:string, title:string, now:string, onClick:()=>void, mark?:boolean, more?:boolean}} p */
const Row = ({ icon, title, now, onClick, mark = false, more = true }) => html`<li><button onClick=${onClick}><span class=${`sign ${mark ? 'alert' : ''}`}><${Icon} name=${icon} /></span><span><b>${title}</b><small>${now}</small></span>${more ? html`<${Icon} name="next" size=${20} />` : null}</button></li>`;

/** @param {{title:string, hint:string, children?:any}} p */
const Group = ({ title, hint, children }) => html`<section class="group" aria-label=${title}><header><h2>${title}</h2><p>${hint}</p></header><ul>${children}</ul></section>`;

export function Settings() {
  const { store, now, openSheet, go, toast, updater } = useApp();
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
  const open = (/** @type {string} */ kind) => () => openSheet({ kind });
  const blocked = (s.remindSleep || s.feedHours > 0) && !native.notificationsAllowed();
  const reminders = blocked ? 'In Android ausgeschaltet' : [s.remindSleep ? `${s.leadMin} min vor dem Schlaffenster` : '', s.feedHours ? `Mahlzeit nach ${String(s.feedHours).replace('.', ',')} h` : ''].filter(Boolean).join(', ') || 'Aus';
  const look = [THEMES.find(([k]) => k === s.theme)?.[1], s.redAtNight ? 'nachts Rotlicht' : ''].filter(Boolean).join(', ');
  const update = updater.available;
  const auto = native.backupState();
  return html`<main class="page settings">
    <div class="head-row big"><h1>Einstellungen</h1><button class="round" onClick=${() => go('today')} aria-label="Schließen"><${Icon} name="close" /></button></div>

    <${Group} title="Familie" hint="Wer dazugehört und welche Handys mitschreiben">
      ${store.children.map((c) => html`<li><button onClick=${() => openSheet({ kind: 'child', id: c.id })}><span class="sign kid-sign" data-swatch=${c.palette ?? 'violett'}>${c.name.trim().slice(0, 1).toUpperCase()}</span><span><b>${c.name}</b><small>${ageLabel(c, now)}</small></span><${Icon} name="next" size=${20} /></button></li>`)}
      <${Row} icon="plus" title=${child ? 'Weiteres Kind' : 'Kind anlegen'} now=${child ? 'Geschwister anlegen' : 'Oder unten das andere Handy verbinden'} onClick=${open('child')} />
      <${Row} icon="phones" title="Zwei Handys" now=${syncLine(store)} mark=${!!s.syncUrl && (!!store.syncTrouble || store.questions.length > 0 || serverHints(store, now).length > 0)} onClick=${() => openSheet({ kind: 'sync', first: !child })} />
    <//>

    <${Group} title="Im Alltag" hint="Was die App von sich aus tut und wie sie aussieht">
      <${Row} icon="bell" title="Erinnerungen" now=${reminders} mark=${blocked} onClick=${open('remind')} />
      <${Row} icon="look" title="Aussehen" now=${look} onClick=${open('look')} />
      ${native.isAndroid ? html`<${Row} icon="widget" title="Widgets" now="Acht für den Startbildschirm, dazu eines je Taste" onClick=${open('widgets')} />` : null}
    <//>

    <${Group} title="Eure Daten" hint="Liegen nur auf euren Geräten">
      ${native.isAndroid ? html`<${Row} icon="clock" title="Automatisch sichern" now=${!auto.on ? 'Aus' : auto.error ? 'Hat zuletzt nicht geklappt' : auto.at ? `Täglich, zuletzt ${lower(dayName(auto.at, now))} um ${clock(auto.at)}` : 'Täglich'} mark=${auto.on && auto.error} onClick=${open('backup')} />` : null}
      <${Row} icon="save" title="Alles sichern" now="Eine Datei mit allen Kindern und Einträgen" more=${false} onClick=${() => save(`schlummr-${stamp}.json`, 'application/json', store.backup())} />
      <${Row} icon="open" title="Sicherung einlesen" now="Führt zusammen, überschreibt nichts Neueres" more=${false} onClick=${restore} />
      ${child ? html`<${Row} icon="table" title=${`Tabelle für ${child.name}`} now="CSV für Excel, Hebamme oder Kinderarzt" more=${false} onClick=${() => save(`schlummr-${child.name.replace(/[^\p{L}\d-]+/gu, '-')}-${stamp}.csv`, 'text/csv', store.csv(child.id))} />` : null}
    <//>

    <${Group} title="Über die App" hint="Keine Werbung, kein Konto, keine Cloud">
      <${Row} icon="update" title=${`Version ${updater.current}`} now=${update ? `${update.version} liegt bereit` : !updater.supported ? 'Updates kommen aus dem Store' : s.updateCheckedAt ? 'Aktuell' : 'Nach Updates suchen'} mark=${!!update} onClick=${open('app')} />
      <${Row} icon="news" title="Was ist neu?" now="Änderungen aller Versionen" onClick=${open('news')} />
      <${Row} icon="code" title="Quelltext" now="Offen auf GitHub, Lizenz GPL-3.0" onClick=${() => native.openUrl('https://github.com/Labushuya/schlummr')} />
    <//>
  </main>`;
}
