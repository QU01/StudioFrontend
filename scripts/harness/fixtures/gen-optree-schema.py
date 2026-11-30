"""Regenera ``optree-schema.json`` con la respuesta REAL de ``GET /cad-generators/schema``.

La fixture fija el contrato backend → frontend que consumen ``opFields``/``ParamPanel``
(09-25, G5: ``workplane.rotate`` como ``vector`` en ``deg``). Se ejecuta desde ``backend/``
con su venv (nunca ``python - <<EOF``):

    cd backend && DJANGO_SECRET_KEY=ci-dummy-secret venv/Scripts/python.exe \
        ../frontend/scripts/harness/fixtures/gen-optree-schema.py

Escribe el mismo dict que devuelve ``get_schema`` (``app/routers/cad_generators.py``) con
``indent=2``, ``ensure_ascii=False`` y saltos LF.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

BACKEND = Path.cwd()
if not (BACKEND / "app").is_dir():
    sys.exit("ejecutar desde backend/ (no se encuentra app/)")
sys.path.insert(0, str(BACKEND))

from app.services.cad_generators.optree import OPTREE_SCHEMA_VERSION, optree_json_schema  # noqa: E402
from app.services.cad_generators.spec import CURRENT_CQGEN_SCHEMA_VERSION, cad_generator_json_schema  # noqa: E402

schema = optree_json_schema()
payload = {
    "optree_schema": schema,
    "optree_schema_version": OPTREE_SCHEMA_VERSION,
    "cqgen_schema": cad_generator_json_schema(),
    "cqgen_schema_version": CURRENT_CQGEN_SCHEMA_VERSION,
    "catalog": schema["x-cad-catalog"],
    # CV-2: registro hermano de comandos de interfaz (también dentro de ``optree_schema``).
    "x-cad-ui-commands": schema["x-cad-ui-commands"],
}

out = Path(__file__).resolve().parent / "optree-schema.json"
with out.open("w", encoding="utf-8", newline="\n") as fh:
    json.dump(payload, fh, indent=2, ensure_ascii=False)
    fh.write("\n")
print(f"escrito {out} ({out.stat().st_size} bytes)")
