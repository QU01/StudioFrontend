// Cliente del solver CFD nativo de Quasar (`/api/cfd`, proceso aparte en el backend) y lógica pura de
// las pantallas 3–5 del caso CFD (plan CFD nativo, fase 6).
//
// Mismo patrón que `fem.ts`: todo por `fetchWithAuth`, lecturas tolerantes (null) para el sondeo, y los
// tipos son ESPEJO del contrato `cfd-native/1.0` (`services/cfd/contract.py`), de `status.json`,
// `report.json`, `residuals.json` y `surface.json` (`services/cfd/results.py`). Unidades SI.
//
// Lo puro (corriente libre, avisos, petición, estado de la corrida, coeficientes) lo prueba el arnés
// `scripts/harness/cfd-run.mts` sin React.

import { fetchWithAuth, getAccessToken } from "./auth";
import { API_BASE } from "./api";
import type { FlightConditions } from "./cfdAnalysis";
import type { CfdEngine } from "./cfdDomain";
import {
  buildRotationSystem, caseGasMaterial, fluidFromSystem, rotationFromSystem, rotationIssues, unitAxis, withWallFrames, type CellZoneInfo, type RotationForm,
} from "./cfdRotation";
import { periodicIssues, periodicZone, type RotationalPeriodicSpec } from "./cfdPeriodic";

const BASE = `${API_BASE}/api/cfd`;

export type Vec3 = [number, number, number];

// ── Contrato `cfd-native/1.0` ────────────────────────────────────────────────

export type NativePhysics = "euler" | "laminar" | "sa";
export type PhysicsModel = NativePhysics;
export const PHYSICS_MODELS: PhysicsModel[] = ["euler", "laminar", "sa"];

export type BoundaryType =
  | "no_slip_wall"
  | "slip_wall"
  | "symmetry"
  | "velocity_inlet"
  | "total_pressure_inlet"
  | "supersonic_inlet"
  | "pressure_outlet"
  | "farfield"
  /** Fase 20: contorno de una región sólida (calor conjugado). No se ofrece en el editor de zonas fluidas. */
  | "solid_wall";
export const BOUNDARY_TYPES: BoundaryType[] = [
  "no_slip_wall",
  "slip_wall",
  "symmetry",
  "velocity_inlet",
  "total_pressure_inlet",
  "supersonic_inlet",
  "pressure_outlet",
  "farfield",
];

export interface BoundarySpec {
  type: BoundaryType;
  volume_fraction?: number | null;
  velocity?: Vec3 | null;
  temperature?: number | null;
  pressure?: number | null;
  total_pressure?: number | null;
  total_temperature?: number | null;
  direction?: Vec3 | null;
  mach?: number | null;
  /** Pared (fase 19): marco con el que gira; "absolute" si está fija; sin él, el de su región. */
  frame?: string | null;
  /** Fase 20: W/m² impuesto, positivo = entra en el dominio (fluido o sólido). */
  heat_flux?: number | null;
  /** Fase 20: convección (Robin) q = h (T∞ − T_w), con `ambient_temperature`. */
  heat_transfer_coefficient?: number | null;
  ambient_temperature?: number | null;
}

/** Valores térmicos de una pared (fase 20): uno solo de isoterma, flujo impuesto o convección. */
export const WALL_THERMAL_VALUES = ["temperature", "heat_flux", "heat_transfer_coefficient", "ambient_temperature"] as const;

/** Modo térmico de una pared, o `conflict` si mezcla dos (el contrato lo rechaza). */
export function wallThermalMode(b: BoundarySpec): "adiabatic" | "temperature" | "heat_flux" | "convection" | "conflict" | "incomplete" {
  const given = (v: number | null | undefined) => v !== null && v !== undefined;
  const modes = [given(b.temperature), given(b.heat_flux), given(b.heat_transfer_coefficient) || given(b.ambient_temperature)];
  if (modes.filter(Boolean).length > 1) return "conflict";
  if (modes[2] && !(given(b.heat_transfer_coefficient) && given(b.ambient_temperature))) return "incomplete";
  return modes[0] ? "temperature" : modes[1] ? "heat_flux" : modes[2] ? "convection" : "adiabatic";
}

/** Valores que admite cada condición (el contrato rechaza los demás). */
export const BOUNDARY_VALUES: Record<BoundaryType, (keyof Omit<BoundarySpec, "type">)[]> = {
  no_slip_wall: [...WALL_THERMAL_VALUES],
  slip_wall: [],
  symmetry: [],
  farfield: [],
  velocity_inlet: ["velocity", "temperature"],
  total_pressure_inlet: ["total_pressure", "total_temperature"],
  supersonic_inlet: ["mach", "pressure", "temperature"],
  pressure_outlet: ["pressure"],
  solid_wall: [...WALL_THERMAL_VALUES],
};

export interface FluidSpec {
  gamma: number;
  R: number;
  viscosity_law: "sutherland" | "constant";
  mu: number;
  sutherland_T_ref: number;
  sutherland_S: number;
  prandtl: number;
  /** MHD: conductividad eléctrica del fluido; null o ausente ⇒ no conductor. */
  electrical_conductivity?: ElectricalConductivitySpec | null;
}

/** Conductividad eléctrica del fluido. Espejo de `ElectricalConductivitySpec` (contract.py). */
export interface ElectricalConductivitySpec {
  model: "constant" | "table" | "saha";
  /** S/m (constant). */
  value?: number | null;
  /** Pares [T (K), σ (S/m)] con T creciente (table). */
  table?: number[][] | null;
  interpolation?: "log" | "linear";
  /** saha: σ = min(preion + σ_Saha(T, p), sigma_max). */
  preion?: number;
  ionization_eV?: number;
  g?: number;
  km?: number;
  seed_fraction?: number;
  sigma_max?: number | null;
}

export const DEFAULT_CONDUCTIVITY: ElectricalConductivitySpec = { model: "constant", value: 5 };

/** σ del fluido a la temperatura T con la conductividad configurada (Saha: sólo la base de preionización,
 *  que es lo que manda en frío). NaN si la especificación está incompleta. */
export function fluidConductivityAt(k: ElectricalConductivitySpec, T: number): number {
  if (k.model === "constant") return k.value ?? NaN;
  if (k.model === "saha") return k.preion ?? 1;
  const rows = k.table ?? [];
  if (rows.length < 2 || rows.some(r => !Number.isFinite(r[0]) || !Number.isFinite(r[1]))) return NaN;
  if (T <= rows[0][0]) return rows[0][1];
  if (T >= rows[rows.length - 1][0]) return rows[rows.length - 1][1];
  const i = rows.findIndex(r => r[0] > T) - 1;
  const w = (T - rows[i][0]) / (rows[i + 1][0] - rows[i][0]);
  if ((k.interpolation ?? "log") === "log" && rows[i][1] > 0 && rows[i + 1][1] > 0)
    return Math.exp(Math.log(rows[i][1]) + w * (Math.log(rows[i + 1][1]) - Math.log(rows[i][1])));
  return rows[i][1] + w * (rows[i + 1][1] - rows[i][1]);
}

export const AIR: FluidSpec = { gamma: 1.4, R: 287.058, viscosity_law: "sutherland", mu: 1.716e-5, sutherland_T_ref: 273.15, sutherland_S: 110.4, prandtl: 0.72 };

export interface NumericsSpec {
  flux: "ausm" | "roe" | "rusanov";
  order: 1 | 2;
  limiter: "venkatakrishnan" | "none";
  venkat_k: number;
  limiter_freeze_orders?: number | "auto" | null;
  preconditioning: "auto" | "on" | "off";
  cfl_start: number;
  cfl_max: number;
  /** CPU: iteraciones que se reutiliza la parte espacial del Jacobiano (ausente ⇒ 3; 1 = recalcular siempre). */
  jacobian_lag?: number;
  /** CPU: GMRES propio con CGS2 (ausente ⇒ native) o el de SciPy. */
  krylov?: "scipy" | "native";
}

/** Bloque M (MHD): calentamiento por inducción de una bobina exterior. Espejo de `InductionSpec` (contract.py). */
export interface CfdInductionSpec {
  current: number;
  frequency: number;
  duct_radius: number;
  coil: { turns: number; radius: number; length: number; center: number; wire_diameter?: number; k_prox?: number; conductor_sigma?: number };
  axis_origin?: number[];
  axis_direction?: number[];
  lorentz_force?: boolean;
  implicit_feedback?: boolean;
  stations?: number | null;
}

/** Punto representativo de la cámara EPIC (a 5 cm, 1 MHz, 250 A, 100 vueltas). La conductividad es del fluido. */
export const DEFAULT_INDUCTION: CfdInductionSpec = {
  current: 250,
  frequency: 1e6,
  duct_radius: 0.05,
  coil: { turns: 100, radius: 0.06, length: 0.2, center: 0.25, wire_diameter: 0.004 },
  axis_origin: [0, 0, 0],
  axis_direction: [1, 0, 0],
  lorentz_force: false,
  implicit_feedback: false,
};

/** a/δ con la conductividad del fluido a la temperatura de entrada: δ = √(2/(ω μ₀ σ)). NaN si falta algo. */
export function coldSkinRatio(ind: CfdInductionSpec, k: ElectricalConductivitySpec | null, T: number): number {
  const sigma = k ? fluidConductivityAt(k, T) : NaN, omega = 2 * Math.PI * ind.frequency;
  if (!(sigma > 0) || !(omega > 0) || !(ind.duct_radius > 0)) return NaN;
  return ind.duct_radius / Math.sqrt(2 / (omega * 4e-7 * Math.PI * sigma));
}

/** Informe de la inducción de una corrida (`report.induction`). */
export interface InductionReport {
  gas_power_W: number;
  gas_power_cells_W: number;
  deposition_mismatch: number;
  coil_loss_W: number;
  coupling_efficiency: number;
  coil_resistance_ohm: number;
  wall_field_max_T: number;
  sigma_min_S_m: number;
  sigma_max_S_m: number;
  skin_ratio_min: number;
  skin_ratio_max: number;
  core_field_min: number;
  heating_max_W_m3: number;
  radial_cells: number;
  stations: number;
  T_max_K?: number;
  model?: Record<string, unknown>;
}

export interface ConvergenceSpec {
  orders: number;
  max_iterations: number;
  force_tolerance: number | null;
  force_relative_tolerance?: number | null;
  force_window?: number;
  force_components?: string[];
}

export interface ForceDirections { drag: number[]; side: number[]; lift: number[] }
export interface ReferenceSpec {
  area: number | null; length: number | null;
  axes?: "wind" | "body";
  vertical?: number[];
  drag_direction?: number[] | null; lift_direction?: number[] | null; side_direction?: number[] | null;
  moment_center?: number[]; zones?: string[] | null;
  pitch_length?: number | null; roll_length?: number | null; yaw_length?: number | null;
}

export function forceDirections(reference: ReferenceSpec | undefined, velocity: number[]): ForceDirections | null {
  const unit = (v: number[]) => { const n = Math.hypot(...v); return v.length === 3 && n > 1e-12 && v.every(Number.isFinite) ? v.map((x) => x / n) : null; };
  const d = unit(reference?.drag_direction ?? (reference?.axes === "body" ? [1, 0, 0] : velocity));
  const up = unit(reference?.lift_direction ?? reference?.vertical ?? [0, 0, 1]);
  if (!d || !up) return null;
  const dot = up.reduce((a, x, i) => a + x * d[i], 0);
  const l = unit(up.map((x, i) => x - dot * d[i]));
  if (!l) return null;
  return { drag: d, lift: l, side: [l[1] * d[2] - l[2] * d[1], l[2] * d[0] - l[0] * d[2], l[0] * d[1] - l[1] * d[0]] };
}

