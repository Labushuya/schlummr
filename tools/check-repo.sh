#!/usr/bin/env bash
# Bricht ab, wenn etwas ins Repository geraten ist, das dort nicht hingehört.
#   tools/check-repo.sh            alle versionierten Dateien
#   tools/check-repo.sh --staged   nur, was gerade eingecheckt werden soll
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

if [ "${1:-}" = "--staged" ]; then
  list() { git diff --cached --name-only --diff-filter=ACMR -z; }
else
  list() { git ls-files -z; }
fi

bad=0
fail() { echo "  verboten: $1  ($2)"; bad=1; }

while IFS= read -r -d '' f; do
  name=$(basename "$f")
  case "$name" in
    .env.example) ;;
    *.jks|*.keystore|*.p12|*.pfx|*.pem|*.key|keystore.properties|passwort*.txt|.env|.env.*) fail "$f" "Schlüssel oder Zugangsdaten" ;;
    schlummr-*.json|*.csv|*.db|*.db-*) fail "$f" "persönliche Daten" ;;
    *.apk|*.aab|*.xapk|*.zip) fail "$f" "Paket, gehört in ein Release" ;;
    *.jar) [ "$f" = gradle/wrapper/gradle-wrapper.jar ] || fail "$f" "unbekannte Binärdatei" ;;
  esac
  case "$f" in signing/*|*/signing/*) fail "$f" "Signaturordner" ;; esac
done < <(list)

# Inhalt: private Schlüssel und Keystores, auch umbenannt oder als Base64
while IFS= read -r -d '' f; do
  [ "$f" = tools/check-repo.sh ] && continue
  if git show ":$f" | LC_ALL=C grep -aqE -e '-----BEGIN [A-Z ]*PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{50}|LS0tLS1CRUdJTi[A-Za-z0-9+/]{20}|MII[A-Za-z0-9+/]{300}'; then
    fail "$f" "Inhalt sieht nach einem Schlüssel aus"
  fi
done < <(list)

# Die einzige ausführbare Binärdatei muss das Original von Gradle sein (https://gradle.org/release-checksums/)
WRAPPER=ad16bca46cb71bb5887c546860d93992aeee35c1fdaf4a242b0a612375d937e0
if [ "$(sha256sum gradle/wrapper/gradle-wrapper.jar | cut -d' ' -f1)" != "$WRAPPER" ]; then
  fail gradle/wrapper/gradle-wrapper.jar "Prüfsumme weicht ab"
fi

if [ "$bad" -ne 0 ]; then
  echo "Abgebrochen. Datei entfernen oder in .gitignore aufnehmen, siehe SECURITY.md."
  exit 1
fi
echo "Repository sauber: keine Schlüssel, Zugangsdaten oder persönlichen Daten."
