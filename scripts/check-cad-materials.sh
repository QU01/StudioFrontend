#!/usr/bin/env bash
# check-cad-materials.sh — harness ejecutable de `src/lib/cadMaterials.ts` (materiales por
# sólido del CAD) sin dependencias nuevas: compila el módulo puro y sus aserciones
# (`src/lib/cadMaterials.check.ts`) con el `typescript` instalado y lo ejecuta con `node`.
# Se ejecuta desde `frontend/`.
#
#   bash scripts/check-cad-materials.sh      # imprime `cad-materials: OK` y sale 0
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
  src/lib/cadMaterials.ts src/lib/cadMaterials.check.ts

node "$out/cadMaterials.check.js"
