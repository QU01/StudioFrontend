#!/usr/bin/env bash
# C-1: existing S0–S14 files plus migrated legacy files marked @pipeline-ui-gate; coverage fails on any pipeline file left out.
# Usage: bash scripts/check-pipeline-ui.sh [--no-build] [--scope shell] [--harness pipeline-shell]
# Full scope is intended for wave closure and later waves. Shell scope isolates S0.
set -euo pipefail

RUN_BUILD=1
SCOPE=full
HARNESS=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --no-build) RUN_BUILD=0; shift ;;
    --scope)
      [ "$#" -ge 2 ] && [ "$2" = shell ] || { echo 'expected --scope shell' >&2; exit 2; }
      SCOPE=shell; shift 2 ;;
    --harness)
      [ "$#" -ge 2 ] && [[ "$2" =~ ^pipeline-[a-zA-Z0-9_-]+$ ]] || { echo 'expected --harness pipeline-<name>' >&2; exit 2; }
      HARNESS="$2"; shift 2 ;;
    -h|--help) sed -n '2,4p' "$0"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
cd "$(dirname "$0")/.."

ok() { echo "OK $1"; }
fail() { echo "FAIL $1" >&2; [ -z "${2:-}" ] || printf '%s\n' "$2" >&2; exit 1; }

# Select scope and harness BEFORE constructing either inventory.
DIRECTORIES=(src/components/shell src/lib/ui)
FILES=(src/components/agent/QuoMark.tsx)
if [ "$SCOPE" = full ]; then
  for area in header library canvas connect sheet problems run versions dialogs quo home; do
    DIRECTORIES+=("src/components/pipeline/$area")
  done
  DIRECTORIES+=(src/lib/pipeline)
  FILES+=(src/components/pipeline/stages.ts src/components/pipeline/MaturityBadge.tsx src/components/agent/cockpit/PipelineSaveHitlContent.tsx)
fi
PIPELINE_FILES=()
for directory in "${DIRECTORIES[@]}"; do
  if [ -d "$directory" ]; then
    while IFS= read -r file; do PIPELINE_FILES+=("$file"); done < <(find "$directory" -type f \( -name '*.ts' -o -name '*.tsx' \) | sort)
  fi
done
for file in "${FILES[@]}"; do [ ! -f "$file" ] || PIPELINE_FILES+=("$file"); done
if [ "$SCOPE" = full ]; then
  for directory in src/components/pipeline src/components/pipeline/nodes; do
    if [ -d "$directory" ]; then
      while IFS= read -r file; do
        if grep -q '@pipeline-ui-gate' "$file"; then PIPELINE_FILES+=("$file"); fi
      done < <(find "$directory" -maxdepth 1 -type f \( -name '*.ts' -o -name '*.tsx' \) | sort)
    fi
  done
fi
[ "${#PIPELINE_FILES[@]}" -gt 0 ] || fail inventory 'no pipeline files exist'
if [ -n "$HARNESS" ]; then
  HARNESSES=("scripts/harness/$HARNESS.mts")
elif [ "$SCOPE" = shell ]; then
  HARNESSES=(scripts/harness/pipeline-shell.mts)
else
  shopt -s nullglob
  HARNESSES=(scripts/harness/pipeline-*.mts)
  shopt -u nullglob
fi

scan() { grep -HnE -- "$1" "${PIPELINE_FILES[@]}" || true; }
out=$(scan '#[0-9a-fA-F]{3,8}' | grep -vE '^src/(components/pipeline/(nodeTypes|stages)|lib/ui/chrome)\.ts:' || true)
[ -z "$out" ] && ok hex || fail hex "$out"
out=$(scan 'dangerouslySetInnerHTML|\.innerHTML[[:space:]]*=')
[ -z "$out" ] && ok no-innerhtml || fail no-innerhtml "$out"

