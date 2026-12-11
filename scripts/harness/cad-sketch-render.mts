// cad-sketch-render.mts (CV-4, CAD convencional) — arnés DURADERO del boceto en el visor, sin DOM
// ni WebGL (react-dom/server + three en Node). Fija que:
//   1. El panel de boceto pinta el estado (grados de libertad con texto, icono y barra con
//      `aria-label`), el plano, las restricciones y las cotas con su botón de borrar, la leyenda
//      con el trazo (no sólo el color) y Finalizar/Cancelar; un conflicto se nombra y apaga Finalizar.
//   2. Una cota promovida (`nombre = valor`) dice que es un parámetro del editor que una campaña no varía.
//   3. La proyección (u, v) ⇄ lienzo es coherente con una cámara real de three (ida y vuelta).
//   4. Un paso `sketch` se pinta en 3D con su perfil sombreado: `sketchWires` da un wire por contorno
//      y el relleno; `sketchFillMesh` triangula el exterior con su agujero.
// Se ejecuta con `bash scripts/check-cad-harness.sh` (tsx 4.23.13 vía npx) o suelto:
//   npx --yes tsx@4.23.13 --tsconfig tsconfig.json scripts/harness/cad-sketch-render.mts

import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const g = globalThis as unknown as Record<string, unknown>;
g.self = globalThis;
const store = new Map<string, string>();
g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };

const failures: string[] = [];
let checks = 0;
function check(name: string, cond: boolean, detail?: string): void {
  checks++;
  if (!cond) failures.push(detail ? `${name} — ${detail}` : name);
}

const THREE = await import("three");
const { LocaleProvider } = await import("@/lib/i18n");
const { addRect, addCircle } = await import("@/lib/cadSketchEdit");
const { EMPTY_SKETCH, sketchContours, sketchStepFields } = await import("@/lib/cadSketchModel");
const { solveSketch } = await import("@/lib/cadSketchSolver");
const { sketchWires } = await import("@/lib/cadSketch");
const { SketchPanel } = await import("@/components/cad/sketch/SketchPanel");
const { makeProjection } = await import("@/components/cad/sketch/sketchProjection");
const { sketchFillMesh } = await import("@/components/cad/viewer/sketchFill");

const render = (el: ReactElement) => renderToStaticMarkup(createElement(LocaleProvider, null, el));

