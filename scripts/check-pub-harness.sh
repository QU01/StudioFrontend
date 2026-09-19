#!/usr/bin/env bash
# check-pub-harness.sh (Fase 10, 10-09; PUB-10) — harness DURADEROS del blog/publicación
# que viven en `scripts/harness/article-*.mts` (lógica sin DOM: Markdown ⇄ JSON del
# artículo). Lo invoca `scripts/check-pub-phase.sh` (paso D) desde la raíz del repo;
# también se puede ejecutar a mano desde `frontend/`:
#
#   bash scripts/check-pub-harness.sh      # imprime `<harness>: OK` por fichero y `pub-harness: OK`
#
# Mismo patrón que check-cad-harness.sh: tsx 4.23.13 PINEADO vía `npx --yes` con
# `--tsconfig tsconfig.json` (resuelve `@/`); no se añade a package.json a propósito.
set -euo pipefail
cd "$(dirname "$0")/.."

shopt -s nullglob
files=(scripts/harness/article-*.mts)
if [ "${#files[@]}" -eq 0 ]; then
  echo "FAIL pub-harness: no hay ficheros en scripts/harness/article-*.mts" >&2
  exit 1
fi

for f in "${files[@]}"; do
  if ! npx --yes tsx@4.23.13 --tsconfig tsconfig.json "$f"; then
    echo "FAIL pub-harness $f" >&2
    exit 1
  fi
done

echo "pub-harness: OK"
