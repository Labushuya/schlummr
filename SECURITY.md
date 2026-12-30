# Sicherheit

Sicherheitslücke gefunden? Bitte nicht als Issue, sondern über [Report a vulnerability](https://github.com/Labushuya/schlummr/security/advisories/new) melden.

## Was nie ins Repo gehört

| Was | Wo es hingehört |
|---|---|
| Signaturschlüssel und Passwort | Passwortmanager und GitHub-Secrets `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD` |
| `SCHLUMMR_TOKEN` des Servers | `.env` auf dem Server und in der App. Verloren? In der App unter Zwei Handys das Handy aussperren oder den Wert in `.env` ändern |
| Sicherungen, Tabellen, Datenbank | Nur auf den eigenen Geräten |

`tools/check-repo.sh` prüft das vor jedem Commit, sobald der Hook aktiv ist (`git config core.hooksPath .githooks`). Die CI prüft jeden Push und mit gitleaks die gesamte Historie. Die Secrets sieht nur der Schritt, der die APK signiert.

## Wenn doch etwas durchrutscht

1. **Zuerst ungültig machen:** neuen Token oder Schlüssel erzeugen und ersetzen. Löschen allein reicht nicht, die Historie behält es.
2. Danach mit `git filter-repo` aus der Historie entfernen und neu pushen.

Mit einem neuen Signaturschlüssel lässt sich die App nicht mehr aktualisieren: vorher Sicherung machen, App neu installieren, Sicherung einlesen.
