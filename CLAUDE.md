# CLAUDE.md: schlummr

Baby-Tagebuch für Android (Schlaf, Trinken, Windeln) mit Schlafprognose nach Wochenalter. Öffentliches Repo, GPL-3.0-or-later.
Vor größeren Änderungen `docs/KONZEPT.md` lesen, bei Zahlen `docs/QUELLEN.md`.

## Harte Grenzen

- Keine Cloud, keine Konten, kein Tracking, keine Google Play Services.
- Kein Code, keine Texte, Grafiken oder Klänge aus anderen Apps, egal auf welchem Weg. Bedienideen sind in Ordnung, die Gestaltung bleibt eigen.
- Nie Schlüssel, Zugangsdaten oder echte Einträge ins Repo, siehe `SECURITY.md`. Bilder und Tests nur mit erfundenen Daten.
- Neue Richtwerte nur mit Quelle in `docs/QUELLEN.md`. Geschätztes dort als Annahme kennzeichnen.
- Gesundheitshinweise ruhig und konkret formulieren, nie Diagnosen stellen.
- Nie Mengen, Abstände oder Höchstzahlen für Medikamente vorschlagen, auch nicht als Beispiel im Eingabefeld. Eintragen geht immer, auch gegen eine Warnung.
- `applicationId` `io.github.labushuya.schlummr` und der Signaturschlüssel bleiben für immer gleich, sonst bricht der Updater.

## Technik

- Android: Kotlin, nur Framework-APIs, `minSdk 26`, `targetSdk 36`. Keine Bibliotheken ohne guten Grund.
- Oberfläche: ES-Module mit Preact/htm aus `vendor/`, kein Bundler. Typen per JSDoc. Die CSP erlaubt nur eigene Dateien.
- Ohne sichtbare App rechnet `js/background.js` (Kotlin-Seite: `Background.kt`) mit denselben Modulen. Neue Logik gehört in die Module, nicht nach Kotlin.
- `Bridge.kt` und `js/native.js` sind zwei Seiten derselben Schnittstelle, `web-tests/bridge.test.mjs` prüft das.
- Verschiedene Stände: `js/merge.js` führt je Feld zusammen, `sync-server/server.py` erkennt Abweichungen über `bases`. Gleiches Protokoll (`PROTOCOL`) auf beiden Seiten, ältere Apps und Server müssen weiter funktionieren.
- Verschlüsselung gibt es dreimal: `sync-server/server.py` (Klasse `Seal`), `Seal.kt`, `js/seal.js`. Immer alle ändern, `web-tests/seal.json` hält sie zusammen.
- Ändert sich der Server, steigen `VERSION` in `server.py` und `SERVER` in `js/server.js` gemeinsam auf die neue App-Version. Nur dann fordert die App zum Server-Update auf. Was es bringt, steht in `CHANGELOG.md` unter `### Server`, ein Test verlangt das.
- `Edits.kt` spiegelt die Timer-Logik aus `js/store.js` für Tasten in Benachrichtigungen. Immer beide ändern.
- Widgets: Texte und Prognose nur in `js/widget.js`, `WidgetPlan.kt` verteilt den Platz (reines Kotlin), `Widgets.kt` macht Ansichten daraus. Nie eine feste Größe oder ein Raster annehmen: `WidgetPlanTest` prüft tausende Größen, `WidgetGallery` (nur im Debug-Build) im Gerätetest echte Schrift mit den Zuständen aus `web-tests/widgets.mjs`. Die Klassennamen der Widgets bleiben, sonst verschwinden hingelegte.
- Medikamente, Temperatur, Vorsorge: Regeln in `js/health.js`, Zeiträume in `VISITS` und `SHOTS` (jeden Januar mit dem neuen Impfkalender vergleichen). Eigene Eingaben im Bericht (`js/report.js`) immer mit `esc()`.
- Farben stehen in `app.css`, für die Widgets noch einmal in `res/values*/colors.xml` (ein Test vergleicht beide): `data-palette` (violett, pflaume, je Kind) mal `data-theme` (dark, light, red). Jede Eintragsart hat überall dieselbe `data-tone`-Farbe und dasselbe Symbol aus `ui/icons.js`.
- Der Updater liegt nur in `app/src/github`. Die Play-Variante darf keine Pakete installieren.
- Nie `UPDATE_PACKAGES_WITHOUT_USER_ACTION` oder stille Installation einbauen: Play Protect sperrt die App dann als schädlich (0.2.0, im Emulator mit Play Store nachgestellt).
- `docs/brand/zeichnen.mjs` erzeugt Banner und App-Symbol. Nicht von Hand ändern.
- `targetSdk 37` bringt eine Berechtigung fürs lokale Netz mit: vor dem Anheben den Abgleich prüfen.

## Arbeitsweise

- Doku, Oberfläche und Commits auf Deutsch, Bezeichner auf Englisch. Conventional Commits.
- Vor jedem Commit `npm test`, nach Änderungen an der Oberfläche auch `npm run e2e` und `npm run layout`. Letzteres prüft jede Ansicht in sieben Bildschirm- und Schriftgrößen auf Überlappung, Überlauf und Systemtasten. Neue Ansichten und Blätter dort ergänzen, Bilder mit `BILDER=ordner` ansehen.
- Vor jedem Push `tools/check-repo.sh`.

## Versionen

- Strikt SemVer: Fehlerbehebung Z, neue Funktion Y, Bruch mit alten Daten X.
- Einzige Quelle ist `appVersion` in `gradle.properties`, `versionCode = X*10000 + Y*100 + Z`.
- Jede Version bekommt einen Abschnitt in `CHANGELOG.md`, in Alltagssprache. Er wird Release-Text und erscheint in der App: kurz halten, höchstens 8 Punkte, nichts Technisches. Danach `npm run changes`.
- Release über den Workflow „Release“ (Knopf oder Tag `vX.Y.Z`). Die APK muss `schlummr-vX.Y.Z.apk` heißen, sonst findet der Updater sie nicht.
- In Antworten und Zusammenfassungen immer die aktuelle Version nennen.
