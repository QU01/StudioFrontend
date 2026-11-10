#!/usr/bin/env bash
# check-systems-form.sh (17-11, D-333/D-334/D-335) — arnés ejecutable de `src/lib/systemsForm.ts`
# SIN dependencias nuevas: compila los tipos, el modelo puro del formulario de autoría y su script de
# aserciones (`src/lib/systemsForm.check.ts`, `node:assert/strict`) con el `typescript` ya instalado
# a un directorio temporal y lo ejecuta con `node`. Calco de `check-systems-model.sh`.
# Se ejecuta desde `frontend/`.
#
#   bash scripts/check-systems-form.sh      # imprime `systems-form: OK` y sale 0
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
  src/lib/systemsTypes.ts src/lib/systemsForm.ts src/lib/systemsForm.check.ts

node "$out/systemsForm.check.js"
