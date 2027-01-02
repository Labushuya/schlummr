<div align="center">

<img src="docs/banner.png" alt="schlummr: der Tag als Kreis, mit Schlafzeiten im Ring und Symbolen für Stillen, Flasche, Brei und Windeln" width="100%">

**Baby-Tagebuch für Android. Ein Tipp hält den Moment fest, und die App schätzt, wann euer Kind wieder müde wird.**

<a href="https://github.com/Labushuya/schlummr/releases/latest"><img alt="Aktuelle Version" src="https://img.shields.io/github/v/release/Labushuya/schlummr?style=flat-square&label=Version&color=a996e4"></a>
<img alt="Android 8 oder neuer" src="https://img.shields.io/badge/Android-8%2B-594f63?style=flat-square&logo=android&logoColor=white">
<a href="LICENSE"><img alt="Lizenz GPL-3.0-or-later" src="https://img.shields.io/badge/Lizenz-GPL--3.0--or--later-594f63?style=flat-square"></a>
<a href="https://github.com/Labushuya/schlummr/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/Labushuya/schlummr/ci.yml?branch=main&style=flat-square&label=CI"></a>

</div>

## Funktionen

- **Der Tag als Kreis:** im Ring der Schlaf, außen Trinken und Windeln, in der Mitte die aktuelle Wach- oder Schlafzeit
- **Schnell eintragen und korrigieren:** Schlaf, Stillen, Flasche, Brei oder Mahlzeiten, Abpumpen und Windeln mit ein bis zwei Tipps
- **Schlafprognose nach Wochenalter:** Richtwerte bis drei Jahre, angepasst an die letzten 14 Tage
- **Gesundheit:** Medikamente mit Erinnerung, Temperatur, U-Untersuchungen und Impfungen, dazu ein Bericht für die Praxis als PDF
- **Töpfchen, Zähne, Meilensteine:** festhalten, wo es landete, wann welcher Zahn kam und was neu ist
- **Milchvorrat:** was im Kühlschrank und im Gefrierer liegt und bis wann es hält
- **Widgets:** acht Stück vom Schlafstand bis zum Milchvorrat, dazu eines je Taste. Alle passen sich jeder Größe an, Tasten tragen ohne Umweg ein
- **Für die Nacht:** Rotlicht, große Tasten, laufende Timer auf dem Sperrbildschirm
- **Geschwister:** alle Kinder auf einen Blick, Timer und Erinnerungen für jedes
- **Zu zweit:** Zwei Handys gleichen sich verschlüsselt über einen eigenen Server zu Hause ab

| Heute | Schlaf läuft | Gesundheit |
|---|---|---|
| ![Startseite in Tiefviolett](docs/bilder/heute.png) | ![Laufender Schlaf in Pflaume](docs/bilder/schlaf-pflaume.png) | ![Medikamente und Temperatur](docs/bilder/gesundheit.png) |
| **Auswertung** | **Rotlicht** | **Hell** |
| ![Auswertung](docs/bilder/auswertung.png) | ![Rotlicht für die Nacht](docs/bilder/rotlicht.png) | ![Helle Darstellung in Pflaume](docs/bilder/hell-pflaume.png) |

![Widgets in verschiedenen Größen, dunkel und hell](docs/bilder/widgets.png)

Die Bilder zeigen erfundene Beispieldaten.

## Installieren

Auf dem Handy die APK der [neuesten Version](https://github.com/Labushuya/schlummr/releases/latest) laden und öffnen. Weitere Updates bietet die App selbst an.

## Zwei Handys abgleichen

Der Server läuft auf jedem Gerät mit Docker, zum Beispiel einem Raspberry Pi:

    git clone https://github.com/Labushuya/schlummr.git
    cd schlummr/sync-server
    echo "SCHLUMMR_TOKEN=$(openssl rand -hex 16)" > .env
    docker compose up -d --build

Auf dem ersten Handy unter Einstellungen, Zwei Handys die Adresse `http://<IP>:8787` und den Schlüssel aus `.env` eintragen. Das zweite Handy scannt dort den QR-Code.

Danach läuft der Server von selbst: Er startet mit dem Gerät, sichert sich täglich und repariert eine beschädigte Datenbank. Braucht er ein Update oder wird der Speicher knapp, sagt die App Bescheid und zeigt die Befehle.

Der Server ist fürs eigene WLAN gedacht. Den Port nicht ins Internet freigeben.

## Datenschutz

Kein Konto, keine Cloud, keine Werbung, keine Analyse. Die Einträge bleiben auf euren Geräten. Ins Internet geht nur die Update-Suche bei GitHub, und die lässt sich abschalten.

Die Vorhersagen sind Schätzungen und kein ärztlicher Rat. Woher die Zahlen kommen, steht in [docs/QUELLEN.md](docs/QUELLEN.md).

## Entwickeln

Die Oberfläche liegt in `app/src/main/assets/web` (ES-Module, kein Build-Schritt), die Android-Hülle in `app/src/main/kotlin`, der Server in `sync-server`. Wie alles zusammenhängt, steht in [docs/KONZEPT.md](docs/KONZEPT.md).

    git config core.hooksPath .githooks       # einmalig: prüft jeden Commit auf Schlüssel
    npm test                                  # Logik und Abgleich
    npm run e2e && npm run layout             # Bedienung und Darstellung, braucht Playwright
    ./gradlew assembleGithubDebug             # JDK 17+, Android SDK 36

**Neue Version:** `appVersion` in `gradle.properties` erhöhen, Abschnitt in [CHANGELOG.md](CHANGELOG.md) schreiben, dann den Workflow [Release](https://github.com/Labushuya/schlummr/actions/workflows/release.yml) starten.

## Lizenz

[GPL-3.0-or-later](LICENSE), Copyright (C) 2026 Labushuya. Enthalten sind Preact und uqr (MIT), htm (Apache-2.0) und die Schrift Atkinson Hyperlegible Next (SIL OFL 1.1).