# labelStyle is imported from phy/ui; authoring 11px locally is forbidden.
bad_sizes='10(\.5)?|11(\.5)?|12\.5|13(\.5)?|14\.5|18|22|26|28'
size_pattern="text-\[($bad_sizes)px\]|fontSize[[:space:]]*:[[:space:]]*['\"]?($bad_sizes)(px)?(['\"},;[:space:]]|$)|text-(lg|2xl)\b"
out=$(scan "$size_pattern")
special=$(scan "text-\[15px\]|fontSize[[:space:]]*:[[:space:]]*['\"]?15(px)?(['\"},;[:space:]]|$)" | grep -v '^src/components/shell/ModuleHeader.tsx:' || true)
[ -z "$out$special" ] && ok typography || fail typography "$out"$'\n'"$special"
out=$(scan "font-medium|fontWeight[[:space:]]*:[[:space:]]*['\"]?500\b")
special=$(scan "font-bold|fontWeight[[:space:]]*:[[:space:]]*['\"]?(700|bold)\b" | grep -v '^src/components/shell/ModuleHeader.tsx:' || true)
[ -z "$out$special" ] && ok weights || fail weights "$out"$'\n'"$special"
out=$(scan 'py-3\.5' | grep -v '^src/components/shell/ModuleHeader.tsx:' || true)
special=$(scan 'py-1\.5' | grep -v '^src/components/shell/StatusPill.tsx:' || true)
composer=$(scan 'gap-2\.5|12px 12px 10px 14px' | grep -vE '^src/components/pipeline/(quo/PipelineQuoComposer|home/HomeHero)\.tsx:' || true)
[ -z "$out$special$composer" ] && ok inherited-spacing || fail inherited-spacing "$out"$'\n'"$special"$'\n'"$composer"
out=$(scan '\b(EXP|Experimental)\b' | grep '^src/components/pipeline/' || true)
[ -z "$out" ] && ok maturity-words || fail maturity-words "$out"
out=$(scan '--magenta')
[ -z "$out" ] && ok no-magenta || fail no-magenta "$out"

# coverage: nothing under components/pipeline escapes the gate (new directory, or the @pipeline-ui-gate marker).
if [ "$SCOPE" = full ]; then
  uncovered=""
  while IFS= read -r file; do
    case " ${PIPELINE_FILES[*]} " in *" $file "*) ;; *) uncovered+="$file"$'\n' ;; esac
  done < <(find src/components/pipeline -type f \( -name '*.ts' -o -name '*.tsx' \) | sort)
  [ -z "$uncovered" ] && ok coverage || fail coverage "$uncovered"
fi

LOG_DIR=$(mktemp -d "${TMPDIR:-/tmp}/pipeline-ui.XXXXXX")
trap 'rm -f "$LOG_DIR/lint.log" "$LOG_DIR/harness.log" "$LOG_DIR/tsc.log" "$LOG_DIR/build.log"; rmdir "$LOG_DIR"' EXIT
if npx --yes tsx@4.23.13 --tsconfig tsconfig.json scripts/pipeline-ui-lint.mts "${PIPELINE_FILES[@]}" >"$LOG_DIR/lint.log" 2>&1; then
  ok lint
else fail lint "$(tail -n 40 "$LOG_DIR/lint.log")"; fi
[ "${#HARNESSES[@]}" -gt 0 ] || fail harness 'no pipeline harnesses exist'
for file in "${HARNESSES[@]}"; do
  [ -f "$file" ] || fail harness "missing $file"
  if npx --yes tsx@4.23.13 --tsconfig tsconfig.json "$file" >"$LOG_DIR/harness.log" 2>&1; then
    tail -n 1 "$LOG_DIR/harness.log"
  else fail harness "$file"$'\n'"$(tail -n 40 "$LOG_DIR/harness.log")"; fi
done
ok harness
if npx tsc --noEmit >"$LOG_DIR/tsc.log" 2>&1; then ok tsc; else fail tsc "$(tail -n 40 "$LOG_DIR/tsc.log")"; fi
if [ "$RUN_BUILD" -eq 1 ]; then
  if npm run build >"$LOG_DIR/build.log" 2>&1; then ok build; else fail build "$(tail -n 40 "$LOG_DIR/build.log")"; fi
else echo 'SKIP build (--no-build)'; fi
echo 'pipeline-ui: OK'
