#!/usr/bin/env bash
# check-cad-document.sh (09-15, D-146/D-148/D-149; 09-UI-SPEC §V6) — harness ejecutable de
# `src/lib/cadDocument.ts` SIN dependencias nuevas: compila el módulo puro y su script de
# aserciones (`src/lib/cadDocument.check.ts`, `node:assert/strict`) con el `typescript` ya
# instalado a un directorio temporal y lo ejecuta con `node` (22). Se ejecuta desde
# `frontend/`; `check-phy-ui.sh` lo integra como gate `cad-document`.
#
#   bash scripts/check-cad-document.sh      # imprime `cad-document: OK` y sale 0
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
  src/lib/cadDocument.ts src/lib/cadDocument.check.ts

node "$out/cadDocument.check.js"
