"""Genera ``optree-schema-cv1.json``: la respuesta de ``GET /cad-generators/schema`` que CV-2
servirá, construida a mano a partir de ``optree-schema.json`` (la respuesta REAL de hoy) más los
metadatos de comando que fija ``.planning/cad-convencional/CV-0-CATALOGO-COMANDOS.md`` (§2, §3, §6).

Es una FIXTURE de pruebas de la carcasa de CV-1 (``check-cad-shell.sh`` y el arnés jsdom), no un
catálogo del cliente: el cliente nunca la importa. Cuando CV-2 sirva los metadatos de verdad, se
regenera ``optree-schema.json`` con ``gen-optree-schema.py`` y las comprobaciones de CV-1 deben
pasar también sobre esa respuesta (``check-cad-shell.sh`` las ejecuta sobre las dos si la real ya
trae ``command``).

    python frontend/scripts/harness/fixtures/gen-optree-schema-cv1.py

Sólo stdlib; no toca ``backend/``. Escribe UTF-8, ``indent=2``, saltos LF.
"""

from __future__ import annotations

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASE = HERE / "optree-schema.json"
OUT = HERE / "optree-schema-cv1.json"

ALWAYS = [
    {"when": "backend_available", "reason_key": "cad.disabled.backendUnavailable"},
    {"when": "editable", "reason_key": "cad.disabled.readOnly"},
]
NEED_SOLID = {"when": "has_solid_before", "reason_key": "cad.disabled.needSolid"}
NEED_PROFILE = {"when": "has_sketch_before", "reason_key": "cad.disabled.needProfile"}
NEED_TWO = {"when": "bodies_ge_2", "reason_key": "cad.disabled.needTwoBodies"}

# op -> (icon, tab, group, order, shortcut, contexts, extra enabled_when, overflow)
OPS = {
    "workplane": ("plane", "construct", "plane", 10, None, ["plane"], [], False),
    "polyline": ("line", "sketch", "draw", 10, "L", [], [], False),
    "rect": ("rect", "sketch", "draw", 20, "R", [], [], False),
    "circle": ("circle", "sketch", "draw", 30, "C", [], [], False),
    "profile": ("arc", "sketch", "draw", 40, "A", [], [], False),
    "slot": ("slot", "sketch", "draw", 50, "N", [], [], False),
    "spline": ("spline", "sketch", "draw", 60, "Shift+S", [], [], False),
    "polygon": ("polygon", "sketch", "draw", 70, None, [], [], False),
    "rarray": ("pattern-linear", "sketch", "points", 10, None, [], [], False),
    "polar_array": ("pattern-circular", "sketch", "points", 20, None, [], [], False),
    "extrude": ("extrude", "solid", "create", 10, "E", ["sketch"], [NEED_PROFILE], False),
    "revolve": ("revolve", "solid", "create", 20, None, ["sketch"], [NEED_PROFILE], False),
    "sweep": ("sweep", "solid", "create", 30, None, [], [NEED_PROFILE], False),
    "loft": ("loft", "solid", "create", 40, None, [], [NEED_PROFILE], False),
    "thread": ("thread", "solid", "create", 50, None, ["face"], [NEED_SOLID], True),
    "fillet": ("fillet", "solid", "modify", 10, None, ["face", "edge"], [NEED_SOLID], False),
    "chamfer": ("chamfer", "solid", "modify", 20, None, ["face", "edge"], [NEED_SOLID], False),
    "shell": ("shell", "solid", "modify", 30, None, ["face"], [NEED_SOLID], False),
    "mirror": ("mirror", "solid", "pattern", 30, None, ["body"], [NEED_SOLID], False),
    "union": ("union", "solid", "combine", 10, None, ["body"], [NEED_SOLID, NEED_TWO], False),
    "cut": ("cut", "solid", "combine", 20, None, ["body"], [NEED_SOLID, NEED_TWO], False),
    "intersect": ("intersect", "solid", "combine", 30, None, ["body"], [NEED_SOLID, NEED_TWO], False),
}

