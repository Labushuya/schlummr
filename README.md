<div align="center">

<img src="docs/banner.png" alt="schlummr: der Tag als Kreis, mit Schlafzeiten im Ring und Symbolen für Stillen, Flasche, Brei und Windeln" width="100%">

**Baby-Tagebuch für Android. Ein Tipp hält den Moment fest, und die App schätzt, wann euer Kind wieder müde wird.**

<a href="https://github.com/Labushuya/schlummr/releases/latest"><img alt="Aktuelle Version" src="https://img.shields.io/github/v/release/Labushuya/schlummr?style=flat-square&label=Version&color=a996e4"></a>
<img alt="Android 8 oder neuer" src="https://img.shields.io/badge/Android-8%2B-594f63?style=flat-square&logo=android&logoColor=white">
<img alt="Keine Cloud" src="https://img.shields.io/badge/Cloud-keine-594f63?style=flat-square">
<a href="LICENSE"><img alt="Lizenz GPL-3.0-or-later" src="https://img.shields.io/badge/Lizenz-GPL--3.0--or--later-594f63?style=flat-square"></a>
<a href="https://github.com/Labushuya/schlummr/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/Labushuya/schlummr/ci.yml?branch=main&style=flat-square&label=CI"></a>

</div>

## Was schlummr macht

- **Der Tag als Kreis.** Im Ring der Schlaf, außen Trinken und Windeln, in der Mitte das Jetzt: wie lange wach, wann vermutlich müde.
- **Schnell eintragen.** Schlaf mit einer Taste, Windeln mit einem Tipp, Stilltimer für links und rechts, Flasche und Brei.
- **Schnell korrigieren.** Der letzte Eintrag bleibt sichtbar. Zeit, Menge, Seite oder klein und groß lassen sich direkt dort ändern.
- **Rhythmus nach Wochenalter.** Richtwerte von der Geburt bis drei Jahre, dazu lernt die App aus den letzten 14 Tagen. Zu früh Geborene rechnet sie mit korrigiertem Alter.
- **Schlafzyklen.** Während des Schlafs siehst du, in welcher Phase das Kind vermutlich ist und wann ein Übergang kommt.
- **Für die Nacht.** Rotlicht-Darstellung, große Tasten, laufende Timer auch auf dem Sperrbildschirm.
- **Zu zweit.** Zwei Handys gleichen sich über einen kleinen Server bei euch zu Hause ab. Freiwillig.

| Heute | Schlaf läuft | Uhrzeit ändern |
|---|---|---|
| ![Startseite in Tiefviolett](docs/bilder/heute.png) | ![Laufender Schlaf in Pflaume](docs/bilder/schlaf-pflaume.png) | ![Zeiträder](docs/bilder/uhrzeit.png) |
| **Auswertung** | **Rotlicht** | **Hell** |
| ![Auswertung](docs/bilder/auswertung.png) | ![Rotlicht für die Nacht](docs/bilder/rotlicht.png) | ![Helle Darstellung in Pflaume](docs/bilder/hell-pflaume.png) |

Die Bilder zeigen erfundene Beispieldaten.

## Installieren

