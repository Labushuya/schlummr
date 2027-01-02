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
- **Das Auge zeigt den Zustand, der Text die Handlung:** zu heißt „schläft gerade“, offen „ist wach“. Gilt für die Taste im Kreis und jedes Widget.
- **Brei und Essen** sind derselbe Eintrag (`solid`). Ob eine Mahlzeit (`data.meal`) dabeisteht, hängt am Alter oder an der Einstellung des Kindes (`js/food.js`).
- **Rotlicht** ist einfarbig, unterschieden wird über Form und Helligkeit.

## Zählen

- **Eine Rechnung für alle:** `dayStats`, `last24h` und `averages` in `js/rhythm.js` liefern jede Zahl für App, Widgets, Bericht und Auswertung. Nie daneben noch einmal zählen.
- **Gegenprobe:** `web-tests/rechnen.test.mjs` zählt zufällige Tagebücher Minute für Minute nach, mit Zeitumstellung, Geschwistern, Gelöschtem und doppelt Eingetragenem. Neue Zahlen kommen dort dazu.
- **Überschneidet sich Schlaf**, zählt die gemeinsame Zeit einmal. Was nach der Uhr dieses Handys noch nicht war, zählt noch nicht.

## Töpfchen, Milch und Entwicklung

- **Töpfchen** ist keine eigene Art: Der Eintrag bleibt `diaper`, `data.where` sagt `potty`, `diaper` oder `missed`. Ältere Apps zählen ihn als Windel. Gefragt wird nur, wenn es beim Kind eingeschaltet ist. Vorgabe ist der letzte Ort, nie „daneben“.
- **Milchvorrat:** Eine Portion (`milk`) ist ein eigener Datensatz und kein Eintrag im Verlauf. Menge und Uhrzeit holt sie sich vom Abpumpen (`data.pump`), und verbraucht ist sie, solange es eine Flasche mit `data.milk` gibt. So stimmt der Vorrat nach jeder Korrektur und jedem „Rückgängig“ von selbst (`stockOf` in `js/milk.js`).
- **Zähne und Meilensteine** aus der Liste haben feste Kennungen aus Kind und Schlüssel, zwei Handys legen nie zwei an. Die App hält fest und bewertet nicht: kein „zu spät“, kein Vergleich.

## Gesundheit

- **Die App schlägt nie eine Menge, einen Abstand oder eine Höchstzahl vor.** Gerechnet wird nur mit dem, was die Familie aus Rezept oder Beipackzettel einträgt. Ohne Angabe keine Warnung.
- **Eintragen geht immer**, auch wenn die App warnt: Was gegeben wurde, muss dastehen.
- **Welche Gabe zu welcher Uhrzeit gehört** (`medState` in `js/health.js`): Eine Gabe zählt ab 2 Stunden vor der geplanten Zeit. Morgens vergessen und nachmittags nachgeholt heißt nicht, dass der Abend ausfällt.
- **Erinnerungen** stehen für die nächsten Tage im Voraus und kommen auch, wenn niemand die App öffnet. Nach jeder Meldung gleicht das Handy ab: Hat das andere die Gabe schon eingetragen, verschwindet sie.
- **Datensätze:** `temp`, `med` (eine Gabe), `plan` (ein angelegtes Mittel) und `care` (Untersuchung oder Impftermin). Die Kennung von `care` ergibt sich aus Kind und Termin, so tragen zwei Handys nie zwei ein. Der Server reicht alles nur durch, ältere Apps blenden Unbekanntes aus.
- **Bericht:** `js/report.js` baut eine eigene Seite, `Printer.kt` druckt sie in einer WebView ohne JavaScript und ohne Netz. Alles Eingetippte ist maskiert.

## Technik

- **Web-Oberfläche in einer dünnen Kotlin-Hülle:** vollständig automatisch testbar, dieselbe Logik läuft in der App, im Hintergrund und im Browser.
- **Geschwister:** Timer und Erinnerungen gelten für alle Kinder (`js/live.js`), Benachrichtigungen und Alarme tragen das Kind im Namen. Die Widgets zeigen das gewählte Kind, der Überblick auch die anderen.
- **Widgets:** `js/widget.js` liefert fertige Texte samt dem, was später gilt (`steps`), `Widgets.kt` zeichnet nur. So stimmt die Anzeige stundenlang ohne neuen Lauf. Kreis und Band malt `WidgetArt.kt` als Bild.
- **Größe der Widgets:** Es gibt keine festen Fassungen und keine Annahme über das Raster. `WidgetPlan.kt` setzt jedes Widget für die Größe, die der Startbildschirm meldet: Blöcke mit Rang kommen hinein, solange Platz ist, dann wachsen Uhr, Kreis und Tasten, zuletzt die Abstände. Wird es eng, schrumpfen erst Abstände und Schrift, dann gelten kürzere Texte, dann entfällt der letzte Rang. Ein paar übliche Größen liegen als Ersatz bei, falls ein Startbildschirm nichts meldet.
- **Zeiten, die mitlaufen:** Die Uhr ist ein `Chronometer`. „Vor 2:23 h“ in „Zuletzt“ ist eine `TextClock` in der Zeitzone, in der es damals Mitternacht war. Android stellt beide selbst weiter, ohne dass schlummr läuft.
- **Tasten im Widget** schreiben sofort in die Datenbank und die Anzeige, danach rechnet `js/background.js` die Prognose neu. „Zurück“ stellt den Stand davor wieder her (`WidgetTaps.kt`).
- **Kein Dauerdienst:** Timer sind Startzeitpunkte in der Datenbank, die Benachrichtigung zählt selbst.
- **Hintergrund:** Etwa alle 15 Minuten fragt die App den Server nach Neuem. Nur dann läuft `js/background.js` in einer unsichtbaren WebView. Es schreibt immer nur einer, Oberfläche oder Hintergrund.
- **Updates:** Höchstens einmal am Tag wird `releases/latest` abgefragt. Vor der Installation prüft die App Herkunft, SHA-256, Paketname, Version und Signatur.

