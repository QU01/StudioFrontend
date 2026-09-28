#!/usr/bin/env bash
# check-harness-ui.sh (11-05; 11-UI-SPEC §V7 y §Component Inventory, D-162) — gate espejo de la
# Fase 11 (arnés de QUO): contrato visual automatizable de los ficheros NUEVOS de la fase.
# Se ejecuta desde `frontend/`:
#
#   bash scripts/check-harness-ui.sh            # los 8 gates (deben estar verdes)
#   bash scripts/check-harness-ui.sh --no-build # salta `npm run build` (dev server activo)
#
# Falla en el PRIMER gate roto e imprime `OK <gate>` / `FAIL <gate>`; al final `harness-ui: OK`.
# Gates: hex · no-innerhtml · typography · padding · i18n · harness · tsc · build
# Sólo entran los ficheros de `ARNES_FILES` que ya existen (los planes de la fase los van
# creando); los ficheros existentes que la fase extiende (HitlCard, OperationsStream, …)
# conservan sus convenciones heredadas y quedan fuera a propósito (UI-SPEC §Color).
set -euo pipefail

RUN_BUILD=1
for arg in "$@"; do
  case "$arg" in
    --no-build) RUN_BUILD=0 ;;
    -h|--help)
      sed -n '2,14p' "$0"
      exit 0
      ;;
    *)
      echo "argumento desconocido: $arg" >&2
      exit 2
      ;;
  esac
done

cd "$(dirname "$0")/.."

# Inventario de ficheros NUEVOS de la fase (11-UI-SPEC §Component Inventory).
ARNES_FILES=(
  src/components/agent/cockpit/DiffView.tsx
  src/components/agent/cockpit/EditHitlContent.tsx
  src/components/agent/cockpit/RegistrationFindings.tsx
  src/components/agent/cockpit/PendingConfirmCard.tsx
  src/components/agent/cockpit/TaskCard.tsx
  src/components/agent/cockpit/TaskNotice.tsx
  src/components/agent/cockpit/TasksPendingSection.tsx
  src/components/agent/cockpit/RequestDocsCard.tsx
  src/components/packages/PackageInstallCard.tsx
  src/components/settings/PythonPackagesPanel.tsx
  src/components/settings/PlatformHealthPanel.tsx
  src/components/domain-models/PublishReviewDialog.tsx
  src/lib/agentTasks.ts
  src/lib/pendingConfirmations.ts
)
ARNES_PATHS=()
for p in "${ARNES_FILES[@]}"; do
  [ -e "$p" ] && ARNES_PATHS+=("$p")
done

LOG_DIR="${TMPDIR:-/tmp}"

ok()   { echo "OK   $1"; }
fail() {
  echo "FAIL $1" >&2
  if [ -n "${2:-}" ]; then
    printf '%s\n' "$2" | sed 's/^/     /' >&2
  fi
  exit 1
}

# grep sobre `ARNES_PATHS` con el nombre de fichero siempre delante (-H); sin ficheros no lee
# stdin (un grep sin rutas se quedaría esperando): devuelve vacío.
grep_arnes() {
  [ "${#ARNES_PATHS[@]}" -eq 0 ] && return 0
  grep -HnE "$@" "${ARNES_PATHS[@]}" || true
}

[ "${#ARNES_PATHS[@]}" -gt 0 ] || fail inventory "ningún fichero de ARNES_FILES existe todavía"

# ── 1 · hex: cero colores hardcodeados; sólo tokens `var(--…)` (RQ-G-5, V7).
out=$(grep_arnes '#[0-9a-fA-F]{3,8}')
[ -z "$out" ] && ok hex || fail hex "$out"

# ── 2 · no-innerhtml: diffs, código, motivos, stderr de pip, hallazgos… son texto React
# escapado (T-11-05-01). El informe de tarea va por `AgentMarkdown`, nunca por HTML crudo.
out=$(grep_arnes 'dangerouslySetInnerHTML')
[ -z "$out" ] && ok no-innerhtml || fail no-innerhtml "$out"

