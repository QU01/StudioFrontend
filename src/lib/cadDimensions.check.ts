// Harness ejecutable de `lib/cadDimensions.ts` (cotas del dibujo libre del editor CAD).
//
// Sin framework de tests: aserciones con `node:assert/strict`. Lo compila
// `scripts/check-cad-dimensions.sh` con `tsc` a un directorio temporal y lo corre con `node`;
// NO se importa desde la app. Imprime `cad-dimensions: OK` al final.

import assert from "node:assert/strict";
import { circleContour, contourFromStep, contourStepFields, rectContour, sampleContour, signedArea, type Contour, type Dim, type Pt } from "./cadDraw";
import { ORIGIN, contourPoints, dimSatisfied, measureDim, pruneDims, reverseContour, segEnds, segRadius, solveDims } from "./cadDimensions";

const close = (a: number, b: number, tol = 1e-5) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);
const closePts = (a: Pt[], b: Pt[]) => {
  assert.equal(a.length, b.length);
  a.forEach((p, i) => { close(p[0], b[i][0]); close(p[1], b[i][1]); });
};
const solved = (c: Contour, dims: Dim[]): Contour => {
  const r = solveDims(c, dims);
  assert.ok("contour" in r, `sin solución: ${JSON.stringify(r)}`);
  return r.contour;
};

// 1. Numeración: el `to` que cierra en `start` no cuenta; los controles van antes de su `to`.
const rect = rectContour([0, 0], [20, 10])!;
assert.equal(contourPoints(rect).length, 4);
assert.deepEqual(segEnds(rect), [[0, 1], [1, 2], [2, 3], [3, 0]]);
const circ = circleContour([0, 0], [10, 0])!;
assert.equal(contourPoints(circ).length, 4); // start, through₁, to₁, through₂ (el to₂ es start)
assert.deepEqual(segEnds(circ), [[0, 2], [2, 0]]);

// 2. Rectángulo: la anchura crece desde el primer vértice y sigue siendo un rectángulo.
const wide = solved(rect, [{ kind: "distance", refs: [0, 1], value: 40 }]);
closePts(contourPoints(wide), [[0, 0], [40, 0], [40, 10], [0, 10]]);
assert.equal(wide.segs[3].to, wide.start);

// 3. Dos cotas a la vez (anchura horizontal y altura vertical).
const both = solved(rect, [
  { kind: "horizontal", refs: [0, 1], value: 40 },
  { kind: "vertical", refs: [1, 2], value: 25 },
]);
closePts(contourPoints(both), [[0, 0], [40, 0], [40, 25], [0, 25]]);
assert.ok(both.dims!.every((d) => dimSatisfied(both, d)));

// 4. Cuadrado girado: las esquinas siguen en ángulo recto al cambiar un lado.
const diamond: Contour = { start: [0, 0], segs: ([[10, 10], [0, 20], [-10, 10], [0, 0]] as Pt[]).map((to) => ({ kind: "line" as const, to })) };
const bigger = solved(diamond, [{ kind: "distance", refs: [0, 1], value: 20 }]);
for (const [i, j] of [[0, 1], [1, 2], [2, 3], [3, 0]]) {
  const d: Dim = { kind: "angle", refs: [i, j], value: 90 };
  close(measureDim(bigger, d)!, 90, 1e-4);
}
close(measureDim(bigger, { kind: "distance", refs: [0, 1], value: 1 })!, 20);

// 5. Círculo: el radio de un arco arrastra al otro (misma circunferencia).
const r15 = solved(circ, [{ kind: "radius", refs: [0], value: 15 }]);
close(segRadius(r15, 0)!, 15);
close(segRadius(r15, 1)!, 15);

// 6. Ángulo en un vértice de un triángulo.
const tri: Contour = { start: [0, 0], segs: ([[10, 0], [0, 10], [0, 0]] as Pt[]).map((to) => ({ kind: "line" as const, to })) };
close(measureDim(tri, { kind: "angle", refs: [0, 2], value: 1 })!, 90);
const tri60 = solved(tri, [{ kind: "angle", refs: [0, 2], value: 60 }]);
close(measureDim(tri60, { kind: "angle", refs: [0, 2], value: 1 })!, 60, 1e-4);

// 7. Incompatibles: la distancia horizontal no puede superar a la distancia entre los mismos puntos.
const bad = solveDims(rect, [
  { kind: "distance", refs: [0, 1], value: 40 },
  { kind: "horizontal", refs: [0, 1], value: 50 },
]);
assert.deepEqual(bad, { error: "sobreacotado" });
// Sin las relaciones automáticas sí hay salida: la diagonal corta deja de ser un rectángulo.
const skew = solved(rect, [
  { kind: "distance", refs: [0, 1], value: 40 },
  { kind: "distance", refs: [0, 2], value: 30 },
]);
close(measureDim(skew, { kind: "distance", refs: [0, 2], value: 1 })!, 30);