export interface MeshDeformationSpec {
  name: string;
  kind?: "droop";
  zones: string[];
  axis: "x" | "y" | "z";
  direction: number[];
  start: number;
  end: number;
  exponent?: number;
  amplitude: number;
}

/** Caja FFD común al CFD y al FEM: desplazamientos de sus puntos de control. */
export interface ShapeBoxSpec {
  name: string;
  kind: "ffd";
  origin: number[];
  size: number[];
  shape: number[];
  amplitudes: number[];
}

export interface CfdNativeRequest {
  contract: "cfd-native/1.0" | "cfd-native/1.1";
  title?: string | null;
  flight_conditions?: FlightConditions | null;
  mesh_run_id: string;
  physics: NativePhysics;
  sa_freestream_ratio?: number;
  fluid?: FluidSpec;
  freestream: { mach?: number | null; velocity?: number | null; pressure: number; temperature: number; direction?: string | number[] | null };
  boundaries: Record<string, BoundarySpec>;
  numerics: NumericsSpec;
  convergence: ConvergenceSpec;
  reference: ReferenceSpec;
  snapshot_every: number;
  /** Instantáneas parciales que se conservan para explorar la convergencia (fase 17.3). */
  snapshot_keep?: number;
  /** Regiones, interfaces, materiales y marcos (`cfd-system/1.0`, fase 18). Sin él, monorregión. */
  system?: CfdSystemSpec | null;
  /** Fase 20: gravedad con densidad de operación (presión modificada p − ρ₀ g·x). */
  buoyancy?: { gravity: number[]; operating_density?: number | null } | null;
  /** Bloque M (MHD): bobina de inducción; null o ausente ⇒ sin inducción. */
  induction?: CfdInductionSpec | null;
  /** Fase 35: backend numérico; null o ausente ⇒ automático (lo decide el worker). */
  compute?: ComputeSpec | null;
  /** Fase 38: estado inicial; null o ausente ⇒ corriente libre. */
  initialization?: InitializationSpec | null;
  /** Fase 39: deformaciones de diseño de la malla (caída de un extremo); None ⇒ la malla tal cual. */
  deformations?: (MeshDeformationSpec | ShapeBoxSpec)[] | null;
}

export interface InitializationSpec {
  kind: "freestream" | "interpolated" | "neural";
  sources?: string[];
  model_id?: string | null;
  allow_unverified?: boolean;
  fallback?: "freestream" | "fail";
}

/** `status.initialization` (fase 38): de dónde salió W₀ y si hubo retroceso. */
export interface RunInitialization {
  kind: "interpolated" | "neural";
  model_id: string | null;
  model_state: "inerte" | "verificada" | "retirada" | null;
  experimental?: boolean;
  sources: { run_id: string; weight: number }[] | null;
  sanitize: { accepted: boolean; sanitized_fraction: number; residual_ratio: number | null; reason: string | null } | null;
  fallback: { code: string; message: string } | null;
  inference_s: number | null;
  discarded: { iterations: number; code: string; message: string } | null;
}

export type ComputeBackend = "auto" | "numpy" | "torch";

export interface ComputeSpec {
  backend: ComputeBackend;
  device?: string | null;
  jacobian_precision?: "auto" | "fp64" | "fp32";
  deterministic?: boolean;
  min_cells?: number | null;
  vram_fraction?: number;
}

/** `status.compute` (fase 35): qué backend eligió el worker y por qué. */
export interface RunCompute {
  requested: ComputeBackend;
  backend: "numpy" | "torch";
  device: string | null;
  gpu: string | null;
  torch: string | null;
  cuda: string | null;
  capability: string | null;
  jacobian_precision: "fp64" | "fp32";
  determinism: string;
  backend_id: string;
  reason: string;
  rejected: { code: string; message: string }[];
  vram_estimate_mb: number | null;
  vram_free_mb: number | null;
  vram_peak_mb?: number;
  fallback?: { code: string; message: string };
}

// ── Sistema multirregión (fase 18) ───────────────────────────────────────────

export type InterfaceType = "fluid_fluid" | "solid_fluid" | "thermal_contact" | "moving";

export interface CfdSystemSpec {
  multiphase?: CfdMultiphaseSpec | null;
  periodic?: RotationalPeriodicSpec[];
  contract?: "cfd-system/1.0";
  regions: { id: string; kind?: "fluid" | "solid"; cell_zones?: string[] | null; material: string;
    physics?: NativePhysics | "conduction" | null; frame?: string;
    /** Fase 20: W/m³ de generación uniforme (sólo regiones sólidas). */
    heat_source?: number | null }[];
  interfaces?: { id: string; type: InterfaceType; sides: [{ region: string; zone?: string | null }, { region: string; zone?: string | null }];
    method?: "shared" | "conformal" | "non_conformal"; tolerance?: number; thermal_resistance?: number | null }[];
  /** Fase 21: `liquid` (EOS de compresibilidad y dilatación constantes, viscosidad newtoniana o Carreau-Yasuda). */
  materials: { id: string; catalog?: string | null; model?: "ideal_gas" | "solid_constant" | "liquid" | null; name?: string | null;
    properties?: Record<string, number | string> | null; valid_range?: { T_min: number; T_max: number; p_min?: number | null; p_max?: number | null } | null }[];
  frames?: { id: string; kind: "absolute" | "rotating"; origin?: number[]; axis?: number[] | null; omega?: number | null; rpm?: number | null;
    velocity?: "absolute" | "relative" }[];
  /** Fase 19: paredes que forman un rotor (empuje, par y potencia). */
  rotors?: { id: string; frame: string; zones: string[]; diameter?: number | null; thrust_direction?: number[] | null }[];
  /** Fase 20: acoplamiento exterior del calor conjugado. */
  coupling?: { max_outer_iterations?: number; relaxation?: number; relaxation_mode?: "aitken" | "fixed"; heat_balance_rel?: number;
    interface_temperature_abs?: number; scheme?: "robin" | "dirichlet_neumann"; inner_iterations?: number; robin_h?: number | null;
    balances?: ("mass" | "momentum" | "energy")[] };
  /** Fase 23: tiempo físico con doble paso (una de dt, cfl o steps_per_revolution). */
  time?: { mode: "steady" | "transient"; physical?: { end_time: number; dt?: number | null; cfl?: number | null;
    steps_per_revolution?: number | null; order?: 1 | 2; inner_orders?: number; inner_max_iterations?: number;
    save_every?: number; monitor_points?: number[][]; rotor_motion?: "mrf" | "sliding";
    boundary_motion?: { zones: string[]; amplitude: number[]; frequency: number; phase_deg?: number }[] } | null;
    pseudo?: "local" };
}

export interface VofInitialPatch {
  shape: "box" | "half_space" | "sphere" | "cylinder";
  alpha?: number;
  min?: number[] | null; max?: number[] | null;
  point?: number[] | null; normal?: number[] | null;
  center?: number[] | null; axis?: number[] | null; radius?: number | null;
}

export interface CfdMultiphaseSpec {
  model?: "vof";
  phases: string[];
  temperature?: number | null;
  gravity?: number[] | null;
  surface_tension?: number;
  contact_angles?: Record<string, number>;
  initial?: VofInitialPatch[];
  background_alpha?: number;
  reference_point?: number[] | null;
  velocity_scale?: number | null;
  compression?: number;
  alpha_scheme?: "van_leer" | "superbee" | "upwind";
  curvature_smoothing?: number;
}

export interface InterfaceCoverage {
  method: "conformal" | "non_conformal";
  zones: [string, string];
  faces: [number, number];
  subfaces: number;
  coverage: [number, number];
  face_coverage_min: [number, number];
  unmatched_faces: [number, number];
  partial_faces: [number, number];
  uncovered_zones: string[];
  complete: boolean;
}

/** Sistema resuelto que guarda el informe (también la monorregión implícita de una 1.x). */
export interface SystemReport {
  periodic?: (RotationalPeriodicSpec & { pairs: number; sectors: number; complete: boolean; loads_scope: string;
    max_centroid_gap_rel: number; max_node_gap_rel: number })[];
  periodic_balances?: { id: string; mass_flow: [number, number]; energy_flow: [number, number]; max_rotated_flux_defect_rel: number }[];
  contract: "cfd-system/1.0";
  implicit: boolean;
  regions: { id: string; index: number; kind: "fluid" | "solid"; material: string; material_version: string; frame: string;
    physics: string | null; cell_zones: string[] | null; cells: number; volume: number; heat_source?: number | null }[];
  interfaces: { id: string; type: InterfaceType; method: string; sides: { region: string; zone: string | null }[]; orientation: string;
    operation: { transmits: string[]; blocks: string[]; temperature_jump: boolean; phase: number }; faces: number; area: number;
    coverage?: InterfaceCoverage; thermal_resistance?: number }[];
  materials: { id: string; version: string; phase: string; name: string; source: string; model: Record<string, unknown>;
    valid_range: { T: [number, number]; p?: [number | null, number | null] }; units: Record<string, string> }[];
  frames: { id: string; kind: string; origin: number[]; axis?: number[] | null; omega?: number | null }[];
  time: { mode: "steady" | "transient"; physical: unknown; pseudo: string; solution_axis: string };
  material_range: { material: string; values: number; out_of_range: number; T_below: number; T_above: number };
  balances?: {
    interfaces: Record<string, { from: string; to: string; faces: number; area: number; mass_flow: number; momentum_flow: number[]; energy_flow: number }>;
    regions: Record<string, { cells: number; mass_outflow_by_zone: Record<string, number>; mass_outflow_by_interface: Record<string, number>;
      mass_net_outflow: number; mass_residual_sum: number; mass_imbalance_rel: number; energy_net_outflow: number; energy_imbalance_rel: number;
      identity_error: number }>;
  };
  warnings: { code: string; message: string }[];
  rotors?: { id: string; frame: string; zones: string[]; diameter: number | null; thrust_direction: number[] | null }[];
  motion?: { frames: unknown[]; rotating_cells: number; frozen_rotor: string;
    interface?: { faces: number; normal_speed_rel: number; axisymmetric: boolean } } | null;
}

/** Térmica de una región (fase 20, T1): balance de energía con signos, potencia por pared y mezcla. */
export interface ThermalReport {
  energy_balance: { sign: string; T_ref: number; net_W: number; scale_W: number; relative_imbalance: number;
    energy_residual_sum_W: number; heat_in_walls_W: number; enthalpy_rise_W: number; buoyancy_work_W?: number;
    zones: { zone: string; type: string; mass_flow: number; energy_out_W: number; energy_out_rel_W: number;
      heat_in_W?: number; viscous_work_in_W?: number }[] };
  walls: { zone: string; thermal: "adiabatic" | "temperature" | "heat_flux" | "convection"; area: number; heat_in_W: number;
    viscous_work_in_W: number; heat_flux_mean: number; heat_flux_min: number; heat_flux_max: number;
    T_mean: number; T_min: number; T_max: number }[];
  mixed_temperature: Record<string, { mass_flow: number; mass_flow_out: number; mass_flow_in: number; backflow_mass_fraction: number;
    backflow_faces: number; T_mixed: number | null; T0_mixed: number | null; T_mixed_out: number | null; T_mixed_in: number | null;
    defined: boolean; recirculation: boolean }>;
  buoyancy?: { gravity: number[]; operating_density: number; pressure: string; source: string };
  /** Fase 21: un circuito por componente conexa del fluido con entrada y salida. */
  circuits?: CircuitReport[];
}

