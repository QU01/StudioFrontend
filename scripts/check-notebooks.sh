#!/usr/bin/env bash
# check-notebooks.sh — comprobaciones de lo puro de Notebooks (eventos, ANSI, diff): `src/lib/notebooks.check.ts`
# compilado con el `typescript` instalado y ejecutado con `node`. Se ejecuta desde `frontend/`.
#
#   bash scripts/check-notebooks.sh      # imprime `notebooks: OK (N comprobaciones)` y sale 0
set -euo pipefail
cd "$(dirname "$0")/.."

out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT

npx tsc --outDir "$out" --rootDir src/lib --module commonjs --target es2022 --lib es2022,dom --moduleResolution node \
  --esModuleInterop --skipLibCheck --strict --types node \
  src/lib/ansi.ts src/lib/notebookDiff.ts src/lib/notebooksModel.ts src/lib/notebooks.check.ts

node "$out/notebooks.check.js"
