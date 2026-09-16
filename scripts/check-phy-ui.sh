#!/usr/bin/env bash
# check-phy-ui.sh (08-14, gate permanente desde 08-16; extendido a la superficie
# CAD en 09-12) — gates automatizables del contrato visual de la superficie Phy
# (08-UI-SPEC §V1 y §V6) y de la superficie CAD (09-UI-SPEC §V6, D-162). Se
# ejecuta desde `frontend/` (`scripts/check-cad-ui.sh` es su alias):
#
#   bash scripts/check-phy-ui.sh            # los 10 gates (deben estar verdes)
#   bash scripts/check-phy-ui.sh --strict   # no-op documentado: desde 08-16 el
#                                           # gate `legacy-imports` es permanente
#                                           # (una sola superficie Phy, D-134)
#   bash scripts/check-phy-ui.sh --no-build # salta `npm run build` (dev server
#                                           # activo sobre `.next/`); el resto igual
#
# Falla en el PRIMER gate roto e imprime `OK <gate>` / `FAIL <gate>`.
# Gates: hex · model-id-branches · no-innerhtml · legacy-imports · typography ·
#        cad-i18n · cad-copy · cad-document · build · lint
set -euo pipefail

RUN_BUILD=1
for arg in "$@"; do
  case "$arg" in
    --strict) ;;  # no-op desde 08-16: el modo estricto es el comportamiento por defecto
    --no-build) RUN_BUILD=0 ;;
    -h|--help)
      sed -n '2,16p' "$0"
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

# Superficie CAD (09-12, 09-UI-SPEC §V6): `components/cad/**` más los ficheros CAD que
# viven en `components/geometry` / `components/pipeline` / `lib` / `stores`. Sólo entran
# en los gates los que ya existen (los planes 09-13..09-19 los van creando).
CAD_DIR="src/components/cad"
CAD_FILES=(
  src/lib/cadGenerators.ts
  src/lib/cadDocument.ts
  src/stores/cadNavigation.ts
  src/components/geometry/CadFromRunSection.tsx
  src/components/geometry/BindingsTable.tsx
  src/components/geometry/ExploreCadDialog.tsx
  src/components/geometry/ExploratoryGeometryPanel.tsx
  src/components/pipeline/CadGeometryNodeConfig.tsx
)
CAD_PATHS=()
for p in "${CAD_FILES[@]}"; do
  [ -e "$p" ] && CAD_PATHS+=("$p")
done
[ -d "$CAD_DIR" ] && CAD_PATHS+=("$CAD_DIR")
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
# vive fuera de estos directorios y de `CAD_FILES` (09-UI-SPEC §Design System).
out=$(grep -rnE '#[0-9a-fA-F]{3,8}' "$PHY_DIR" "$PHY_LIB" "${CAD_PATHS[@]}" || true)
[ -z "$out" ] && ok hex || fail hex "$out"

# ── 2 · model-id-branches: ninguna rama por id de modelo en components/phy (V1).
# Sin excepciones desde 08-16 (`legacyViews.ts`, el único módulo con ids
# literales, se retiró con las vistas legacy).
out=$(grep -rnE "$MODEL_IDS" "$PHY_DIR" "$PHY_LIB" --include='*.tsx' --include='*.ts' || true)
[ -z "$out" ] && ok model-id-branches || fail model-id-branches "$out"

# ── 3 · no-innerhtml: todo texto del backend es texto React escapado (T-08-44/51,
# T-09-12: stderr, mensajes de gate, `remedy`, nombres — también en la superficie CAD).
out=$(grep -rn 'dangerouslySetInnerHTML' "$PHY_DIR" "${CAD_PATHS[@]}" || true)
[ -z "$out" ] && ok no-innerhtml || fail no-innerhtml "$out"

# ── 4 · legacy-imports (permanente desde 08-16): las vistas legacy por modelo,
# sus clientes y el toggle de comparación no existen ni se importan (D-134, PHYF-5).
out=$(grep -rnE "from ['\"][^'\"]*(phycc/PhyccView|phyrp/PhyrpView|lib/phycc|lib/phyrp|phy/legacyViews)['\"]|<Phy(cc|rp)View\b|#phy-legacy" src || true)
[ -z "$out" ] || fail legacy-imports "$out"
for p in src/components/phycc src/components/phyrp src/lib/phycc.ts src/lib/phyrp.ts \
         "$PHY_DIR/legacyViews.ts"; do
  [ -e "$p" ] && fail legacy-imports "$p no debe existir (retirado en 08-16: una sola superficie Phy)"
