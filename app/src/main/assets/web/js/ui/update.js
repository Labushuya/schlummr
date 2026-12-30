import { html } from '../../vendor/preact-htm.js';
import { clock, dayName } from '../time.js';
import * as native from '../native.js';
import { CHANGES } from '../changes.js';
import { newer } from '../update.js';
import { Sheet, Switch, useApp } from './common.js';
import { Icon } from './icons.js';

const mb = (/** @type {number} */ b) => `${(b / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`;

/** Stichpunkte aus dem Release-Text, ohne den Teil für den Server. @param {string} [notes] */
export const bullets = (notes = '') => [...notes.split(/^### Server/m)[0].matchAll(/^\s*[-*]\s+(.+)$/gm)].map((m) => m[1].replace(/\*\*|`/g, '').trim());
/** Was sich seit einer Version geändert hat. @param {string} since @param {string} current */
export const changesSince = (since, current) => CHANGES.filter((c) => newer(c.version, since) && !newer(c.version, current));

/** @param {{items:string[], max?:number}} p */
function Notes({ items, max = 8 }) {
  return items.length ? html`<ul class="notes">${items.slice(0, max).map((t) => html`<li>${t}</li>`)}</ul>` : null;
}

function Progress() {
  const { updater } = useApp();
  if (updater.state === 'loading') return html`<div class="progress" role="progressbar" aria-valuenow=${updater.progress} aria-valuemin="0" aria-valuemax="100"><svg viewBox="0 0 100 4" preserveAspectRatio="none"><rect width=${updater.progress} height="4" /></svg></div><p class="quiet small">Lädt, ${updater.progress} %</p>`;
  if (updater.state === 'installing') return html`<p class="quiet small">Android fragt gleich nach und installiert dann die neue Version. Die App schließt sich dabei kurz.</p>`;
  if (updater.state === 'error') return html`<p class="note" role="alert">${updater.message}${updater.reason === 'permission' ? html` <button class="link" onClick=${native.openInstallSettings}>Erlauben</button>` : null}</p>`;
  return null;
}

/** Hinweis auf der Startseite, sobald eine neue Version bereitliegt, mit den wichtigsten Neuerungen. */
export function UpdateCard() {
  const { updater, openSheet } = useApp();
  const u = updater.available;
  if (!u) return null;
  const busy = updater.state === 'loading' || updater.state === 'installing';
  const items = bullets(u.notes);
  return html`<section class="update" aria-label="Update">
    <div class="head-row"><span><b>Version ${u.version} ist da</b><small>Installiert ist ${updater.current}</small></span>
      <button class="primary slim" disabled=${busy} onClick=${() => updater.install()}><${Icon} name="update" size=${20} />Aktualisieren</button></div>
    <${Notes} items=${items} max=${2} />
    ${items.length > 2 ? html`<button class="link" onClick=${() => openSheet({ kind: 'app' })}>Alles Neue in ${u.version}</button>` : null}
    <${Progress} /></section>`;
}

/** Version und Updates. */
export function AppSheet() {
  const { store, now, updater, closeSheet, openSheet } = useApp();
  const u = updater.available;
  const s = store.settings;
  return html`<${Sheet} title=${`Version ${updater.current}`} onClose=${closeSheet}>
    ${updater.supported ? html`
      <p class="quiet">${updater.state === 'checking' ? 'Suche nach Updates' : u ? `Version ${u.version} liegt bereit, ${mb(u.size)}.` : s.updateCheckedAt ? `Aktuell. Zuletzt geprüft: ${dayName(s.updateCheckedAt, now)}, ${clock(s.updateCheckedAt)}.` : 'Noch nicht geprüft.'}</p>
      ${u ? html`<${Notes} items=${bullets(u.notes)} max=${12} />` : null}
      <${Progress} />
      ${u ? html`<button class="primary" disabled=${updater.state === 'loading' || updater.state === 'installing'} onClick=${() => updater.install()}>Auf ${u.version} aktualisieren</button>`
        : html`<button class="secondary" disabled=${updater.state === 'checking'} onClick=${() => updater.check()}>Nach Updates suchen</button>`}
      <${Switch} label="Täglich nach Updates suchen" hint="Fragt dafür bei github.com nach. Eure Einträge werden dabei nicht übertragen." on=${s.autoUpdate} onChange=${(/** @type {boolean} */ autoUpdate) => store.set({ autoUpdate })} />` : null}
    <button class="link center-self" onClick=${() => openSheet({ kind: 'news' })}>Was sich bisher geändert hat</button>
  <//>`;
}

/** Kurzes Changelog: nach einem Update nur das Neue, sonst alle Versionen. @param {{since?:string}} p */
export function NewsSheet({ since }) {
  const { store, updater, closeSheet } = useApp();
  const list = since ? changesSince(since, updater.current) : CHANGES;
  return html`<${Sheet} title=${since ? `Neu in Version ${updater.current}` : 'Was ist neu?'} onClose=${closeSheet}>
    ${list.map((c) => html`<section class="version">${list.length > 1 ? html`<h3>Version ${c.version}</h3>` : null}<${Notes} items=${c.items} max=${12} />
      ${store.settings.syncUrl && c.server.length ? html`<h4>Auf dem Server</h4><${Notes} items=${c.server} max=${12} />` : null}</section>`)}
    ${since ? html`<button class="primary" onClick=${closeSheet}>Alles klar</button>` : null}
  <//>`;
}
