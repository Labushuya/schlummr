# Konzept und Entscheidungen

Stand: 25.12.2026

## Ziel

Nachts um drei mit einer Hand bedienbar. Ein Tipp hält den Moment fest, Details sind freiwillig.
Kein Konto, keine Cloud, keine Werbung, keine Play-Dienste.

## So rechnet die Prognose

1. **Richtwert nach Alter** in Wochen. Bei mindestens drei Wochen zu früh Geborenen bis 24 Monate nach korrigiertem Alter.
2. **Lernen** aus den letzten 14 Tagen: Verhältnis der echten Wachphasen zum Richtwert, gewichteter Median mit 4 Tagen Halbwertszeit.
   Gelernt wird das Verhältnis und nicht die Minuten, damit es mit dem Alter mitwächst. Ab 3 Werten, Vertrauen `n / (n + 6)`, begrenzt auf 0,6 bis 1,6.
   Lücken über dem 2,2-Fachen der Obergrenze gelten als vergessener Eintrag und zählen nicht.
3. **Schlaffenster**: Aufwachen plus Wachphase, ± 12 % (mindestens 8 Minuten).
4. **Tagesplan** bis zur Nacht. Bleibt für ein Nickerchen keine Zeit mehr, geht es früher in den Nachtschlaf.
5. **Nachts** gibt es bewusst kein Schlaffenster und keine Erinnerung.

## Startseite

- **Ein Kreis, 24 Stunden, Mittag oben.** Er zeigt die letzten 15 und die nächsten 9 Stunden, zusammen genau ein Umlauf. Geometrie: `js/dial.js`.
- Im Ring der Schlaf, gestrichelt die Vorhersage, bernsteinfarben das Schlaffenster. Außen je Eintrag ein farbiges Symbol. Liegen Einträge dicht beieinander, rücken die Symbole auseinander, ein Strich zeigt auf die echte Uhrzeit.
- **Letzter Eintrag:** immer der zuletzt eingegebene oder geänderte. Die häufigsten Fehler sind dort mit einem Tipp behoben.
- **Uhrzeiten** ohne Datum: gemeint ist der letzte passende Zeitpunkt, bei „Aufgewacht“ der nächste nach dem Einschlafen.
- **Farbwelt je Kind**, damit man bei Geschwistern sofort sieht, für wen man einträgt.

## Updates

Die App fragt höchstens einmal am Tag `releases/latest` bei GitHub ab, ohne Zugangsschlüssel. Deshalb ist das Repo öffentlich.
Vor der Installation prüft sie Herkunft, SHA-256, Paketname, Version und Signatur. Danach übernimmt der Paketinstaller von Android.

## Entscheidungen

- **Oberfläche als Web-Schicht, Android-Teile nativ in Kotlin.** Statt Jetpack Compose. Gründe: Die Oberfläche
  ließ sich so vollständig automatisch testen, und dieselbe Logik läuft im Browser am PC. Preis: kein natives Compose-Verhalten.
  Ein späterer Umstieg betrifft nur `js/ui`; `rhythm.js` ist reine Logik mit Tests, die sich 1:1 nach Kotlin übertragen lässt.
- **Kein Dauerdienst.** Timer sind Startzeitpunkte in der Datenbank, die Benachrichtigung zählt selbst. Das spart Akku und übersteht Neustarts.
- **Alles ist ein Datensatz mit `updatedAt`.** Löschen setzt nur eine Markierung. Dadurch weiß das zweite Handy auch von Gelöschtem.
- **Verschiedene Stände gehen nicht verloren.** Jedes Handy merkt sich zu ungesendeten Änderungen den letzten gemeinsamen Stand (`base`). Kennt ein Handy den Stand auf dem Server nicht, überschreibt der Server nichts, sondern schickt ihn zurück. Die App führt dann Feld für Feld zusammen (`js/merge.js`): Hat nur eine Seite etwas geändert, gilt das. Haben beide dasselbe verschieden geändert, gilt vorerst der neuere Stand und die App fragt nach. Zeiten, die höchstens 5 Minuten auseinanderliegen, gelten als gleich (Annahme).
- **Gefragt wird nur, wenn es nötig ist, und immer nur eine Sache.** Doppelte Einträge erkennt die App nur, wenn sie von verschiedenen Handys kommen und zeitlich dicht beieinanderliegen (Annahme: Windel 10, Flasche und Abpumpen 15, Brei 20, Messung 60 Minuten, Schlaf und Stillen ab halber Überschneidung). Ein doppelt angelegtes Kind erkennt sie an Name und Geburtsdatum.
- **Alt und neu vertragen sich.** Ältere Apps und Server ohne `bases` arbeiten weiter nach „der Neuere gewinnt“. Unbekannte Felder neuerer Versionen bleiben erhalten.
- **Hintergrund ohne zweite Rechenlogik.** Etwa alle 15 Minuten fragt eine kleine Anfrage den Server nach Neuem. Nur dann läuft `js/background.js` kurz in einer unsichtbaren WebView, mit denselben Modulen wie die App (`store`, `merge`, `rhythm`, `live`). Es schreibt immer nur einer: Lebt die Oberfläche noch, übernimmt sie; öffnet sie sich, endet der Hintergrundlauf.
- **Widget-Tasten** schreiben den Eintrag sofort (`Edits.create`) und lassen dann im Hintergrund neu rechnen.
- **Einladung per QR-Code:** Der Code führt auf `/verbinden` am eigenen Server, die Seite öffnet die App. Der Schlüssel steht hinter dem `#` und wird nicht übertragen. Verbunden wird erst nach Zustimmung in der App.
- **Starten beide Handys gleichzeitig einen Timer**, bleibt der frühere.
- **Rotlicht** ist eine eigene Darstellung in nur einer Farbe. Unterschieden wird dort über Form und Helligkeit.

## Bewusst nicht enthalten

Einschlafgeräusche, Medikamente, Kurse. Beim Gewicht zeigt die App nur den Verlauf, keine Perzentilen und keine Bewertung: Das gehört in die Hebammen- oder Kinderarztpraxis.
