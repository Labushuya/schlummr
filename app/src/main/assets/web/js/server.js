// Was am eigenen Server zu tun ist. Die App prüft das selbst, damit niemand daran denken muss.

import { DAY, clock, dayName } from './time.js';
import { CHANGES } from './changes.js';
import { newer } from './update.js';

/** So neu muss der Server sein. Steigt nur zusammen mit VERSION in sync-server/server.py. */
export const SERVER = '0.5.1';

/** Ab hier lohnt sich der Hinweis, vorher ist es Alltag: ein Ausflug, eine Nacht bei den Großeltern. */
const AWAY = DAY;
/** So alt darf das Grundsystem des Containers werden. */
const BASE_AGE = 120 * DAY;
const BACKUP_AGE = 3 * DAY;

/** Findet den Ordner über den laufenden Container, für Server, die ihn noch nicht selbst nennen. */
const FIND = `cd "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' schlummr-sync)"`;
/** In den Ordner des Servers wechseln. Wurde er aus einem anderen Ordner gestartet, stimmt seine Angabe nicht. @param {string} [folder] */
export function goTo(folder = '') {
  if (!/^\/[^\p{Cc}]*\/sync-server\/?$/u.test(folder)) return FIND;
  return /^[\p{L}\d_./-]+$/u.test(folder) ? `cd ${folder}` : `cd '${folder.replace(/'/g, `'\\''`)}'`;
}

/** Was sich am Server seit einer Version geändert hat. Vor 0.5.0 kannte er seine Version nicht. @param {string} since @param {string} [upTo] */
export const serverChanges = (since, upTo = SERVER) => CHANGES.filter((c) => newer(c.version, since || '0.4.9') && !newer(c.version, upTo)).flatMap((c) => c.server);

/**
 * @typedef {{id:string, title:string, text:string, commands?:string[], news?:string[], tech?:boolean, snooze?:number, action?:'scan'}} Hint
 * tech: geht nur an die Person, die den Server betreut. snooze: so lange schweigt der Hinweis nach „Später“.
 */

/** Alle Hinweise, der wichtigste zuerst. @param {import('./store.js').Store} store @param {number} now @returns {Hint[]} */
export function serverHints(store, now) {
  const s = store.settings;
  if (!s.syncUrl) return [];
  /** @type {Hint[]} */ const out = [];
  const failed = store.syncState === 'error' ? store.syncError : '';
  const srv = s.server;
  if (failed === '401') {
    out.push({ id: 'key', title: 'Dieses Handy ist nicht mehr verbunden', text: 'Der Zugangsschlüssel wurde geändert. Öffne auf dem anderen Handy Einstellungen, Zwei Handys, „QR-Code zeigen“ und scanne ihn hier mit der Kamera. Deine Einträge bleiben erhalten und werden danach abgeglichen.', snooze: DAY });
  } else if (failed === 'storage') {
    out.push({ id: 'storage', tech: true, title: 'Auf dem Server ist kein Platz mehr', text: 'Neue Einträge bleiben so lange auf den Handys, es geht nichts verloren. Schau nach, was den Speicher füllt, und räum alte Docker-Images weg:', commands: ['df -h', 'docker image prune'], snooze: DAY });
  } else if (failed && s.syncedAt && now - s.syncedAt > AWAY) {
    const since = `${dayName(s.syncedAt, now).replace(/^(Heute|Gestern)/, (x) => x.toLowerCase())}, ${clock(s.syncedAt)}`;
    out.push(failed === 'foreign'
      ? { id: 'away', title: `Kein Abgleich seit ${since}`, text: 'Unter der Adresse eures Servers antwortet gerade ein anderes Gerät. In einem fremden WLAN ist das normal, deine Einträge gehen dort nicht heraus.', snooze: DAY }
      : { id: 'away', title: `Kein Abgleich seit ${since}`, text: `Unterwegs ist das normal, und es geht nichts verloren. Seid ihr zu Hause im WLAN? Dann läuft der Server vielleicht nicht${s.serverHints ? ':' : '.'}`, commands: s.serverHints ? ['docker ps -a --filter name=schlummr-sync', 'docker logs --tail 20 schlummr-sync'] : undefined, snooze: DAY });
  }
  if (srv && !failed) {
    if (!srv.version || newer(SERVER, srv.version)) {
      out.push({ id: 'old', tech: true, title: 'Der Server braucht ein Update', text: srv.version ? `Auf dem Server läuft ${srv.version}, diese App arbeitet am besten mit ${SERVER}. Eure Daten bleiben erhalten:` : 'Bis dahin läuft der Abgleich unverschlüsselt wie bisher weiter. Eure Daten bleiben erhalten:', news: serverChanges(srv.version), commands: [goTo(srv.folder), 'git pull', 'docker compose up -d --build'], snooze: 2 * DAY });
    } else if (srv.built && now - srv.built > BASE_AGE) {
      out.push({ id: 'base', tech: true, title: 'Server einmal auffrischen', text: 'Das Grundsystem im Container ist über vier Monate alt. Damit holst du die Sicherheitsupdates, eure Daten bleiben erhalten:', commands: [goTo(srv.folder), 'git pull', 'docker compose build --pull', 'docker compose up -d'], snooze: 14 * DAY });
    }
    if (srv.low) out.push({ id: 'low', tech: true, title: 'Der Speicher auf dem Server wird knapp', text: `Frei sind noch ${srv.free} MB. Alte Docker-Images wegzuräumen hilft oft schon:`, commands: ['df -h', 'docker image prune'], snooze: 7 * DAY });
    if (srv.saved && now - srv.saved > BACKUP_AGE) out.push({ id: 'backup', tech: true, title: 'Der Server sichert nicht mehr', text: `Die letzte Sicherung ist vom ${new Date(srv.saved).toLocaleDateString('de-DE')}. Der Grund steht im Protokoll:`, commands: ['docker logs --tail 20 schlummr-sync'], snooze: 7 * DAY });
  }
  return out.filter((h) => !h.tech || s.serverHints);
}

/** Der Hinweis für die Startseite, sofern niemand „Später“ gesagt hat. @param {import('./store.js').Store} store @param {number} now */
export const serverNews = (store, now) => serverHints(store, now).find((h) => (store.settings.serverSnooze[h.id] ?? 0) <= now) ?? null;
