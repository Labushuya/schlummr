import { html } from '../../vendor/preact-htm.js';
import { clock, dayName } from '../time.js';
import * as native from '../native.js';
import { Switch, useApp } from './common.js';
import { Icon } from './icons.js';

const mb = (/** @type {number} */ b) => `${(b / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`;

function Progress() {
  const { updater } = useApp();
  if (updater.state === 'loading') return html`<div class="progress" role="progressbar" aria-valuenow=${updater.progress} aria-valuemin="0" aria-valuemax="100"><svg viewBox="0 0 100 4" preserveAspectRatio="none"><rect width=${updater.progress} height="4" /></svg></div><p class="quiet small">Lädt, ${updater.progress} %</p>`;
  if (updater.state === 'installing') return html`<p class="quiet small">Android installiert die neue Version. Die App schließt sich dabei kurz.</p>`;
  if (updater.state === 'error') return html`<p class="note" role="alert">${updater.message}${updater.reason === 'permission' ? html` <button class="link" onClick=${native.openInstallSettings}>Erlauben</button>` : null}</p>`;
  return null;
}

/** Hinweis auf der Startseite, sobald eine neue Version bereitliegt. */
export function UpdateCard() {
  const { updater } = useApp();
  const u = updater.available;
  if (!u) return null;
  const busy = updater.state === 'loading' || updater.state === 'installing';
  return html`<section class="update" aria-label="Update">
    <div class="head-row"><span><b>Version ${u.version} ist da</b><small>Installiert ist ${updater.current}</small></span>
      <button class="primary slim" disabled=${busy} onClick=${() => updater.install()}><${Icon} name="update" size=${20} />Aktualisieren</button></div>
    <${Progress} /></section>`;
}

/** Abschnitt in den Einstellungen. */
export function UpdateSection() {
  const { store, now, updater } = useApp();
  const u = updater.available;
  const s = store.settings;
  return html`<section><h2>Version ${updater.current}</h2>
    ${updater.supported ? html`
      <p class="quiet">${updater.state === 'checking' ? 'Suche nach Updates' : u ? `Version ${u.version} liegt bereit, ${mb(u.size)}.` : s.updateCheckedAt ? `Aktuell. Zuletzt geprüft: ${dayName(s.updateCheckedAt, now)}, ${clock(s.updateCheckedAt)}.` : 'Noch nicht geprüft.'}</p>
      ${u?.notes ? html`<div class="notes">${u.notes.split('\n').filter((/** @type {string} */ l) => l.trim()).slice(0, 14).map((/** @type {string} */ l) => html`<p>${l.replace(/^#+\s*/, '').replace(/^[-*]\s+/, '• ').replace(/\*\*|`/g, '')}</p>`)}</div>` : null}
      <${Progress} />
      ${u ? html`<button class="primary" disabled=${updater.state === 'loading' || updater.state === 'installing'} onClick=${() => updater.install()}>Auf ${u.version} aktualisieren</button>`
        : html`<button class="secondary" disabled=${updater.state === 'checking'} onClick=${() => updater.check()}>Nach Updates suchen</button>`}
      <${Switch} label="Täglich nach Updates suchen" hint="Fragt dafür bei github.com nach. Eure Einträge werden dabei nicht übertragen." on=${s.autoUpdate} onChange=${(/** @type {boolean} */ autoUpdate) => store.set({ autoUpdate })} />` : null}
  </section>`;
}
