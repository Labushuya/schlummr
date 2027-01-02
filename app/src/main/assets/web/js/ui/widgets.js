import { html } from '../../vendor/preact-htm.js';
import * as native from '../native.js';
import { Badge } from './icons.js';
import { foodName } from '../food.js';
import { Sheet, useApp } from './common.js';

/** Dieselben Namen wie in Widgets.Kind */
const WIDGETS = /** @type {const} */ ([
  { key: 'today', name: 'Überblick', text: 'Schlaf, Prognose und der Tag als Band, darunter die Tasten.', more: 'Größer: letzte Einträge' },
  { key: 'sleep', name: 'Schlaf', text: 'Schläft oder wach seit wann, und wann sich das vermutlich ändert.', more: 'Größer: Tagesband, letzte Schlafzeiten, Woche' },
  { key: 'ring', name: 'Tageskreis', text: 'Der Kreis aus der App mit der laufenden Zeit in der Mitte.', more: 'Größer: Tasten und letzte Einträge' },
  { key: 'quick', name: 'Eintragen', text: 'Die Tasten für Schlaf, Trinken und Windeln.', more: 'Größer: Schlaf und letzte Einträge' },
  { key: 'ago', name: 'Zuletzt', text: 'Wie lange Trinken, Windel und Schlaf her sind. Läuft von selbst mit.', more: 'Größer: einzeln nach Stillen, Flasche, Klein und Groß' },
  { key: 'log', name: 'Tagesverlauf', text: 'Alles von heute und gestern, das Neueste zuerst.', more: 'Zum Blättern, ab Android 12' },
  { key: 'week', name: 'Woche', text: 'Schlaf der letzten sieben Tage, nachts und tagsüber.', more: 'Größer: Mahlzeiten und Windeln' },
  { key: 'milk', name: 'Milchvorrat', text: 'Wie viel abgepumpte Milch da ist und was zuerst weg muss.', more: 'Größer: alle Portionen mit Platz und Datum' },
]);

/** Je ein kleines Widget mit nur dieser Taste */
const SINGLE = /** @type {const} */ ([['sleep', 'Schlaf'], ['breast', 'Stillen'], ['bottle', 'Flasche'], ['solid', 'Brei'], ['wet', 'Klein'], ['dirty', 'Groß']]);

/** Auswahl der Widgets für den Startbildschirm. */
export function WidgetsSheet() {
  const { store, now, closeSheet } = useApp();
  const food = store.child ? foodName(store.child, now) : 'Brei';
  const single = SINGLE.map(([key, name]) => [key, key === 'solid' ? food : name]);
  const can = native.canPinWidget();
  const shade = document.documentElement.dataset.theme === 'light' ? 'hell' : 'dunkel';
  return html`<${Sheet} title="Widgets" onClose=${closeSheet}>
    <p class="quiet">${can ? '' : 'Auf dem Startbildschirm lange drücken, „Widgets“ wählen und schlummr suchen. '}Jede Größe ist möglich: lange drücken und am Rand ziehen. Mehr Platz zeigt mehr, weniger Platz nur das Wichtigste.</p>
    <ul class="widgets">${WIDGETS.map((w) => html`<li>
      <img src=${`img/widget-${w.key}-${shade}.webp`} alt="" class=${`shot-${w.key}`} />
      <div><h3>${w.name}</h3><p>${w.text}</p><small>${w.more}</small></div>
      ${can ? html`<button class="secondary" aria-label=${`${w.name} hinzufügen`} onClick=${() => native.pinWidget(w.key)}>Hinzufügen</button>` : null}</li>`)}
      <li><div><h3>Einzelne Tasten</h3><p>${can ? 'Antippen legt die Taste als eigenes Widget hin' : 'Jede Taste als eigenes Widget'}, nur ein Feld groß.</p><small>Flasche mit der üblichen Menge, Stillen mit der Seite, die dran ist, Essen mit der passenden Mahlzeit</small></div>
        <ul class="singles">${single.map(([key, name]) => html`<li>${can
          ? html`<button aria-label=${`Taste ${name} hinzufügen`} onClick=${() => native.pinWidget(`one-${key}`)}><${Badge} tone=${key} size=${54} /><b>${name}</b></button>`
          : html`<span><${Badge} tone=${key} size=${54} /><b>${name}</b></span>`}</li>`)}</ul></li></ul>
    <p class="quiet">Die Tasten tragen sofort ein, ohne die App zu öffnen. Vertippt? Die Taste zeigt danach einige Sekunden „Zurück“.</p>
  <//>`;
}
