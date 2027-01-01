import { html } from '../../vendor/preact-htm.js';
import * as native from '../native.js';
import { Sheet, useApp } from './common.js';

/** Dieselben Namen wie in Widgets.Kind */
const WIDGETS = /** @type {const} */ ([
  { key: 'sleep', name: 'Schlaf', size: '2 × 2, auch als schmale Zeile', text: 'Schläft oder wach seit wann, und wann sich das vermutlich ändert.' },
  { key: 'today', name: 'Überblick', size: '4 × 2, größer mit letzten Einträgen', text: 'Schlaf, Prognose und der Tag als Band, darunter die Tasten.' },
  { key: 'ring', name: 'Tageskreis', size: '3 × 3, hoch gezogen mit Tasten', text: 'Der Kreis aus der App mit der laufenden Zeit in der Mitte.' },
  { key: 'quick', name: 'Eintragen', size: '4 × 1', text: 'Nur die Tasten für Schlaf, Trinken und Windeln.' },
]);

/** Auswahl der Widgets für den Startbildschirm. */
export function WidgetsSheet() {
  const { closeSheet } = useApp();
  const can = native.canPinWidget();
  const shade = document.documentElement.dataset.theme === 'light' ? 'hell' : 'dunkel';
  return html`<${Sheet} title="Widgets" onClose=${closeSheet}>
    <p class="quiet">${can ? 'Nach dem Hinzufügen lange drücken und am Rand ziehen: Mit mehr Platz zeigt das Widget mehr.' : 'Auf dem Startbildschirm lange drücken, „Widgets“ wählen und schlummr suchen.'}</p>
    <ul class="widgets">${WIDGETS.map((w) => html`<li>
      <img src=${`img/widget-${w.key}-${shade}.webp`} alt="" class=${`shot-${w.key}`} />
      <div><h3>${w.name}</h3><p>${w.text}</p><small>${w.size}</small></div>
      ${can ? html`<button class="secondary" aria-label=${`${w.name} hinzufügen`} onClick=${() => native.pinWidget(w.key)}>Hinzufügen</button>` : null}</li>`)}</ul>
    <p class="quiet">Die Tasten tragen sofort ein, ohne die App zu öffnen. Vertippt? Die Taste zeigt danach einige Sekunden „Zurück“.</p>
  <//>`;
}
