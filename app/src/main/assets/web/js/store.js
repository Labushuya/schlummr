// Zustand der App. Jeder Eintrag ist ein Datensatz mit `updatedAt`. Wie verschiedene Stände zusammenkommen, steht in merge.js.
// Gelöschtes bleibt als Grabstein (`deleted`) erhalten, damit das zweite Handy davon erfährt.

import * as native from './native.js';
import { DAY, MIN, HOUR } from './time.js';
import { looksDouble, looksTwin, merge3, sameContent } from './merge.js';
import { solidName } from './food.js';
import { AMOUNT, BOTTLE, PUMP, STOOL, TEXTURE, careText } from './labels.js';
import { SITE } from './health.js';
import { isTooth, stepTitle, toothName } from './develop.js';
import { SHELF, stockOf } from './milk.js';
import { WHERE, placeOf } from './potty.js';
import { sideTotals } from './rhythm.js';
import { newer } from './update.js';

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
  /** Auch nachts ans Trinken erinnern. */
  feedNight: true,
  /** Ans Töpfchen erinnern, so viele Stunden nach dem letzten Mal oder dem Aufwachen. */
  pottyHours: 0,
  /** Bevor eingelagerte Milch zu alt wird. */
  milkRemind: true,
  /** Wohin abgepumpte Milch zuletzt kam, leer heißt gleich gefüttert. */
  milkPlace: '',
  /** Nachfragen, wenn ein Timer ungewöhnlich lange läuft. */
  remindLong: true,
  /** Bei Geschwistern: für wen erinnert wird. Ohne Angabe entscheidet das Alter, siehe wants() in live.js */
  sleepFor: /** @type {Record<string, boolean>} */ ({}),
  feedFor: /** @type {Record<string, boolean>} */ ({}),
  /** An U-Untersuchungen und Impfungen denken, und bis wann das ruht (Schlüssel oder „all“). */
  careHints: true,
  careSnooze: /** @type {Record<string, number>} */ ({}),
  /** Heute bewusst nicht gegeben: Mittel und geplante Zeit. */
  medSkip: /** @type {Record<string, number>} */ ({}),
  /** Zeitraum des letzten Berichts in Tagen. */
  reportDays: 14,
  /** Timer, zu denen schon jemand „läuft noch“ gesagt hat, und bis wann das gilt. */
  stillGoing: /** @type {Record<string, number>} */ ({}),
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
  syncBackground: true,
  /** Kennung des Servers. Wechselt sie, wurde er neu aufgesetzt. */
  syncServer: '',
  /** Hat dieser Server schon einmal verschlüsselt geantwortet, geht nichts mehr unverschlüsselt heraus. */
  syncSealed: false,
  /** Neuer Zugangsschlüssel, dessen Bestätigung noch aussteht. */
  syncTokenNext: '',
  /** Was der Server zuletzt über sich gesagt hat. @type {null|{version:string, folder?:string, built:number, saved:number, free:number, low:boolean, join:boolean, merge:boolean}} */
  server: null,
  /** Der Server wurde seit dem letzten Öffnen aktualisiert: von welcher Version aus. @type {null|{since:string}} */
  serverUpdated: null,
  /** Hinweise zum Server auf diesem Handy zeigen, und bis wann welcher schweigt. */
  serverHints: true,
  serverSnooze: /** @type {Record<string, number>} */ ({}),
  deviceId: '',
  deviceName: '',
  /** Kurze Aussetzer der letzten 24 Stunden, für die Suche nach der Ursache. @type {{at:number, why:string}[]} */
  syncMisses: [],
  /** Alle Handys am selben Server. @type {{id:string, name:string, app:string, seen:number}[]} */
  devices: [],
  /** Verschieden geänderte Einträge, über die noch jemand entscheiden soll. @type {{id:string, at:number, mine:any, theirs:any}[]} */
  clashes: [],
};
/** @typedef {typeof DEFAULTS} Settings */

/** Nur diese Schlüssel hängen am Gerät und wandern nicht in die Sicherung. */
const DEVICE_ONLY = ['syncToken', 'syncTokenNext', 'syncSealed', 'server', 'serverUpdated', 'serverHints', 'serverSnooze', 'stillGoing', 'careSnooze', 'medSkip', 'syncUrl', 'syncCursor', 'syncedAt', 'syncBackground', 'syncServer', 'syncMisses', 'deviceId', 'deviceName', 'devices', 'clashes', 'updateCheckedAt', 'update', 'seenVersion'];