done
ok legacy-imports

# ── 5 · typography: sólo los roles del UI-SPEC (24/18/14/13 + 12 Badge + 11 label).
# `OptimizerTree.tsx` y `PhyReport.tsx` se movieron VERBATIM (D-134) y quedan
# fuera de este gate hasta su normalización tipográfica (posterior a 08-16).
# La superficie CAD entra SÓLO por `components/cad` (09-UI-SPEC §Typography):
# `CadFromRunSection` hereda 20/16/14/12 del 05-UI-SPEC y queda fuera a propósito.
CAD_TYPO=()
[ -d "$CAD_DIR" ] && CAD_TYPO+=("$CAD_DIR")
out=$(grep -rnE 'fontSize: "?(15|16|17|20)px' "$PHY_DIR" "${CAD_TYPO[@]}" \
  | grep -vE 'phy/(OptimizerTree|PhyReport)\.tsx' || true)
[ -z "$out" ] && ok typography || fail typography "$out"

# ── 5b · cad-i18n (D-162): toda clave `cad.*` usada en la superficie CAD existe en
# `en.ts` (fuente) Y en `es.ts` (mismo commit). Se comprueba el ÚLTIMO segmento como
# `<seg>:` en ambos diccionarios; `tsc` garantiza además que es.ts tiene la forma de en.ts.
missing=""
if [ "${#CAD_PATHS[@]}" -gt 0 ]; then
  keys=$(grep -rhoE 't\("cad\.[A-Za-z0-9_.]+"' "${CAD_PATHS[@]}" | sed -E 's/^t\("//; s/"$//' | sort -u || true)
  for key in $keys; do
    seg="${key##*.}"
    grep -qE "^\s*${seg}:" src/lib/i18n/en.ts || missing="${missing}${key} (en.ts)"$'\n'
    grep -qE "^\s*${seg}:" src/lib/i18n/es.ts || missing="${missing}${key} (es.ts)"$'\n'
  done
fi
[ -z "$missing" ] && ok cad-i18n || fail cad-i18n "$missing"

# ── 5c · cad-copy (D-162): ningún componente NUEVO de la superficie CAD lleva copy
# hardcodeado en ningún idioma. Un nodo de texto JSX con ≥3 letras entre etiquetas y sin
# llaves es una cadena literal fuera de `t()` (lo traducido va como `{t("cad…")}` y los
# datos como `{expr}`, ambos con llaves). Única excepción: la línea lleva el comentario
# `{/* cad-copy-allow */}` y el nodo es un dato literal del contrato (p. ej. `optree/1.0`).
out=""
if [ "${#CAD_PATHS[@]}" -gt 0 ]; then
  out=$(grep -rnE '>\s*[A-Za-zÁ-Úá-úñÑ][^<>{}]{2,}<' "${CAD_PATHS[@]}" --include='*.tsx' \
    | grep -v 'cad-copy-allow' || true)
fi
[ -z "$out" ] && ok cad-copy || fail cad-copy "$out"

# ── 5d · cad-document (09-15, D-146/D-148/D-149): la lógica pura del documento del editor
# (añadir/mover/borrar/editar pasos, promover/despromover, undo/redo) pasa su harness
# ejecutable (`scripts/check-cad-document.sh`: tsc a temporal + node, sin dependencias nuevas).
if bash scripts/check-cad-document.sh >/tmp/check-cad-document.log 2>&1; then
  ok cad-document
else
  fail cad-document "$(tail -n 40 /tmp/check-cad-document.log)"
fi

# ── 6 · build
if [ "$RUN_BUILD" -eq 1 ]; then
  if npm run build >/tmp/check-phy-ui-build.log 2>&1; then
    ok build
  else
    fail build "$(tail -n 40 /tmp/check-phy-ui-build.log)"
  fi
else
  echo "SKIP build (--no-build)"
fi

# ── 7 · lint (Phy + superficie CAD)
if npx eslint "$PHY_DIR" "$PHY_LIB" "${CAD_PATHS[@]}" >/tmp/check-phy-ui-lint.log 2>&1; then
  ok lint
else
  fail lint "$(tail -n 40 /tmp/check-phy-ui-lint.log)"
fi

echo "check-phy-ui: todos los gates en verde"
