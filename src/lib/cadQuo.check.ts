// Comprobaciones de `cadQuo.ts` y `cadSketchRebuild.ts` (CV-6). Sin framework: `node:assert/strict`.
// Lo compila y corre `scripts/check-cad-quo.sh`. Imprime `cad-quo: OK (N comprobaciones)`.

import assert from "node:assert/strict";
import { cadContext, cameraView, parseRefImpact, selectionRef } from "./cadQuo";
import { needsRebuild, sketchFromContours } from "./cadSketchRebuild";
import { sketchContours, sketchFromStep } from "./cadSketchModel";

let n = 0;
function check(name: string, fn: () => void): void {
  try {
    fn();
    n += 1;
  } catch (err) {
    console.error(`FALLA: ${name}`);
    throw err;
  }
}

// ── Informe de referencias ───────────────────────────────────────────────────────
check("informe: estados por paso, a volver a elegir y recuentos", () => {
  const r = parseRefImpact({
    status: "ok",
    steps: [
      { step_id: "f1", op: "fillet", verdict: "aproximada", refs: [{ at: "refs.0", status: "aproximada", before: "conserva", c_mm: 2 }] },
      { step_id: "h1", op: "hole", verdict: "perdida", refs: [{ at: "face_ref", status: "perdida" }] },
      { step_id: "c1", op: "chamfer", verdict: "sin_evaluar", refs: [{ at: "refs", status: "sin_evaluar" }] },
      { step_id: "x1", op: "fillet", verdict: "conserva", step_status: "invalid", refs: [{ at: "refs.0", status: "conserva" }] },
    ],
  });
  assert.ok(r && r.status === "ok");
  // Referencia conservada pero operación rota: se dice aparte, no se pinta como todo bien.
  assert.equal(r.steps[3].failing, "invalid");
  assert.equal(r.steps[0].failing, null);
  assert.deepEqual(r.toRepick, ["h1"]);
  assert.equal(r.counts.aproximada, 1);
  assert.equal(r.steps[0].refs[0].c_mm, 2);
  assert.equal(r.steps[0].refs[0].before, "conserva");
});
check("informe: lo que no encaja se descarta, nunca se inventa", () => {
  assert.equal(parseRefImpact(null), null);
  assert.equal(parseRefImpact({ status: "ok", steps: [] }), null);
  const r = parseRefImpact({
    status: "ok",
    steps: [
      { step_id: "BAD ID", verdict: "conserva", refs: [] },
      { step_id: "f1", verdict: "inventado", refs: [] },
      { step_id: "f2", verdict: "conserva", refs: [{ status: "conserva", c_mm: "x" }, { status: "raro" }] },
    ],
  });
  assert.ok(r);
  assert.deepEqual(r.steps.map((s) => s.step_id), ["f2"]);
  assert.equal(r.steps[0].refs.length, 1);
  assert.equal(r.steps[0].refs[0].c_mm, undefined);
  const nc = parseRefImpact({ status: "not_computed", motivo: "cadquery no disponible" });
  assert.ok(nc && nc.status === "not_computed" && nc.motivo === "cadquery no disponible");
});

// ── Contexto del visor ───────────────────────────────────────────────────────────
check("vista: direcciones unitarias y números finitos", () => {
  const v = cameraView([100, -80, 60], [-2, 0, 0], [0, 0, 5], true, [0, 0, 0]);
  assert.ok(v);
  assert.deepEqual(v.direction, [-1, 0, 0]);
  assert.deepEqual(v.up, [0, 0, 1]);
  assert.equal(v.projection, "orthographic");
  assert.equal(cameraView([NaN, 0, 0], [0, 0, 1], [0, 1, 0], false), null);
  assert.equal(cameraView([0, 0, 0], [0, 0, 0], [0, 1, 0], false), null);
});
check("selección: selector o huella, sin índices", () => {
  assert.deepEqual(selectionRef({ selector: 'faces(">Z")' }), { selector: 'faces(">Z")' });
  const fp = selectionRef({ fp: { kind: "edge", geom: "LINE", index: 3, face_index: 2, center: [0, 0, 0] } });
  assert.ok(fp && "fp" in fp);
  assert.equal("index" in fp.fp, false);
  assert.equal("face_index" in fp.fp, false);
  assert.equal(selectionRef({ index: 3 }), null);
});
check("contexto: nada que adjuntar ⇒ null; con selección y vista, ambas", () => {
  assert.equal(cadContext("d1", 3, [], null), null);
  const v = cameraView([1, 2, 3], [0, 0, -1], [0, 1, 0], false);
  const c = cadContext("d1", 3, [{ step_id: "f1", kind: "face", ref: { selector: 'faces(">Z")' }, label: "x".repeat(90) }], v);
  assert.ok(c && c.selection && c.view);
  assert.equal(c.selection[0].label.length, 60);
  assert.equal(c.rev, 3);
});

// ── Boceto desde contornos ───────────────────────────────────────────────────────
const square = (s: number) => ({
  kind: "path",
  start: [0, 0],
  segments: [{ kind: "line", to: [s, 0] }, { kind: "line", to: [s, s] }, { kind: "line", to: [0, s] }, { kind: "line", to: [0, 0] }],
  closed: true,
});
check("boceto: sin entidades de trazo se reconstruye desde los contornos", () => {
  const step = { op: "sketch", contours: [square(14), { kind: "circle", center: [7, 7], radius: 2 }], entities: [{ id: "p1", kind: "point", p: [5, 5] }] };
  assert.ok(needsRebuild(step, sketchFromStep(step)));
  const m = sketchFromContours(step);
  assert.ok(m);
  assert.equal(m.entities.filter((e) => e.kind === "line").length, 4);
  assert.equal(m.entities.filter((e) => e.kind === "circle").length, 1);
  assert.ok(m.entities.some((e) => e.id === "p1"));
  assert.ok(m.constraints.some((c) => c.kind === "coincident"));
  // Y vuelve a dar los mismos contornos: abrir y finalizar no pierde geometría.
  const out = sketchContours(m);
  assert.equal(out.problems.length, 0);
  assert.equal(out.contours.length, 2);
  const path = out.contours.find((c) => c.kind === "path");
  assert.ok(path && path.kind === "path");
  const xs = [path.start[0], ...path.segments.map((s) => s.to[0])];
  assert.equal(Math.max(...xs), 14);
});
check("boceto: con entidades de trazo no se toca; un contorno ilegible no inventa nada", () => {
  const ok = { op: "sketch", contours: [square(10)], entities: [{ id: "l1", kind: "line", a: [0, 0], b: [10, 0] }] };
  assert.equal(needsRebuild(ok, sketchFromStep(ok)), false);
  assert.equal(sketchFromContours({ op: "sketch", contours: [{ kind: "path", start: [0, 0], segments: [{ kind: "zigzag", to: [1, 1] }] }] }), null);
});

console.log(`cad-quo: OK (${n} comprobaciones)`);