1. Auf dem Handy die [neueste Version](https://github.com/Labushuya/schlummr/releases/latest) öffnen und `schlummr-vX.Y.Z.apk` laden.
2. Datei öffnen und die Installation aus dieser Quelle erlauben.

**Danach aktualisiert sich die App selbst:** Sie schaut einmal am Tag nach und bietet die neue Version auf der Startseite an. Installiert wird nur, was zur Prüfsumme des Releases passt und mit demselben Schlüssel signiert ist. Die installierte Version steht in den Einstellungen.

## Datenschutz

Alle Einträge bleiben auf dem Gerät. Kein Konto, keine Werbung, keine Analyse, keine Google-Dienste. Ins Internet geht nur die Update-Suche bei GitHub, und die lässt sich abschalten.

## Gut zu wissen

Die Vorhersagen sind Schätzungen aus Richtwerten und Verlauf, keine Messung und kein ärztlicher Rat. Gerade für Wachphasen gibt es kaum Forschung. Woher welche Zahl kommt, steht in [docs/QUELLEN.md](docs/QUELLEN.md).

## Zwei Handys abgleichen

Der Server ist eine einzelne Python-Datei und läuft zum Beispiel auf einem Raspberry Pi.

    git clone https://github.com/Labushuya/schlummr.git
    cd schlummr/sync-server
    echo "SCHLUMMR_TOKEN=$(openssl rand -hex 16)" > .env
    docker compose up -d --build

Der Container startet nach einem Neustart des Geräts von selbst wieder (`restart: unless-stopped`), sofern Docker beim Hochfahren startet: `systemctl is-enabled docker`.

**Erstes Handy:** Einstellungen, Zwei Handys, Adresse (`http://<IP>:8787`) und Schlüssel aus `.env` eintragen.
**Zweites Handy:** Auf dem ersten Handy unter Einstellungen, Zwei Handys den QR-Code zeigen und mit der Kamera des zweiten scannen. Oder dort auf der ersten Seite „Mit einem anderen Handy verbinden“ wählen und dasselbe eintragen. Das Kind kommt dann von selbst.

**Mit Traefik:** `docker-compose.traefik.yml` ergänzt einen Router für einen eigenen Namen. In `.env` zusätzlich:

    SCHLUMMR_HOST=schlummr.example.lan
    COMPOSE_FILE=docker-compose.yml:docker-compose.traefik.yml

Bei HTTPS mit eigenem Zertifikat muss dessen Stammzertifikat auf beiden Handys installiert sein, sonst lehnt Android die Verbindung ab. Ohne das bleibt `http://<IP>:8787`.

**Server aktualisieren:** `git pull && docker compose up -d --build`. Die Daten liegen im Volume und bleiben erhalten.

**Sicherung:** Der Server sichert seine Datenbank einmal am Tag nach `/data/backups` und behält 14 Tage. Herausholen: `docker compose cp schlummr-sync:/data/backups ./backups`. Außerdem hat jedes Handy den vollen Stand.

- Beide Handys funktionieren auch ohne Verbindung und holen den Abgleich nach.
- Verschiedene Stände werden je Angabe zusammengeführt. Nur wenn ihr dieselbe Angabe verschieden geändert habt, fragt die App nach. Doppelt eingetragene Einträge und doppelt angelegte Kinder lassen sich zusammenlegen.
- Abgeglichen wird beim Öffnen, nach jeder Eingabe, alle 30 Sekunden bei offener App und sonst etwa alle 15 Minuten. Kürzer erlaubt Android es ohne Google-Dienste nicht, und manche Hersteller bremsen zusätzlich.
- Die Verbindung ist unverschlüsselt und nur fürs eigene WLAN gedacht. Den Port nicht ins Internet freigeben, von unterwegs ein VPN nutzen.

## Entwickeln

| Teil | Wo | Aufgabe |
|---|---|---|
| Oberfläche und Logik | `app/src/main/assets/web` | ES-Module ohne Build-Schritt, Preact |
| Android-Hülle | `app/src/main/kotlin` | SQLite, Benachrichtigungen, Erinnerungen, Widget. Keine Bibliotheken |
| Updater | `app/src/github` | Nur in der GitHub-Variante, `app/src/play` kommt ohne aus |
| Abgleich-Server | `sync-server` | Python, nur Standardbibliothek |

    git config core.hooksPath .githooks       # einmalig: Prüfung auf Schlüssel und persönliche Daten vor jedem Commit
    ./gradlew assembleGithubDebug             # JDK 17+, Android SDK 36
    npm run layout                            # jede Ansicht in sieben Größen: nichts überlappt oder läuft über
    npm test                                  # Logik, Speicher, Abgleich mit echtem Server
    npm i -D playwright && npm run e2e        # Bedienung im Browser
    npm run dev                               # Oberfläche im Browser auf http://localhost:8787

Der [Gerätetest](.github/workflows/geraetetest.yml) startet die App im Emulator und spielt Einrichtung, Benachrichtigungen und ein echtes Update durch.

### Neue Version veröffentlichen

1. `appVersion` in `gradle.properties` nach [SemVer](https://semver.org/lang/de/) erhöhen und den Abschnitt in [CHANGELOG.md](CHANGELOG.md) schreiben. Er erscheint auch in der App.
2. Unter Actions, [Release](https://github.com/Labushuya/schlummr/actions/workflows/release.yml), auf „Run workflow“ drücken oder den Tag `vX.Y.Z` pushen. GitHub prüft, baut, signiert und veröffentlicht. Alle installierten Apps finden das Update dann von selbst.

Einmalig nötig sind vier [Repository-Secrets](https://github.com/Labushuya/schlummr/settings/secrets/actions) für die Signatur: `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`. Wo Schlüssel hingehören, steht in [SECURITY.md](SECURITY.md).

## Lizenz

[GPL-3.0-or-later](LICENSE), Copyright (C) 2026 Labushuya. Enthalten sind Preact (MIT), htm (Apache-2.0) und die Schrift Atkinson Hyperlegible Next (SIL OFL 1.1), die Lizenztexte liegen neben den Dateien. Logik, Texte, Symbole und Gestaltung sind für schlummr entstanden.