SLOTS = {
    "fillet": [{"field": "selector", "accepts": ["edge", "face"], "min": 1, "max": 200,
                "label_key": "cad.slots.edgesOrFaces", "of_step": "previous"}],
    "chamfer": [{"field": "selector", "accepts": ["edge", "face"], "min": 1, "max": 200,
                 "label_key": "cad.slots.edgesOrFaces", "of_step": "previous"}],
    "shell": [{"field": "selector", "accepts": ["face"], "min": 1, "max": 200,
               "label_key": "cad.slots.faces", "of_step": "previous"}],
}
HANDLES = {
    "extrude": {"field": "distance", "kind": "linear", "anchor": "profile_normal", "unit": "mm"},
    "revolve": {"field": "angle_deg", "kind": "angular", "anchor": "axis", "unit": "deg"},
    "fillet": {"field": "radius", "kind": "radial", "anchor": "selected_edge", "unit": "mm"},
    "chamfer": {"field": "length", "kind": "radial", "anchor": "selected_edge", "unit": "mm"},
}


def ui(cid, action, icon, tab, group, order, shortcut=None, contexts=(), phase="CV-1",
       in_ribbon=True, enabled_when=(), label=None):
    return {
        "kind": "ui", "id": cid, "action": action, "icon": icon, "tab": tab, "group": group,
        "order": order, "shortcut": shortcut,
        "label_key": label or f"cad.ui.{action}",
        "help_key": f"cad.help.{action}", "keywords_key": f"cad.kw.{action}",
        "in_ribbon": in_ribbon, "overflow": False, "contexts": list(contexts),
        "enabled_when": list(enabled_when), "phase": phase,
    }


UI = [
    ui("ui.palette", "palette", "search", "view", "navigation", 90, "S", ["empty"], in_ribbon=False),
    ui("ui.undo", "undo", "undo", "view", "navigation", 91, "Mod+Z", in_ribbon=False),
    ui("ui.redo", "redo", "redo", "view", "navigation", 92, "Mod+Y", in_ribbon=False),
    ui("ui.accept", "accept", "finish", "view", "navigation", 93, "Enter", in_ribbon=False),
    ui("ui.cancel", "cancel", "cancel", "view", "navigation", 94, "Escape", in_ribbon=False),
    ui("ui.edit_step", "edit_step", "edit", "view", "navigation", 100, None, ["step"], in_ribbon=False),
    ui("ui.rename", "rename", "rename", "view", "navigation", 101, "F2", ["step"], in_ribbon=False),
    ui("ui.suppress", "suppress", "suppress", "view", "navigation", 102, None, ["step"], in_ribbon=False),
    ui("ui.rollback_here", "rollback_here", "rollback", "view", "navigation", 103, None, ["step"], in_ribbon=False),
    ui("ui.rollback_end", "rollback_end", "rollback", "view", "navigation", 104, "Mod+End", ["step"], in_ribbon=False),
    ui("ui.delete", "delete", "delete", "view", "navigation", 105, "Delete", ["step"], in_ribbon=False),
    ui("ui.export", "export", "export", "view", "navigation", 110, None, in_ribbon=False),
    ui("ui.publish", "publish", "publish", "view", "navigation", 111, None, in_ribbon=False),
    ui("ui.sketch.new", "sketch.new", "sketch", "solid", "sketch", 10, None, ["plane", "face", "empty"]),
    ui("ui.quo.ask", "quo.ask", "quo", "solid", "script", 20),
    ui("ui.view.top", "view.top", "view-top", "view", "orientation", 10, "Shift+1", ["empty"]),
    ui("ui.view.front", "view.front", "view-front", "view", "orientation", 20, "Shift+2", ["empty"]),
    ui("ui.view.right", "view.right", "view-right", "view", "orientation", 30, "Shift+3", ["empty"]),
    ui("ui.view.iso", "view.iso", "view-iso", "view", "orientation", 35, "Shift+0", ["empty"]),
    ui("ui.view.fit", "view.fit", "fit", "view", "orientation", 40, "F", ["empty"]),
    ui("ui.view.normal_to", "view.normal_to", "normal-to", "view", "orientation", 50, "Shift+N", ["face"]),
    ui("ui.view.projection", "view.projection", "projection", "view", "projection", 10, "Shift+P", ["empty"]),
    ui("ui.view.display.shaded", "view.display.shaded", "display-shaded", "view", "display", 10),
    ui("ui.view.display.shaded_edges", "view.display.shaded_edges", "display-edges", "view", "display", 20),
    ui("ui.view.display.wireframe", "view.display.wireframe", "display-wire", "view", "display", 30),
    ui("ui.view.display.hidden_edges", "view.display.hidden_edges", "display-hidden", "view", "display", 40),
    ui("ui.view.section", "view.section", "section", "view", "display", 50),
    ui("ui.show.planes", "show.planes", "plane", "view", "show", 10, None, ["empty"]),
    ui("ui.show.bodies", "show.bodies", "bodies", "view", "show", 20),
    ui("ui.show.sketches", "show.sketches", "sketch", "view", "show", 30, phase="CV-4"),
    ui("ui.code_view", "code_view", "code", "view", "show", 40),
    ui("ui.mixed_view", "mixed_view", "mixed", "view", "show", 50),
    ui("ui.nav.preset", "nav.preset", "mouse", "view", "navigation", 10),
    ui("ui.nav.orbit", "nav.orbit", "orbit", "view", "navigation", 20, in_ribbon=False),
    ui("ui.nav.pan", "nav.pan", "pan", "view", "navigation", 30, in_ribbon=False),
    ui("ui.select.filter.faces", "select.filter.faces", "face", "view", "navigation", 60, in_ribbon=False),
    ui("ui.select.filter.edges", "select.filter.edges", "edge", "view", "navigation", 61, in_ribbon=False, phase="CV-3"),
    ui("ui.select.filter.vertices", "select.filter.vertices", "vertex", "view", "navigation", 62, in_ribbon=False, phase="CV-3"),
    ui("ui.select.filter.bodies", "select.filter.bodies", "bodies", "view", "navigation", 63, in_ribbon=False),
    ui("ui.solids", "solids", "bodies", "inspect", "analyze", 20),
    ui("ui.measure", "measure", "measure", "inspect", "measure", 10, "I", ["face", "edge"], phase="CV-5"),
]


