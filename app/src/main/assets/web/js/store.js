// Zustand der App. Jeder Eintrag ist ein Datensatz mit `updatedAt`; beim Abgleich gewinnt der neuere.
// Gelöschtes bleibt als Grabstein (`deleted`) erhalten, damit das zweite Handy davon erfährt.

import * as native from './native.js';
import { MIN, HOUR } from './time.js';
import { sideTotals } from './rhythm.js';

/** @typedef {import('./rhythm.js').Event} Event */
/** @typedef {import('./rhythm.js').Child} Child */

export const DEFAULTS = {
  currentChild: /** @type {string|null} */ (null),
  theme: 'auto', // auto | light | dark | red
  themeBefore: 'auto',
  redAtNight: false,
  remindSleep: true,
  leadMin: 10,
  feedHours: 0,
  bottleMl: 90,
  bottleKind: 'pre',
  autoUpdate: true,
  updateCheckedAt: 0,
  /** @type {null|{version:string, notes:string, size:number}} */
  update: null,
  seenVersion: '',
  syncUrl: '',
  syncToken: '',
  syncCursor: 0,
  syncedAt: 0,
};
/** @typedef {typeof DEFAULTS} Settings */

/** Nur diese Schlüssel hängen am Gerät und wandern nicht in die Sicherung. */
const DEVICE_ONLY = ['syncToken', 'syncUrl', 'syncCursor', 'syncedAt', 'updateCheckedAt', 'update', 'seenVersion'];

export const uid = () => {
  const b = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
};

export class Store {
  /** @param {() => number} clock */
  constructor(clock = Date.now) {
    this.now = clock;
    /** @type {Map<string, any>} */ this.records = new Map();
    /** @type {Settings} */ this.settings = { ...DEFAULTS };
    /** @type {Set<string>} */ this.dirty = new Set();
    /** @type {Set<() => void>} */ this.listeners = new Set();
    this.version = 0;
    /** @type {'off'|'idle'|'busy'|'error'} */ this.syncState = 'off';
    this.syncError = '';
    /** @type {Event[]} */ this._events = [];
    this._eventsVersion = -1;
  }

  load() {
    const { records, kv } = native.load();
    for (const r of records) this.records.set(r.id, r);
    for (const k of Object.keys(DEFAULTS)) if (k in kv) /** @type {any} */ (this.settings)[k] = kv[k];
    this.dirty = new Set(kv.dirty ?? []);
    this.syncState = this.settings.syncUrl ? 'idle' : 'off';
    this.version++;
  }

  /** @param {() => void} fn */
  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit() {
    this.version++;
    for (const l of this.listeners) l();
  }

  // ---- Lesen
  /** @returns {Child[]} */
  get children() {
    return [...this.records.values()].filter((r) => r.kind === 'child' && !r.deleted).sort((a, b) => (a.birth < b.birth ? -1 : 1));
  }
  /** @returns {Child|null} */
  get child() {
    const list = this.children;
    return list.find((c) => c.id === this.settings.currentChild) ?? list[list.length - 1] ?? null;
  }
  /** Alle nicht gelöschten Ereignisse, älteste zuerst. */
  get events() {
    if (this._eventsVersion !== this.version) {
      this._events = [...this.records.values()].filter((r) => r.kind === 'event' && !r.deleted).sort((a, b) => a.start - b.start);
      this._eventsVersion = this.version;
    }
    return this._events;
  }
  /** @param {string} childId */
  runningSleep(childId) {
    return this.events.filter((e) => e.child === childId && e.type === 'sleep' && e.end == null).at(-1) ?? null;
  }
  /** @param {string} childId */
  runningFeed(childId) {
    return this.events.filter((e) => e.child === childId && e.type === 'breast' && e.end == null).at(-1) ?? null;
  }
  /** @param {string} childId @param {string[]} types */
  lastOf(childId, types) {
    return this.events.filter((e) => e.child === childId && types.includes(e.type)).at(-1) ?? null;
  }