/** Sprache zwischen App und Server. Ältere Server kennen nur „der Neuere gewinnt“. */
export const PROTOCOL = 2;

/** So bald folgt der nächste Versuch, wenn der Server fehlt. Erst wenn alle scheitern, erfährt es jemand: Das WLAN wacht vielleicht nur auf. */
const RETRY = [2000, 6000, 15_000];
/** Daran ändert ein zweiter Versuch nichts. */
const FINAL = ['400', '401', '413', 'storage', 'database'];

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
    /** Letzter gemeinsamer Stand der noch nicht gesendeten Einträge. @type {Record<string, any>} */ this.base = {};
    /** Um so viel geht die Uhr dieses Handys vor. */ this.clockOff = 0;
    /** @type {Set<() => void>} */ this.listeners = new Set();
    this.version = 0;
    /** @type {'off'|'idle'|'busy'|'error'} */ this.syncState = 'off';
    this.syncError = '';
    /** Was die Oberfläche als Störung zeigt. Bleibt stehen, bis ein Abgleich klappt. */ this.syncTrouble = '';
    /** Vergebliche Versuche hintereinander. */ this.misses = 0;
    /** Im Hintergrund sperrt Android das Netz, dort zählt kein Fehlschlag. */ this.visible = () => true;
    /** @type {Event[]} */ this._events = [];
    this._eventsVersion = -1;
    /** @type {Child[]} */ this._children = [];
    this._childrenVersion = -1;
  }

  load() {
    const { records, kv } = native.load();
    for (const r of records) this.records.set(r.id, r);
    for (const k of Object.keys(DEFAULTS)) if (k in kv) /** @type {any} */ (this.settings)[k] = kv[k];
    this.dirty = new Set(kv.dirty ?? []);
    this.base = kv.base ?? {};
    if (!this.settings.deviceId) {
      this.settings.deviceId = uid();
      native.setKv('deviceId', this.settings.deviceId);
    }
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
    if (this._childrenVersion !== this.version) {
      this._children = [...this.records.values()].filter((r) => r.kind === 'child' && !r.deleted && validRecord(r)).sort((a, b) => (a.birth < b.birth ? -1 : 1));
      this._childrenVersion = this.version;
    }
    return this._children;
  }
  /** @returns {Child|null} */
  get child() {
    const list = this.children;
    return list.find((c) => c.id === this.settings.currentChild) ?? list[list.length - 1] ?? null;
  }
  /** Alle nicht gelöschten Ereignisse, älteste zuerst. */
  get events() {
    if (this._eventsVersion !== this.version) {
      this._events = [...this.records.values()].filter((r) => r.kind === 'event' && !r.deleted && validRecord(r) && !hidden(r)).sort((a, b) => a.start - b.start);
      this._eventsVersion = this.version;
    }
    return this._events;
  }
  /** Angelegte Medikamente eines Kindes. @param {string} childId @returns {Event[]} */
  plans(childId) {
    return [...this.records.values()].filter((r) => r.kind === 'event' && r.type === 'plan' && r.child === childId && !r.deleted && validRecord(r)).sort((a, b) => a.start - b.start);
  }
  /** Termine und Erledigtes aus der Vorsorge, je Schlüssel der neueste Stand. @param {string} childId @returns {Map<string, any>} */
  care(childId) {
    const out = new Map();
    for (const r of this.records.values()) {
      if (r.kind !== 'event' || r.type !== 'care' || r.child !== childId || r.deleted || !validRecord(r)) continue;
      if ((out.get(r.data.key)?.updatedAt ?? 0) < r.updatedAt) out.set(r.data.key, r);
    }
    return out;
  }
  /** Die Kennung ergibt sich aus Kind und Untersuchung: Tragen beide Handys denselben Termin ein, ist es ein Eintrag. @param {string} childId @param {string} key @param {{planned?:number|null, done?:number|null, skip?:boolean, got?:string[], note?:string}} data */
  saveCare(childId, key, data) {
    const prev = this.care(childId).get(key) ?? this.records.get(`care-${childId}-${key}`);
    const { note = prev?.note ?? '', ...rest } = data;
    const merged = { ...(prev?.deleted ? {} : prev?.data), key, ...rest };
    const at = merged.done ?? merged.planned ?? this.now();
    const rec = { by: this.settings.deviceId, ...prev, id: prev?.id ?? `care-${childId}-${key}`, kind: 'event', child: childId, type: 'care', start: at, end: at, data: merged, note, deleted: false, updatedAt: this.stamp(prev) };
    this.commit([rec]);
    return rec;
  }
  /** Milchvorrat eines Kindes, was zuerst weg muss zuerst. @param {string} childId */
  milk(childId) {
    return stockOf(this.records, childId, validRecord);
  }
  /** Durchgebrochene Zähne, je Zahn der neueste Stand. @param {string} childId @returns {Map<string, any>} */
  teeth(childId) {
    const out = new Map();
    for (const e of this.events) if (e.child === childId && e.type === 'tooth' && (out.get(e.data.tooth)?.updatedAt ?? 0) < e.updatedAt) out.set(e.data.tooth, e);
    return out;
  }
  /** Zahn oder Meilenstein aus der Liste. Die Kennung ergibt sich aus Kind und Schlüssel, so legen zwei Handys nie zwei an.
   *  @param {string} child @param {'tooth'|'milestone'} type @param {string} key @param {number} at @param {string} note */
  saveOnce(child, type, key, at, note) {
    const id = `${type}-${child}-${key}`;
    const prev = this.records.get(id);
    const rec = { by: this.settings.deviceId, ...prev, id, kind: 'event', child, type, start: at, end: at, data: type === 'tooth' ? { tooth: key } : { key }, note, deleted: false, updatedAt: this.stamp(prev) };
    this.commit([rec]);
    return rec;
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
  lastOf(childId, types, ok = (/** @type {Event} */ _e) => true) {
    return this.events.filter((e) => e.child === childId && types.includes(e.type) && ok(e)).at(-1) ?? null;
  }

  // ---- Schreiben
  /** @param {any[]} recs @param {{fromSync?:boolean}} [opt] */
  commit(recs, opt = {}) {
    if (!recs.length) return;
    for (const r of recs) {
      if (!opt.fromSync) this.markDirty(r.id);
      this.records.set(r.id, r);
    }
    native.put(recs);
    this.saveDirty();
    this.emit();
    if (!opt.fromSync) this.scheduleSync();
  }
  /** Vor dem Ändern merken, welcher Stand zuletzt gemeinsam war. @param {string} id */
  markDirty(id) {
    if (!this.settings.syncUrl) return;
    const prev = this.records.get(id);
    if (prev && !this.dirty.has(id)) this.base[id] = prev;
    this.dirty.add(id);
  }
  saveDirty() {
    if (!this.settings.syncUrl) return;
    native.setKv('dirty', [...this.dirty]);
    native.setKv('base', this.base);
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
    const rec = /** @type {Event} */ ({ id: uid(), kind: 'event', child, type, start, end, data, note, by: this.settings.deviceId, updatedAt: this.stamp() });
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

  /** Nach dem Abgleich aufräumen, was sich ohne Rückfrage klären lässt. */
  reconcile() {
    /** @type {any[]} */ const fix = [];
    // Kind wurde zusammengelegt: Einträge nachziehen, die das andere Handy noch zum alten Kind eingetragen hat
    const into = new Map([...this.records.values()].filter((r) => r.kind === 'child' && r.mergedInto).map((r) => [r.id, r.mergedInto]));
    if (into.size) {
      const target = (/** @type {string} */ id) => { let t = id; for (let i = 0; i < 8 && into.has(t); i++) t = into.get(t); return t; };
      for (const r of this.records.values()) if (r.kind === 'event' && into.has(r.child)) fix.push({ ...r, child: target(r.child), updatedAt: this.stamp(r) });
      const cur = this.settings.currentChild;
      if (cur && into.has(cur)) this.set({ currentChild: target(cur) });
      if (fix.length) this.commit(fix.splice(0));
    }
    // Beide Handys haben gleichzeitig einen Timer gestartet: Der frühere bleibt
    for (const c of this.children) {
      for (const type of ['sleep', 'breast']) {
        const open = this.events.filter((e) => e.child === c.id && e.type === type && e.end == null);
        for (const extra of open.slice(1)) fix.push({ ...extra, deleted: true, mergedInto: open[0].id, updatedAt: this.stamp(extra) });
      }
    }
    if (fix.length) this.commit(fix);
  }

  // ---- Verschiedene Stände
  /** Offene Fragen, die wichtigste zuerst: doppelte Kinder, verschieden geänderte und doppelt eingetragene Einträge.
   *  @returns {({kind:'twin'|'double', a:any, b:any} | {kind:'clash', id:string, a:any, b:any})[]} */
  get questions() {
    if (this._questionsVersion === this.version) return this._questions ?? [];
    /** @type {any[]} */ const out = [];
    const kids = this.children;
    kids.forEach((a, i) => { for (const b of kids.slice(i + 1)) if (looksTwin(a, b)) out.push({ kind: 'twin', a, b }); });
    for (const c of this.settings.clashes) if (this.records.get(c.id)?.updatedAt === c.at) out.push({ kind: 'clash', id: c.id, a: c.mine, b: c.theirs });
    const now = this.now();
    const recent = this.events.filter((e) => (e.end ?? now) > now - 2 * DAY);
    recent.forEach((a, i) => {
      for (const b of recent.slice(i + 1)) {
        if (b.start > (a.end ?? now) && b.start > a.start + 20 * MIN) break;
        if (looksDouble(a, b, now)) out.push({ kind: 'double', a, b });
      }
    });
    this._questions = out;
    this._questionsVersion = this.version;
    return out;
  }
  /** Bei verschieden geänderten Einträgen einen Stand festlegen. @param {string} id @param {any} chosen */
  settle(id, chosen) {
    const cur = this.records.get(id);
    this.set({ clashes: this.settings.clashes.filter((c) => c.id !== id) });
    if (cur && !sameContent(cur, chosen)) this.commit([{ ...chosen, deleted: !!chosen.deleted, updatedAt: this.stamp(cur) }]);
  }
  /** Doppelt eingetragen: einen behalten. @param {any} keep @param {any} drop @param {any} [data] */
  joinEvents(keep, drop, data) {
    const recs = [{ ...drop, deleted: true, mergedInto: keep.id, updatedAt: this.stamp(drop) }];
    // Die Flasche aus dem Vorrat bleibt aus dem Vorrat, und die Portion vom Abpumpen geht nicht verloren
    const milk = keep.type === 'bottle' && !keep.data.milk && drop.data.milk ? { milk: drop.data.milk } : {};
    if (data || milk.milk) recs.push({ ...keep, data: { ...keep.data, ...data, ...milk }, updatedAt: this.stamp(keep) });
    if (keep.type === 'pump') {
      const of = (/** @type {string} */ id) => [...this.records.values()].filter((r) => r.type === 'milk' && !r.deleted && r.data.pump === id);
      if (!of(keep.id).length) for (const r of of(drop.id)) recs.push({ ...r, data: { ...r.data, pump: keep.id }, updatedAt: this.stamp(r) });
    }
    this.commit(recs);
  }
  /** Kein Doppel: beide behalten und auf keinem Handy mehr fragen. @param {any} a @param {any} b */
  keepBoth(a, b) {
    const [x, y] = a.id < b.id ? [a, b] : [b, a];
    this.update(x.id, /** @type {any} */ ({ distinct: [...(x.distinct ?? []), y.id] }));
  }
  /** Zwei Kinder zu einem machen. Beide Handys kommen unabhängig voneinander zum selben Ergebnis. @param {string} x @param {string} y */
  joinChildren(x, y) {
    const [keep, drop] = [x, y].sort().map((id) => this.records.get(id));
    const [older, newer] = keep.updatedAt <= drop.updatedAt ? [keep, drop] : [drop, keep];
    const filled = Object.fromEntries(Object.entries(newer).filter(([, v]) => v != null));
    this.commit([
      { ...older, ...filled, id: keep.id, updatedAt: this.stamp(newer) },
      { ...drop, deleted: true, mergedInto: keep.id, updatedAt: this.stamp(drop) },
    ]);
    this.set({ currentChild: keep.id });
    this.reconcile();
  }

  /** Änderungen aus Benachrichtigungen (Android) übernehmen. @param {any[]} recs */
  adopt(recs) {
    let n = 0;
    for (const r of recs) {
      const cur = this.records.get(r.id);
      if (cur && cur.updatedAt >= r.updatedAt) continue;
      this.markDirty(r.id);
      this.records.set(r.id, r);
      n++;
    }
    if (!n) return;
    this.saveDirty();
    this.emit();
    this.scheduleSync();
  }

  // ---- Abgleich
  scheduleSync(delay = 1200) {
    if (!this.settings.syncUrl) return;
    clearTimeout(this._syncTimer);
    this._syncTimer = setTimeout(() => this.sync(), delay);
  }
  /** Fragt den Server, verschlüsselt sobald er es kann. @param {any} body @returns {Promise<{res:any, sealed:boolean}>} */
  async ask(body) {
    const { syncUrl, syncToken, syncTokenNext, syncSealed } = this.settings;
    const base = syncUrl.replace(/\/+$/, '');
    try {
      return { res: await native.post(`${base}/sealed`, syncToken, { op: 'sync', ...body }, true), sealed: true };
    } catch (e) {
      const why = /** @type {any} */ (e)?.message;
      if (why === '401' && syncTokenNext) {
        // Der neue Schlüssel gilt schon, nur die Bestätigung kam nicht an
        const res = await native.post(`${base}/sealed`, syncTokenNext, { op: 'sync', ...body }, true);
        this.set({ syncToken: syncTokenNext, syncTokenNext: '' });
        return { res, sealed: true };
      }
      if (why !== '404') throw e;
      // Ein Server vor 0.5.0. Hat er schon einmal verschlüsselt geantwortet, ist das hier nicht unserer.
      if (syncSealed) throw new Error('foreign');
    }
    return { res: await native.post(`${base}/sync`, syncToken, body, false), sealed: false };
  }
  /** Verlorenes Handy aussperren: Ab jetzt gilt ein neuer Schlüssel, die anderen Handys scannen den QR-Code neu. @param {string} id */
  async lockOut(id) {
    // Erst merken, dann senden: Geht nur die Antwort verloren, findet der nächste Abgleich den neuen Schlüssel trotzdem
    const token = this.settings.syncTokenNext || uid() + uid();
    this.set({ syncTokenNext: token });
    const res = await native.post(`${this.settings.syncUrl.replace(/\/+$/, '')}/sealed`, this.settings.syncToken, { op: 'lock', token, drop: id }, true);
    if (res.error) throw new Error(res.error);
    this.set({ syncToken: token, syncTokenNext: '', devices: res.devices });
  }
  /** Nicht mehr benutztes Handy aus der Liste nehmen. @param {string} id */
  async forget(id) {
    const res = await native.post(`${this.settings.syncUrl.replace(/\/+$/, '')}/sealed`, this.settings.syncToken, { op: 'forget', drop: id }, true);
    if (res.error) throw new Error(res.error);
    this.set({ devices: res.devices });
  }
  /** @param {boolean} [asked] von Hand gestartet: Dann zählt gleich das erste Ergebnis */
  async sync(asked = false) {
    if (asked) this._asked = true;
    const { syncUrl } = this.settings;
    if (!syncUrl) return;
    if (this.syncState === 'busy') {
      this._again = true;
      return;
    }
    this.syncState = 'busy';
    this.emit();
    const sent = [...this.dirty].map((id) => this.records.get(id)).filter(Boolean);
    const bases = Object.fromEntries(sent.filter((r) => this.base[r.id]).map((r) => [r.id, this.base[r.id].updatedAt]));
    const cursor = this.settings.syncCursor;
    const device = { id: this.settings.deviceId, name: this.settings.deviceName, app: native.appVersion() };
    try {
      const { res, sealed } = await this.ask({ v: PROTOCOL, cursor, changes: sent, bases, device });
      if (syncUrl !== this.settings.syncUrl) return;
      if (res.error) throw new Error(res.error);
      this.syncState = 'idle';
      this.syncError = this.syncTrouble = '';
      this.misses = 0;
      this._asked = false;
      this._healed = false;
      this.take(sent, res);
      this.clockOff = res.now ? this.now() - res.now : 0;
      // Server neu aufgesetzt oder aus einer alten Sicherung: Er bekommt alles noch einmal
      const reset = res.cursor < cursor || (!!res.server && !!this.settings.syncServer && res.server !== this.settings.syncServer);
      if (reset) {
        this.dirty = new Set(this.records.keys());
        this.base = {};
        this.saveDirty();
        this._again = true;
      }
      const known = this.settings.server;
      this.set({ syncCursor: reset ? 0 : res.cursor, syncedAt: this.now(), syncServer: res.server ?? '', devices: res.devices ?? [], syncSealed: sealed || this.settings.syncSealed,
        serverUpdated: known && newer(res.version ?? '', known.version || '0.0.1') ? this.settings.serverUpdated ?? { since: known.version } : this.settings.serverUpdated,
        server: { version: res.version ?? '', folder: res.folder ?? '', built: res.built ?? 0, saved: res.saved ?? 0, free: res.free ?? 0, low: !!res.low, join: !!res.join, merge: res.v === PROTOCOL } });
      if (res.changes.length || res.conflicts?.length) this.reconcile();
    } catch (e) {
      if (syncUrl !== this.settings.syncUrl) return;
      this.syncState = 'error';
      this.syncError = String(/** @type {any} */ (e)?.message ?? e);
      // Der Server hat seine Datenbank gerade erneuert: gleich noch einmal, dann bekommt er alles
      if (this.syncError === 'database' && !this._healed) this._again = this._healed = true;
      this.missed();
      this.emit();
    }
    if (this._again) {
      this._again = false;
      this.scheduleSync(this.syncState === 'error' ? 2000 : 50);
    }
  }
  /** Ein Versuch ist gescheitert: still wiederholen oder als Störung zeigen? */
  missed() {
    const why = this.syncError;
    const now = this._asked || !this.settings.syncedAt;
    this._asked = false;
    if (FINAL.includes(why)) {
      this.syncTrouble = why;
      return;
    }
    if (!this.visible()) return;
    if (++this.misses === 1) this.set({ syncMisses: [...this.settings.syncMisses.filter((m) => m.at > this.now() - DAY), { at: this.now(), why }].slice(-20) });
    if (now || this.misses > RETRY.length) this.syncTrouble = why;
    else this.scheduleSync(RETRY[this.misses - 1]);
  }
  /** Antwort des Servers einarbeiten. @param {any[]} sent @param {{changes:any[], conflicts?:any[]}} res */
  take(sent, res) {
    const refused = new Set((res.conflicts ?? []).map((r) => r.id));
    for (const r of sent) {
      if (refused.has(r.id)) continue;
      if (this.records.get(r.id)?.updatedAt === r.updatedAt) {
        this.dirty.delete(r.id);
        delete this.base[r.id];
      } else this.base[r.id] = r; // während der Übertragung weiter geändert
    }
    /** @type {any[]} */ const plain = [];
    /** @type {any[]} */ const clashes = [];
    for (const theirs of [...(res.conflicts ?? []), ...res.changes]) {
      const mine = this.records.get(theirs.id);
      if (!mine || !this.dirty.has(theirs.id)) {
        if ((mine?.updatedAt ?? 0) < theirs.updatedAt) plain.push(theirs);
        continue;
      }
      const { rec, clash } = merge3(this.base[theirs.id] ?? null, mine, theirs);
      if (sameContent(rec, theirs) && !clash) {
        this.dirty.delete(theirs.id);
        delete this.base[theirs.id];
        plain.push(theirs);
        continue;
      }
      const next = { ...rec, updatedAt: Math.max(this.stamp(mine), theirs.updatedAt + 1) };
      this.base[theirs.id] = theirs;
      plain.push(next);
      this._again = true;
      if (clash) clashes.push({ id: next.id, at: next.updatedAt, mine, theirs });
    }
    this.commit(plain, { fromSync: true });
    this.saveDirty();
    if (clashes.length) this.set({ clashes: [...this.settings.clashes.filter((c) => !clashes.some((n) => n.id === c.id)), ...clashes].slice(-30) });
  }
  /** Neuer Server: alles noch einmal senden. @param {string} url @param {string} token */
  connect(url, token) {
    this.dirty = new Set(url.trim() ? this.records.keys() : []);
    this.base = {};
    native.setKv('dirty', [...this.dirty]);
    native.setKv('base', {});
    this.set({ syncUrl: url.trim(), syncToken: token.trim(), syncCursor: 0, syncedAt: 0, syncMisses: [], syncServer: '', syncSealed: false, syncTokenNext: '', server: null, serverUpdated: null, serverSnooze: {}, devices: [], clashes: [] });
    this.clockOff = 0;
    native.plan();
    this.syncState = url.trim() ? 'idle' : 'off';
    this.syncError = this.syncTrouble = '';
    this.misses = 0;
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
    const rows = [['Art', 'Beginn', 'Ende', 'Minuten', 'Links min', 'Rechts min', 'ml', 'Klein', 'Groß', 'Gewicht g', 'Größe cm', 'Kopf cm', 'Temperatur °C', 'Details', 'Notiz']];
    /** @type {Record<string,string>} */ const names = { sleep: 'Schlaf', breast: 'Stillen', bottle: 'Flasche', tooth: 'Zahn', milestone: 'Meilenstein', wake: 'Aufgewacht', pump: 'Abgepumpt', growth: 'Gemessen', temp: 'Temperatur', med: 'Medikament', care: 'Vorsorge' };
    const dec = (/** @type {number|undefined} */ mm) => (mm ? String(mm / 10).replace('.', ',') : '');
    for (const e of this.events) {
      if (e.child !== childId) continue;
      const s = e.type === 'breast' ? sideTotals(e, this.now()) : null;
      const detail = e.type === 'bottle' ? BOTTLE[e.data.what] ?? '' : e.type === 'solid' ? [e.data.meal && solidName(e), e.data.food, AMOUNT[e.data.amount]].filter(Boolean).join(', ') : e.type === 'diaper' ? [STOOL[e.data.color]?.name, TEXTURE[e.data.texture]].filter(Boolean).join(', ') : e.type === 'pump' ? PUMP[e.data.side] ?? '' : e.type === 'temp' ? SITE[e.data.site] ?? '' : e.type === 'med' ? [e.data.name, e.data.dose].filter(Boolean).join(', ') : e.type === 'care' ? careText(e) : e.type === 'tooth' ? toothName(e.data.tooth) : e.type === 'milestone' ? stepTitle(e) : '';
      rows.push([
        e.type === 'solid' ? (e.data.meal ? 'Essen' : 'Brei') : e.type === 'diaper' ? WHERE[placeOf(e)] : names[e.type], iso(e.start), e.type === 'sleep' || e.type === 'breast' ? iso(e.end) : '',
        e.end != null && (e.type === 'sleep' || e.type === 'breast') ? String(Math.round((e.end - e.start) / MIN)) : '',
        s ? String(Math.round(s.L / MIN)) : '', s ? String(Math.round(s.R / MIN)) : '', e.data.ml ?? '',
        e.type === 'diaper' ? (e.data.wet ? 'ja' : 'nein') : '', e.type === 'diaper' ? (e.data.dirty ? 'ja' : 'nein') : '', e.data.g ?? '', dec(e.data.mm), dec(e.data.head), dec(e.data.c), detail, e.note ?? '',
      ]);
    }
    return '\ufeff' + rows.map((r) => r.map(q).join(';')).join('\r\n');
  }
}

/** Kein Ereignis im Tagesverlauf: angelegte Medikamente, der Milchvorrat und Vorsorge, die noch nicht war. @param {any} r */
const hidden = (r) => r.type === 'plan' || r.type === 'milk' || (r.type === 'care' && !r.data.done);

/** @param {any} r */
export function validRecord(r) {
  if (!r || typeof r.id !== 'string' || !Number.isFinite(r.updatedAt)) return false;
  if (r.kind === 'child') return typeof r.name === 'string' && /^\d{4}-\d\d-\d\d$/.test(r.birth ?? '');
  if (r.kind !== 'event') return false;
  if (r.type === 'plan' && typeof r.data?.name !== 'string') return false;
  if (r.type === 'care' && typeof r.data?.key !== 'string') return false;
  if (r.type === 'temp' && !Number.isFinite(r.data?.c)) return false;
  if (r.type === 'tooth' && !isTooth(r.data?.tooth ?? '')) return false;
  if (r.type === 'milestone' && typeof r.data?.key !== 'string' && !r.data?.title) return false;
  if (r.type === 'milk' && !(r.data?.place in SHELF && Number.isFinite(r.data.at))) return false;
  return ['sleep', 'breast', 'bottle', 'solid', 'diaper', 'wake', 'pump', 'growth', 'temp', 'med', 'care', 'plan', 'milk', 'tooth', 'milestone'].includes(r.type) && Number.isFinite(r.start) && (r.end == null || r.end >= r.start) && typeof r.data === 'object' && r.data !== null && (r.type !== 'breast' || Array.isArray(r.data.segments));
}

export { HOUR };
