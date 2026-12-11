// Harness ejecutable de la trayectoria de un barrido (`cadSweep.ts`) y de las cadenas abiertas del
// boceto que la dibujan (`sketchContours` con rectas, arcos y splines). Sin framework:
// `node:assert/strict`. Lo compila y ejecuta `scripts/check-cad-sketch.sh`.

import assert from "node:assert/strict";
import { addArc3, addLine, addSpline } from "./cadSketchEdit";
import { EMPTY_SKETCH, sketchContours } from "./cadSketchModel";
import {
  SWEEP_HELIX_DEFAULTS,
  defaultSweepPath,
  isOpenPathSketch,
  pathSketchOptions,
  sweepFieldVisible,
  sweepModePatch,
  sweepPathMode,
  sweepSummary,
  type SweepStepLike,
} from "./cadSweep";

let checks = 0;
const ok = (cond: unknown, msg: string) => {
  assert.ok(cond, msg);
  checks++;
};

// ── Boceto: recta + arco + spline abiertos = UN contorno abierto, continuo ──────────────────────
let m = addLine(EMPTY_SKETCH, [0, 0], [0, 30]).model;
m = addArc3(m, [0, 30], [20, 50], [5.857864, 44.142136]).model;
m = addSpline(m, [[20, 50], [30, 55], [40, 50]]).model;
const cs = sketchContours(m);
ok(cs.problems.length === 0, `cadena abierta mixta sin problemas: ${JSON.stringify(cs.problems)}`);
ok(cs.contours.length === 1 && cs.contours[0].kind === "path" && cs.contours[0].closed === false, "un contorno abierto");
const c0 = cs.contours[0];
if (c0.kind === "path") {
  const kinds = c0.segments.map((s) => s.kind).join(",");
  // El recorrido empieza por un extremo suelto: (0,0) o (40,50); en los dos sentidos hay los tres tipos.
  ok(kinds === "line,arc,spline" || kinds === "spline,arc,line", `tramos de los tres tipos: ${kinds}`);
  const ends = [c0.start, c0.segments[c0.segments.length - 1].to].map((p) => p.join(","));
  ok(ends.includes("0,0") && ends.includes("40,50"), `de extremo suelto a extremo suelto: ${ends.join(" → ")}`);
  const arc = c0.segments.find((s) => s.kind === "arc");
  ok(arc !== undefined && Array.isArray(arc.through), "el arco lleva su punto intermedio");
}
// Cerrar la cadena con una recta vuelve a dar un contorno cerrado (no abierto).
const closed = addLine(m, [40, 50], [0, 0]).model;
ok(sketchContours(closed).contours.every((c) => c.closed !== false), "cerrada con una recta: contorno cerrado");

// ── Trayectoria del barrido ──────────────────────────────────────────────────────────────────────
const openStep: SweepStepLike = { op: "sketch", step_id: "camino", contours: cs.contours };
const closedStep: SweepStepLike = { op: "sketch", step_id: "perfil", contours: [{ kind: "circle", center: [0, 0], radius: 2, closed: true }] };
const twoOpen: SweepStepLike = { op: "sketch", step_id: "dos", contours: [cs.contours[0], cs.contours[0]] };
const offOpen: SweepStepLike = { ...openStep, step_id: "apagado", enabled: false };
ok(isOpenPathSketch(openStep) && !isOpenPathSketch(closedStep) && !isOpenPathSketch(twoOpen) && !isOpenPathSketch(offOpen),
  "sólo un boceto habilitado con UN contorno abierto sirve de camino");
const prev = [closedStep, openStep, twoOpen, offOpen];
ok(JSON.stringify(pathSketchOptions(prev)) === JSON.stringify(["camino"]), "opciones de path_sketch");

const points: SweepStepLike = { op: "sweep", step_id: "sw", path_plane: "XZ", path_points: [[0, 0], [20, 20], [40, 10]], is_frenet: true };
ok(sweepPathMode(points) === "points", "modo puntos");
ok(sweepSummary(points) === "XZ · 3 pts · frenet", `resumen por puntos sin cambios: ${sweepSummary(points)}`);
ok(sweepPathMode({ op: "sweep", step_id: "s", path_sketch: "camino" }) === "sketch", "modo boceto");
ok(sweepPathMode({ op: "sweep", step_id: "s", helix_pitch: 5, path_points: null }) === "helix", "modo hélice");

const toSketch = sweepModePatch(points, "sketch", prev)!;
ok(toSketch.path_sketch === "camino" && toSketch.path_points === null && toSketch.helix_pitch === null, "a boceto: anula puntos y hélice");
ok(sweepModePatch(points, "sketch", [closedStep]) === null, "a boceto sin camino posible: null (opción deshabilitada)");
const toHelix = sweepModePatch(points, "helix", prev)!;
ok(toHelix.helix_pitch === SWEEP_HELIX_DEFAULTS.helix_pitch && toHelix.helix_radius === 10 && toHelix.path_plane === "XY"
  && toHelix.is_frenet === true && toHelix.path_points === null && toHelix.path_sketch === null && toHelix.helix_lefthand === null,
  "a hélice: valores de partida, plano XY y Frenet");
const helix = { ...points, ...toHelix } as SweepStepLike;
ok(sweepSummary(helix) === "helix 5 × 30 mm · r 10 mm · XY · frenet", `resumen de la hélice: ${sweepSummary(helix)}`);
const back = sweepModePatch({ ...helix, helix_pitch: 2.5 }, "points", prev)!;
ok(Array.isArray(back.path_points) && (back.path_points as unknown[]).length === 3 && back.helix_pitch === null, "a puntos: camino de partida");
ok(sweepModePatch({ ...helix, helix_pitch: 2.5 }, "helix", prev)!.helix_pitch === 2.5, "a hélice conserva lo que ya tenía");

ok(sweepFieldVisible(helix, "helix_pitch") && sweepFieldVisible(helix, "path_plane") && !sweepFieldVisible(helix, "path_points")
  && !sweepFieldVisible(helix, "path_sketch") && sweepFieldVisible(helix, "transition"), "campos visibles con la hélice");
const sk = { op: "sweep", step_id: "s", path_sketch: "camino" };
ok(sweepFieldVisible(sk, "path_sketch") && !sweepFieldVisible(sk, "path_plane") && !sweepFieldVisible(sk, "helix_radius")
  && sweepFieldVisible(sk, "is_frenet"), "campos visibles con el boceto");

ok(JSON.stringify(defaultSweepPath(prev)) === JSON.stringify({ path_sketch: "camino" }), "por defecto: el último boceto abierto");
ok(Array.isArray(defaultSweepPath([closedStep]).path_points), "por defecto sin boceto abierto: puntos");

console.log(`cad-sweep: OK (${checks} comprobaciones)`);
