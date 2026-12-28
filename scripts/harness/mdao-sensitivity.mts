// Sensibilidades (MD-5/MD-8): lo que se propone, la lectura de las derivadas, los textos y que el resultado se pinta.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SensitivityResult } from "../../src/components/cad/mdao/SensitivityPanel";
import { LocaleProvider } from "../../src/lib/i18n";
import { mdaoSensitivityEn, mdaoSensitivityEs } from "../../src/lib/i18n/mdaoSensitivity";
import { defaults, directionName, functionValue, holdLift, resultNotes, rows, suggestSource, type SensJob, type SensResult, type SensSource } from "../../src/lib/mdaoSensitivity";

const E = "fem.materials.0.material.E";
const item = (id: string, kind: string, unit: string, name: string | null = null) => ({ id, kind, unit, name });
const fn = (id: string, kind: string, unit: string, blocked: string | null = null) => ({ ...item(id, kind, unit), value: 1, blocked });
const source = (id: string, kind: SensSource["kind"], extra: Partial<SensSource> = {}): SensSource => ({
  id, kind, title: id, created_at: null, cfd_run_id: null, cfd_mesh_run_id: null, fem_run_id: `f-${id}`, fem_mesh_run_id: `m-${id}`, blocked: null, notes: [], batch: false, functions: [], parameters: [], ...extra,
});
const loop = source("ae", "coupled", {
  cfd_run_id: "cn-1", functions: [fn("cl", "cl", "1"), fn("cd", "cd", "1"), fn("stress", "stress", "Pa"), fn("mass", "mass", "kg")],
  parameters: [item("alpha", "alpha", "deg"), item("mach", "mach", "1"), item(E, "young", "Pa", "PA12"), { ...item("shape.0.amplitudes", "shape", "m", "ala"), count: 12 }],
});
const modal = source("mo", "modal", { functions: [fn("frequency_1", "frequency", "Hz"), fn("frequency_2", "frequency", "Hz", "es el último"), fn("mass", "mass", "kg")] });

// Se parte de lo que casi siempre se pregunta, sin lo que no se puede calcular.
assert.deepEqual(defaults(loop), { source_id: "ae", functions: ["cl", "cd", "stress"], parameters: ["alpha", E, "shape.0.amplitudes"], hold_lift: false });
assert.deepEqual(defaults(modal).functions, ["frequency_1"]);
assert.deepEqual(defaults(undefined).functions, []);
const held = holdLift(defaults(loop), true);
assert.deepEqual([held.functions, held.parameters, held.hold_lift], [["cd", "stress"], [E, "shape.0.amplitudes"], true]);
assert.equal(suggestSource([source("roto", "coupled", { blocked: "x" }), modal, loop], "cn-1")?.id, "ae");
assert.equal(suggestSource([loop, modal], undefined, "m-mo")?.id, "mo");
assert.equal(suggestSource([source("roto", "coupled", { blocked: "x" }), modal])?.id, "mo");

