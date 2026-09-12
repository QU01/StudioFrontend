#!/usr/bin/env bash
# check-phy-ui.sh (08-14) — gates automatizables del contrato visual de la
# superficie Phy (08-UI-SPEC §V1 y §V6). Se ejecuta desde `frontend/`:
#
#   bash scripts/check-phy-ui.sh            # gates de esta fase (deben estar verdes)
#   bash scripts/check-phy-ui.sh --strict   # además exige el retiro de las vistas
#                                           # legacy (08-16): falla mientras existan
#                                           # phycc/, phyrp/ o legacyViews.ts
#
# Falla en el PRIMER gate roto e imprime `OK <gate>` / `FAIL <gate>`.
# Gates: hex · model-id-branches · no-innerhtml · legacy-imports (--strict) ·
#        typography · build · lint
set -euo pipefail

STRICT=0
for arg in "$@"; do
  case "$arg" in
    --strict) STRICT=1 ;;
    -h|--help)
      sed -n '2,13p' "$0"
      exit 0
      ;;
    *)
      echo "argumento desconocido: $arg" >&2
      exit 2
      ;;
  esac
done

cd "$(dirname "$0")/.."

PHY_DIR="src/components/phy"
PHY_LIB="src/lib/phyModels.ts"
MODEL_IDS='"(phycc|phyrp|phyac|phyat|phyct|phycb|phyhx|phyprop|phywing|phyhl)"'

ok()   { echo "OK   $1"; }
fail() {
  echo "FAIL $1" >&2
  if [ -n "${2:-}" ]; then
    printf '%s\n' "$2" | sed 's/^/     /' >&2
  fi
  exit 1
}

# ── 1 · hex: cero colores hardcodeados (RQ-G-5); sólo tokens `var(--…)`.
# La única excepción del UI-SPEC (`NODE_META.color` en pipeline/nodeTypes.ts)
# vive fuera de estos directorios.
out=$(grep -rnE '#[0-9a-fA-F]{3,8}' "$PHY_DIR" "$PHY_LIB" || true)
[ -z "$out" ] && ok hex || fail hex "$out"

# ── 2 · model-id-branches: ninguna rama por id de modelo en components/phy (V1).
# `legacyViews.ts` es el ÚNICO módulo con ids literales (toggle TEMPORAL de
# 08-14); con --strict su existencia falla en `legacy-imports` (08-16 lo borra).
out=$(grep -rnE "$MODEL_IDS" "$PHY_DIR" "$PHY_LIB" --include='*.tsx' --include='*.ts' \
  | grep -v 'legacyViews.ts' || true)
[ -z "$out" ] && ok model-id-branches || fail model-id-branches "$out"

# ── 3 · no-innerhtml: todo texto del backend es texto React escapado (T-08-44/51).
out=$(grep -rn 'dangerouslySetInnerHTML' "$PHY_DIR" || true)
[ -z "$out" ] && ok no-innerhtml || fail no-innerhtml "$out"

# ── 4 · legacy-imports (sólo --strict): las vistas legacy ya no existen ni se importan.
if [ "$STRICT" -eq 1 ]; then
  out=$(grep -rnE "from ['\"][^'\"]*(phycc/PhyccView|phyrp/PhyrpView|lib/phycc|lib/phyrp)['\"]|<Phy(cc|rp)View\b" src || true)
  [ -z "$out" ] || fail legacy-imports "$out"
  # `legacyViews.ts` (toggle TEMPORAL de 08-14) se retira con las vistas legacy.
  for p in src/components/phycc src/components/phyrp src/lib/phycc.ts src/lib/phyrp.ts \
           "$PHY_DIR/legacyViews.ts"; do
    [ -e "$p" ] && fail legacy-imports "$p todavía existe (--strict: se retira en 08-16)"
  done
  ok legacy-imports
else
  echo "SKIP legacy-imports (sólo con --strict)"
fi

# ── 5 · typography: sólo los roles del UI-SPEC (24/18/14/13 + 12 Badge + 11 label).
# `OptimizerTree.tsx` y `PhyReport.tsx` se movieron VERBATIM (D-134: sin cambios
# hasta retirar las legacy) y quedan fuera de este gate hasta su normalización.
out=$(grep -rnE 'fontSize: "?(15|16|17|20)px' "$PHY_DIR" \
  | grep -vE 'phy/(OptimizerTree|PhyReport)\.tsx' || true)
[ -z "$out" ] && ok typography || fail typography "$out"

# ── 6 · build
if npm run build >/tmp/check-phy-ui-build.log 2>&1; then
  ok build
else
  fail build "$(tail -n 40 /tmp/check-phy-ui-build.log)"
fi

# ── 7 · lint
if npx eslint "$PHY_DIR" "$PHY_LIB" >/tmp/check-phy-ui-lint.log 2>&1; then
  ok lint
else
  fail lint "$(tail -n 40 /tmp/check-phy-ui-lint.log)"
fi

echo "check-phy-ui: todos los gates en verde$( [ "$STRICT" -eq 1 ] && echo ' (--strict)' )"
