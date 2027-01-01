// Brücke zur Android-Hülle. Im Browser (Entwicklung, Tests) springt ein Ersatz mit localStorage ein.

/** @type {any} */
const w = globalThis;
const N = w.SchlummrNative ?? null;

export const isAndroid = !!N;

/** @type {Map<number, {resolve:(v:any)=>void, reject:(e:any)=>void}>} */
const pending = new Map();
let seq = 1;

/** Handler, die die App setzt. */
export const hooks = {
  /** @type {(recs:any[])=>void} */ onRecords: () => {},
  /** @type {()=>boolean} */ onBack: () => false,
  /** @type {()=>void} */ onResume: () => {},
  /** @type {(what:string, child:string)=>void} */ onShortcut: () => {},
  /** @type {(url:string, token:string)=>void} */ onInvite: () => {},
  /** @type {(dark:boolean)=>void} */ onSystemDark: () => {},
  /** @type {(percent:number)=>void} */ onUpdateProgress: () => {},
  /** @type {(reason:string)=>void} */ onUpdateFailed: () => {},
};

w.__schlummr = {
  onRecords: (/** @type {any[]} */ recs) => hooks.onRecords(recs),
  onBack: () => hooks.onBack(),
  onResume: () => hooks.onResume(),
  onShortcut: (/** @type {string} */ what, /** @type {string} */ child) => hooks.onShortcut(what, child),
  onInvite: (/** @type {string} */ url, /** @type {string} */ token) => hooks.onInvite(url, token),
  onSystemDark: (/** @type {boolean} */ dark) => hooks.onSystemDark(dark),
  onUpdateProgress: (/** @type {number} */ percent) => hooks.onUpdateProgress(percent),
  onUpdateFailed: (/** @type {string} */ reason) => hooks.onUpdateFailed(reason),
  onInsets: (/** @type {number} */ top, /** @type {number} */ bottom, /** @type {number} */ left, /** @type {number} */ right) => {
    const s = document.documentElement.style;
    s.setProperty('--safe-top', `${top}px`);
    s.setProperty('--safe-bottom', `${bottom}px`);
    s.setProperty('--safe-left', `${left}px`);
    s.setProperty('--safe-right', `${right}px`);
  },
  resolve: (/** @type {number} */ id, /** @type {any} */ value) => {
    pending.get(id)?.resolve(value);
    pending.delete(id);
  },
  reject: (/** @type {number} */ id, /** @type {string} */ message) => {
    pending.get(id)?.reject(new Error(message));
    pending.delete(id);
  },
};

/** @param {(id:number)=>void} start @returns {Promise<any>} */
function call(start) {
  return new Promise((resolve, reject) => {
    const id = seq++;
    pending.set(id, { resolve, reject });
    start(id);
  });
}

const LS = 'schlummr.v1';
/** @returns {{records:Record<string,any>, kv:Record<string,any>}} */
function lsRead() {
  try {
    return JSON.parse(localStorage.getItem(LS) ?? '') ?? { records: {}, kv: {} };
  } catch {
    return { records: {}, kv: {} };
  }
}
/** @param {any} v */
function lsWrite(v) {
  try {
    localStorage.setItem(LS, JSON.stringify(v));
  } catch {
    /* Speicher im Browser gesperrt: dann eben nur im Arbeitsspeicher */
  }
}

/** @returns {{records:any[], kv:Record<string,any>}} */
export function load() {
  if (N) {
    const raw = JSON.parse(N.load());
    return raw;
  }
  const s = lsRead();
  return { records: Object.values(s.records), kv: s.kv };
}

/** @param {any[]} records */
export function put(records) {
  if (!records.length) return;
  if (N) {
    N.put(JSON.stringify(records));
    return;
  }
  const s = lsRead();
  for (const r of records) s.records[r.id] = r;
  lsWrite(s);
}

/** @param {string} key @param {any} value */
export function setKv(key, value) {
  if (N) {
    N.setKv(key, JSON.stringify(value));
    return;
  }
  const s = lsRead();
  s.kv[key] = value;
  lsWrite(s);
}

/** Laufende Timer und geplante Erinnerungen an Android übergeben. @param {any} live */
export function setLive(live) {
  w.__schlummrLive = live;
  N?.setLive(JSON.stringify(live));
}

/** @param {boolean} dark @param {string} color */
export function setBars(dark, color) {
  N?.setBars(dark, color);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', color);
}

/** @param {string} name @param {string} mime @param {string} text @returns {Promise<boolean>} */
export async function exportFile(name, mime, text) {
  if (N) return call((id) => N.exportFile(id, name, mime, text));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return true;
}

/** Druckdialog öffnen, dort geht auch „Als PDF speichern“. @param {string} title @param {string} html vollständige Seite, Eingaben darin sind maskiert @returns {Promise<boolean>} */
export async function print(title, html) {
  if (N) return call((id) => N.print(id, title, html));
  w.__schlummrReport = html;
  return true;
}

