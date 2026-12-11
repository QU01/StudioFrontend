#!/usr/bin/env bash
# check-systems-model.sh (17-02, D-336/D-337/D-339/D-344/D-346/D-347) — arnés ejecutable de
# `src/lib/systemsModel.ts` SIN dependencias nuevas: compila los tipos, el modelo puro y su script
# de aserciones (`src/lib/systemsModel.check.ts`, `node:assert/strict`) con el `typescript` ya
# instalado a un directorio temporal y lo ejecuta con `node`. Calco de `check-cad-document.sh`.
# Se ejecuta desde `frontend/`.
#
#   bash scripts/check-systems-model.sh      # imprime `systems-model: OK` y sale 0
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
  src/lib/systemsTypes.ts src/lib/systemsModel.ts src/lib/systemsModel.check.ts

node "$out/systemsModel.check.js"