  // ---- Schreiben
  /** @param {any[]} recs @param {{fromSync?:boolean}} [opt] */
  commit(recs, opt = {}) {
    if (!recs.length) return;
    for (const r of recs) {
      this.records.set(r.id, r);
      if (!opt.fromSync && this.settings.syncUrl) this.dirty.add(r.id);
    }
    native.put(recs);
    if (this.settings.syncUrl) native.setKv('dirty', [...this.dirty]);
    this.emit();
    if (!opt.fromSync) this.scheduleSync();
  }
  /** Immer neuer als der Vorgänger, auch wenn die Uhr mal springt. @param {any} [prev] */
  stamp(prev) {
    return Math.max(this.now(), (prev?.updatedAt ?? 0) + 1);
  }
  /** @param {Partial<Settings>} patch */
  set(patch) {
    Object.assign(this.settings, patch);
    for (const [k, v] of Object.entries(patch)) native.setKv(k, v);
    this.emit();
  }

  /** @param {Partial<Child> & {name:string, birth:string}} data */
  saveChild(data) {
    const prev = data.id ? this.records.get(data.id) : null;
    const rec = { bedtime: null, morning: null, due: null, palette: 'violett', ...prev, ...data, id: prev?.id ?? uid(), kind: 'child', updatedAt: this.stamp(prev) };
    this.commit([rec]);
    if (!prev) this.set({ currentChild: rec.id });
    return rec;
  }
  /** @param {string} id */
  deleteChild(id) {
    const recs = [];
    for (const r of this.records.values()) if (r.id === id || (r.kind === 'event' && r.child === id)) if (!r.deleted) recs.push({ ...r, deleted: true, updatedAt: this.stamp(r) });
    this.commit(recs);
    this.set({ currentChild: null });
  }

  /** @param {string} child @param {Event['type']} type @param {number} start @param {number|null} end @param {any} [data] @param {string} [note] @returns {Event} */
  add(child, type, start, end, data = {}, note = '') {
    const rec = /** @type {Event} */ ({ id: uid(), kind: 'event', child, type, start, end, data, note, updatedAt: this.stamp() });
    this.commit([rec]);
    return rec;
  }
  /** @param {string} id @param {Partial<Event>} patch @returns {Event} */
  update(id, patch) {
    const prev = this.records.get(id);
    const rec = { ...prev, ...patch, updatedAt: this.stamp(prev) };
    this.commit([rec]);
    return rec;
  }
  /** @param {string} id */
  remove(id) {
    this.update(id, { deleted: true });
  }

  // ---- Schlaf
  /** @param {string} child @param {number} [at] */
  startSleep(child, at = this.now()) {
    return this.runningSleep(child) ?? this.add(child, 'sleep', at, null);
  }
  /** @param {string} child @param {number} [at] */
  stopSleep(child, at = this.now()) {
    const s = this.runningSleep(child);
    return s ? this.update(s.id, { end: Math.max(at, s.start) }) : null;
  }

  // ---- Stillen. Jede Seite ist ein Abschnitt; so übersteht der Timer jeden Neustart.
  /** @param {string} child @param {'L'|'R'} side @param {number} [at] */
  startBreast(child, side, at = this.now()) {
    const f = this.runningFeed(child);
    if (f) return this.switchSide(f, side, at);
    return this.add(child, 'breast', at, null, { segments: [{ side, start: at, end: null }] });
  }
  /** Seite wechseln oder nach einer Pause weiterstillen. @param {Event} f @param {'L'|'R'} side @param {number} [at] */
  switchSide(f, side, at = this.now()) {
    const segs = f.data.segments.map((/** @type {any} */ s) => (s.end == null ? { ...s, end: at } : s));
    const open = f.data.segments.find((/** @type {any} */ s) => s.end == null);
    if (open?.side === side) return f;
    return this.update(f.id, { data: { ...f.data, segments: [...segs, { side, start: at, end: null }] } });
  }
  /** @param {Event} f @param {number} [at] */
  pauseBreast(f, at = this.now()) {
    const segs = f.data.segments.map((/** @type {any} */ s) => (s.end == null ? { ...s, end: at } : s));
    return this.update(f.id, { data: { ...f.data, segments: segs } });
  }
  /** @param {Event} f @param {number} [at] */
  finishBreast(f, at = this.now()) {
    const segs = f.data.segments.map((/** @type {any} */ s) => (s.end == null ? { ...s, end: at } : s));
    // Ende ist das Ende des letzten Abschnitts, nicht der Moment, in dem jemand ans Handy kommt.
    const end = segs.length ? segs[segs.length - 1].end : at;
    return this.update(f.id, { end, data: { ...f.data, segments: segs } });
  }