// ── 1-2 · Panel ─────────────────────────────────────────────────────────────────
const rect = addRect(EMPTY_SKETCH, [0, 0], [40, 25]);
const [l1, l2] = rect.ids;
const base: import("@/lib/cadSketchModel").SketchModel = {
  ...rect.model,
  constraints: [...rect.model.constraints, { kind: "coincident" as const, refs: [`${l1}.start`, "origin"] }],
  dimensions: [
    { kind: "distance" as const, refs: [`${l1}.start`, `${l1}.end`], value: 40, param: "ancho" },
    { kind: "distance" as const, refs: [`${l2}.start`, `${l2}.end`], value: 25 },
  ],
};
const solved = solveSketch(base);
const noop = () => {};
const fakeEd = (model: import("@/lib/cadSketchModel").SketchModel, status: import("@/lib/cadSketchSolver").SketchStatus, blockReason: string | null, sel: string[] = []) => ({
  session: { toolStepId: "wp1", mode: "new", wpStepId: "wp1", editStepId: null, legacy: false, original: EMPTY_SKETCH, model, status, history: [], future: [], name: "Sketch 1" },
  contours: sketchContours(model),
  blockReason,
  unchanged: false,
  cancel: noop,
  finish: noop,
  removeConstraint: noop,
  removeDimension: noop,
  editDimension: noop,
  selection: sel,
  hover: { point: null, entity: null },
});
const frame = { origin: [0, 0, 0] as [number, number, number], xDir: [1, 0, 0] as [number, number, number], normal: [0, 0, 1] as [number, number, number] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let html = render(createElement(SketchPanel, { ed: fakeEd(solved.model, solved.status, null) as any, frame, planeLabel: "Plane XY" }));
check("panel: fijado por completo", html.includes("Fully constrained"), html.slice(0, 400));
check("panel: barra con aria-label exacto", html.includes(`aria-label="${solved.status.total} of ${solved.status.total} degrees of freedom fixed"`));
check("panel: plano", html.includes("Plane XY") && html.includes("origin (0, 0, 0) mm"));
check("panel: restricciones · 9", html.includes("Constraints · 9"));
check("panel: cotas · 2", html.includes("Dimensions · 2"));
check("panel: borrar una restricción", html.includes('aria-label="Delete «Horizontal»"'));
check("panel: borrar una cota", html.includes('aria-label="Delete «Distance»"'));
check("panel: parámetro del editor", html.includes("parameter ancho") && html.includes("a campaign cannot vary it"));
check("panel: leyenda con trazo discontinuo para el conflicto", html.includes('stroke-dasharray="5 4"') && html.includes("In conflict (dashed, red)"));
check("panel: Finalizar habilitado", /<button type="button"[^>]*>Finish sketch<\/button>/.test(html) && !/disabled=""[^>]*>Finish sketch/.test(html));

const conflictModel = { ...solved.model, dimensions: [...solved.model.dimensions, { kind: "distance" as const, refs: [`${l1}.start`, `${l1}.end`], value: 50 }] };
const bad = solveSketch(conflictModel);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
html = render(createElement(SketchPanel, { ed: fakeEd(conflictModel, bad.status, "Some constraints are in conflict.") as any, frame, planeLabel: "Plane XY" }));
check("conflicto: título", html.includes("Constraints in conflict"));
check("conflicto: se nombra lo que choca", html.includes("Delete or change what is in conflict: Distance"));
check("conflicto: fila marcada con texto", html.includes(" · in conflict"));
check("conflicto: Finalizar apagado con motivo", /disabled=""[^>]*aria-describedby="sk-finish-reason"/.test(html) || /aria-describedby="sk-finish-reason"[^>]*disabled=""/.test(html));

const free = solveSketch(rect.model);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
html = render(createElement(SketchPanel, { ed: fakeEd(rect.model, free.status, null) as any, frame, planeLabel: "Plane XY" }));
check("libre: quedan 4 grados de libertad", html.includes("4 degrees of freedom left"));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
html = render(createElement(SketchPanel, { ed: fakeEd(rect.model, free.status, null, [l1]) as any, frame, planeLabel: "Plane XY" }));
check("selección: estado de la entidad con texto (no sólo color)", html.includes(`Line ${l1}, free`), html.slice(0, 300));

// ── 3 · Proyección ──────────────────────────────────────────────────────────────
const cam = new THREE.PerspectiveCamera(45, 800 / 600, 0.1, 10000);
cam.position.set(30, -40, 200);
cam.lookAt(30, -40, 0);
cam.updateMatrixWorld();
cam.updateProjectionMatrix();
const tilted = { origin: [10, 5, 3] as [number, number, number], xDir: [1, 0, 0] as [number, number, number], normal: [0, 0, 1] as [number, number, number] };
const pj = makeProjection({ cam, w: 800, h: 600, ox: 0, oy: 0 }, tilted);
const sp = pj.toScreen([12, -7]);
const back = sp ? pj.fromCanvas(sp[0], sp[1]) : null;
check("proyección: ida y vuelta", !!back && Math.abs(back[0] - 12) < 1e-6 && Math.abs(back[1] + 7) < 1e-6, JSON.stringify({ sp, back }));
const center = pj.toScreen([20, -45]);
check("proyección: el centro de la vista cae en el centro del lienzo", !!center && Math.abs(center[0] - 400) < 1e-6 && Math.abs(center[1] - 300) < 1e-6, JSON.stringify(center));
const edge = makeProjection({ cam, w: 800, h: 600, ox: 0, oy: 0 }, { origin: [0, 0, 0], xDir: [1, 0, 0], normal: [0, 1, 0] });
check("proyección: sin cámara no hay puntos", makeProjection({ cam: null, w: 800, h: 600, ox: 0, oy: 0 }, tilted).toScreen([0, 0]) === null);
check("proyección: un plano de canto devuelve null o un punto finito", (() => { const q = edge.fromCanvas(400, 300); return q === null || q.every(Number.isFinite); })());

// ── 4 · Paso `sketch` en 3D ──────────────────────────────────────────────────────
let plate = addRect(EMPTY_SKETCH, [0, 0], [100, 60]).model;
plate = addCircle(plate, [50, 30], 10).model;
const cs = sketchContours(plate);
const fields = sketchStepFields(plate, cs.contours, 0);
const tree = { optree_schema_version: "1.1", result_body: "b", bodies: [{ name: "b", steps: [{ op: "workplane", step_id: "wp", plane: "XY" }, { ...fields, step_id: "sk" }] }] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const wires = sketchWires({ tree: tree as any, rows: [], workplanes: [], stepStatus: {}, selectedStepId: null });
check("3D: un wire por contorno", wires.length === 2 && wires.every((w) => w.closed), JSON.stringify(wires.map((w) => w.points.length)));
check("3D: el primero lleva el relleno con los dos lazos", wires[0]?.fill?.loops.length === 2);
const mesh = wires[0]?.fill ? sketchFillMesh(wires[0].fill, new THREE.Color(0x3366ff)) : null;
const pos = mesh?.geometry.getAttribute("position");
let area = 0;
if (pos) {
  for (let i = 0; i < pos.count; i += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(pos, i);
    const b = new THREE.Vector3().fromBufferAttribute(pos, i + 1);
    const c = new THREE.Vector3().fromBufferAttribute(pos, i + 2);
    area += b.sub(a).cross(c.sub(a)).length() / 2;
  }
}
const expected = 6000 - Math.PI * 100;
check("3D: el relleno tiene el agujero (área ≈ placa − círculo)", Math.abs(area - expected) / expected < 0.01, `área ${area.toFixed(1)} frente a ${expected.toFixed(1)}`);
const extruded = { ...tree, bodies: [{ ...tree.bodies[0], steps: [...tree.bodies[0].steps, { op: "extrude", step_id: "ex", distance: 5 }] }] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const after = sketchWires({ tree: extruded as any, rows: [], workplanes: [], stepStatus: { ex: "ok" }, selectedStepId: null });
check("3D: consumido por una extrusión con sólido, ya no se pinta", after.length === 0);

if (failures.length) {
  console.error(`cad-sketch-render: FAIL (${failures.length} de ${checks})`);
  for (const f of failures) console.error(`  · ${f}`);
  process.exit(1);
}
console.log(`cad-sketch-render: OK (${checks} comprobaciones)`);
