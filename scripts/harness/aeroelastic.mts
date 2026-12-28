// Lazo aeroelástico (MD-7): la partida que se propone, el emparejado de piezas y el avance.
import assert from "node:assert/strict";
import { canLaunch, progress, solidDefaults, solidsFor, suggest, type AeroFluid, type AeroJob, type AeroSolid } from "../../src/lib/aeroelastic";

const fluid = (run_id: string, geometry: string, extra: Partial<AeroFluid> = {}): AeroFluid => ({ run_id, geometry, title: null, mesh_run_id: `m-${run_id}`, started_at: null, physics: "euler", mach: 0.3, alpha_deg: 2.00001, order: 2, alpha_free: true, cl: 0.4, ...extra });
const solid = (run_id: string, geometry: string, groups: [string, string][]): AeroSolid => ({ run_id, geometry, started_at: null, elements: 1, groups: groups.map(([name, type]) => ({ name, type })) });
const wing = solid("s-ala", "C:\\ws\\ala.step", [["banda", "fixed"], ["piel", "load"]]);
const options = { fluids: [fluid("otra", "C:/ws/x59.step"), fluid("ala", "C:/ws/ALA.step")], solids: [solid("s-base", "C:/ws/base.step", [["a", "group"]]), wing] };

// La primera corrida no tiene sólido de su pieza: se propone la que sí. Las barras y mayúsculas de Windows dan igual.
const r = suggest(options);
assert.deepEqual([r.cfd_run_id, r.fem_mesh_run_id, r.wet_group, r.fixed_groups, r.alpha_deg, r.order], ["ala", "s-ala", "piel", ["banda"], 2, 2]);
assert.equal(canLaunch(r), true);
assert.equal(canLaunch({ ...r, fixed_groups: [] }), false);
assert.equal(canLaunch({ ...r, fixed_groups: ["piel"] }), false);
// Desde el estudio: con la malla del aire o con la del sólido se llega a la misma pareja.
assert.equal(suggest(options, undefined, "m-ala").cfd_run_id, "ala");
assert.deepEqual([suggest(options, undefined, "s-ala").cfd_run_id, suggest(options, undefined, "s-ala").fem_mesh_run_id], ["ala", "s-ala"]);
assert.deepEqual(solidsFor(options.fluids[1], options.solids).map((p) => [p.solid.run_id, p.same]), [["s-ala", true], ["s-base", false]]);
assert.deepEqual(solidDefaults(options.solids[0]), { fem_mesh_run_id: "s-base", wet_group: "a", fixed_groups: [] });
assert.equal(canLaunch(suggest({ fluids: [], solids: [] })), false);

const job = (residuals: number[], status: AeroJob["status"] = "running") => ({ status, request: { tolerance: 1e-3 }, laps: residuals.map((residual, k) => ({ k, residual })) }) as unknown as AeroJob;
assert.deepEqual([progress(job([])), progress(job([1])), progress(job([1, 1e-9])), progress(job([1], "converged"))], [0, -0, 0.97, 1].map((v) => v + 0));
assert.ok(Math.abs(progress(job([1, 0.0316])) - 0.5) < 0.01);
console.log("aeroelastic: OK");