/** Circuito de fluido (fase 21): potencias positivas si el circuito gana calor. */
export interface CircuitReport {
  id: string; regions: string[]; cells: number; inlets: string[]; outlets: string[]; walls: string[];
  mass_flow: number; mass_imbalance: number; T_in: number | null; T_out: number | null; cp: number; capacity_rate: number;
  p_in: number; p_out: number; dp_static: number; dp_total: number; power_gained_W: number; wall_heat_in_W: number;
  wall_viscous_work_W: number; energy_closure_rel: number; flow_direction: number[]; volume: number; wetted_area: number;
  hydraulic_diameter: number | null; hydraulic_diameter_definition: string;
}

/** Intercambiador entre dos circuitos (fase 21). Lo que no se puede definir sale null con su motivo. */
export interface ExchangerReport {
  defined: boolean; reason?: string; hot?: string; cold?: string; power_hot_W?: number; power_cold_W?: number; power_W?: number;
  power_imbalance_rel?: number; C_hot?: number; C_cold?: number; C_min?: number; C_ratio?: number;
  effectiveness?: number | null; effectiveness_reason?: string; arrangement?: "counterflow" | "parallel"; arrangement_source?: string;
  lmtd?: number | null; UA?: number | null; NTU?: number | null; lmtd_reason?: string;
}

/** Balance global de una especie o escalar transportado (fase 22). Flujos en [φ]·kg/s. */
export interface TransportBalance {
  id: string; unit: string; label?: string | null; inflow: number; outflow: number; boundary_diffusion: number;
  imposed_flux: number; source: number; imbalance: number; flow_defect_term: number; imbalance_rel: number;
  min: number; max: number; outlet_mean: number | null; source_kind?: string; outlet_index?: number;
  molar_mass?: number; diffusivity_ref?: number; property_source?: string;
}

/** Especies miscibles y escalares pasivos (fase 22), acoplamiento de una vía sobre el flujo convergido. */
export interface TransportReport {
  format: string; coupling: "one_way"; order: 1 | 2; turbulent_schmidt: number | null; signature: string;
  converged: boolean; flow_mass_defect: number;
  solves: Record<string, { iterations: number; max_change: number; linear_solver: string | null }>;
  species: TransportBalance[]; scalars: TransportBalance[];
  sum?: { max_abs_error: number; min: number; max: number };
  mixture?: { species: string[]; molar_mass: { min: number; max: number }; density: { min: number; max: number };
    cp: { min: number; max: number }; mismatch: { density: number; cp: number; viscosity?: number; conductivity?: number };
    enthalpy_diffusion: { reference_temperature: number; max_face_W: number; max_conduction_face_W: number;
      ratio_to_conduction: number | null } };
  zones: Record<string, { mass_flow: number; values: Record<string, number | null> }>;
}

/** Estadística de una señal del transitorio (fase 23). */
export interface SignalStatistics {
  samples: number; defined: boolean; reason?: string; t_start?: number; t_end?: number; mean?: number; rms?: number;
  min?: number; max?: number; amplitude?: number;
  spectrum?: { dominant_frequency: number; dominant_amplitude: number; resolution: number | null; window: string } | null;
  cycles?: { cycle: number; mean: number; amplitude: number }[]; phase_average?: (number | null)[];
}

/** Tiempo físico con doble paso de tiempo (fase 23). */
export interface TransientReport {
  format: string; status: "completed" | "cancelled" | "diverged"; scheme: string; dt: number;
  dt_policy: { policy: string; period?: number; degrees_per_step?: number; cfl?: number; max_speed?: number };
  end_time: number; t: number; steps: number; period: number | null; revolutions: number | null;
  inner: { orders: number; max_iterations: number; cfl_start: number; cfl_max: number; total_iterations: number;
    unconverged_steps: number; unconverged_first: number[]; mean_iterations: number | null };
  statistics: Record<string, SignalStatistics>;
  /** Fases 23.2–23.3: malla móvil (deslizante o deformable) y deriva del volumen GCL frente al geométrico. */
  moving_mesh?: { kind: "sliding" | "deforming"; angle_deg?: number[]; t?: number; rotating_cells?: number;
    walls?: { zones: string[]; amplitude: number[]; frequency: number; phase_deg: number }[] } | null;
  volume_drift?: number | null;
}

/** Dos fases inmiscibles con VOF isotermo (fase 24, `quasar-cfd-vof/1`). Masas en kg, por fase [α = 1, α = 0]. */
export interface VofReport {
  format: string; phases: [string, string]; time_order: number; velocity_scale: number | null;
  model: { temperature: number; density_ref: number[]; sound_speed_ref: number[]; [k: string]: unknown };
  numerics: Record<string, unknown>;
  mass: { final: number[]; final_volume: number[]; initial?: number[]; initial_volume?: number[]; outflow?: number[];
    imbalance?: number[]; imbalance_rel?: number[] };
  alpha: { min: number; max: number; final_min: number; final_max: number };
  interface: { level: number; isosurface_field: string; band_cells: number; area: number };
  speed: { max: number; final_max: number };
  capillary_time_step: number | null;
}

/** Calor conjugado (fase 20, T2). Interfaz: positivo del sólido al fluido; contornos del sólido: positivo entrando. */
export interface ChtReport {
  scheme: "robin" | "dirichlet_neumann";
  status: "converged" | "max_outer_iterations" | "cancelled" | "diverged";
  converged: boolean;
  outer_iterations: number;
  history: { outer: number; fluid_iterations: number; fluid_status: string; power_fluid_W: number; power_solid_W: number;
    power_mismatch_rel: number; max_wall_temperature_change: number | null; T_wall_max: number; T_solid_max: number;
    relaxation?: number }[];
  criteria: { interface_temperature_abs: number; heat_balance_rel: number; relaxation: number; relaxation_mode: string;
    inner_iterations: number };
  power_mismatch_rel: number | null;
  max_wall_temperature_change: number | null;
  sign: string;
  interfaces: { id: string; solid_region: string; fluid_region: string; faces: number; area: number; resistance: number;
    power_fluid_W: number | null; power_solid_W: number; T_wall: { mean: number; min: number; max: number };
    T_solid: { mean: number; min: number; max: number }; temperature_jump_max: number; robin_h_mean: number }[];
  solid: { nodes: number; elements: number; element: string;
    regions: { id: string; material: string; elements: number; volume: number; heat_source: number }[];
    boundaries: { zone: string; kind: string; faces: number }[];
    contacts: { id: string; resistance: number; area: number }[];
    regions_result: { id: string; T_min: number; T_max: number; T_mean: number; heat_source_W: number }[];
    boundaries_result: { zone: string; kind: string; heat_in_W: number; area: number }[];
    heat_balance: { net_W: number; scale_W: number; relative_error: number } };
  /** Fase 21: h y Nu por interfaz con su temperatura de referencia y su longitud declaradas. */
  interface_coefficients?: { id: string; circuit: string | null; h: number | null; nusselt: number | null; reason?: string;
    T_ref?: number; T_ref_definition?: string; q_mean?: number; T_wall_mean?: number; length?: number | null; length_definition?: string }[];
  global_balance?: { solid_heat_in_W: number; fluid_walls_heat_in_W: number; fluid_enthalpy_rise_W: number; net_W: number;
    relative_imbalance: number; sign: string };
}

/** Cargas de un rotor (fase 19). Q es el par del eje sobre +eje y P = Ω·Q (positiva si absorbe potencia). */
export interface RotorLoads {
  force: number[];
  moment: number[];
  thrust: number;
  torque: number;
  power: number;
  omega: number;
  thrust_direction: number[];
  conventions: Record<string, string>;
  radial?: { r: number[]; dT_dr: number[]; dQ_dr: number[]; units: Record<string, string> };
  frame?: string;
  zones?: string[];
  diameter?: { value: number; source: string };
  coefficients?: { n: number; D?: number; J: number | null; CT: number | null; CQ: number | null; CP: number | null;
    eta: number | null; note: string | null };
  frozen_rotor?: boolean;
}

// ── Malla ────────────────────────────────────────────────────────────────────

export type ZoneKind = "wall" | "inlet" | "outlet" | "farfield" | "symmetry" | "patch" | "interface" | "periodic";

export interface MeshZone {
  name: string;
  kind: ZoneKind;
  fluent_type?: string;
}

export interface NativeMeshInfo {
  periodic?: RotationalPeriodicSpec[];
  /** Zonas de celda del `.msh` (fase 19: la región giratoria del MRF sale de aquí). */
  cell_zones?: CellZoneInfo[];
  mode: "external" | "internal";
  flow_direction: string | number[];
  body_length: number | null;
  cells: number | null;
  quality_verdict: string | null;
  zones: MeshZone[];
}

// ── Corridas ─────────────────────────────────────────────────────────────────

export type NativeRunState = "queued" | "running" | "ok" | "error" | "cancelled" | "interrupted";

export interface LiveMonitor {
  iteration: number;
  residuals: Record<string, number>;
  drop_orders: { continuity: number; momentum: number; energy: number; sa?: number };
  cfl: number;
  cd: number | null;
  cl: number | null;
  /** Fase 19: empuje, par y potencia de cada rotor en esta iteración. */
  rotors?: Record<string, { thrust: number; torque: number; power: number }> | null;
  directions?: ForceDirections;
  cy?: number | null;
  c_roll?: number | null; c_pitch?: number | null; c_yaw?: number | null;
  mass_imbalance: number;
  s_per_iter?: number;
  second_order?: boolean;
  krylov_iterations?: number;
  // Fase 15: calidad de la solución lineal, etapa y aceptación de incrementos.
  krylov_info?: number;
  linear_residual?: number;
  limited_fraction?: number;
  rejections?: number;
  stage?: NumericStage;
  flux?: string;
  order_blend?: number;
}

export type NumericStage = "first_order" | "order_ramp" | "second_order" | "second_order_frozen_limiter";
export type ResumeMode = "resume" | "warm_start";
/** `changes` de `POST .../resume`: se fusiona con la petición madre; `boundaries[zona] = null` elimina la
 *  zona (cada zona dada sustituye entera la de la madre) y `compute: null` vuelve a automático. */
export type ResumeChanges = Omit<Partial<CfdNativeRequest>, "boundaries"> & { boundaries?: Record<string, BoundarySpec | null> };

export interface CheckpointInfo { id: string; iteration: number; reason: string; created_at: string; sha256?: string }
export interface RunRecovery { available: boolean; checkpoint?: string; iteration?: number; reason?: string; modes?: ResumeMode[]; relaunch?: boolean }
export interface RunLineage { mode: ResumeMode; parent_run_id: string; checkpoint: string; iteration: number; changes: string[] }