  /** Links und rechts vertauschen: der häufigste Fehler beim Stillen. @param {Event} e */
  swapSides(e) {
    const segs = e.data.segments.map((/** @type {any} */ s) => ({ ...s, side: s.side === 'L' ? 'R' : 'L' }));
    return this.update(e.id, { data: { ...e.data, segments: segs } });
  }

  /** Zuletzt eingegebener oder geänderter Eintrag, für die schnelle Korrektur auf der Startseite. @param {string} childId @returns {Event|null} */
  lastTouched(childId) {
    /** @type {Event|null} */ let best = null;
    for (const e of this.events) if (e.child === childId && (!best || e.updatedAt >= best.updatedAt)) best = e;
    return best;
  }

  // ---- Prüfen
  /** Überschneidet sich dieser Schlaf mit einem anderen? @param {string} child @param {number} start @param {number|null} end @param {string|null} exceptId */
  overlapping(child, start, end, exceptId) {
    const e2 = end ?? this.now();
    return this.events.find((e) => e.type === 'sleep' && e.child === child && e.id !== exceptId && e.start < e2 && (e.end ?? this.now()) > start) ?? null;
  }

  /** Ende des Schlafs davor, damit sich ein Beginn nicht darüber hinaus verschieben lässt. @param {Event} e */
  prevSleepEnd(e) {
    let t = 0;
    for (const x of this.events) if (x.type === 'sleep' && x.child === e.child && x.id !== e.id && x.start < e.start && x.end != null) t = Math.max(t, x.end);
    return Math.min(t, e.start);
  }

  /** Haben beide Handys gleichzeitig einen Timer gestartet, bleibt der frühere. */
  reconcile() {
    /** @type {any[]} */ const fix = [];
    for (const c of this.children) {
      for (const type of ['sleep', 'breast']) {
        const open = this.events.filter((e) => e.child === c.id && e.type === type && e.end == null);
        for (const extra of open.slice(1)) fix.push({ ...extra, deleted: true, updatedAt: this.stamp(extra) });
      }
    }
    if (fix.length) this.commit(fix);
  }

  /** Änderungen aus Benachrichtigungen (Android) übernehmen. @param {any[]} recs */
  adopt(recs) {
    let n = 0;
    for (const r of recs) {
      const cur = this.records.get(r.id);
      if (cur && cur.updatedAt >= r.updatedAt) continue;
      this.records.set(r.id, r);
      if (this.settings.syncUrl) this.dirty.add(r.id);
      n++;
    }
    if (!n) return;
    if (this.settings.syncUrl) native.setKv('dirty', [...this.dirty]);
    this.emit();
    this.scheduleSync();
  }

  // ---- Abgleich
  scheduleSync(delay = 1200) {
    if (!this.settings.syncUrl) return;
    clearTimeout(this._syncTimer);
    this._syncTimer = setTimeout(() => this.sync(), delay);
  }
  async sync() {
    const { syncUrl, syncToken } = this.settings;
    if (!syncUrl) return;
    if (this.syncState === 'busy') {
      this._again = true;
      return;
    }
    this.syncState = 'busy';
    this.emit();
    const sent = [...this.dirty].map((id) => this.records.get(id)).filter(Boolean);
    try {
      const res = await native.postJson(`${syncUrl.replace(/\/+$/, '')}/sync`, syncToken, { cursor: this.settings.syncCursor, changes: sent });
      for (const r of sent) if (this.records.get(r.id)?.updatedAt === r.updatedAt) this.dirty.delete(r.id);
      native.setKv('dirty', [...this.dirty]);
      const incoming = res.changes.filter((/** @type {any} */ r) => (this.records.get(r.id)?.updatedAt ?? 0) < r.updatedAt);
      this.syncState = 'idle';
      this.syncError = '';
      this.commit(incoming, { fromSync: true });
      this.set({ syncCursor: res.cursor, syncedAt: this.now() });
      if (incoming.length) this.reconcile();
    } catch (e) {
      this.syncState = 'error';
      this.syncError = String(/** @type {any} */ (e)?.message ?? e);
      this.emit();
    }
    if (this._again) {
      this._again = false;
      this.scheduleSync(50);
    }
  }
  /** Neuer Server: alles noch einmal senden. @param {string} url @param {string} token */
  connect(url, token) {
    this.dirty = new Set(url.trim() ? this.records.keys() : []);
    native.setKv('dirty', [...this.dirty]);
    this.set({ syncUrl: url.trim(), syncToken: token.trim(), syncCursor: 0, syncedAt: 0 });
    this.syncState = url.trim() ? 'idle' : 'off';
    this.syncError = '';
    this.emit();
    return this.sync();
  }

