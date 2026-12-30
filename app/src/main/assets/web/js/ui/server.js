import { html, useState } from '../../vendor/preact-htm.js';
import * as native from '../native.js';
import { DAY } from '../time.js';
import { serverChanges, serverHints, serverNews } from '../server.js';
import { Sheet, Switch, phoneName, useApp } from './common.js';
import { Icon } from './icons.js';

/** Befehle fürs Terminal, eine Zeile je Befehl. Lange Pfade brechen nur nach / und Punkt um. @param {{lines:string[]}} p */
export function Commands({ lines }) {
  const { toast } = useApp();
  return html`<div class="cmds"><code>${lines.map((l) => html`<span>${l.split(' ').map((w, i) => html`${i ? ' ' : ''}<i>${w.split(/(?<=[/.])/).map((x) => html`${x}<wbr />`)}</i>`)}</span>`)}</code>
    <button class="link" onClick=${() => { native.copy(lines.join('\n')); toast({ text: 'Befehle kopiert' }); }}>Kopieren</button></div>`;
}

/** Hinweis auf der Startseite: nur wenn etwas zu tun ist, und immer nur einer. */
export function ServerCard() {
  const { store, now, openSheet } = useApp();
  const h = serverNews(store, now);
  const up = store.settings.serverUpdated;
  // Nach dem Update: Was hat es gebracht?
  if (!h && up && store.settings.serverHints) {
    const version = store.settings.server?.version ?? '';
    return html`<section class="ask" aria-label="Server aktualisiert"><h2>Der Server läuft jetzt mit ${version}</h2>
      <${News} items=${serverChanges(up.since, version)} />
      <div class="chips"><button class="go" onClick=${() => store.set({ serverUpdated: null })}>Alles klar</button></div></section>`;
  }
  if (!h) return null;
  const later = () => store.set({ serverSnooze: { ...store.settings.serverSnooze, [h.id]: now + (h.snooze ?? DAY) } });
  return html`<section class="ask" aria-label="Hinweis zum Abgleich"><h2>${h.title}</h2>
    <div class="chips"><button class="go" onClick=${() => openSheet({ kind: 'server', id: h.id })}>${h.commands ? 'Was tun?' : 'Mehr dazu'}</button><button onClick=${later}>Später</button></div></section>`;
}

/** @param {{items:string[]}} p */
const News = ({ items }) => (items.length ? html`<ul class="notes">${items.map((t) => html`<li>${t}</li>`)}</ul>` : null);

/** Ein Hinweis in voller Länge. @param {{h:import('../server.js').Hint}} p */
export const HintBody = ({ h }) => html`${h.news?.length ? html`<p>Das bringt es:</p><${News} items=${h.news} />` : null}<p>${h.text}</p>${h.commands ? html`<${Commands} lines=${h.commands} />` : null}`;

/** Ein Hinweis mit Anleitung. @param {{id:string}} p */
export function ServerSheet({ id }) {
  const { store, now, closeSheet } = useApp();
  const [h] = useState(() => serverHints(store, now).find((x) => x.id === id));
  if (!h) return null;
  return html`<${Sheet} title=${h.title} onClose=${closeSheet}>
    <${HintBody} h=${h} />
    ${h.commands ? html`<p class="quiet small">Einzugeben auf dem Gerät, auf dem der Server läuft, zum Beispiel per SSH auf dem Raspberry Pi.</p>` : null}
    ${h.tech ? html`<${ServerSwitch} />` : null}
    <button class="primary" onClick=${closeSheet}>Alles klar</button>
  <//>`;
}

/** Wer den Server nicht betreut, braucht die Technik-Hinweise nicht. */
export function ServerSwitch() {
  const { store } = useApp();
  return html`<${Switch} label="Server-Hinweise auf diesem Handy" hint="Sagt Bescheid, wenn der Server ein Update braucht oder der Speicher knapp wird." on=${store.settings.serverHints} onChange=${(/** @type {boolean} */ serverHints) => store.set({ serverHints })} />`;
}

/** Ein anderes Handy aus der Liste nehmen oder aussperren. @param {{id:string}} p */
export function DeviceSheet({ id }) {
  const { store, openSheet, toast } = useApp();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name] = useState(() => phoneName(store, id));
  const back = () => openSheet({ kind: 'sync' });
  const run = (/** @type {()=>Promise<void>} */ work, /** @type {string} */ text) => async () => {
    setBusy(true);
    try {
      await work();
      toast({ text });
      back();
    } catch {
      toast({ text: 'Der Server ist gerade nicht erreichbar.' });
      setBusy(false);
    }
  };
  return html`<${Sheet} title=${name} onClose=${back}>
    <p class="quiet">Zurückgesetzt oder nicht mehr in Gebrauch? Dann nimm es aus der Liste. Meldet es sich doch noch einmal, steht es wieder darin.</p>
    <button class="secondary" disabled=${busy} onClick=${run(() => store.forget(id), `${name} ist aus der Liste`)}>Aus der Liste nehmen</button>
    ${sure ? html`<p class="note">Der Zugangsschlüssel wird erneuert. ${name} kommt dann nicht mehr an neue Einträge. Alle anderen Handys müssen den QR-Code neu scannen. Was auf ${name} schon gespeichert ist, bleibt dort.</p>
        <button class="primary danger" disabled=${busy} onClick=${run(() => store.lockOut(id), `${name} ist ausgesperrt`)}>${name} aussperren</button>`
      : html`<button class="link center-self" onClick=${() => setSure(true)}><${Icon} name="lock" size=${20} />Verloren oder weggegeben? Aussperren</button>`}
  <//>`;
}
