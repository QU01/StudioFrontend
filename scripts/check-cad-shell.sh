#!/usr/bin/env bash
# check-cad-shell.sh (CV-1, CAD convencional) — harness de la carcasa del editor CAD:
#
#   1. Lógica pura (`cadCommands`, `cadPalette`, `cadTool`, `cadRollback`, `cadNavigation`,
#      `cadIcons`) y claves i18n del catálogo: compila `src/lib/cadShell.check.ts` con el
#      `typescript` ya instalado a un directorio temporal y lo ejecuta con `node` (patrón de
#      check-cad-document.sh; sin dependencias nuevas).
#   2. Gates del contrato visual SOLO sobre los ficheros de la carcasa (los de check-phy-ui.sh
#      fallan hoy por ficheros ajenos de `components/cad/mesh/`): sin hex, sin tamaños de letra
#      15/16/17/20 px, sin copy literal en JSX, y toda clave `t("cad.…")` resuelve en en/es.
#
#   bash scripts/check-cad-shell.sh      # imprime `cad-shell: OK (...)` y `cad-shell-gates: OK`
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
  --resolveJsonModule \
  --skipLibCheck \
  --strict \
  --types node \
  src/lib/cadCommands.ts src/lib/cadPalette.ts src/lib/cadTool.ts src/lib/cadRollback.ts \
  src/lib/cadNavigation.ts src/lib/cadIcons.ts src/lib/cadScript.ts src/lib/cadRefs.ts src/lib/cadPick.ts src/lib/cadShell.check.ts

node "$out/cadShell.check.js"

# ── Gates sobre los ficheros de la carcasa ───────────────────────────────────────
SHELL_FILES=(src/components/cad/shell src/lib/cadCommands.ts src/lib/cadPalette.ts src/lib/cadTool.ts
             src/lib/cadRollback.ts src/lib/cadNavigation.ts src/lib/cadIcons.ts src/lib/cadScript.ts src/lib/cadRefs.ts src/lib/cadPick.ts src/components/cad/CadViewerHud.tsx
             src/components/cad/viewer src/components/cad/sketch src/components/cad/CadEditor.tsx src/components/cad/CadViewer.tsx)
paths=()
for p in "${SHELL_FILES[@]}"; do [ -e "$p" ] && paths+=("$p"); done

fail() { echo "FAIL $1" >&2; printf '%s\n' "$2" | sed 's/^/     /' >&2; exit 1; }

o=$(grep -rnE '#[0-9a-fA-F]{3,8}\b' "${paths[@]}" | grep -vE '^\S+:[0-9]+:\s*(//|\*)' || true)
[ -z "$o" ] || fail hex "$o"
o=$(grep -rnE 'fontSize: "?(15|16|17|20)px|text-\[(15|16|17|20)px\]' "${paths[@]}" || true)
[ -z "$o" ] || fail typography "$o"
o=$(grep -rnE '>\s*[A-Za-zÁ-Úá-úñÑ][^<>{}]{2,}<' "${paths[@]}" --include='*.tsx' | grep -v 'cad-copy-allow' || true)
[ -z "$o" ] || fail cad-copy "$o"
o=$(grep -rn 'dangerouslySetInnerHTML' "${paths[@]}" || true)
[ -z "$o" ] || fail no-innerhtml "$o"
missing=""
keys=$(grep -rhoE 't\("cad\.[A-Za-z0-9_.]+"' "${paths[@]}" | sed -E 's/^t\("//; s/"$//' | sort -u || true)
if [ -n "$keys" ]; then
  # Resolución por ruta completa contra los diccionarios compilados en el paso 1.
  missing=$(node -e '
    const { en } = require(process.argv[1] + "/i18n/en.js");
    const { es } = require(process.argv[1] + "/i18n/es.js");
    const get = (d, p) => p.split(".").reduce((n, k) => (n && typeof n === "object" ? n[k] : undefined), d);
    const bad = process.argv.slice(2).filter((k) => typeof get(en, k) !== "string" || typeof get(es, k) !== "string");
    process.stdout.write(bad.join("\n"));
  ' "$out" $keys)
fi
[ -z "$missing" ] || fail cad-i18n "$missing"
echo "cad-shell-gates: OK (${#paths[@]} rutas)"
