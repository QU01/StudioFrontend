#!/usr/bin/env bash
# check-cad-measure.sh — comprobaciones de Medir (CV-5): `src/lib/cadMeasure.ts` (puro) y sus
# aserciones (`src/lib/cadMeasure.check.ts`), compilados con el `typescript` instalado y ejecutados
# con `node`. Se ejecuta desde `frontend/`.
#
#   bash scripts/check-cad-measure.sh      # imprime `cad-measure: OK (N comprobaciones)` y sale 0
set -euo pipefail
cd "$(dirname "$0")/.."

out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT

npx tsc \
  --outDir "$out" \
  --rootDir src/lib \
  --module commonjs \
  --target es2022 \
  --lib es2022,dom \
  --moduleResolution node \
  --esModuleInterop \
  --skipLibCheck \
  --strict \
  --types node \
  src/lib/cadMeasure.ts src/lib/cadMeasure.check.ts

node "$out/cadMeasure.check.js"