export interface NativeRunStatus {
  run_id: string;
  status: NativeRunState;
  engine?: "quasar";
  physics?: NativePhysics;
  title?: string | null;
  mesh_run_id: string;
  started_at?: string;
  finished_at?: string;
  duration_s?: number;
  stage?: string;
  progress?: number;
  live?: LiveMonitor;
  resolved?: { reference?: NativeReport["reference"] };
  warnings?: { code: string; message: string }[];
  summary?: { converged: boolean; convergence_status: string; iterations: number; cd: number | null; cl: number | null; mass_imbalance: number | null };
  error?: { code: string; message: string; field?: string };
  checkpoint?: CheckpointInfo;
  /** Fase 23: reloj del transitorio en curso. */
  time?: { t: number; step: number; dt: number; end_time: number; inner_iterations: number; inner_converged: boolean };
  recovery?: RunRecovery;
  lineage?: RunLineage;
  children?: { run_id: string; mode: ResumeMode; created_at: string }[];
  /** El backend dueño murió y el worker está cerrando con checkpoint (fase 15). */
  orphaned?: boolean;
  numerics?: { rejected_steps: number | null; rejected_time_s: number | null; resumed_from: number | null };
  /** Fase 35: backend elegido por el worker. */
  compute?: RunCompute;
  /** Fase 38: arranque interpolado o neural. */
  initialization?: RunInitialization;
}

export interface NativeReport {
  contract?: string;
  historical?: { cl_projection: number[] | null; note: string };
  derived?: { source_run_id: string; source_report_sha256: string; forces_recomputed?: { source: string; precision: string; note: string } };
  assessment?: { termination_reason: string; policy: { version: string; required: string[]; mass_tolerance: number }; accepted: boolean;
    residual_convergence: { status: string }; force_stationarity: { status: string }; conservation: { status: string }; physical_admissibility: { status: string }; mesh_quality: { status: string } };
  physics: NativePhysics;
  turbulence?: { model: string; variant: string; prandtl_t: number; wall_functions: boolean; yplus: { min: number; max: number; mean: number; fraction_above_2: number }; mu_t_max: number };
  convergence: { status: string; converged: boolean; mode?: "steady" | "transient"; iterations: number; criterion_orders: number; drop_orders: Record<string, number> | null; wall_time_s: number };
  freestream: { pressure: number; temperature: number; speed: number; density: number; mach: number; dynamic_pressure: number; reynolds?: number; mu?: number };
  reference: { area: number; length: number; moment_center: number[]; zones: string[]; directions?: ForceDirections; axes?: string; vertical?: number[];
    pitch_length?: number; roll_length?: number; yaw_length?: number; provenance?: Record<string, { source: string; value?: number }> };
  forces: {
    cd?: number;
    cl?: number;
    cd_pressure?: number;
    cd_viscous?: number;
    cl_pressure?: number;
    cl_viscous?: number;
    cm?: number[];
    [k: string]: unknown;
  };
  mass_flow: Record<string, number>;
  mass_imbalance: number;
  field_ranges: Record<string, { min: number; max: number }>;
  mesh: { cells: number; faces: number; zones: Record<string, string>; quality_verdict: string | null };
  /** Caso 2D: fuerza por unidad de envergadura (planar) o axial del cuerpo completo (axisimétrico). */
  two_d?: {
    kind: "planar" | "axisymmetric";
    normal: string;
    thickness?: number;
    force_per_span?: number[];
    axis?: string;
    wedge_deg?: number;
    full_revolution_factor?: number;
    axial_force_full?: number;
    unit: string;
    note: string;
  };
  warnings?: { code: string; message: string }[];
  /** Fase 18: regiones, interfaces (con cobertura y balances), materiales y marcos de la corrida. */
  system?: SystemReport;
  /** Fase 19: cargas finales y coeficientes de hélice de cada rotor. */
  rotors?: Record<string, RotorLoads>;
  /** Bloque M (MHD): potencias y eficiencia de acoplamiento de la bobina. */
  induction?: InductionReport;
  thermal?: ThermalReport;
  cht?: ChtReport;
  exchanger?: ExchangerReport | null;
  transport?: TransportReport;
  transient?: TransientReport;
  vof?: VofReport;
}

export interface ResidualHistory {
  run_id: string;
  history: LiveMonitor[];
  /** Entradas del historial completo (con `since`, `history` trae sólo las nuevas). */
  length?: number;
  since?: number;
}

/** Historial nuevo tras pedir sólo lo posterior a `prev` (`since`): concatena, o null si el historial se
 *  rehízo en el backend (transitorio reanudado, guarda de divergencia) y hay que pedirlo entero. */
export function appendResiduals(prev: LiveMonitor[], res: ResidualHistory): LiveMonitor[] | null {
  const next = prev.concat(res.history);
  if (res.length !== undefined && res.length !== next.length) return null;
  return next;
}

export type SurfaceField = "cp" | "p" | "mach" | "shear_magnitude" | "T" | "heat_flux";
export const SURFACE_FIELDS: SurfaceField[] = ["cp", "p", "mach", "shear_magnitude"];

interface Block {
  offset: number;
  dtype: string;
  shape: number[];
  min?: number | null;
  max?: number | null;
  components?: number;
  nonfinite?: number;
}

export const SURFACE_FORMATS = ["quasar-cfd-surface/1", "quasar-cfd-surface/2"] as const;

export interface SurfaceIndex {
  format: (typeof SURFACE_FORMATS)[number];
  byte_order?: "little";
  faces: number;
  bytes: number;
  /** Desde `/2`: hash del binario, dataset y generación (las parciales son inmutables por generación). */
  sha256?: string;
  dataset?: "final" | "partial";
  generation?: number | null;
  blocks: Record<string, Block>;
  zones: { index: number; name: string; kind: ZoneKind; faces: number }[];
  iteration: number;
  partial: boolean;
  units?: Record<string, string>;
}

export interface SurfaceData {
  index: SurfaceIndex;
  points: Float32Array;
  triangles: Uint32Array;
  triFace: Uint32Array;
  faceZone: Uint16Array;
  /** Campos por cara de contorno; los vectoriales van en xyz con `index.blocks[name].shape = [Nf, 3]`. */
  fields: Record<string, Float32Array>;
}

/** Campos de volumen del posproceso (`postprocess.FIELDS`); el catálogo dice cuáles tiene cada corrida. */
export type VolumeField =
  | "cp"
  | "pressure"
  | "pressure_gauge"
  | "mach"
  | "temperature"
  | "speed"
  | "density"
  | "velocity"
  | "nu_tilde"
  | "turbulent_viscosity"
  | "wall_distance"
  // fase 17.2: gradientes calculados en el posproceso, con máscara de validez (NaN)
  | "vorticity"
  | "q_criterion"
  | "density_gradient"
  // fases 18–19: presión total y campos del marco del rotor
  | "total_pressure"
  | "total_pressure_relative"
  | "velocity_relative"
  | "mach_relative"
  | "velocity_axial"
  | "velocity_radial"
  | "velocity_tangential";

/** Método, tratamiento de contorno y máscara de un campo de gradiente (`derived_fields.field_info`). */
export interface GradientFieldInfo {
  kind: "gradient";
  method: string;
  boundary: string;
  association: "cell";
  invalid_cells: number;
  degenerate_stencil_cells: number;
  nonfinite_stencil_cells: number;
  boundary_cells: number;
  min_stencil_ratio: number | null;
  stencil_ratio_threshold: number;
  mask: string;
}

// ── Posproceso tipado (fase 13, `services/cfd/post_contract.py`) ─────────────

export type SliceScope = "body" | "domain";
export type SliceSampling = "cell" | "interpolated";
/** Plano: una orientación (axis, normal o points) y, salvo con points, una posición. */
export interface PlaneSpec {
  axis?: "x" | "y" | "z";
  normal?: number[];
  points?: number[][];
  origin?: number[];
  /** m a lo largo de la normal: el plano n·x = coordinate. */
  coordinate?: number;
  /** 0–1 de la extensión del ámbito. */
  position?: number;
  /** Desde el comienzo del ámbito, en múltiplos de la longitud de referencia. */
  x_over_l?: number;
  scope?: SliceScope;
}
export interface DatasetRef { run_id?: string; solution_sha256?: string }
export interface SliceSpec { field: VolumeField; component?: Component | null; plane: PlaneSpec; sampling: SliceSampling; dataset?: DatasetRef }
export type SeedingSpec =
  | { kind: "auto"; count: number }
  | { kind: "points"; points: number[][] }
  | { kind: "line"; start: number[]; end: number[]; count: number };
export type LineDirection = "forward" | "backward" | "both";
export type Integrator = "rk2" | "rk4";
export interface StreamlineSpec {
  field: VolumeField;
  component?: Component | null;
  seeding: SeedingSpec;
  direction: LineDirection;
  max_steps: number;
  max_length?: number | null;
  step_fraction: number;
  integrator: Integrator;
  preview?: boolean;
  dataset?: DatasetRef;
}

export interface PlaneInfo {
  origin: number[];
  normal: number[];
  d: number;
  equation?: string;
  scope?: SliceScope;
  scope_requested?: SliceScope;
  scope_range?: [number, number];
  placement?: Record<string, unknown>;
}

export interface SliceResult {
  schema?: string;
  field: VolumeField;
  component?: "x" | "y" | "z" | "magnitude" | null;
  unit: string;
  dataset?: { solution_sha256: string };
  plane?: PlaneInfo;
  origin: number[];
  normal: number[];
  /** Muestreo: por punto (interpolado) o por triángulo (valor de la celda). */
  sampling?: { mode: SliceSampling; association: "point" | "triangle"; method: string; smooths_discontinuities: boolean; beyond_cell_range?: number; beyond_cell_range_max?: number };
  precision?: string;
  field_info?: GradientFieldInfo | null;
  points: number[];
  triangles: number[];
  /** Celda original de cada triángulo y arista original (par de nodos) de cada punto. */
  triangle_cells?: number[];
  point_edges?: number[];
  /** null = valor no definido (p. ej. Cp con q∞ ≈ 0). Por punto o por triángulo según `sampling`. */
  values: (number | null)[];
  min: number | null;
  max: number | null;
  nonfinite?: number;
  cells_cut: number;
  bounds: [number[], number[]];
}

export type LineEnd = "contorno" | "estancamiento" | "max_steps" | "max_length" | "fallo_localizacion";
export type SeedReason = "fuera_del_fluido" | "fallo_localizacion" | "contorno" | "estancamiento";
export interface SeedStatus { seed: number; status: "line" | "rejected" | "inside"; reason: SeedReason | null; line?: number | null }

export interface StreamlinesResult {
  schema?: string;
  field: VolumeField;
  component?: "x" | "y" | "z" | "magnitude" | null;
  unit: string;
  dataset?: { solution_sha256: string };
  params?: Partial<StreamlineSpec>;
  preview?: boolean;
  seeds: number;
  seed_points?: number[];
  seed_status?: SeedStatus[];
  rejected?: Partial<Record<SeedReason, number>>;
  lines: { seed?: number; points: number[]; values: (number | null)[]; cells?: number[]; end: LineEnd; end_forward?: LineEnd | null; end_backward?: LineEnd | null; length?: number }[];
  min: number | null;
  max: number | null;
}

// ── Isosuperficies y umbral (fase 17.1, `services/cfd/isosurfaces.py`) ───────

export interface IsosurfaceSpec { field: VolumeField; component?: Component | null; value: number; color_field?: VolumeField; color_component?: Component | null; dataset?: DatasetRef }
export interface ThresholdSpec { field: VolumeField; component?: Component | null; lower?: number | null; upper?: number | null; color_field?: VolumeField; color_component?: Component | null; dataset?: DatasetRef }
/** Mismo formato de geometría que un corte (puntos, triángulos, valores del campo de color). */
export interface ExtractResult extends Omit<SliceResult, "origin" | "normal" | "plane"> {
  kind: "isosurface" | "threshold";
  iso?: { field: VolumeField; component: Component | null; unit: string; value: number; field_info: GradientFieldInfo | null };
  filter?: { field: VolumeField; component: Component | null; unit: string; lower: number | null; upper: number | null; field_info: GradientFieldInfo | null };
  area: number;
  cells_crossed?: number;
  candidate_cells?: number;
  nonfinite_cells?: number;
  skipped_nonfinite_tets?: number;
  iso_range?: [number | null, number | null];
  selected_cells?: number;
  volume?: number;
  volume_fraction?: number | null;
  domain_boundary_faces?: number;
}

