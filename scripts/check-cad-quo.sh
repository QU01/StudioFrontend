#!/usr/bin/env bash
# check-cad-quo.sh — comprobaciones de QUO en el CAD nuevo (CV-6): `src/lib/cadQuo.ts` y
# `src/lib/cadSketchRebuild.ts` (puros) con sus aserciones (`src/lib/cadQuo.check.ts`), compilados
# con el `typescript` instalado y ejecutados con `node`. Se ejecuta desde `frontend/`.
#
#   bash scripts/check-cad-quo.sh      # imprime `cad-quo: OK (N comprobaciones)` y sale 0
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
  src/lib/cadDraw.ts src/lib/cadDimensions.ts src/lib/cadSketchModel.ts src/lib/cadSketchRebuild.ts \
  src/lib/cadQuo.ts src/lib/cadQuo.check.ts

node "$out/cadQuo.check.js"
