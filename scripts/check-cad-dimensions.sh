#!/usr/bin/env bash
# check-cad-dimensions.sh — harness ejecutable de `src/lib/cadDimensions.ts` (cotas del dibujo
# libre del CAD) sin dependencias nuevas: compila el módulo puro y sus aserciones
# (`src/lib/cadDimensions.check.ts`) con el `typescript` instalado y lo ejecuta con `node`.
# Se ejecuta desde `frontend/`.
#
#   bash scripts/check-cad-dimensions.sh      # imprime `cad-dimensions: OK` y sale 0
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
  src/lib/cadDraw.ts src/lib/cadDimensions.ts src/lib/cadDimensions.check.ts

node "$out/cadDimensions.check.js"