# ── 3 · typography: 4 tamaños (12/14/16/20) + 11 de `labelStyle`, pesos 400/600 (V7).
# Prohibidos 10/13/15/17/18 px (estilo inline o clase arbitraria de Tailwind) y cualquier
# peso distinto de 400/600 (numérico, palabra clave o clase `font-*` de Tailwind).
size=$(grep_arnes 'fontSize:[[:space:]]*"?(10|13|15|17|18)(px)?\b|text-\[(10|13|15|17|18)px\]')
weight=$(grep_arnes 'fontWeight:[[:space:]]*"?([0-9]+|bold|bolder|lighter)' \
  | grep -vE 'fontWeight:[[:space:]]*"?(400|600)\b' || true)
weight_tw=$(grep_arnes '\bfont-(thin|extralight|light|medium|bold|extrabold|black)\b')
out=$(printf '%s\n%s\n%s' "$size" "$weight" "$weight_tw" | sed '/^$/d')
[ -z "$out" ] && ok typography || fail typography "$out"

# ── 4 · padding: `10px 12px` (bloques mono de diff/código heredados verbatim de CommandDiff,
# D-115) se admite SÓLO en DiffView.tsx; el resto de ficheros nuevos usa la escala 4/8/12/16/24/32.
out=$(grep_arnes '10px 12px' | grep -vE '^src/components/agent/cockpit/DiffView\.tsx:' || true)
[ -z "$out" ] && ok padding || fail padding "$out"

# ── 5 · i18n (D-162): toda clave de los namespaces de la fase usada en `ARNES_FILES` existe en
# `en.ts` (fuente) Y en `es.ts` (mismo commit). Se comprueba el ÚLTIMO segmento como `<seg>:`
# en ambos diccionarios; `tsc` garantiza además que es.ts tiene exactamente la forma de en.ts.
missing=""
keys=$(grep -hoE 't\("(agent|packages|health|domainModels\.publishReview)\.[A-Za-z0-9_.]+"' \
  "${ARNES_PATHS[@]}" | sed -E 's/^t\("//; s/"$//' | sort -u || true)
for key in $keys; do
  seg="${key##*.}"
  grep -qE "^[[:space:]]*${seg}:" src/lib/i18n/en.ts || missing="${missing}${key} (en.ts)"$'\n'
  grep -qE "^[[:space:]]*${seg}:" src/lib/i18n/es.ts || missing="${missing}${key} (es.ts)"$'\n'
done
[ -z "$missing" ] && ok i18n || fail i18n "$missing"

# ── 6 · harness: cada `scripts/harness/arnes-*.mts` (SSR, sin DOM) con tsx 4.23.13 PINEADO
# vía npx (patrón 09-24: sin dependencia nueva en package.json; ver check-cad-harness.sh).
shopt -s nullglob
harnesses=(scripts/harness/arnes-*.mts)
shopt -u nullglob
[ "${#harnesses[@]}" -gt 0 ] || fail harness "no hay ficheros scripts/harness/arnes-*.mts"
for f in "${harnesses[@]}"; do
  if ! npx --yes tsx@4.23.13 --tsconfig tsconfig.json "$f" >"$LOG_DIR/check-harness-ui-harness.log" 2>&1; then
    fail harness "$f"$'\n'"$(tail -n 40 "$LOG_DIR/check-harness-ui-harness.log")"
  fi
  echo "     $(tail -n 1 "$LOG_DIR/check-harness-ui-harness.log")"
done
ok harness

# ── 7 · tsc (incluye la paridad de forma en.ts/es.ts vía el tipo `Dictionary`).
if npx tsc --noEmit >"$LOG_DIR/check-harness-ui-tsc.log" 2>&1; then
  ok tsc
else
  fail tsc "$(tail -n 40 "$LOG_DIR/check-harness-ui-tsc.log")"
fi

# ── 8 · build
if [ "$RUN_BUILD" -eq 1 ]; then
  if npm run build >"$LOG_DIR/check-harness-ui-build.log" 2>&1; then
    ok build
  else
    fail build "$(tail -n 40 "$LOG_DIR/check-harness-ui-build.log")"
  fi
else
  echo "SKIP build (--no-build)"
fi

echo "harness-ui: OK"
