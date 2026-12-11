#!/usr/bin/env bash
# check-cad-sketch.sh — harness ejecutable del boceto en el visor (CV-4): `src/lib/cadSketchModel.ts`,
# `cadSketchSolver.ts`, `cadSketchEdit.ts` y `cadCurves.ts` (modelo, solver, operaciones y curvas, puros). Compila los módulos
# y sus aserciones (`src/lib/cadSketchSolver.check.ts`) con el `typescript` instalado y los ejecuta con
# `node`, sin dependencias nuevas. Se ejecuta desde `frontend/`.
#
#   bash scripts/check-cad-sketch.sh      # imprime `cad-sketch: OK (N comprobaciones) · …` y sale 0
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
  src/lib/cadDraw.ts src/lib/cadDimensions.ts src/lib/cadSketchModel.ts src/lib/cadSketchSolver.ts \
  src/lib/cadSketchEdit.ts src/lib/cadSketchSolver.check.ts src/lib/cadCurves.ts src/lib/cadCurves.check.ts \
  src/lib/cadSweep.ts src/lib/cadSweep.check.ts \
  src/lib/cadSketchTools.ts src/lib/cadSketchRebuild.ts src/lib/cadSketchTools.check.ts

node "$out/cadSketchSolver.check.js"
# Curvas del boceto (perfiles NACA, ficheros importados): lib/cadCurves.ts y su banco de coste.
node "$out/cadCurves.check.js"
# Trayectoria de un barrido (boceto abierto con rectas, arcos y splines; hélice; puntos): lib/cadSweep.ts.
node "$out/cadSweep.check.js"
# Herramientas de BOCETO-EXTRA (variantes, elipse, extender, partir, chaflán, patrones, recuadro) y su banco.
node "$out/cadSketchTools.check.js"
