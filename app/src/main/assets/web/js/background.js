// Läuft ohne sichtbare App, siehe Background.kt: abgleichen und Timer, Erinnerungen und Widget auf den neuen Stand bringen.

import * as native from './native.js';
import { buildLive } from './live.js';
import { ageOf, statusOf } from './rhythm.js';
import { Store } from './store.js';

const store = new Store();
store.load();

function live() {
  const now = Date.now();
  const child = store.child;
  if (child && !ageOf(child, now).unborn) native.setLive(buildLive(store, statusOf(child, store.events, now), now));
}
const pause = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

try {
  live();
  if (store.settings.syncUrl) {
    // Nach dem Zusammenführen verschiedener Stände geht das Ergebnis gleich zurück an den Server
    for (let i = 0; i < 4; i++) {
      while (store.syncState === 'busy') await pause(50);
      if (i > 0 && (!store.dirty.size || store.syncState === 'error')) break;
      await store.sync();
    }
    while (store.syncState === 'busy') await pause(50);
    live();
  }
} finally {
  native.finished();
}
