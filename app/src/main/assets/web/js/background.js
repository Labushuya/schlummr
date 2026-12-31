// Läuft ohne sichtbare App, siehe Background.kt: abgleichen und Timer, Erinnerungen und Widget auf den neuen Stand bringen.

import * as native from './native.js';
import { buildLive, kidsOf } from './live.js';
import { Store } from './store.js';

const store = new Store();
store.load();
store.visible = () => false;

function live() {
  const now = Date.now();
  if (store.child) native.setLive(buildLive(store, kidsOf(store, now), now));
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
