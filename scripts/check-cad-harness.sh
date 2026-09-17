#!/usr/bin/env bash
# check-cad-harness.sh (09-24; 09-REVIEW CR-03 / 09-VERIFICATION G1, CAD-16/CAD-19) — ejecuta
# los harness DURADEROS del editor CAD que viven en `scripts/harness/*.mts` (lógica sin
# WebGL ni DOM: `fitCamera`/`loadMesh`/`fetchCadBlob`, …). Se ejecuta desde `frontend/`.
#
#   bash scripts/check-cad-harness.sh      # imprime `<harness>: OK` por fichero y `cad-harness: OK`
#
# Cada harness corre con `npx --yes tsx@4.23.13 --tsconfig tsconfig.json` para que resuelva
# `@/` y `three`. La versión va PINEADA y NO se añade a `package.json` a propósito: es el
# patrón de la fase (09-RESEARCH l. 65/947; SUMMARY 09-14..09-19 ejecutaron sus harness así
# desde el scratchpad) y evita una dependencia nueva sólo para verificación. `tsx` ya está
# en la caché local de npx; `npm view tsx repository.url` = github.com/privatenumber/tsx.
set -euo pipefail
cd "$(dirname "$0")/.."

shopt -s nullglob
files=(scripts/harness/*.mts)
if [ "${#files[@]}" -eq 0 ]; then
  echo "FAIL harness: no hay ficheros en scripts/harness/*.mts" >&2
  exit 1
fi

for f in "${files[@]}"; do
  if ! npx --yes tsx@4.23.13 --tsconfig tsconfig.json "$f"; then
    echo "FAIL harness $f" >&2
    exit 1
  fi
done

echo "cad-harness: OK"