def main() -> None:
    payload = json.loads(BASE.read_text(encoding="utf-8"))
    schema = payload["optree_schema"]
    defs = schema["$defs"]
    for op, (icon, tab, group, order, shortcut, contexts, extra, overflow) in OPS.items():
        x = defs.get(op, {}).get("x-cad")
        if not isinstance(x, dict):
            continue  # la respuesta real de hoy no declara este op (p. ej. `profile`)
        command = {
            "id": f"op.{op}", "icon": icon, "tab": tab, "group": group, "order": order,
            "shortcut": shortcut, "help_key": f"cad.help.{op}", "keywords_key": f"cad.kw.{op}",
            "in_ribbon": True, "overflow": overflow, "contexts": contexts, "phase": "CV-1",
        }
        if op == "extrude" and any(f.get("name") == "mode" for f in x.get("fields", [])):
            command["variants"] = [{"id": "op.extrude.cut", "label_key": "cad.ops.extrude_cut",
                                    "icon": "extrude-cut", "preset": {"mode": "cut"}}]
        x["command"] = command
        x["slots"] = SLOTS.get(op, [])
        if op in HANDLES:
            x["handle"] = HANDLES[op]
        x["enabled_when"] = [*extra, *ALWAYS]
    by_op = {op: defs[op]["x-cad"]["command"] for op in OPS if "command" in defs.get(op, {}).get("x-cad", {})}
    for entry in schema["x-cad-catalog"]:
        c = by_op.get(entry["op"])
        if c:
            entry.update({"command_id": c["id"], "tab": c["tab"], "group": c["group"], "order": c["order"],
                          "shortcut": c["shortcut"], "icon": c["icon"], "phase": c["phase"]})
    payload["catalog"] = schema["x-cad-catalog"]
    payload["x-cad-ui-commands"] = UI
    with OUT.open("w", encoding="utf-8", newline="\n") as fh:
        json.dump(payload, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
    print(f"escrito {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
