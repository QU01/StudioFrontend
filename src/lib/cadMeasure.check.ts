// Comprobaciones de `cadMeasure.ts` (CV-5). Sin framework: `node:assert/strict`. Lo compila y corre
// `scripts/check-cad-measure.sh`. Imprime `cad-measure: OK (N comprobaciones)`.

import assert from "node:assert/strict";
import { formatMeasure, measure, type MeasureFp } from "./cadMeasure";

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
const close = (a: number, b: number, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

const top: MeasureFp = { kind: "face", geom: "PLANE", center: [0, 0, 10], dir: [0, 0, 1], size: 2400 };
const bottom: MeasureFp = { kind: "face", geom: "PLANE", center: [5, 3, 0], dir: [0, 0, -1], size: 2400 };
const side: MeasureFp = { kind: "face", geom: "PLANE", center: [30, 0, 5], dir: [1, 0, 0], size: 400 };
const slanted: MeasureFp = { kind: "face", geom: "PLANE", center: [0, 0, 0], dir: [Math.SQRT1_2, 0, Math.SQRT1_2], size: 1 };
const hole: MeasureFp = { kind: "face", geom: "CYLINDER", center: [0, 0, 5], dir: [0, 0, 1], size: 188.5, radius: 3 };
const arc: MeasureFp = { kind: "edge", geom: "CIRCLE", center: [1, 2, 10], dir: [0, 0, 1], size: 18.85, radius: 3 };
const lineX: MeasureFp = { kind: "edge", geom: "LINE", center: [0, 20, 10], dir: [1, 0, 0], size: 60 };
const lineX2: MeasureFp = { kind: "edge", geom: "LINE", center: [7, 20, 0], dir: [-1, 0, 0], size: 60 };
const lineY: MeasureFp = { kind: "edge", geom: "LINE", center: [30, 0, 10], dir: [0, 1, 0], size: 40 };
const v1: MeasureFp = { kind: "vertex", geom: "POINT", center: [30, 20, 10], size: 0 };
const v2: MeasureFp = { kind: "vertex", geom: "POINT", center: [-30, -20, 0], size: 0 };

check("una cara: área exacta", () => {
  const r = measure([top]);
  assert.equal(r[0].kind, "area");
  close(r[0].value, 2400);
  assert.ok(r[0].exact);
});
check("un cilindro y un arco: radio y diámetro exactos", () => {
  for (const f of [hole, arc]) {
    const r = measure([f]);
    close(r.find((x) => x.kind === "radius")!.value, 3);
    close(r.find((x) => x.kind === "diameter")!.value, 6);
  }
});
check("vértice: posición", () => {
  const r = measure([v1]);
  assert.deepEqual(r[0].vector, [30, 20, 10]);
  assert.equal(formatMeasure(r[0]), "(30, 20, 10) mm");
});
check("vértice–vértice: distancia exacta", () => {
  const r = measure([v1, v2]);
  close(r[0].value, Math.hypot(60, 40, 10));
  assert.ok(r[0].exact && r[0].kind === "distance");
});
check("planos paralelos (sentidos opuestos): distancia entre planos, no entre centros", () => {
  const r = measure([top, bottom]);
  close(r[0].value, 10);
  assert.ok(r[0].exact);
});
check("planos perpendiculares y a 45°: ángulo", () => {
  close(measure([top, side])[0].value, 90);
  close(measure([top, slanted])[0].value, 45, 1e-9);
});
check("vértice–plano y plano–vértice dan lo mismo", () => {
  close(measure([v2, top])[0].value, 10);
  close(measure([top, v2])[0].value, 10);
});
check("rectas paralelas: distancia entre rectas; perpendiculares: ángulo + centros inexacto", () => {
  const r = measure([lineX, lineX2]);
  close(r[0].value, 10);
  const q = measure([lineX, lineY]);
  close(q[0].value, 90);
  assert.equal(q[1].kind, "distance_centers");
  assert.equal(q[1].exact, false);
});
check("recta–plano paralelos: distancia; vértice–recta: distancia a la recta", () => {
  close(measure([lineX, bottom])[0].value, 10);
  close(measure([v2, lineY])[0].value, Math.hypot(60, 10));
});
check("par sin regla exacta: distancia entre centros marcada como no exacta", () => {
  const r = measure([hole, arc]);
  assert.equal(r[0].kind, "distance_centers");
  assert.equal(r[0].exact, false);
  close(r[0].value, Math.hypot(1, 2, 5));
});
check("formato", () => {
  assert.equal(formatMeasure({ kind: "angle", value: 44.999999, exact: true }), "45°");
  assert.equal(formatMeasure({ kind: "area", value: 2400, exact: true }), "2400 mm²");
});

console.log(`cad-measure: OK (${n} comprobaciones)`);
