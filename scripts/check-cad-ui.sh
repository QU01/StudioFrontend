#!/usr/bin/env bash
# check-cad-ui.sh (09-12, 09-UI-SPEC §V6) — alias del gate único: la superficie CAD
# se verifica en check-phy-ui.sh (hex · no-innerhtml · typography · cad-i18n ·
# cad-copy · build · lint) para no duplicar gates.
set -euo pipefail
exec bash "$(dirname "$0")/check-phy-ui.sh" "$@"
