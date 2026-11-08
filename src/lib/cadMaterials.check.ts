// Harness ejecutable de `lib/cadMaterials.ts` (materiales por sólido del editor CAD).
//
// Sin framework de tests: aserciones con `node:assert/strict`. Lo compila
// `scripts/check-cad-materials.sh` con `tsc` a un directorio temporal y lo corre con `node`;
// NO se importa desde la app. Imprime `cad-materials: OK` al final.

import assert from "node:assert/strict";
import {
  EMPTY_MATERIALS,
  STANDARD_GRAVITY,
  assignMaterial,
  formatMass,
  formatVolume,
  massSummary,
  materialColor,
  normalizeMaterials,
  pruneMaterials,
  setDefaultMaterial,
  solidColors,
  solidMaterialId,
  symmetricEigenvalues,
  type CadSolidInfo,
  type MaterialLike,
} from "./cadMaterials";

const close = (a: number, b: number, rel = 1e-9) =>
  assert.ok(Math.abs(a - b) <= rel * Math.max(1, Math.abs(b)), `${a} ≠ ${b}`);

const LIB: MaterialLike[] = [
  { id: "aluminum_6061_t6", name: "Aluminio 6061-T6", density: 2700, category: "metal" },
  { id: "structural_steel", name: "Acero", density: 7850, category: "metal" },
  { id: "mi_resina", name: "Resina propia", density: 1200, category: "custom" },
];

/** Caja a×b×c (mm) centrada en `com`: volumen e inercia con densidad 1 (mm⁵). */
function box(index: number, key: string, a: number, b: number, c: number, com: [number, number, number]): CadSolidInfo {
  const v = a * b * c;
  return {
    index, key, name: key.startsWith("solido-") ? null : key, volume_mm3: v, center_of_mass: com,
    inertia_mm5: [[(v * (b * b + c * c)) / 12, 0, 0], [0, (v * (a * a + c * c)) / 12, 0], [0, 0, (v * (a * a + b * b)) / 12]],
  };
}

// ── Asignaciones ─────────────────────────────────────────────────────────────
let m = normalizeMaterials(undefined);
assert.deepEqual(m, EMPTY_MATERIALS);
m = setDefaultMaterial(m, "aluminum_6061_t6");
m = assignMaterial(m, "Eje", "structural_steel");
assert.equal(solidMaterialId(m, "Eje"), "structural_steel");
assert.equal(solidMaterialId(m, "solido-2"), "aluminum_6061_t6");
assert.equal(solidMaterialId(assignMaterial(m, "Eje", null), "Eje"), "aluminum_6061_t6");
assert.deepEqual(normalizeMaterials({ default: 3, by_solid: { a: "x", b: 4 } }), { default: null, by_solid: { a: "x" } });
assert.deepEqual(pruneMaterials(m, [box(0, "solido-1", 1, 1, 1, [0, 0, 0])]).by_solid, {});

// ── Colores ─────────────────────────────────────────────────────────────────
const steel = materialColor("structural_steel");
const custom = materialColor("mi_resina", LIB);
assert.equal(steel.length, 3);
assert.deepEqual(custom, materialColor("mi_resina", LIB), "el color de un material propio es estable");
assert.notDeepEqual(custom, steel);
assert.ok([...custom].every((x) => x >= 0 && x <= 1));
const cols = solidColors([box(0, "Eje", 1, 1, 1, [0, 0, 0]), box(1, "solido-2", 1, 1, 1, [0, 0, 0])], { default: null, by_solid: { Eje: "structural_steel" } }, LIB);
assert.deepEqual(cols, [steel, null]);

// ── Masa, peso, c.d.m. e inercia ─────────────────────────────────────────────
// Dos cajas 10×20×30 mm: una de acero en el origen y otra de aluminio en x = 100 mm.
const solids = [box(0, "Base", 10, 20, 30, [0, 0, 0]), box(1, "solido-2", 10, 20, 30, [100, 0, 0]), box(2, "solido-3", 5, 5, 5, [0, 50, 0])];
const mats = { default: null, by_solid: { Base: "structural_steel", "solido-2": "aluminum_6061_t6" } };
const sum = massSummary(solids, mats, LIB);
const mSteel = 7850 * 6000e-9;
const mAl = 2700 * 6000e-9;
close(sum.rows[0].massKg as number, mSteel);
close(sum.rows[1].weightN as number, mAl * STANDARD_GRAVITY);
assert.equal(sum.rows[2].massKg, null);
assert.equal(sum.unassigned, 1);
close(sum.totalMassKg, mSteel + mAl);
close(sum.totalVolumeMm3, 6000 * 2 + 125);
const xc = (mAl * 100) / (mSteel + mAl);
close((sum.centerOfMassMm as number[])[0], xc);
close((sum.centerOfMassMm as number[])[1], 0);
// Izz del conjunto: las propias + Steiner con las distancias en x al c.d.m.
const izzOwn = (mSteel + mAl) * (10 * 10 + 20 * 20) * 1e-6 / 12;
const izz = izzOwn + mSteel * (xc * 1e-3) ** 2 + mAl * ((100 - xc) * 1e-3) ** 2;
close((sum.inertiaKgM2 as number[][])[2][2], izz);
close((sum.inertiaKgM2 as number[][])[0][0], (mSteel + mAl) * (20 * 20 + 30 * 30) * 1e-6 / 12);
// Sin términos cruzados (las cajas están alineadas con los ejes y el desplazamiento es en x).
close((sum.inertiaKgM2 as number[][])[0][1], 0);
assert.ok(sum.principalKgM2 && sum.principalKgM2[2] >= sum.principalKgM2[0]);

// Material desconocido (propio borrado): no suma y se marca.
const unknown = massSummary([box(0, "A", 1, 1, 1, [0, 0, 0])], { default: "borrado", by_solid: {} }, LIB);
assert.equal(unknown.rows[0].unknownMaterial, true);
assert.equal(unknown.totalMassKg, 0);
assert.equal(unknown.centerOfMassMm, null);

// Ruido de coma flotante en el c.d.m. ⇒ 0 exacto.
const noisy = massSummary(
  [{ ...box(0, "A", 10, 10, 10, [0, 1e-16, 5]), bbox: { min: [-5, -5, 0], max: [5, 5, 10] } }],
  { default: "structural_steel", by_solid: {} },
  LIB,
);
assert.deepEqual(noisy.centerOfMassMm, [0, 0, 5]);

// ── Autovalores ───────────────────────────────────────────────────────────────
const ev = symmetricEigenvalues([[2, 1, 0], [1, 2, 0], [0, 0, 5]]);
close(ev[0], 1); close(ev[1], 3); close(ev[2], 5);

// ── Formatos ─────────────────────────────────────────────────────────────────
assert.equal(formatMass(0.0471), "47.1 g");
assert.equal(formatMass(12.5), "12.5 kg");
assert.equal(formatMass(2500), "2.5 t");
assert.equal(formatVolume(6000), "6 cm³");
assert.equal(formatVolume(512), "512 mm³");

console.log("cad-materials: OK");
