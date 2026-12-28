// Adjunto del CFD con una caja de forma (MD-6): el parámetro que se pide y las filas de la tabla.
import assert from "node:assert/strict";
import { adjointParameters, gradientRows } from "../../src/lib/cfdAdjoint";

assert.deepEqual(adjointParameters([{ name: "flap", kind: "droop" }, { name: "caja", kind: "ffd" }, { name: "vieja" }]).map((p) => p.id),
  ["alpha", "mach", "deformations.0.amplitude", "deformations.1.amplitudes", "deformations.2.amplitude"]);

const box = Array.from({ length: 24 }, (_, i) => (i % 2 ? -i : i));
const { rows, hidden } = gradientRows(
  { alpha: { value: 0.1, unit: "1/deg", method: "adjunto" }, "deformations.1.amplitudes": { value: box, unit: "1/m", method: "adjunto" } },
  { alpha: { value: 2, unit: "deg" }, "deformations.1.amplitudes": { value: box.map((v) => v / 1000), unit: "m" } });
assert.equal(hidden, 12);
assert.deepEqual([rows.length, rows[0].index, rows[0].value, rows[1].index, rows[1].value, rows[1].gradient], [13, null, 2, 23, -0.023, -23]);
assert.deepEqual(gradientRows({ mach: { value: 1, unit: "1", method: "x" } }, {}).rows[0].value, null);
console.log("cfd-adjoint-shape: OK");
