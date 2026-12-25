# Sicherheit

Dieses Repository ist öffentlich. Einträge über Kinder und der Schlüssel, mit dem sich App-Updates signieren lassen, liegen **nie** darin.

Eine Sicherheitslücke gefunden? Bitte nicht als Issue, sondern über [Report a vulnerability](https://github.com/Labushuya/schlummr/security/advisories/new) melden.

## Was wo liegt

| Was | Wo es hingehört |
|---|---|
| Signaturschlüssel und Passwort | Passwortmanager, dazu als GitHub-Secrets für den Release |
| `SCHLUMMR_TOKEN` des Abgleich-Servers | `.env` auf dem Raspberry Pi und in der App |
| Sicherungen, Tabellen, Datenbank | Nur auf den eigenen Geräten |

## Was das Repo schützt

1. `.gitignore` schließt Schlüssel, Zugangsdaten, Sicherungen und Pakete aus.
2. Der Hook in `.githooks` prüft vor jedem Commit. Einmal pro Klon einschalten: `git config core.hooksPath .githooks`
3. Die CI prüft jeden Push mit `tools/check-repo.sh` und die gesamte Historie mit gitleaks. Erst danach wird gebaut.
4. Workflows haben nur Leserechte, Actions stammen nur von GitHub selbst und sind auf feste Commits gepinnt.
5. Gradle und sein Wrapper werden gegen die offiziellen Prüfsummen geprüft.
6. Die Release-Schlüssel sieht nur der Schritt, der die APK signiert. Tests laufen vorher ohne sie.

## Wenn doch etwas durchrutscht

Löschen reicht nicht, die Historie behält es. In dieser Reihenfolge:

1. **Ungültig machen:** neuen `SCHLUMMR_TOKEN` setzen, neuen Schlüssel oder Token erzeugen, GitHub-Secrets ersetzen.
2. Danach aus der Historie entfernen (`git filter-repo`) und neu pushen.

Ein neuer Signaturschlüssel heißt: Sicherung in der App machen, App deinstallieren, neue Version installieren, Sicherung einlesen.