// 8. Cota vertical 0: alinea dos puntos en horizontal.
const quad: Contour = { start: [0, 0], segs: ([[10, 0], [12, 7], [1, 5], [0, 0]] as Pt[]).map((to) => ({ kind: "line" as const, to })) };
const aligned = solved(quad, [{ kind: "vertical", refs: [2, 3], value: 0 }]);
close(contourPoints(aligned)[2][1], contourPoints(aligned)[3][1]);

// 9. Arco tangente: su radio se acota a través de su punto final.
const tan: Contour = { start: [0, 0], segs: [{ kind: "line", to: [20, 0] }, { kind: "tangent_arc", to: [20, 10] }, { kind: "line", to: [0, 10] }, { kind: "line", to: [0, 0] }] };
close(segRadius(tan, 1)!, 5);
const tan8 = solved(tan, [{ kind: "radius", refs: [1], value: 8 }]);
close(segRadius(tan8, 1)!, 8);

// 10. Cotas al origen (−1): situar el dibujo. Con la anchura acotada, el rectángulo se traslada entero.
const placed = solved(rect, [
  { kind: "horizontal", refs: [0, 1], value: 20 },
  { kind: "vertical", refs: [1, 2], value: 10 },
  { kind: "horizontal", refs: [ORIGIN, 0], value: 15 },
  { kind: "vertical", refs: [ORIGIN, 0], value: 5 },
]);
closePts(contourPoints(placed), [[15, 5], [35, 5], [35, 15], [15, 15]]);
const fromOrigin = solved(rect, [{ kind: "distance", refs: [ORIGIN, 2], value: 50 }]);
close(measureDim(fromOrigin, { kind: "distance", refs: [2, ORIGIN], value: 1 })!, 50);
assert.equal(pruneDims({ ...rect, dims: [{ kind: "radius", refs: [ORIGIN], value: 1 }] }).dims, undefined);

// 11. Cadena invertida (seguir dibujando desde el primer punto): misma forma, cotas renumeradas.
const chain: Contour = {
  start: [0, 0],
  segs: [
    { kind: "line", to: [20, 0] },
    { kind: "tangent_arc", to: [20, 10] },
    { kind: "spline", via: [[10, 14], [4, 12]], to: [0, 10] },
  ],
  dims: [
    { kind: "distance", refs: [0, 1], value: 20 },
    { kind: "radius", refs: [1], value: 5 },
    { kind: "vertical", refs: [ORIGIN, 3], value: 14 },
  ],
};
const rev = reverseContour(chain)!;
assert.deepEqual(rev.start, [0, 10]);
assert.deepEqual(rev.segs.map((s) => s.kind), ["spline", "arc", "line"]);
assert.deepEqual(rev.segs[0].via, [[4, 12], [10, 14]]);
closePts([rev.segs[1].through!], [[25, 5]]);
const sOld = sampleContour(chain)!;
const sNew = sampleContour(rev)!;
close(Math.abs(signedArea(sOld)), Math.abs(signedArea(sNew)), 1e-3);
for (const d of chain.dims!) close(measureDim(chain, d)!, measureDim(rev, rev.dims![chain.dims!.indexOf(d)])!);
assert.deepEqual(rev.dims!.map((d) => d.refs), [[6, 5], [1], [ORIGIN, 2]]);

// 12. Ida y vuelta por el paso del árbol, y poda de cotas que dejan de encajar.
const fields = contourStepFields(both);
assert.equal(fields.op, "polyline");
assert.deepEqual(fields.dimensions, both.dims);
const back = contourFromStep(fields)!;
assert.deepEqual(back.dims, both.dims);
closePts(contourPoints(back), contourPoints(both));
const profileFields = contourStepFields(r15);
assert.equal(profileFields.op, "profile");
assert.deepEqual(contourFromStep(profileFields)!.dims, r15.dims);
assert.deepEqual(contourFromStep(contourStepFields(placed))!.dims, placed.dims);
const trimmed = pruneDims({ ...back, segs: back.segs.slice(0, 1), dims: [...back.dims!, { kind: "radius", refs: [0], value: 3 }] });
assert.deepEqual(trimmed.dims, [{ kind: "horizontal", refs: [0, 1], value: 40 }]);
assert.equal(contourStepFields(rect).dimensions, undefined);

console.log("cad-dimensions: OK");
