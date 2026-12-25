// Updates aus den GitHub-Releases. Laden, prüfen und installieren macht die Android-Seite (Updater.kt).

import * as native from './native.js';
import { DAY } from './time.js';

/** @typedef {'idle'|'checking'|'current'|'loading'|'installing'|'error'} UpdateState */

export class UpdateService {
  /** @param {import('./store.js').Store} store @param {() => void} changed */
  constructor(store, changed) {
    this.store = store;
    this.changed = changed;
    /** @type {UpdateState} */ this.state = 'idle';
    this.progress = 0;
    this.message = '';
    this.current = native.appVersion();
    native.hooks.onUpdateProgress = (p) => { this.progress = p; this.changed(); };
    native.hooks.onUpdateFailed = (m) => this.fail(m);
  }
  get supported() {
    return native.updatesSupported();
  }
  /** Neuere Version, falls bekannt. @returns {{version:string, notes:string, size:number}|null} */
  get available() {
    const u = this.store.settings.update;
    return this.supported && u && newer(u.version, this.current) ? u : null;
  }
  /** Höchstens einmal am Tag von selbst. */
  auto() {
    const s = this.store.settings;
    if (!this.supported || !s.autoUpdate || this.store.now() - s.updateCheckedAt < DAY) return;
    this.check(true);
  }
  /** @param {boolean} [quiet] */
  async check(quiet = false) {
    if (this.state === 'checking' || this.state === 'loading') return;
    this.set('checking');
    try {
      const u = await native.checkUpdate();
      this.store.set({ updateCheckedAt: this.store.now(), update: u && newer(u.version, this.current) ? u : null });
      this.set(this.available ? 'idle' : 'current');
    } catch {
      if (quiet) this.set('idle');
      else this.fail('offline');
    }
  }
  async install() {
    if (!native.installAllowed()) {
      this.fail('permission');
      return;
    }
    this.progress = 0;
    this.set('loading');
    try {
      await native.installUpdate();
      this.set('installing'); // ab hier übernimmt Android, die App startet danach neu
    } catch (e) {
      this.fail(String(/** @type {any} */ (e)?.message ?? e));
    }
  }
  /** @param {UpdateState} state */
  set(state) {
    this.state = state;
    if (state !== 'error') this.message = '';
    this.changed();
  }
  /** @param {string} reason */
  fail(reason) {
    this.reason = reason;
    this.message = /** @type {Record<string,string>} */ ({
      offline: 'GitHub ist gerade nicht erreichbar. Später noch einmal versuchen.',
      permission: 'Android muss schlummr einmalig erlauben, Updates zu installieren.',
      checksum: 'Die geladene Datei ist beschädigt und wurde verworfen. Bitte noch einmal versuchen.',
      signature: 'Die Datei ist nicht mit dem Schlüssel dieser App signiert und wurde verworfen.',
      aborted: 'Die Installation wurde abgebrochen.',
      storage: 'Zu wenig freier Speicher für das Update.',
    })[reason] ?? 'Das Update ließ sich nicht installieren. Bitte noch einmal versuchen.';
    this.set('error');
  }
}

/** Ist SemVer a neuer als b? @param {string} a @param {string} b */
export function newer(a, b) {
  const p = (/** @type {string} */ v) => (v.match(/^v?(\d+)\.(\d+)\.(\d+)/) ?? []).slice(1).map(Number);
  const x = p(a);
  const y = p(b);
  if (x.length < 3 || y.length < 3) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
