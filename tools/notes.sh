#!/usr/bin/env bash
# Gibt den Abschnitt einer Version aus CHANGELOG.md aus: tools/notes.sh 0.2.0
set -euo pipefail
cd "$(dirname "$0")/.."
awk -v v="## $1" '$0 == v {on=1; next} /^## / {on=0} on' CHANGELOG.md | sed -e '/./,$!d'