  // ---- Sicherung
  backup() {
    /** @type {any} */ const settings = { ...this.settings };
    for (const k of DEVICE_ONLY) delete settings[k];
    return JSON.stringify({ format: 'schlummr', version: 1, exportedAt: new Date(this.now()).toISOString(), settings, records: [...this.records.values()] }, null, 1);
  }
  /** Führt eine Sicherung mit dem vorhandenen Stand zusammen. @param {string} text @returns {number} übernommene Einträge */
  restore(text) {
    const data = JSON.parse(text);
    if (!['schlummr', 'lulltide'].includes(data?.format) || !Array.isArray(data.records)) throw new Error('format');
    const ok = data.records.filter((/** @type {any} */ r) => validRecord(r) && (this.records.get(r.id)?.updatedAt ?? 0) < r.updatedAt);
    this.commit(ok);
    return ok.length;
  }
  /** Tabelle für Excel und Co. @param {string} childId */
  csv(childId) {
    const q = (/** @type {any} */ v) => `"${String(v ?? '').replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;
    const iso = (/** @type {number|null} */ t) => (t == null ? '' : new Date(t - new Date(t).getTimezoneOffset() * MIN).toISOString().slice(0, 16).replace('T', ' '));
    const rows = [['Art', 'Beginn', 'Ende', 'Minuten', 'Links min', 'Rechts min', 'ml', 'Klein', 'Groß', 'Details', 'Notiz']];
    const names = { sleep: 'Schlaf', breast: 'Stillen', bottle: 'Flasche', solid: 'Brei', diaper: 'Windel', wake: 'Aufgewacht' };
    for (const e of this.events) {
      if (e.child !== childId) continue;
      const s = e.type === 'breast' ? sideTotals(e, this.now()) : null;
      const detail = e.type === 'bottle' ? e.data.what : e.type === 'solid' ? [e.data.food, e.data.amount].filter(Boolean).join(', ') : e.type === 'diaper' ? [e.data.color, e.data.texture].filter(Boolean).join(', ') : '';
      rows.push([
        names[e.type], iso(e.start), e.type === 'sleep' || e.type === 'breast' ? iso(e.end) : '',
        e.end != null && (e.type === 'sleep' || e.type === 'breast') ? String(Math.round((e.end - e.start) / MIN)) : '',
        s ? String(Math.round(s.L / MIN)) : '', s ? String(Math.round(s.R / MIN)) : '', e.data.ml ?? '',
        e.type === 'diaper' ? (e.data.wet ? 'ja' : 'nein') : '', e.type === 'diaper' ? (e.data.dirty ? 'ja' : 'nein') : '', detail, e.note ?? '',
      ]);
    }
    return '\ufeff' + rows.map((r) => r.map(q).join(';')).join('\r\n');
  }
}

/** @param {any} r */
export function validRecord(r) {
  if (!r || typeof r.id !== 'string' || !Number.isFinite(r.updatedAt)) return false;
  if (r.kind === 'child') return typeof r.name === 'string' && /^\d{4}-\d\d-\d\d$/.test(r.birth ?? '');
  if (r.kind !== 'event') return false;
  return ['sleep', 'breast', 'bottle', 'solid', 'diaper', 'wake'].includes(r.type) && Number.isFinite(r.start) && (r.end == null || r.end >= r.start) && typeof r.data === 'object' && r.data !== null && (r.type !== 'breast' || Array.isArray(r.data.segments));
}

export { HOUR };
