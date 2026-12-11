import { defaultCaseForm, type CfdCaseForm, type LiveMonitor, type MeshZone, type NativeReport } from "../../../src/lib/cfdNative";
import { defaultRotation, type CellZoneInfo } from "../../../src/lib/cfdRotation";

export const zones: MeshZone[] = [{ name: "blade", kind: "wall" }, { name: "casing", kind: "wall" }, { name: "inlet", kind: "inlet" }, { name: "outlet", kind: "outlet" }];
export const cellZones: CellZoneInfo[] = [{ name: "region-1", kind: "fluid", cells: 1200 }, { name: "region-2", kind: "fluid", cells: 2400 }];
export const form: CfdCaseForm = { ...defaultCaseForm(), title: "Rotor MRF · fixture", physics: "laminar", speedMode: "velocity", velocity: 10,
  rotation: { ...defaultRotation(), rpm: 6000, diameter: .2, rotatingCellZones: ["region-1"], rotorZones: ["blade"], walls: { blade: "rotor", casing: "absolute" } } };
export const history: LiveMonitor[] = Array.from({ length: 40 }, (_, i) => ({ iteration: i + 1, residuals: {}, drop_orders: { continuity: i / 8, momentum: i / 9, energy: i / 8 },
  cfl: 5, cd: null, cl: null, mass_imbalance: .0001, rotors: { rotor: { thrust: 10 + Math.exp(-i / 8), torque: .2 + .02 * Math.exp(-i / 8), power: (6000 * 2 * Math.PI / 60) * (.2 + .02 * Math.exp(-i / 8)) } } }));
export const report: NativeReport = {
  physics: "laminar", convergence: { status: "converged", converged: true, iterations: 40, criterion_orders: 4, drop_orders: { continuity: 5, momentum: 5, energy: 5 }, wall_time_s: 10 },
  freestream: { pressure: 101325, temperature: 288.15, speed: 10, density: 1.225, mach: .03, dynamic_pressure: 61.25 },
  reference: { area: .03, length: .2, moment_center: [0, 0, 0], zones: ["blade"] }, forces: {}, mass_flow: {}, mass_imbalance: .0001, field_ranges: {},
  mesh: { cells: 3600, faces: 10000, zones: { blade: "wall", casing: "wall" }, quality_verdict: "pass" },
  system: { contract: "cfd-system/1.0", implicit: false, regions: [], interfaces: [], materials: [], frames: [], warnings: [], time: { mode: "steady", physical: null, pseudo: "local", solution_axis: "iteration" }, material_range: { material: "gas", values: 3600, out_of_range: 0, T_below: 0, T_above: 0 },
    motion: { frames: [], rotating_cells: 1200, frozen_rotor: "frozen", interface: { faces: 222, normal_speed_rel: .0431338, axisymmetric: false } } },
  rotors: { rotor: { force: [-10, 0, 0], moment: [-.2, 0, 0], thrust: 10, torque: .2, power: 125.6637, omega: 628.3185, thrust_direction: [-1, 0, 0], conventions: {},
    zones: ["blade"], frame: "rotor", diameter: { value: .2, source: "user" }, frozen_rotor: true,
    coefficients: { n: 100, D: .2, J: .5, CT: .510204, CQ: .0510204, CP: .32057, eta: .795775, note: null },
    radial: { r: [.02, .04, .06, .08, .1], dT_dr: [-2, 10, 30, 40, 22], dQ_dr: [-.02, .1, .4, .8, .5], units: { r: "m", dT_dr: "N/m", dQ_dr: "N" } } } },
};