export type PostJobKind = "slice" | "streamlines" | "isosurface" | "threshold";
export interface PostJob<T = SliceResult | StreamlinesResult | ExtractResult> {
  job_id: string;
  run_id: string;
  kind: PostJobKind;
  status: "queued" | "running" | "done" | "error" | "cancelled";
  spec: Record<string, unknown>;
  seconds: number | null;
  error: { campo: string; regla: string; mensaje: string } | null;
  result?: T;
  reused?: boolean;
}

// ── Llamadas ─────────────────────────────────────────────────────────────────

async function getJson<T>(url: string): Promise<T | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(url);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export function errorText(body: unknown, fallback: string): string {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (detail && typeof detail === "object") {
    const d = detail as { errors?: { campo?: string; mensaje?: string }[] };
    if (Array.isArray(d.errors)) return d.errors.map((e) => (e.campo && e.campo !== "body" ? `${e.campo}: ${e.mensaje}` : e.mensaje)).join(" · ");
  }
  if (typeof detail === "string") return detail;
  const message = (detail as { message?: unknown } | null)?.message;
  if (typeof message === "string") return message; // 409 de reanudación: {code, message, problems}
  return fallback;
}

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetchWithAuth(`${BASE}${path}`, { method: "POST", body: JSON.stringify(body), signal });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(errorText(data, `HTTP ${res.status}`));
  return data as T;
}

const run = (id: string) => `${BASE}/runs/${encodeURIComponent(id)}`;

export const getNativeMesh = (meshRunId: string) => getJson<NativeMeshInfo>(`${BASE}/mesh/${encodeURIComponent(meshRunId)}`);
export const getNativeRun = (id: string) => getJson<NativeRunStatus>(run(id));
export const getNativeReport = (id: string) => getJson<NativeReport>(`${run(id)}/report`);
export const getNativeRequest = (id: string) => getJson<CfdNativeRequest>(`${run(id)}/request`);
/** Historial de monitores; con `since`, sólo las iteraciones posteriores (y `length` = total). */
export const getNativeResiduals = (id: string, since?: number | null) =>
  getJson<ResidualHistory>(`${run(id)}/residuals${since != null ? `?since=${Math.max(0, Math.floor(since))}` : ""}`);
export const listNativeRuns = (meshRunId: string) => getJson<NativeRunStatus[]>(`${BASE}/runs?mesh_run_id=${encodeURIComponent(meshRunId)}`);
type Component = "x" | "y" | "z" | "magnitude";
export const postSlice = (id: string, body: { axis?: "x" | "y" | "z"; normal?: number[]; position?: number; origin?: number[]; field: VolumeField; component?: Component | null }, signal?: AbortSignal) =>
  post<SliceResult>(`/runs/${encodeURIComponent(id)}/slice`, body, signal);
export const postStreamlines = (id: string, body: { count?: number; seeds?: number[][]; field: VolumeField; component?: Component | null; max_steps?: number }, signal?: AbortSignal) =>
  post<StreamlinesResult>(`/runs/${encodeURIComponent(id)}/streamlines`, body, signal);

/** Trabajo de posproceso (13.7): encola, espera con `?wait=` y, si se aborta, lo cancela en el servidor. */
export async function runPostJob<T extends SliceResult | StreamlinesResult | ExtractResult>(id: string, kind: PostJobKind, spec: SliceSpec | StreamlineSpec | IsosurfaceSpec | ThresholdSpec, signal?: AbortSignal): Promise<T> {
  const base = `${run(id)}/post-jobs`;
  let job = await post<PostJob<T>>(`/runs/${encodeURIComponent(id)}/post-jobs`, { kind, spec }, signal);
  const cancel = () => { void fetchWithAuth(`${base}/${encodeURIComponent(job.job_id)}`, { method: "DELETE" }).catch(() => undefined); };
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    while (job.status === "queued" || job.status === "running") {
      const res = await fetchWithAuth(`${base}/${encodeURIComponent(job.job_id)}?wait=10`, { signal });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(errorText(data, `HTTP ${res.status}`));
      job = data as PostJob<T>;
    }
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
  if (job.status === "done" && job.result) return job.result;
  if (job.status === "cancelled") throw new DOMException("cancelled", "AbortError");
  throw new Error(job.error ? (job.error.campo && job.error.campo !== "body" ? `${job.error.campo}: ${job.error.mensaje}` : job.error.mensaje) : job.status);
}

export const reprojectReport = (id: string, reference: ReferenceSpec) => post<NativeReport>(`/runs/${encodeURIComponent(id)}/reference`, reference);

