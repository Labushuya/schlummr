# Konzept

Nachts um drei mit einer Hand bedienbar: Ein Tipp hält den Moment fest, Details sind freiwillig.

## Schlafprognose

1. **Richtwert nach Alter** in Wochen. Bei mindestens drei Wochen zu früh Geborenen bis 24 Monate nach korrigiertem Alter.
2. **Lernen** aus den letzten 14 Tagen: Verhältnis der echten Wachphasen zum Richtwert, gewichteter Median mit 4 Tagen Halbwertszeit. Ab 3 Werten, Vertrauen `n / (n + 6)`, begrenzt auf 0,6 bis 1,6. Lücken über dem 2,2-Fachen der Obergrenze gelten als vergessener Eintrag.
3. **Schlaffenster:** Aufwachen plus Wachphase, ± 12 % (mindestens 8 Minuten).
4. **Tagesplan** bis zur Nacht. Bleibt für ein Nickerchen keine Zeit mehr, geht es früher in den Nachtschlaf.
5. **Nachts** gibt es bewusst kein Schlaffenster und keine Erinnerung.

## Oberfläche

- **Kreis:** 24 Stunden, Mittag oben, die letzten 15 und die nächsten 9 Stunden. Geometrie in `js/dial.js`.
- **Uhrzeiten ohne Datum:** gemeint ist der letzte passende Zeitpunkt, bei „Aufgewacht“ der nächste nach dem Einschlafen.
- **Farbwelt je Kind**, damit bei Geschwistern sofort klar ist, für wen man einträgt.
- **Rotlicht** ist einfarbig, unterschieden wird über Form und Helligkeit.

## Technik

- **Web-Oberfläche in einer dünnen Kotlin-Hülle:** vollständig automatisch testbar, dieselbe Logik läuft in der App, im Hintergrund und im Browser.
- **Kein Dauerdienst:** Timer sind Startzeitpunkte in der Datenbank, die Benachrichtigung zählt selbst.
- **Hintergrund:** Etwa alle 15 Minuten fragt die App den Server nach Neuem. Nur dann läuft `js/background.js` in einer unsichtbaren WebView. Es schreibt immer nur einer, Oberfläche oder Hintergrund.
- **Updates:** Höchstens einmal am Tag wird `releases/latest` abgefragt. Vor der Installation prüft die App Herkunft, SHA-256, Paketname, Version und Signatur.

## Abgleich

- **Alles ist ein Datensatz mit `updatedAt`**, Löschen setzt nur eine Markierung.
- **Nichts geht verloren:** Zu ungesendeten Änderungen merkt sich jedes Handy den letzten gemeinsamen Stand (`base`). Weicht der Server davon ab, schickt er seinen Stand zurück, und die App führt Feld für Feld zusammen (`js/merge.js`). Haben beide dasselbe Feld verschieden geändert, gilt vorerst der neuere Stand und die App fragt nach.
- **Annahmen:** Zeiten bis 5 Minuten Abstand gelten als gleich. Doppelt ist ein Eintrag nur, wenn er von einem anderen Handy kommt und nah genug liegt (Windel 10, Flasche und Abpumpen 15, Brei 20, Messung 60 Minuten, Schlaf und Stillen ab halber Überschneidung). Ein doppeltes Kind erkennt die App an Name und Geburtsdatum.
- **Zwei Timer gleichzeitig gestartet:** Der frühere bleibt.
- **Alt und neu vertragen sich:** Ohne `bases` gilt „der Neuere gewinnt“, unbekannte Felder bleiben erhalten.
- **Einladung per QR-Code:** Der Code führt auf `/verbinden` am eigenen Server. Der Schlüssel steht hinter dem `#` und wird nicht übertragen, verbunden wird erst nach Zustimmung.

## Bewusst nicht enthalten

Einschlafgeräusche, Medikamente, Kurse. Gewicht und Größe zeigt die App nur im Verlauf, ohne Perzentilen und Bewertung: Das gehört in die Hebammen- oder Kinderarztpraxis.