// Derivadas en SI → unidades de taller y una frase: dCL/dα = 0,1/°; dσ/dE; carga; forma en mm.
const amplitudes = Array.from({ length: 12 }, (_, j) => (j === 3 ? -5e8 : j * 1e6));
const result: SensResult = {
  functions: [
    { ...item("cl", "cl", "1"), value: 0.4, actual: null, residual: 1e-9, gradients: { alpha: 0.1, [E]: 0, "loads.0.scale": 0, "shape.0.amplitudes": amplitudes.map(() => 0) } },
    { ...item("stress", "stress", "Pa"), value: 1e7, actual: 9.5e6, residual: 1e-9, gradients: { alpha: 2e6, [E]: -1e-3, "loads.0.scale": 5e6, "shape.0.amplitudes": amplitudes } },
  ],
  parameters: [
    { ...item("alpha", "alpha", "deg"), value: 2 },
    { ...item(E, "young", "Pa", "PA12"), value: 2e9 },
    { ...item("loads.0.scale", "load", "1", "zmax"), value: 1 },
    { ...item("shape.0.amplitudes", "shape", "m", "ala"), value: amplitudes.map(() => 0.002), points: amplitudes.map((_, j) => ({ position: [j, 0, 0], direction: [0, 0, 1] })) },
  ],
  frozen: ["limiter"], hold_lift: false, seconds: 12,
};
const [cl, stress] = result.functions.map((f) => rows(f, result, 4));
assert.deepEqual([cl.rows[0].value, cl.rows[0].derivative, cl.rows[0].change], ["2°", "+0.1 /°", { text: "+0.1", percent: "+25" }]);
assert.equal(cl.rows[1].change, null);
assert.deepEqual([stress.rows[1].value, stress.rows[1].derivative, stress.rows[1].change?.text], ["2 GPa", "-1 MPa/GPa", "-0.02 MPa"]);
assert.deepEqual([stress.rows[2].value, stress.rows[2].derivative, stress.rows[2].change], ["× 1", "+0.05 MPa/%", { text: "+0.5 MPa", percent: "+5" }]);
// De la forma, los puntos que más mueven, con su signo; el resto se cuenta.
assert.deepEqual(stress.rows.slice(3).map((r) => r.point?.index), [3, 11, 10, 9]);
assert.deepEqual([stress.rows[3].derivative, stress.rows[3].change, stress.hidden], ["-0.5 MPa/mm", { text: "-0.5 MPa", percent: "-5" }, 8]);
// Una gravedad negativa que crece un 10 % se hace más negativa.
const g = { ...result, parameters: [{ ...item("gravity.2", "gravity", "m/s2", "z"), value: -10 }] };
assert.equal(rows({ ...result.functions[1], gradients: { "gravity.2": -1e6 } }, g).rows[0].change?.text, "+1 MPa");
assert.ok(!rows(result.functions[0], { ...result, hold_lift: true }).rows.some((r) => r.param.kind === "alpha"));
assert.deepEqual([functionValue("m", 0.01514), functionValue("1", null), directionName([0, -1, 0]), directionName([0.6, 0.8, 0])], ["15.14 mm", "—", "−y", "(0.6; 0.8; 0)"]);

const from = { ...loop, notes: [{ code: "first_order" }, { code: "low_convergence", value: 5 }] };
const job: SensJob = { job_id: "sj-1", status: "done", title: "Ala", created_at: "2026-12-23T10:00:00Z", source: from, request: defaults(loop), error: null, result };
assert.deepEqual(resultNotes(job).map((n) => n.code), ["first_order", "limiter", "mesh_fixed", "stress_smoothed"]);

// Los dos idiomas tienen todas las claves que usa el panel, también las que se componen con el tipo.
const lookup = (dict: unknown, path: string) => path.split(".").reduce<unknown>((d, k) => (d as Record<string, unknown> | undefined)?.[k], dict);
const code = readFileSync(new URL("../../src/components/cad/mdao/SensitivityPanel.tsx", import.meta.url), "utf8");
const keys = [...code.matchAll(/["`]mdao\.sens\.([\w.]+)["`]/g)].map((m) => m[1]);
assert.ok(keys.length > 25);
const backend = readFileSync(new URL("../../../backend/app/services/coupling/sensitivity_jobs.py", import.meta.url), "utf8");
const labels = [...backend.slice(backend.indexOf("LABELS = {"), backend.indexOf("_starting =")).matchAll(/"([a-z_]+)": "/g)].map((m) => m[1]);
const measured = ["cl", "cd", "cm_pitch", "deflection", "stress", "mass", "compliance", "frequency"];
keys.push(...labels.flatMap((k) => (measured.includes(k) ? [`fn.${k}`] : [`param.${k}`, `step.${k}`])));
keys.push(...["conditions", "material", "loads", "shape", "colParam", "colValue", "colDerivative", "colReading"]);
keys.push(...["queued", "running", "done", "cancelled", "interrupted", "error"].map((s) => `status.${s}`));
keys.push(...[...backend.matchAll(/"code": "(low_convergence|first_order|air_fixed)"/g)].map((m) => `note.${m[1]}`), ...["limiter", "turbulence", "mesh_fixed", "stress_smoothed"].map((n) => `note.${n}`));
for (const dict of [mdaoSensitivityEn, mdaoSensitivityEs]) for (const k of keys) assert.equal(typeof lookup(dict, k), "string", k);

const paint = (j: SensJob) => renderToStaticMarkup(createElement(LocaleProvider, null, createElement(SensitivityResult, { job: j, busy: false, onStop: () => {} })));
const html = paint(job).replace(/(\d),(\d)/g, "$1.$2"); // la coma decimal depende del idioma
assert.ok(html.includes("+0.1 /°") && html.includes("-0.5 MPa/mm"));
for (const status of ["running", "error"] as const) paint({ ...job, status, result: undefined, error: status === "error" ? { code: "x", message: "se rompió" } : null });
console.log("mdao-sensitivity: OK");