export async function startNativeSolve(req: CfdNativeRequest): Promise<{ run: NativeRunStatus } | { error: string }> {
  try {
    return { run: await post<NativeRunStatus>("/solve", req) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Corrida hija desde el último checkpoint (fase 15). `resume` sólo admite cambios en los criterios de
 * parada y la logística; `warm_start`, cualquier cambio salvo la malla (se mandan en `changes`).
 */
export async function resumeNativeRun(id: string, mode: ResumeMode, changes?: ResumeChanges):Promise<{ run: NativeRunStatus } | { error: string }> {
  try {
    return { run: await post<NativeRunStatus>(`/runs/${encodeURIComponent(id)}/resume`, { mode, ...(changes ? { changes } : {}) }) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export async function cancelNativeRun(id: string): Promise<void> {
  const res = await fetchWithAuth(`${run(id)}/cancel`, { method: "POST" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

/** Superficie ilegible o incoherente: se muestra el error, nunca arrays truncados (12.7). */
export class SurfaceDecodeError extends Error {
  constructor(public regla: string, message: string) {
    super(message);
    this.name = "SurfaceDecodeError";
  }
}

const RETRIES = 3;

async function sha256Hex(buf: ArrayBuffer): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null; // sin contexto seguro no hay SubtleCrypto: queda la comprobación de longitud
  const d = new Uint8Array(await subtle.digest("SHA-256", buf));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Superficie decodificada y comprobada, o null si la corrida no la tiene (404). La parcial se pide por
 * generación: si se retira entre el índice y el binario (410) o no cuadran tamaño o hash, se vuelve a
 * pedir el índice. Lanza `SurfaceDecodeError` si sigue incoherente o el archivo está corrupto.
 */
export async function loadNativeSurface(id: string, partial = false, signal?: AbortSignal): Promise<SurfaceData | null> {
  if (!getAccessToken()) return null;
  const q = partial ? "?partial=true" : "";
  let last: SurfaceDecodeError | null = null;
  for (let attempt = 0; attempt < RETRIES; attempt++) {
    const ires = await fetchWithAuth(`${run(id)}/surface${q}`, { signal });
    if (ires.status === 404) return null;
    const body = await ires.json().catch(() => null);
    if (!ires.ok) {
      last = new SurfaceDecodeError("indice", errorText(body, `HTTP ${ires.status}`));
      if (ires.status === 409) continue;
      throw last;
    }
    const index = body as SurfaceIndex;
    const gen = partial && typeof index.generation === "number" ? `&generation=${index.generation}` : "";
    const bres = await fetchWithAuth(`${run(id)}/surface.bin${q}${gen}`, { signal });
    if (bres.status === 410 || bres.status === 404) {
      last = new SurfaceDecodeError("generacion_retirada", `HTTP ${bres.status}`);
      continue;
    }
    if (!bres.ok) throw new SurfaceDecodeError("binario", `HTTP ${bres.status}`);
    const buf = await bres.arrayBuffer();
    if (buf.byteLength !== index.bytes) {
      last = new SurfaceDecodeError("longitud", `el binario tiene ${buf.byteLength} bytes y el índice dice ${index.bytes}`);
      if (partial) continue;
      throw last;
    }
    if (index.sha256) {
      const digest = await sha256Hex(buf);
      if (digest !== null && digest !== index.sha256) {
        last = new SurfaceDecodeError("hash", "el hash del binario no coincide con el índice");
        if (partial) continue;
        throw last;
      }
    }
    return decodeSurface(index, buf);
  }
  throw last ?? new SurfaceDecodeError("lectura_incoherente", "la superficie cambió mientras se leía");
}

// ── Instantáneas por iteración de pseudotiempo (fase 17.3) ──────────────────

export interface SnapshotEntry { generation: number | null; iteration: number | null; bytes: number | null; sha256: string | null; dataset: "partial" | "final" }
export interface SnapshotList {
  format: "quasar-cfd-snapshots/1";
  run_id: string;
  status: string;
  /** Siempre la iteración del pseudotiempo: `physical_time` es null (no es un transitorio físico). */
  axis: { kind: "pseudo_time_iteration"; unit: "iteration"; physical_time: null; note: string };
  snapshot_every: number | null;
  snapshot_keep: number;
  snapshots: SnapshotEntry[];
}
export const getNativeSnapshots = (id: string) => getJson<SnapshotList>(`${run(id)}/snapshots`);

/** Superficie de una instantánea conservada: la final o una generación parcial concreta (inmutable). */
export async function loadSnapshotSurface(id: string, entry: SnapshotEntry, signal?: AbortSignal): Promise<SurfaceData | null> {
  if (entry.dataset === "final" || entry.generation === null) return loadNativeSurface(id, false, signal);
  const q = `?partial=true&generation=${entry.generation}`;
  const ires = await fetchWithAuth(`${run(id)}/surface${q}`, { signal });
  const body = await ires.json().catch(() => null);
  if (ires.status === 410) throw new SurfaceDecodeError("generacion_retirada", errorText(body, "HTTP 410"));
  if (!ires.ok) throw new SurfaceDecodeError("indice", errorText(body, `HTTP ${ires.status}`));
  const index = body as SurfaceIndex;
  const bres = await fetchWithAuth(`${run(id)}/surface.bin${q}`, { signal });
  if (bres.status === 410) throw new SurfaceDecodeError("generacion_retirada", "HTTP 410");
  if (!bres.ok) throw new SurfaceDecodeError("binario", `HTTP ${bres.status}`);
  const buf = await bres.arrayBuffer();
  if (buf.byteLength !== index.bytes) throw new SurfaceDecodeError("longitud", `el binario tiene ${buf.byteLength} bytes y el índice dice ${index.bytes}`);
  if (index.sha256) {
    const digest = await sha256Hex(buf);
    if (digest !== null && digest !== index.sha256) throw new SurfaceDecodeError("hash", "el hash del binario no coincide con el índice");
  }
  return decodeSurface(index, buf);
}

// ── Estudio de convergencia de malla (fase 17.6) ────────────────────────────

export interface GridTriplet {
  r21: number; r32: number; epsilon21: number; epsilon32: number; R: number | null;
  convergence: "monotonic" | "oscillatory" | "divergent" | "unmeasurable" | null;
  observed_order: number | null; order_iteration_converged: boolean | null; extrapolated: number | null;
  e_a21: number | null; e_ext21: number | null; gci_fine: number | null; gci_medium: number | null;
  asymptotic_ratio: number | null; asymptotic: boolean; reasons: string[];
}
export interface GridStudy {
  format: "quasar-cfd-grid-convergence/1";
  method: string;
  quantity: string;
  p_formal: number;
  dimension: number | null;
  tolerances: Record<string, number | number[]>;
  grids: { label: string; run_id?: string; cells?: number; h: number; value: number; iterative_error: number | null; termination?: string; converged?: boolean }[];
  used: string[];
  prerequisites: { check: string; ok: boolean; detail: string }[];
  verdict: "asymptotic" | "not_asymptotic" | "oscillatory" | "divergent" | "unmeasurable" | "prerequisites_not_met";
  result: GridTriplet | null;
  domain_note: string;
  scope: string;
}
export const postGridConvergence = (body: { run_ids: string[]; quantity: "cd" | "cl"; p_formal?: number }, signal?: AbortSignal) =>
  post<GridStudy>("/grid-convergence", body, signal);

/** Como `loadNativeSurface`, pero null también si falla (para los consumidores tolerantes). */
export async function getNativeSurface(id: string, partial = false): Promise<SurfaceData | null> {
  try {
    return await loadNativeSurface(id, partial);
  } catch {
    return null;
  }
}

const TYPED = { "<f4": Float32Array, "<u4": Uint32Array, "<u2": Uint16Array } as const;
const REQUIRED = ["points", "triangles", "tri_face", "face_zone"];

const isInt = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0;

/** Comprueba el índice (formato, tamaños, offsets, formas y asociación); `buf` añade longitud. */
export function validateSurfaceIndex(index: SurfaceIndex, buf?: ArrayBuffer): void {
  const fail = (regla: string, msg: string): never => {
    throw new SurfaceDecodeError(regla, msg);
  };
  if (!index || typeof index !== "object") fail("indice_invalido", "el índice no es un objeto");
  if (!(SURFACE_FORMATS as readonly string[]).includes(index.format)) fail("formato_desconocido", `formato ${String(index.format)}`);
  if ((index.byte_order ?? "little") !== "little") fail("orden_bytes", "sólo little-endian");
  if (!isInt(index.bytes) || !isInt(index.faces) || !index.blocks || typeof index.blocks !== "object") fail("indice_invalido", "bytes, faces o blocks inválidos");
  if (buf && buf.byteLength !== index.bytes) fail("longitud", `el binario tiene ${buf.byteLength} bytes y el índice dice ${index.bytes}`);
  for (const r of REQUIRED) if (!index.blocks[r]) fail("bloque_ausente", `falta el bloque ${r}`);
  const spans: [number, number, string][] = [];
  for (const [name, b] of Object.entries(index.blocks)) {
    const Ctor = TYPED[b.dtype as keyof typeof TYPED];
    if (!Ctor) fail("tipo_invalido", `${name}: tipo ${b.dtype}`);
    if (!Array.isArray(b.shape) || b.shape.length < 1 || b.shape.length > 2 || !b.shape.every(isInt)) fail("forma_invalida", `${name}: forma`);
    if (!isInt(b.offset)) fail("offset_invalido", `${name}: offset`);
    const end = b.offset + b.shape.reduce((a, c) => a * c, 1) * Ctor.BYTES_PER_ELEMENT;
    if (end > index.bytes) fail("fuera_de_rango", `${name}: el bloque pasa del final del binario`);
    spans.push([b.offset, end, name]);
    if (!REQUIRED.includes(name)) {
      if (b.shape[0] !== index.faces) fail("asociacion_invalida", `${name}: ${b.shape[0]} valores para ${index.faces} caras`);
      if (b.shape.length === 2 && b.shape[1] !== 3) fail("forma_invalida", `${name}: sólo escalares o vectores de 3`);
    }
  }
  spans.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < spans.length; i++) if (spans[i][0] < spans[i - 1][1]) fail("solapamiento", `${spans[i - 1][2]} y ${spans[i][2]} se solapan`);
  const sh = (n: string) => index.blocks[n].shape;
  if (sh("points").length !== 2 || sh("points")[1] !== 3) fail("forma_invalida", "points tiene que ser (N, 3)");
  if (sh("triangles").length !== 2 || sh("triangles")[1] !== 3) fail("forma_invalida", "triangles tiene que ser (N, 3)");
  if (sh("tri_face").length !== 1 || sh("tri_face")[0] !== sh("triangles")[0]) fail("forma_invalida", "tri_face no tiene un valor por triángulo");
  if (sh("face_zone").length !== 1 || sh("face_zone")[0] !== index.faces) fail("forma_invalida", "face_zone no tiene un valor por cara");
}

/**
 * Bloques de `surface.bin` según su índice (little-endian), validados: formato, longitud, offsets,
 * formas, asociación, índices dentro de rango y puntos finitos. Los campos pueden tener NaN.
 */
export function decodeSurface(index: SurfaceIndex, buf: ArrayBuffer): SurfaceData {
  validateSurfaceIndex(index, buf);
  const view = (name: string) => {
    const b = index.blocks[name];
    const Ctor = TYPED[b.dtype as keyof typeof TYPED];
    const n = b.shape.reduce((a, c) => a * c, 1);
    // copia alineada: el desplazamiento de un bloque no tiene por qué ser múltiplo de 4
    return new Ctor(buf.slice(b.offset, b.offset + n * Ctor.BYTES_PER_ELEMENT));
  };
  const fields: Record<string, Float32Array> = {};
  for (const name of Object.keys(index.blocks)) {
    if (!REQUIRED.includes(name) && index.blocks[name].dtype === "<f4") fields[name] = view(name) as Float32Array;
  }
  const points = view("points") as Float32Array;
  const triangles = view("triangles") as Uint32Array;
  const triFace = view("tri_face") as Uint32Array;
  const faceZone = view("face_zone") as Uint16Array;
  const fail = (regla: string, msg: string): never => {
    throw new SurfaceDecodeError(regla, msg);
  };
  for (let i = 0; i < points.length; i++) if (!Number.isFinite(points[i])) fail("no_finito", "hay coordenadas no finitas");
  const np = points.length / 3;
  for (let i = 0; i < triangles.length; i++) if (triangles[i] >= np) fail("indice_fuera", "un triángulo apunta a un nodo inexistente");
  for (let i = 0; i < triFace.length; i++) if (triFace[i] >= index.faces) fail("indice_fuera", "un triángulo apunta a una cara inexistente");
  const nz = Math.max(index.zones?.length ?? 0, 1);
  for (let i = 0; i < faceZone.length; i++) if (faceZone[i] >= nz) fail("indice_fuera", "una cara apunta a una zona inexistente");
  return { index, points, triangles, triFace, faceZone, fields };
}

/** Descarga autenticada (`vtu` o `csv`, o el informe). false si falla. */
export async function downloadNative(id: string, format: "vtu" | "csv" | "report"): Promise<boolean> {
  if (!getAccessToken()) return false;
  try {
    const res = await fetchWithAuth(`${run(id)}/download?format=${format}`);
    if (!res.ok) return false;
    const disposition = res.headers.get("Content-Disposition") ?? "";
    const name = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? `${id}_${format}`;
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return true;
  } catch {
    return false;
  }
}

// ── Pantalla 3: formulario del caso ──────────────────────────────────────────

export interface CfdCaseForm {
  /** The VOF material system and physical time, preserved when reopening a two-phase run. */
  system?: CfdSystemSpec | null;
  title?: string;
  flightConditions?: FlightConditions | null;
  flightDirection?: number[] | null;
  /** Instantáneas parciales que se conservan (17.3); el solver guarda una cada `snapshot_every`. */
  snapshotKeep?: number;
  physics: PhysicsModel;
  saFreestreamRatio?: number;
  speedMode: "velocity" | "mach";
  velocity: number;
  mach: number;
  pressure: number;
  temperature: number;
  /** Longitud de referencia (m); null ⇒ la del cuerpo que mide el backend. */
  refLength: number | null;
  refArea: number | null;
  reference?: ReferenceSpec;
  fluid: FluidSpec;
  /** Sólo las zonas que el usuario cambió: las demás toman la condición por defecto de su tipo. */
  boundaries: Record<string, BoundarySpec>;
  numerics: NumericsSpec;
  convergence: ConvergenceSpec;
  /** Fase 19 (pantalla 12): rotor con pared que gira o región MRF; null o ausente ⇒ sin rotación. */
  rotation?: RotationForm | null;
  periodic?: RotationalPeriodicSpec[];
  /** Fase 35: «Cálculo»: automático, CPU o GPU. Ausente ⇒ automático. */
  compute?: ComputeBackend;
  /** Bloque M (MHD): bobina de inducción; null o ausente ⇒ sin inducción. */
  induction?: CfdInductionSpec | null;
}

export function defaultCaseForm(): CfdCaseForm {
  return {
    physics: "euler",
    speedMode: "velocity",
    velocity: 50,
    mach: 0.5,
    pressure: 101325,
    temperature: 288.15,
    refLength: null,
    refArea: null,
    fluid: { ...AIR },
    boundaries: {},
    numerics: { flux: "ausm", order: 2, limiter: "venkatakrishnan", venkat_k: 5, preconditioning: "auto", cfl_start: 5, cfl_max: 1000 },
    convergence: { orders: 5, max_iterations: 500, force_tolerance: null },
  };
}

/** Condición por defecto de una zona según el tipo que marcó el mallador (espejo de `boundary.py`). */
export function defaultBoundary(kind: ZoneKind, physics: PhysicsModel): BoundaryType {
  if (kind === "wall" || kind === "patch") return physics === "euler" ? "slip_wall" : "no_slip_wall";
  if (kind === "inlet") return "velocity_inlet";
  if (kind === "outlet") return "pressure_outlet";
  if (kind === "farfield") return "farfield";
  return "symmetry";
}

/** Condición efectiva de una zona: la elegida o la de su tipo. */
export function zoneCondition(form: CfdCaseForm, zone: MeshZone): BoundarySpec {
  return form.boundaries[zone.name] ?? { type: defaultBoundary(zone.kind, form.physics) };
}

/** Lo que un motor no admite, con la clave i18n de la explicación (o null si lo admite). */
export function engineLimit(engine: CfdEngine, type: BoundaryType, physics: PhysicsModel): string | null {
  if (engine === "quasar") {
    if (type === "no_slip_wall" && physics === "euler") return "cad.cfd.physics.limit.eulerNoSlip";
    return null;
  }
  // Fluent (`cfd-solve/1.0`): las condiciones salen del tipo de zona del mallador, sin edición por zona.
  if (type === "farfield") return "cad.cfd.physics.limit.fluentFarfield";
  if (type === "total_pressure_inlet" || type === "supersonic_inlet") return "cad.cfd.physics.limit.fluentInlet";
  return "cad.cfd.physics.limit.fluentPerZone";
}

export function engineModelLimit(engine: CfdEngine, physics: PhysicsModel): string | null {
  if (physics === "sa" && engine === "fluent") return "cad.cfd.physics.limit.fluentSa";
  if (engine === "fluent" && physics === "euler") return "cad.cfd.physics.limit.fluentEuler";
  return null;
}

/** μ por Sutherland o constante (Pa·s). */
export function viscosity(fluid: FluidSpec, T: number): number {
  if (fluid.viscosity_law === "constant") return fluid.mu;
  const { mu, sutherland_T_ref: Tr, sutherland_S: S } = fluid;
  return mu * Math.pow(T / Tr, 1.5) * ((Tr + S) / (T + S));
}

export interface Freestream {
  sound: number;
  velocity: number;
  mach: number;
  density: number;
  mu: number;
  /** Re con la longitud de referencia (null si no hay longitud). */
  reynolds: number | null;
  dynamicPressure: number;
}

/** Corriente libre derivada en vivo: Mach, Reynolds (Sutherland), densidad y presión dinámica. */
export function freestream(form: CfdCaseForm, bodyLength: number | null): Freestream {
  const { gamma, R } = form.fluid;
  const T = form.temperature;
  const sound = Math.sqrt(gamma * R * T);
  const velocity = form.speedMode === "velocity" ? form.velocity : form.mach * sound;
  const mach = velocity / sound;
  const density = form.pressure / (R * T);
  const mu = viscosity(form.fluid, T);
  const L = form.refLength ?? bodyLength;
  return { sound, velocity, mach, density, mu, reynolds: L && L > 0 ? (density * velocity * L) / mu : null, dynamicPressure: 0.5 * density * velocity * velocity };
}

export const LOW_MACH = 0.3;
export const LAMINAR_RE_LIMIT = 5e5;

export type CaseWarningCode = "lowMach" | "lowMachNoPrecond" | "supersonic" | "laminarHighRe" | "saYplus" | "meshFail" | "secondOrderTets" | "fluentCompressible";

export interface CaseWarning {
  code: CaseWarningCode;
  tone: "info" | "warn";
  vars?: Record<string, string>;
}

const fmt3 = (x: number) => (Math.abs(x) >= 1e4 || (Math.abs(x) < 1e-2 && x !== 0) ? x.toExponential(2) : x.toPrecision(3));

/** Avisos en vivo de la pantalla 3 (mismos umbrales que `physics_warnings` del backend). */
export function caseWarnings(form: CfdCaseForm, fs: Freestream, opts: { engine: CfdEngine; verdict?: string | null; tetMesh?: boolean }): CaseWarning[] {
  const out: CaseWarning[] = [];
  const M = { mach: fmt3(fs.mach) };
  if (opts.verdict === "fail") out.push({ code: "meshFail", tone: "warn" });
  if (fs.mach < LOW_MACH && opts.engine === "quasar") {
    out.push(form.numerics.preconditioning === "off" ? { code: "lowMachNoPrecond", tone: "warn", vars: M } : { code: "lowMach", tone: "info", vars: M });
  }
  if (fs.mach > 1) out.push({ code: "supersonic", tone: "warn", vars: M });
  if (form.physics === "laminar" && fs.reynolds !== null && fs.reynolds > LAMINAR_RE_LIMIT) out.push({ code: "laminarHighRe", tone: "warn", vars: { re: fmt3(fs.reynolds) } });
  if (form.physics === "sa") out.push({ code: "saYplus", tone: "warn" });
  if (opts.engine === "quasar" && opts.tetMesh && form.numerics.order === 2 && form.numerics.limiter === "none") out.push({ code: "secondOrderTets", tone: "warn" });
  if (opts.engine === "fluent" && fs.mach > LOW_MACH) out.push({ code: "fluentCompressible", tone: "warn", vars: M });
  return out;
}

export interface FormIssue {
  key: string;
  vars?: Record<string, string>;
}

/** Problemas que impiden lanzar (espejo de la validación cruzada del contrato), o []. */
export function formIssues(form: CfdCaseForm, zones: MeshZone[], engine: CfdEngine, cellZones: CellZoneInfo[] = []): FormIssue[] {
  const out: FormIssue[] = [];
  const mp = form.system?.multiphase;
  if (mp) {
    const time = form.system?.time?.physical;
    const vector = (v: number[] | null | undefined) => !!v && v.length === 3 && v.every(Number.isFinite);
    const patchesOk = (mp.initial ?? []).every(p => {
      if (p.alpha !== undefined && !(p.alpha >= 0 && p.alpha <= 1)) return false;
      if (p.shape === "box") return vector(p.min) && vector(p.max) && p.min!.every((x, i) => x < p.max![i]);
      if (p.shape === "half_space") return vector(p.point) && vector(p.normal) && p.normal!.some(x => x !== 0);
      return vector(p.center) && (p.radius ?? 0) > 0 && (p.shape !== "cylinder" || (vector(p.axis) && p.axis!.some(x => x !== 0)));
    });
    if (engine !== "quasar" || form.physics === "sa" || form.rotation || (form.periodic ?? []).length ||
        form.speedMode !== "velocity" || form.numerics.flux === "roe" || mp.phases.length !== 2 ||
        mp.phases[0] === mp.phases[1] || !patchesOk || !vector(mp.gravity ?? [0, 0, 0]) ||
        (mp.reference_point != null && !vector(mp.reference_point)) ||
        !(Number.isFinite(mp.surface_tension ?? 0) && (mp.surface_tension ?? 0) >= 0) ||
        !((mp.background_alpha ?? 0) >= 0 && (mp.background_alpha ?? 0) <= 1) ||
        form.system?.time?.mode !== "transient" || !time || !(time.end_time > 0) ||
        !((time.dt ?? time.cfl ?? 0) > 0) || !(time.inner_max_iterations! > 0) || !(time.inner_orders! > 0)) {
      out.push({ key: "cad.cfd.vof.formInvalid" });
    }
    for (const zone of zones) {
      const b = zoneCondition(form, zone);
      if (!["slip_wall", "no_slip_wall", "symmetry", "velocity_inlet", "pressure_outlet"].includes(b.type) ||
          WALL_THERMAL_VALUES.some(k => b[k] != null) ||
          (b.type === "velocity_inlet" && b.volume_fraction == null) ||
          (b.volume_fraction != null && !(b.volume_fraction >= 0 && b.volume_fraction <= 1))) {
        out.push({ key: "cad.cfd.vof.boundaryInvalid", vars: { zone: zone.name } });
      }
    }
  }
  out.push(...periodicIssues(form, zones, engine));
  if (form.rotation) out.push(...rotationIssues(form.rotation, zones, cellZones, engine));
  const pos = (x: number | null | undefined) => typeof x === "number" && Number.isFinite(x) && x > 0;
  if (!pos(form.pressure) || !pos(form.temperature)) out.push({ key: "cad.cfd.physics.issue.state" });
  if (form.speedMode === "velocity" ? !(form.velocity >= 0) : !(form.mach >= 0)) out.push({ key: "cad.cfd.physics.issue.speed" });
  const model = engineModelLimit(engine, form.physics);
  if (model) out.push({ key: model });
  if (engine === "fluent") return out;
  const fs = freestream(form, null);
  const physicalZones = zones.filter(z => !periodicZone(form, z.name));
  if (form.physics === "sa" && !physicalZones.some((z) => zoneCondition(form, z).type === "no_slip_wall")) out.push({ key: "cad.cfd.physics.issue.saWall" });
  for (const z of physicalZones) {
    const b = zoneCondition(form, z);
    if (b.type !== "no_slip_wall") continue;
    const mode = wallThermalMode(b);
    if (mode === "conflict" || mode === "incomplete") out.push({ key: `cad.cfd.physics.issue.wallThermal_${mode}`, vars: { zone: z.name } });
  }
  const outletP = physicalZones.map((z) => zoneCondition(form, z)).filter((b) => b.type === "pressure_outlet").map((b) => b.pressure ?? form.pressure);
  for (const z of physicalZones) {
    const b = zoneCondition(form, z);
    const lim = engineLimit(engine, b.type, form.physics);
    if (lim) out.push({ key: lim, vars: { zone: z.name } });
    if (b.type === "total_pressure_inlet") {
      if (!pos(b.total_pressure) || !pos(b.total_temperature)) out.push({ key: "cad.cfd.physics.issue.totals", vars: { zone: z.name } });
      else if (b.total_pressure! <= Math.max(form.pressure, ...outletP)) out.push({ key: "cad.cfd.physics.issue.p0", vars: { zone: z.name } });
    }
    if (b.type === "supersonic_inlet" && !((b.mach ?? fs.mach) > 1)) out.push({ key: "cad.cfd.physics.issue.supersonic", vars: { zone: z.name } });
  }
  if (form.numerics.cfl_max < form.numerics.cfl_start) out.push({ key: "cad.cfd.physics.issue.cfl" });
  return out;
}

/** Petición `cfd-native/1.1` a partir del formulario (sólo para el motor Quasar). Con rotación lleva
 * `system` (`lib/cfdRotation.ts`) y el gas va como material, sin `fluid`. */
export function buildNativeRequest(form: CfdCaseForm, meshRunId: string, zones: MeshZone[], direction?: string | number[] | null,
  cellZones: CellZoneInfo[] = []): CfdNativeRequest {
  let boundaries: Record<string, BoundarySpec> = {};
  const physicalZones = zones.filter(z => !periodicZone(form, z.name));
  const names = new Set(physicalZones.map((z) => z.name));
  for (const [name, b] of Object.entries(form.boundaries)) {
    if (!names.has(name)) continue;
    const spec: BoundarySpec = { type: b.type };
    for (const k of BOUNDARY_VALUES[b.type]) {
      const v = b[k];
      if (v !== null && v !== undefined) (spec as unknown as Record<string, unknown>)[k] = v;
    }
    if (form.system?.multiphase && b.volume_fraction != null) spec.volume_fraction = b.volume_fraction;
    boundaries[name] = spec;
  }
  const rotation = form.rotation ? buildRotationSystem(form.rotation, form.fluid, cellZones) : null;
  if (rotation) boundaries = withWallFrames(boundaries, rotation.frames, physicalZones, (z) => defaultBoundary(z.kind, form.physics));
  const periodic = (form.periodic ?? []).map(p => ({ ...p, axis: unitAxis(p.axis) ?? p.axis }));
  const system: CfdSystemSpec | null = rotation?.system ?? (form.system ? structuredClone(form.system) : null) ?? (periodic.length ? { contract: "cfd-system/1.0" as const,
    regions: [{ id: "fluid", material: "gas" }], materials: [caseGasMaterial(form.fluid)] } : null);
  if (system && periodic.length) system.periodic = periodic;
  return {
    contract: "cfd-native/1.1",
    title: form.title || null,
    flight_conditions: form.flightConditions ?? null,
    mesh_run_id: meshRunId,
    physics: form.physics,
    ...(form.physics === "sa" ? { sa_freestream_ratio: form.saFreestreamRatio ?? 3 } : {}),
    ...(system ? { system } : { fluid: { ...form.fluid } }),
    freestream: {
      ...(form.speedMode === "velocity" ? { velocity: form.velocity } : { mach: form.mach }),
      pressure: form.pressure,
      temperature: form.temperature,
      ...(form.flightConditions ? { direction: form.flightDirection ?? null } : direction !== undefined && direction !== null ? { direction } : {}),
    },
    boundaries,
    numerics: { ...form.numerics },
    convergence: { ...form.convergence },
    reference: { ...form.reference, area: form.refArea, length: form.refLength },
    snapshot_every: 25,
    snapshot_keep: form.snapshotKeep ?? 3,
    ...(form.compute && form.compute !== "auto" ? { compute: { backend: form.compute } } : {}),
    ...(form.induction && form.fluid.electrical_conductivity && !form.system?.multiphase ? { induction: form.induction } : {}),
  };
}

/** `changes` del arranque en caliente: la petición del formulario más lo que hay que BORRAR de la madre
 *  (el backend fusiona): `boundaries[zona] = null` para las zonas que la madre tenía y el formulario ya
 *  no, y `compute: null` cuando el formulario está en automático. */
export function warmStartChanges(req: CfdNativeRequest, parent: CfdNativeRequest | null): ResumeChanges {
  const boundaries: Record<string, BoundarySpec | null> = { ...req.boundaries };
  for (const zone of Object.keys(parent?.boundaries ?? {})) {
    if (!(zone in boundaries)) boundaries[zone] = null;
  }
  return { ...req, boundaries, compute: req.compute ?? null };
}

/** Formulario a partir de una petición ya lanzada (para reabrir una corrida). */
export function formFromRequest(req: CfdNativeRequest): CfdCaseForm {
  const base = defaultCaseForm();
  const fs = req.freestream;
  const rot = rotationFromSystem(req.system, req.boundaries);
  return {
    ...base,
    system: req.system?.multiphase ? structuredClone(req.system) : null,
    title: req.title ?? "",
    snapshotKeep: req.snapshot_keep ?? 3,
    flightConditions: req.flight_conditions ?? null,
    flightDirection: Array.isArray(fs.direction) ? fs.direction : null,
    physics: req.physics,
    saFreestreamRatio: req.sa_freestream_ratio ?? 3,
    speedMode: fs.mach !== null && fs.mach !== undefined ? "mach" : "velocity",
    velocity: fs.velocity ?? base.velocity,
    mach: fs.mach ?? base.mach,
    pressure: fs.pressure,
    temperature: fs.temperature,
    refLength: req.reference?.length ?? null,
    refArea: req.reference?.area ?? null,
    // Una petición 1.0 suponía «arriba» = +y: se traduce a la vertical del caso (visible y editable), no a un
    // lift_direction fijo que luego se arrastra a mallas con otra vertical (el Cl acabaría midiendo la fuerza lateral).
    reference: { ...req.reference, ...(req.contract === "cfd-native/1.0" && !req.reference.lift_direction ? { vertical: [0, 1, 0] } : {}) },
    fluid: { ...base.fluid, ...req.fluid, ...fluidFromSystem(req.system) },
    boundaries: Object.fromEntries(Object.entries(req.boundaries).map(([k, b]) => {
      const rest = { ...b };
      delete rest.frame;
      return [k, rest];
    })),
    rotation: rot?.rotation ?? null,
    periodic: req.system?.periodic?.map(p => ({ ...p, zones: [...p.zones], axis: [...p.axis], origin: [...p.origin] })) ?? [],
    numerics: { ...base.numerics, ...req.numerics },
    convergence: { ...base.convergence, ...req.convergence },
    compute: req.compute?.backend ?? "auto",
    induction: req.induction ?? null,
  };
}

// ── Pantalla 4: ejecución ────────────────────────────────────────────────────

export type RunPhase = "queued" | "solving" | "converged" | "unconverged" | "cancelled" | "error";

/** ¿Terminó convergida? Un estacionario sólo con `status === "converged"` (`forces_stable` y
 *  `max_iterations` no lo son); un transitorio termina con `status === "completed"` (y
 *  `mode === "transient"`) y cuenta como convergido cuando el backend marca `converged`. */
export function terminatedConverged(status: string | null | undefined, converged: boolean | null | undefined,
                                    mode?: string | null): boolean {
  if (status === "converged") return true;
  return (mode === "transient" || status === "completed") && converged === true;
}

export function runPhase(st: NativeRunStatus | null): RunPhase | null {
  if (!st) return null;
  if (st.status === "queued") return "queued";
  if (st.status === "running") return "solving";
  if (st.status === "ok") return (st.summary?.convergence_status ? terminatedConverged(st.summary.convergence_status, st.summary.converged) : st.summary?.converged) ? "converged" : "unconverged";
  if (st.status === "cancelled") return "cancelled";
  return "error";
}

export const isLive = (st: NativeRunStatus | null) => !!st && (st.status === "queued" || st.status === "running");

export interface RunIndicators {
  iteration: number;
  maxIterations: number;
  /** Peor caída entre continuidad, cantidad de movimiento y energía (órdenes). */
  drop: number | null;
  criterion: number;
  cfl: number | null;
  sPerIter: number | null;
  massImbalance: number | null;
}

export function runIndicators(live: LiveMonitor | null | undefined, conv: ConvergenceSpec): RunIndicators {
  const d = live?.drop_orders;
  return {
    iteration: live?.iteration ?? 0,
    maxIterations: conv.max_iterations,
    drop: d ? Math.min(d.continuity, d.momentum, d.energy, d.sa ?? Infinity) : null,
    criterion: conv.orders,
    cfl: live?.cfl ?? null,
    sPerIter: live?.s_per_iter ?? null,
    massImbalance: live?.mass_imbalance ?? null,
  };
}

/** Residuos escalados por grupo (continuidad, movimiento = norma de las tres, energía) de cada iteración. */
export function residualSeries(history: LiveMonitor[]): { iteration: number; continuity: number; momentum: number; energy: number; sa: number }[] {
  return history.map((h) => ({
    iteration: h.iteration,
    continuity: 10 ** -h.drop_orders.continuity,
    momentum: 10 ** -h.drop_orders.momentum,
    energy: 10 ** -h.drop_orders.energy,
    sa: h.drop_orders.sa === undefined ? NaN : 10 ** -h.drop_orders.sa,
  }));
}

/** Variación (máx − mín) de Cd y Cl en las últimas `window` iteraciones, o null sin fuerzas. */
export function forceSpread(history: LiveMonitor[], window = 50): { cd: number; cl: number } | null {
  const win = history.slice(-window).filter((h) => h.cd !== null && h.cl !== null);
  if (win.length < 2) return null;
  const span = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
  return { cd: span(win.map((h) => h.cd as number)), cl: span(win.map((h) => h.cl as number)) };
}

// ── Pantalla 5: resultados ───────────────────────────────────────────────────

export interface CoefficientRow {
  key: "cd" | "cl" | "cm";
  quasar: number | null;
  fluent: number | null;
  /** Diferencia relativa (Quasar − Fluent) / |Fluent|, o null. */
  delta: number | null;
}

/** Cd, Cl y Cm (componente de cabeceo, la z del eje de momentos) de Quasar frente a Fluent. */
export function coefficientRows(report: NativeReport, fluent: { cd?: number | null; cl?: number | null; cm?: number | null; reference?: NativeReport["reference"] } | null): CoefficientRow[] {
  const cm = typeof report.forces.c_pitch === "number" ? report.forces.c_pitch : Array.isArray(report.forces.cm) ? report.forces.cm[2] : null;
  const q = { cd: report.forces.cd ?? null, cl: report.forces.cl ?? null, cm };
  return (["cd", "cl", "cm"] as const).map((key) => {
    const aligned = (a: number[] | undefined, b: number[] | undefined) => !!a && !!b && a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 1e-10);
    const matched = fluent?.reference && Math.abs(fluent.reference.area - report.reference.area) < 1e-10
      && (["drag", "lift", "side"] as const).every((axis) => aligned(fluent.reference?.directions?.[axis], report.reference.directions?.[axis]))
      && (key !== "cm" || (aligned(fluent.reference.moment_center, report.reference.moment_center)
        && Math.abs((fluent.reference.pitch_length ?? fluent.reference.length) - (report.reference.pitch_length ?? report.reference.length)) < 1e-10));
    const f = matched ? fluent?.[key] ?? null : null;
    const v = q[key];
    return { key, quasar: v, fluent: f, delta: v !== null && f !== null && Math.abs(f) > 1e-12 ? (v - f) / Math.abs(f) : null };
  });
}

/** Reparto del arrastre: fracción de presión y de fricción (null si Cd ≈ 0). */
export function dragSplit(report: NativeReport): { pressure: number; friction: number } | null {
  const p = report.forces.cd_pressure ?? 0;
  const v = report.forces.cd_viscous ?? 0;
  const tot = p + v;
  if (Math.abs(tot) < 1e-12) return null;
  return { pressure: p / tot, friction: v / tot };
}

export type SolutionVerdict = "good" | "check" | "poor";

/** Calidad de la solución: convergencia, balance de masa y veredicto de la malla. */
export function solutionQuality(report: NativeReport): { verdict: SolutionVerdict; reasons: string[] } {
  const reasons: string[] = [];
  const conv = report.convergence;
  if (!terminatedConverged(conv.status, conv.converged, conv.mode)) reasons.push("notConverged");
  if (report.assessment?.physical_admissibility.status === "fail") reasons.push("physicalFail");
  if (report.mass_imbalance > 1e-2) reasons.push("massImbalance");
  else if (report.mass_imbalance > 1e-3) reasons.push("massImbalanceSmall");
  if (report.mesh.quality_verdict === "fail") reasons.push("meshFail");
  else if (report.mesh.quality_verdict === "warn") reasons.push("meshWarn");
  if (report.turbulence && report.turbulence.yplus.max > 2) reasons.push("saYplus");
  const poor = reasons.some((r) => r === "notConverged" || r === "massImbalance" || r === "meshFail" || r === "physicalFail");
  if (!poor && report.assessment && !report.assessment.accepted) reasons.push("incompleteAssessment");
  return { verdict: poor ? "poor" : reasons.length ? "check" : "good", reasons };
}

export type ResultField = "cp" | "pressure" | "mach" | "shear";

/** Cada campo de la pantalla 5 en la superficie y en el volumen (τ en pared no tiene campo de volumen). */
export const RESULT_FIELDS: { id: ResultField; surface: SurfaceField; volume: VolumeField | null }[] = [
  { id: "cp", surface: "cp", volume: "cp" },
  { id: "pressure", surface: "p", volume: "pressure" },
  { id: "mach", surface: "mach", volume: "mach" },
  { id: "shear", surface: "shear_magnitude", volume: null },
];

/** Rango común de las capas visibles (para una sola barra de color). */
export function combinedRange(parts: ([number, number] | null | undefined)[]): [number, number] | null {
  const ok = parts.filter((p): p is [number, number] => !!p && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (!ok.length) return null;
  const lo = Math.min(...ok.map((p) => p[0]));
  const hi = Math.max(...ok.map((p) => p[1]));
  return lo === hi ? [lo - 0.5 * (Math.abs(lo) || 1), hi + 0.5 * (Math.abs(hi) || 1)] : [lo, hi];
}

/** Unidad de un campo de superficie o de volumen. */
export const FIELD_UNITS: Record<string, string> = {
  cp: "",
  p: "Pa",
  pressure: "Pa",
  mach: "",
  shear_magnitude: "Pa",
  T: "K",
  temperature: "K",
  heat_flux: "W/m²",
  speed: "m/s",
  density: "kg/m³",
};

/** Rango de un campo de superficie restringido a las zonas visibles. */
export function fieldRange(s: SurfaceData, field: string, visibleZones: Set<number>): [number, number] | null {
  const v = s.fields[field];
  if (!v) return null;
  let lo = Infinity;
  let hi = -Infinity;
  for (let f = 0; f < s.faceZone.length; f++) {
    if (!visibleZones.has(s.faceZone[f])) continue;
    const x = v[f];
    if (Number.isFinite(x)) {
      lo = Math.min(lo, x);
      hi = Math.max(hi, x);
    }
  }
  return lo <= hi ? [lo, hi] : null;
}

/** Zonas que el visor muestra por defecto: las paredes (y todas si no hay ninguna). */
export function defaultVisibleZones(index: SurfaceIndex): Set<number> {
  const walls = index.zones.filter((z) => z.kind === "wall" || z.kind === "patch").map((z) => z.index);
  return new Set(walls.length ? walls : index.zones.map((z) => z.index));
}