/** @returns {Promise<string|null>} */
export function importFile() {
  if (N) return call((id) => N.importFile(id));
  return new Promise((resolve) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = '.json,application/json';
    i.onchange = async () => resolve(i.files?.[0] ? await i.files[0].text() : null);
    i.click();
  });
}

/**
 * Anfrage an den Abgleich-Server. Verschlüsselt verlässt der Zugangsschlüssel das Handy nicht, und eine Antwort zählt nur, wenn
 * der Absender ihn kennt. Fehler heißen wie der HTTP-Status, „foreign“ (nicht unser Server) oder wie die Ausnahme im Netzwerk.
 * @param {string} url @param {string} token @param {any} body @param {boolean} sealed @returns {Promise<any>}
 */
export async function post(url, token, body, sealed) {
  const text = JSON.stringify(body);
  if (N) {
    const r = await call((id) => N.post(id, url, token, text, sealed));
    if (r.status !== 200) throw new Error(String(r.status));
    return JSON.parse(r.body);
  }
  if (!sealed) {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: text });
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  }
  const { NONE, open, seal } = await import('./seal.js');
  const data = await seal(token, 'c2s', NONE, text);
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: /** @type {any} */ (data) });
  if (!r.ok) throw new Error(String(r.status));
  const answer = await open(token, 's2c', data.slice(0, 16), new Uint8Array(await r.arrayBuffer()));
  if (answer == null) throw new Error('foreign');
  return JSON.parse(answer);
}

const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
export const systemDark = () => (N ? !!N.systemDark() : !!media?.matches);
/** @param {(dark:boolean)=>void} fn */
export function watchSystemDark(fn) {
  hooks.onSystemDark = fn;
  const h = () => fn(!!media?.matches);
  if (!N) media?.addEventListener('change', h);
  return () => media?.removeEventListener('change', h);
}
/** Der Hülle sagen, dass die Oberfläche steht (holt z. B. den Start über ein App-Kürzel nach). */
export const ready = () => N?.ready();

export const notificationsAllowed = () => (N ? !!N.notificationsAllowed() : true);
export const requestNotifications = () => N?.requestNotifications();
export const exactAlarmsAllowed = () => (N ? !!N.exactAlarmsAllowed() : true);
export const openExactAlarmSettings = () => N?.openExactAlarmSettings();
/** Darf Android die App im Hintergrund arbeiten lassen? */
export const batteryFree = () => (N ? !!N.batteryFree() : true);
export const openBatterySettings = () => N?.openBatterySettings();
export const canPinWidget = () => (N ? !!N.canPinWidget() : false);
/** @param {'sleep'|'today'|'ring'|'quick'} which */
export const pinWidget = (which) => N?.pinWidget(which);
/** Hintergrundaufgaben nach geänderten Einstellungen neu planen. */
export const plan = () => N?.plan();
/** Nur in background.js: fertig, die unsichtbare Seite kann weg. */
export const finished = () => N?.done();
/** @returns {{on:boolean, name:string, at:number, error:boolean}} */
export const backupState = () => (N ? JSON.parse(N.backupState()) : { on: false, name: '', at: 0, error: false });
/** @returns {Promise<boolean>} */
export const chooseBackupFolder = () => (N ? call((id) => N.chooseBackupFolder(id)) : Promise.resolve(false));
/** @returns {Promise<boolean>} */
export const backupNow = () => (N ? call((id) => N.backupNow(id)) : Promise.resolve(false));
export const backupOff = () => N?.backupOff();
/** Schriftgröße aus den Android-Einstellungen, 1 ist normal. */
export const textScale = () => (N ? N.textZoom() / 100 : w.__schlummrZoom ?? 1);
export const appVersion = () => (N ? String(N.version()) : w.__schlummrVersion ?? '0.0.0');

export const updatesSupported = () => (N ? !!N.updatesSupported() : false);
/** @returns {Promise<{version:string, notes:string, size:number}|null>} */
export const checkUpdate = () => (N ? call((id) => N.checkUpdate(id)) : Promise.resolve(null));
/** @returns {Promise<any>} */
export const installUpdate = () => (N ? call((id) => N.installUpdate(id)) : Promise.reject(new Error('offline')));
export const installAllowed = () => (N ? !!N.installAllowed() : false);
export const openInstallSettings = () => N?.openInstallSettings();
/** Text in die Zwischenablage. @param {string} text */
export const copy = (text) => (N ? N.copy(text) : navigator.clipboard?.writeText(text));
export const haptic = () => (N ? N.haptic() : undefined);
/** @param {string} url */
export function openUrl(url) {
  if (N) N.openUrl(url);
  else window.open(url, '_blank', 'noopener');
}
