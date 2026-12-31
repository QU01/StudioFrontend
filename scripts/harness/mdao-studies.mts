// Interfaz manual del MDAO: pasos, cifras, comprobaciones antes de lanzar, tabla de sensibilidades e informe.
import assert from "node:assert/strict";
import type { AeroOptions, AeroRequest } from "../../src/lib/aeroelastic";
import type { SensJob } from "../../src/lib/mdaoSensitivity";
import type { ShapeRequest, ShapeStart } from "../../src/lib/mdaoShape";
import { aeroChecks, around, canStart, cellJob, closing, duration, gradientSeconds, markdown, num, percent, shapeChecks, STEPS } from "../../src/lib/mdaoStudies";
import { mdaoStudyEn, mdaoStudyEs } from "../../src/lib/i18n/mdaoStudy";

// Pasos: acoplar no pasa por problema ni método.
assert.deepEqual([around("aero", "model").next, around("aero", "model").prev, around("shape", "coupling").next, around("aero", "coupling").next, around("shape", "result").next], ["coupling", null, "method", "review", null]);
for (const s of STEPS.shape) assert.ok(mdaoStudyEs.steps[s].name && mdaoStudyEn.steps[s].name);

assert.deepEqual([num(0.04761, 5, "es"), num(-1.5, 1, "en"), num(null, 2, "es"), num(NaN, 2, "es")], ["0,04761", "−1.5", "—", "—"]);
assert.deepEqual([percent(0.5334, 0.502, "es"), percent(1, 1, "es"), percent(0, 1, "es"), percent(1, 1.0002, "es"), percent(1, 2, "en")], ["−5,89 %", "0,00 %", "—", "+0,020 %", "+100.0 %"]);
assert.deepEqual([duration(12, "es"), duration(587, "es"), duration(3600, "es"), duration(8280, "es"), duration(50400, "es"), duration(null, "es")], ["12 s", "10 min", "1 h", "2,3 h", "14 h", "—"]);

// Comprobaciones: otra pieza avisa, falta de apoyos o un lazo en marcha lo impiden.
const fluid = { run_id: "cn", geometry: "a.step", title: null, mesh_run_id: "m", started_at: null, physics: "euler", mach: 0.3, alpha_deg: 2, order: 1 as const, alpha_free: true, cl: 0.4 };
const solid = (run_id: string, geometry: string) => ({ run_id, geometry, started_at: null, elements: 1, groups: [{ name: "piel", type: "load" }, { name: "banda", type: "fixed" }] });
const options: AeroOptions = { fluids: [fluid], solids: [solid("igual", "a.step"), solid("otra", "b.step")] };
const req: AeroRequest = { title: "t", cfd_run_id: "cn", fem_mesh_run_id: "igual", wet_group: "piel", fixed_groups: ["banda"], material: "x", alpha_deg: 2, order: 1, cpu: false, tolerance: 1e-3 };
const levels = (r: AeroRequest, busy = false) => Object.fromEntries(aeroChecks(r, options, busy).map((c) => [c.id, c.level]));
assert.deepEqual(levels(req), { pair: "ok", fixed: "ok", order: "warn", free: "ok" });
assert.equal(canStart(aeroChecks(req, options, false)), true);
assert.equal(levels({ ...req, fem_mesh_run_id: "otra", order: 2 }).pair, "warn");
assert.equal(levels({ ...req, fixed_groups: [] }).fixed, "stop");
assert.equal(canStart(aeroChecks(req, options, true)), false);
const start = { job_id: "aj", order: 2, min_safety_factor: 3.5 } as ShapeStart;
const shape = { title: "t", start_job_id: "aj", objective: "cd", stress: "yield", max_move_mm: 5, steps: 3, points: [2, 3, 2], direction: "z" } as ShapeRequest;
assert.deepEqual(shapeChecks(shape, start, false).map((c) => c.level), ["ok", "ok", "ok", "warn", "ok"]);
assert.equal(canStart(shapeChecks(shape, undefined, false)), false);
// Cada nivel que puede salir tiene su texto en los dos idiomas.
for (const c of [...aeroChecks(req, options, true), ...shapeChecks(shape, undefined, true), ...shapeChecks(shape, start, false), ...aeroChecks({ ...req, fixed_groups: [] }, options, false)])
  assert.ok(mdaoStudyEs.check[c.id][c.level] && mdaoStudyEn.check[c.id][c.level], `${c.id}.${c.level}`);

assert.deepEqual([closing(1, 1e-3), closing(1e-3, 1e-3), closing(1e-9, 1e-3), closing(0, 1e-3)].map((v) => Math.abs(v)), [0, 1, 1, 1]);

const study = (kind: string, state: string, seconds: number | null, functions: number) => ({ kind, id: "", title: null, state, raw_state: "", created_at: "", seconds, data: { functions } }) as never;
assert.equal(gradientSeconds([study("aero", "done", 900, 0), study("sens", "running", null, 1), study("sens", "done", 900, 2)]), 450);
assert.equal(gradientSeconds([]), null);

// Una casilla sale del cálculo más reciente de ese lazo; a CL fijo no cuenta.
const job = (job_id: string, source_id: string, hold_lift = false, gradients = { alpha: 1 }) => ({ job_id, request: { source_id, hold_lift, functions: ["cl"], parameters: [] }, result: { functions: [{ id: "cl", gradients }] } }) as unknown as SensJob;
const jobs = [job("fijo", "ae-1", true), job("nuevo", "ae-1"), job("viejo", "ae-1"), job("ajeno", "ae-2")];
assert.equal(cellJob(jobs, "ae-1", "cl", "alpha")?.job_id, "nuevo");
assert.equal(cellJob(jobs, "ae-1", "cl", "mach"), null);
assert.equal(cellJob(jobs, "ae-1", "cd", "alpha"), null);

const md = markdown("Ala", [["Flecha", "26 mm"]], { head: ["", "A"], rows: [["a|b", "1"]] }, ["una\nnota"]);
assert.ok(md.includes("| a\\|b | 1 |") && md.includes("|  | A |\n| --- | --- |") && md.includes("> una nota"));
console.log("mdao-studies: OK");