## Abgleich

- **Alles ist ein Datensatz mit `updatedAt`**, Löschen setzt nur eine Markierung.
- **Nichts geht verloren:** Zu ungesendeten Änderungen merkt sich jedes Handy den letzten gemeinsamen Stand (`base`). Weicht der Server davon ab, schickt er seinen Stand zurück, und die App führt Feld für Feld zusammen (`js/merge.js`). Haben beide dasselbe Feld verschieden geändert, gilt vorerst der neuere Stand und die App fragt nach.
- **Annahmen:** Zeiten bis 5 Minuten Abstand gelten als gleich. Doppelt ist ein Eintrag nur, wenn er von einem anderen Handy kommt und nah genug liegt (Windel 10, Flasche und Abpumpen 15, Brei und Snack 20, dieselbe Mahlzeit 60, Klein und Groß nur am selben Ort, Messung und Medikament 60, Temperatur 5 Minuten, Schlaf und Stillen ab halber Überschneidung). Ein doppeltes Kind erkennt die App an Name und Geburtsdatum.
- **Verschlüsselt:** Ab 0.5.0 sprechen App und Server über `/sealed`: HMAC-SHA512 im Zählermodus, Prüfwert HMAC-SHA256, eigene Schlüssel je Richtung, abgeleitet aus dem Zugangsschlüssel. Eine Antwort ist an die Anfrage gebunden. Statt TLS, weil das im Heimnetz ein eigenes Zertifikat auf jedem Handy hieße, statt AES, weil die Python-Standardbibliothek es nicht kann. Drei Fassungen (`server.py`, `Seal.kt`, `js/seal.js`), gemeinsame Prüfwerte in `web-tests/seal.json`. Hat ein Server einmal verschlüsselt geantwortet, fällt die App nie wieder auf unverschlüsselt zurück.
- **Rückstand erkennen:** Der Server merkt sich je Handy, bis wohin es beliefert ist. Kennt ein Handy mehr, wurde er zurückgesetzt, und beide schicken sich alles noch einmal.
- **Selbstheilung:** Eine beschädigte Datenbank legt der Server beiseite, nimmt die letzte gute Sicherung und bekommt den Rest von den Handys.
- **Aussperren:** Es gilt ein neuer Schlüssel, gespeichert in `schlummr.key` neben der Datenbank. Eine Änderung in `.env` hat Vorrang.
- **Was am Server zu tun ist, sagt die App** (`js/server.js`): Der Server nennt Version, Ordner, Alter des Grundsystems, freien Speicher und letzte Sicherung. Was ein Server-Update bringt, steht im Changelog unter „### Server“ und erscheint davor und danach in der App.
- **Zwei Timer gleichzeitig gestartet:** Der frühere bleibt.
- **Alt und neu vertragen sich:** Ohne `bases` gilt „der Neuere gewinnt“, unbekannte Felder bleiben erhalten.
- **Einladung per QR-Code:** Der Code führt auf `/verbinden` am eigenen Server. Der Schlüssel steht hinter dem `#` und wird nicht übertragen, verbunden wird erst nach Zustimmung.
- **Aussetzer:** Jede Anfrage öffnet eine eigene Verbindung. Fehlt der Server, folgen drei stille Versuche nach 2, 6 und 15 Sekunden, erst dann steht es in der App und bleibt bis zum nächsten Erfolg stehen. Im Hintergrund zählt nichts, dort sperrt Android das Netz. Die letzten Aussetzer stehen mit Grund unter „Zwei Handys“.

## Bewusst nicht enthalten

Einschlafgeräusche, Kurse, Vorschläge zur Dosierung. Gewicht und Größe zeigt die App nur im Verlauf, ohne Perzentilen und Bewertung: Das gehört in die Hebammen- oder Kinderarztpraxis.
