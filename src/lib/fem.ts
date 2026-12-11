// Cliente del solver estructural FEM (`/api/fem`, worker numpy/scipy aislado).
//
// Mismo patrón que `meshing.ts`: todo por `fetchWithAuth`, lecturas tolerantes (null / []) para
// el sondeo, y los tipos son ESPEJO del contrato `fem-solve/1.1` (`services/fem/contract.py`, que
// admite también `1.0`) y de su `report.json` / `preview.json`. Unidades SI: m, N, Pa, kg/m³, W.

import { fetchWithAuth, getAccessToken } from "./auth";
import { API_BASE } from "./api";

const BASE = `${API_BASE}/api/fem`;

// ── Contrato `fem-solve/1.1` ──────────────────────────────────────────────────

export type FemAnalysisType = "static" | "modal" | "thermal" | "campbell" | "buckling";
export type SupportType = "fixed" | "symmetry" | "displacement" | "cylindrical";
export type LoadType = "pressure" | "force" | "normal_force";
export type ThermalBCType = "temperature" | "heat_flux" | "convection" | "adiabatic";

export interface MaterialProps {
  name: string;
  E: number;
  nu: number;
  density: number;
  yield_strength?: number | null;
  ultimate_strength?: number | null;
  /** Conductividad térmica, W/(m·K) (térmico). */
  k?: number | null;
  /** Dilatación térmica lineal, 1/K (tensión térmica). */
  alpha?: number | null;
}

export interface MaterialAssignment {
  bodies: string[];
  material: string | MaterialProps;
}

export type Vec3 = [number, number, number];
/** Estado de una dirección de un apoyo cilíndrico. */
export type CylinderDirection = "fixed" | "free";
export type CylinderDirectionKey = "radial" | "tangential" | "axial";
export const CYLINDER_DIRECTIONS: CylinderDirectionKey[] = ["radial", "tangential", "axial"];
export type CoordinateSystemType = "cartesian" | "cylindrical";
export type StabilizationMode = "none" | "auto";

/** Nombre de un sistema de coordenadas (el mismo patrón que el contrato). */
export const SYSTEM_ID_RE = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;

/**
 * Sistema de coordenadas local (`fem-solve/1.1`). `axis` = eje local 3 en cartesiano o eje axial en
 * cilíndrico; `x_axis` (eje local 1, sólo cartesiano) se ortogonaliza respecto a `axis`. SI (m).
 */
export interface FemCoordinateSystem {
  id: string;
  type: CoordinateSystemType;
  origin: Vec3;
  axis: Vec3;
  x_axis?: Vec3 | null;
}

export interface FemSupport {
  group: string;
  /** Varias caras con el mismo apoyo; `group` es su unión canónica `a+b`. */
  groups?: string[];
  type: SupportType;
  /** `displacement` sin `system`: componentes GLOBALES (m); las `null` quedan libres. */
  ux?: number | null;
  uy?: number | null;
  uz?: number | null;
  /** Sólo `displacement` y `cylindrical`: `id` de `coordinate_systems`; vacío = global / eje propio. */
  system?: string | null;
  /** `displacement` con sistema cartesiano (m). */
  u1?: number | null;
  u2?: number | null;
  u3?: number | null;
  /** `displacement` con sistema cilíndrico: radial, tangencial y axial (m). */
  ur?: number | null;
  ut?: number | null;
  ua?: number | null;
  /** `cylindrical`: cada dirección «fixed» (por defecto) o «free» (no las tres libres). */
  radial?: CylinderDirection;
  tangential?: CylinderDirection;
  axial?: CylinderDirection;
  /** `cylindrical` con eje explícito (m); van juntos y excluyen `system`. Sin nada, el eje sale de la cara. */
  axis_origin?: Vec3 | null;
  axis_direction?: Vec3 | null;
}

/** Componentes impuestas de un `displacement` según el sistema: globales, locales cartesianas o cilíndricas. */
export type DisplacementFamily = "global" | "cartesian" | "cylindrical";
export const DISPLACEMENT_KEYS: Record<DisplacementFamily, ("ux" | "uy" | "uz" | "u1" | "u2" | "u3" | "ur" | "ut" | "ua")[]> = {
  global: ["ux", "uy", "uz"],
  cartesian: ["u1", "u2", "u3"],
  cylindrical: ["ur", "ut", "ua"],
};

/** Sistema (de la lista del caso) al que apunta un apoyo, o undefined si no usa ninguno o no existe. */
export function systemOf(s: Pick<FemSupport, "system">, systems: FemCoordinateSystem[] | undefined): FemCoordinateSystem | undefined {
  return s.system ? (systems ?? []).find((c) => c.id === s.system) : undefined;
}

/** Familia de componentes de un apoyo de desplazamiento (un sistema inexistente cuenta como cartesiano). */
export function displacementFamily(s: Pick<FemSupport, "system">, systems: FemCoordinateSystem[] | undefined): DisplacementFamily {
  if (!s.system) return "global";
  return systemOf(s, systems)?.type === "cylindrical" ? "cylindrical" : "cartesian";
}

/** Cómo se da el eje de un apoyo cilíndrico: de la cara, explícito o de un sistema. */
export type CylinderAxisMode = "auto" | "explicit" | "system";
export function cylinderAxisMode(s: Pick<FemSupport, "system" | "axis_origin" | "axis_direction">): CylinderAxisMode {
  if (s.system) return "system";
  return s.axis_origin || s.axis_direction ? "explicit" : "auto";
}

/** Eje global menos alineado con `axis` (el que el backend toma como eje 1 sin `x_axis`; empate ⇒ el primero). */
export function leastAlignedAxis(axis: number[]): Vec3 {
  const a = axis.map(Math.abs);
  const k = a.indexOf(Math.min(a[0], a[1], a[2]));
  return [0, 1, 2].map((i) => (i === k ? 1 : 0)) as Vec3;
}

const cross3 = (a: number[], b: number[]): number[] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm3 = (a: number[]) => Math.hypot(a[0], a[1], a[2]);

/** `x_axis` nulo o paralelo a `axis` (el validador del backend lo rechaza). */
export function xAxisIsDegenerate(axis: number[], xAxis: number[]): boolean {
  return norm3(cross3(axis, xAxis)) <= 1e-9 * norm3(axis) * norm3(xAxis);
}

/** Primer nombre `base`, `base2`, … que no está en uso. */
export function nextSystemId(systems: FemCoordinateSystem[], type: CoordinateSystemType): string {
  const base = type === "cylindrical" ? "cil" : "sis";
  const used = new Set(systems.map((c) => c.id));
  for (let i = 1; ; i++) {
    const id = `${base}${i}`;
    if (!used.has(id)) return id;
  }
}

export interface FemLoad {
  group: string;
  /** Varias caras con la misma carga; `group` es su unión canónica `a+b`. */
  groups?: string[];
  type: LoadType;
  value?: number | null;
  vector?: [number, number, number] | null;
}

/**
 * Condición térmica de la UI sobre una o varias caras. El contrato `ThermalBC` lleva UN grupo y
 * rechaza `groups`: `normalizeSolveRequest` la expande a una condición por cara al enviarla.
 * `temperature`: `temperature` (°C o K, la misma escala en todo el caso). `heat_flux`: `flux` en
 * W/m², positivo = calor que ENTRA. `convection`: `h` W/(m²·K) y `t_inf`. `adiabatic`: sin valores.
 */
export interface FemThermalBC {
  group: string;
  groups?: string[];
  type: ThermalBCType;
  temperature?: number | null;
  flux?: number | null;
  h?: number | null;
  t_inf?: number | null;
}

/** Generación volumétrica uniforme (W/m³) en grupos de cuerpos (`*` = el resto). */
export interface FemHeatSource {
  bodies: string[];
  power_density: number | null;
}

/** Campo de temperatura de un estático: uniforme (`temperature`) o corrida térmica `run_id` de la misma malla. */
export interface FemThermalLoad {
  temperature?: number | null;
  run_id?: string | null;
  reference_temperature: number;
}

/**
 * Estado de carga estático que da la rigidez geométrica: pretensión del modal (`analysis.prestress`) o
 * carga de referencia del pandeo (`analysis.reference_load`). En la UI sólo hay dos formas: `run_id`
 * (cadena, aunque vacía mientras se elige) de un estático de la MISMA malla, o inline: las cargas
 * viven en `loads`, `gravity`, `rotation` y `thermal_load` de la petición y aquí sólo cuelga
 * `spin_softening`. Los campos `loads…thermal_load` de este objeto son los del CABLE: sólo los trae
 * una petición guardada, y `fromWireRequest` los devuelve a la petición.
 */
export interface FemLoadState {
  run_id?: string | null;
  spin_softening?: boolean;
  loads?: FemLoad[];
  gravity?: Vec3 | null;
  rotation?: { rpm: number; axis_origin: Vec3; axis_direction: Vec3 } | null;
  thermal_load?: FemThermalLoad | null;
}

/** Diagrama de Campbell (`analysis.campbell`): velocidades de giro, órdenes de excitación y eje. */
export interface FemCampbellSpec {
  /** Estrictamente creciente, ≥ 2 valores; el primero puede ser 0. */
  rpm: number[];
  orders: number[];
  /** Nº de álabes: se añade a las órdenes. */
  blade_count?: number | null;
  axis_origin: Vec3;
  axis_direction: Vec3;
  /** Por defecto la mayor velocidad. */
  operating_rpm?: number | null;
  margin_pct: number;
  spin_softening: boolean;
  refine_crossings: boolean;
}

export interface FemSolveRequest {
  contract?: "fem-solve/1.0" | "fem-solve/1.1";
  title?: string | null;
  mesh: { mesh_run_id?: string | null; path?: string | null; units?: "m" | "mm" | null };
  analysis: {
    type: FemAnalysisType;
    /** Modal/Campbell: nº de modos; pandeo: nº de factores de carga. */
    modes: number;
    min_frequency_hz: number;
    /** Modal (y las cargas constantes de un Campbell): pretensión. Sin valor = modal sin pretensar. */
    prestress?: FemLoadState | null;
    /** Pandeo: carga de referencia (λ = 1 es esa carga). */
    reference_load?: FemLoadState | null;
    campbell?: FemCampbellSpec | null;
    /** Error relativo del autovalor exigido al eigensolver iterativo (por defecto 1e-8). */
    eigen_tolerance?: number | null;
  };
  materials: MaterialAssignment[];
  supports: FemSupport[];
  loads: FemLoad[];
  gravity: [number, number, number] | null;
  rotation: { rpm: number; axis_origin: [number, number, number]; axis_direction: [number, number, number] } | null;
  /** Sólo `fem-solve/1.1`: térmico estacionario. */
  thermal_bcs?: FemThermalBC[];
  heat_sources?: FemHeatSource[];
  /** Sólo `fem-solve/1.1`: temperatura de entrada de un estático (tensión térmica). */
  thermal_load?: FemThermalLoad | null;
  /** Sólo `fem-solve/1.1`: sistemas locales para apoyos de desplazamiento y cilíndricos. */
  coordinate_systems?: FemCoordinateSystem[];
  /** Sólo `fem-solve/1.1` y estático: `auto` elimina los movimientos de sólido rígido que dejen los apoyos. */
  stabilization?: StabilizationMode;
  solver: "auto" | "direct" | "iterative";
  quality_policy?: "reject_fail" | "allow_poor";
  preconditioner?: "auto" | "jacobi" | "amg";
  reuse_matrices?: boolean;
  timeout_s?: number;
  memory_mb?: number;
}

export interface LibraryMaterial extends MaterialProps {
  id: string;
  category?: "custom" | "metal" | "polymer_3d" | "polymer";
}

// ── Corridas e informe ────────────────────────────────────────────────────────

export interface FemRunStatus {
  run_id: string;
  case_id?: string;
  case_revision?: number;
  study_id?: string;
  status: "queued" | "running" | "ok" | "error" | "cancelled" | "interrupted";
  kind: FemAnalysisType;
  origin?: string;
  title?: string | null;
  mesh?: { mesh_run_id?: string; path?: string };
  started_at?: string;
  finished_at?: string;
  duration_s?: number;
  stage?: string;
  progress?: number;
  error?: { code?: string; message?: string; field?: string; free_motions?: string[];
    components?: { component: number; bodies: string[]; bounds_m: [number, number, number, number, number, number]; free_motions: string[] }[] };
  summary?: {
    max_displacement?: number;
    max_von_mises?: number;
    min_safety_factor?: number | null;
    safety_coverage?: { complete: boolean; included_bodies: string[]; excluded_bodies: string[] };
    energy_error_percent?: number;
    frequencies_hz?: number[];
    warnings?: string[];
    // térmico (y `max_temperature` del estático con carga térmica)
    max_temperature?: number | null;
    min_temperature?: number | null;
    max_heat_flux?: number | null;
    heat_in_W?: number | null;
    heat_balance_error?: number | null;
    // estático con `stabilization: "auto"`
    stabilization?: { applied: boolean; balanced?: boolean; constrained_dofs?: number; force_relative?: number };
    // Campbell
    speeds_rpm?: number[];
    orders?: number[];
    frequencies_hz_by_speed?: number[][];
    crossings?: unknown[];
    crossings_within_margin?: number;
    tracking_confident?: boolean;
    // modal pretensado
    prestress?: { source?: string; rpm?: number | null; spin_softening?: boolean };
    // pandeo
    load_factors?: number[];
    first_load_factor?: number | null;
  };
}

export interface FemBodyResult {
  name: string;
  material: string;
  elements: number;
  volume: number;
  mass: number;
  max_von_mises: number;
  max_von_mises_averaged: number;
  max_displacement: number;
  yield_strength: number | null;
  min_safety_factor: number | null;
  safety_unbounded?: boolean;
}

/** Resultado térmico por cuerpo (`results.body_groups` de un informe `kind: "thermal"`). */
export interface FemThermalBodyResult {
  name: string;
  material: string;
  k: number | null;
  elements: number;
  volume: number;
  min_temperature: number;
  max_temperature: number;
  power_density: number | null;
  max_heat_flux: number;
}

/** Calor neto de una condición térmica (`results.boundaries`); `heat_in` > 0 = entra al sólido. */
export interface FemThermalBoundary {
  group: string;
  type: ThermalBCType;
  heat_in: number;
  temperature?: number;
  flux?: number;
  h?: number;
  t_inf?: number;
  nodes?: number;
  area?: number;
  min_temperature?: number;
  max_temperature?: number;
  mean_temperature?: number;
}

export interface FemHeatBalance {
  heat_in_W: number;
  heat_out_W: number;
  net_W: number;
  scale_W?: number;
  relative_error: number;
  balanced: boolean;
  relative_tolerance?: number;
  sources?: { power?: number; [key: string]: unknown }[];
}

/** Base local de la reacción de un apoyo con sistema o cilíndrico (`reactions[].frame`). */
export interface FemReactionFrame {
  kind: CoordinateSystemType;
  system?: string;
  origin_m: number[];
  /** Cilíndrico: eje; cartesiano: `axes` (filas = e1, e2, e3). */
  axis?: number[];
  axes?: number[][];
  axis_source?: "given" | "fitted" | `system:${string}`;
  /** Cilíndrico ajustado de la cara: radio y calidad del ajuste (m). */
  fit?: { radius: number; rms_m: number; max_deviation_m: number; nodes: number };
  components?: Partial<Record<CylinderDirectionKey, CylinderDirection>>;
}

export interface FemReaction {
  group: string;
  /** `stabilization` = la última entrada de una corrida con estabilización automática. */
  type: SupportType | "stabilization";
  /** Globales (respecto a [0,0,0]); suman el equilibrio. */
  force: number[];
  moment?: number[];
  constrained_dofs: number;
  frame?: FemReactionFrame;
  /** Cilíndrico: `radial`, `tangential`, `axial`; cartesiano: `u1`, `u2`, `u3` (N). */
  force_local?: Record<string, number>;
  /** Cilíndrico: par respecto al eje (N·m). */
  torque_about_axis_Nm?: number;
  /** Cartesiano: momento en la base local, `u1`, `u2`, `u3` (N·m). */
  moment_local_Nm?: Record<string, number>;
}

/** Un GDL fijado por la estabilización automática. */
export interface FemStabilizationPin { node: number; node_index: number; dof: "x" | "y" | "z"; location_m: number[] }

export interface FemStabilization {
  mode?: string;
  applied: boolean;
  note?: string;
  components: { component: number; bodies: string[]; free_motions: string[]; removed_modes: number; nodes_relaxed?: number;
    constraints: FemStabilizationPin[] }[];
  constrained_dofs: number;
  reaction_force_N?: number[];
  reaction_moment_Nm?: number[];
  force_relative?: number;
  moment_relative?: number;
  tolerance?: number;
  balanced?: boolean;
  inertia_relief?: { applied: boolean; tolerance: number; resultant_removed_N?: number[];
    components: { component: number; net_force_N: number; net_moment_Nm: number; force_relative: number; moment_relative: number;
      applied: boolean; mass_kg?: number; equivalent_acceleration_m_s2?: number | null }[] };
  rigid_motion_removed?: unknown[];
}

/** Posiciones (m) de los nodos fijados por la estabilización, sin repetir nodo (un nodo puede fijar varios GDL). */
export function stabilizationPins(report: Pick<FemReport, "results"> | null | undefined): Vec3[] {
  const stab = report?.results.stabilization;
  if (!stab?.applied) return [];
  const seen = new Set<string>();
  const out: Vec3[] = [];
  for (const comp of stab.components) {
    for (const c of comp.constraints) {
      const key = `${c.node_index}`;
      if (seen.has(key) || c.location_m.length < 3) continue;
      seen.add(key);
      out.push([c.location_m[0], c.location_m[1], c.location_m[2]]);
    }
  }
  return out;
}

export interface FemModeResult {
  mode: number;
  /** Modal y Campbell; el pandeo trae `load_factor` en su lugar. */
  frequency_hz?: number;
  /** Sólo pandeo: factor de carga λ de la forma. */
  load_factor?: number;
  relative_residual?: number;
  /** Modal y Campbell (el pandeo no tiene masa efectiva). */
  participation?: number[];
  effective_mass_ratio?: number[];
  cumulative_mass_ratio?: number[];
}

/** Modal pretensado (`results.prestress`): de dónde sale la pretensión y el estático previo. */
export interface FemPrestressResult {
  source?: "run" | "inline" | string;
  run_id?: string | null;
  rotation?: { rpm: number; axis_origin?: number[]; axis_direction?: number[] } | null;
  spin_softening?: boolean;
  spin_softening_applied?: boolean;
  coriolis?: boolean;
  static?: { max_von_mises_Pa?: number; max_displacement_m?: number; [key: string]: unknown };
}

/** Un modo seguido por MAC a lo largo de las velocidades del Campbell (puede cruzarse con otros). */
export interface FemCampbellCurve {
  mode: number;
  frequency_hz: number[];
  mac_with_previous?: (number | null)[];
  min_mac?: number | null;
  /** `false` ⇒ el seguimiento por MAC es dudoso (< 0,7): la UI lo dibuja discontinuo. */
  confident: boolean;
  dominant_axis_by_speed?: string[];
  energy_fraction_xyz?: number[];
}

export interface FemCampbellCrossing {
  mode: number;
  order: number;
  rpm: number;
  frequency_hz: number;
  segment?: number[];
  /** (rpm del cruce − rpm de operación) / rpm de operación · 100. */
  margin_pct?: number;
  within_margin: boolean;
  refined?: boolean;
  interpolated_rpm?: number;
}

export interface FemCampbellOperatingPoint {
  mode: number;
  frequency_hz: number;
  closest_order: number;
  order_frequency_hz: number;
  separation_pct: number;
}

export interface FemCampbellResult {
  speeds_rpm: number[];
  orders: number[];
  order_lines: { order: number; frequency_hz: number[] }[];
  curves: FemCampbellCurve[];
  crossings: FemCampbellCrossing[];
  operating_point?: FemCampbellOperatingPoint[];
  operating_rpm?: number;
  reference_rpm?: number;
  /** Umbral de «dentro del margen» (% de la velocidad de operación). */
  margin_pct_threshold?: number;
  per_speed?: unknown[];
  low_confidence_tracking?: unknown[];
  /** Velocidad (rpm) de la que salen `results.modes`, el VTU y el preview. */
  shapes_speed_rpm?: number;
}

/** Pandeo lineal (`results.buckling`): factores de carga λ sobre la carga de referencia. */
export interface FemBucklingResult {
  load_factors: number[];
  negative_load_factors?: number[];
  first_load_factor?: number | null;
  buckles_before_reference_load?: boolean;
  requested?: number;
  found?: number;
  reference?: Record<string, unknown>;
  relative_residuals?: number[];
}

export interface FemReport {
  status: "ok";
  kind: FemAnalysisType;
  title?: string | null;
  mesh: { mesh_run_id?: string; path?: string; nodes: number; elements: number; element_type: string; input_units: string;
    body_groups: string[]; face_groups: string[] };
  materials: { bodies: string[]; material: string; name: string; E: number; nu: number; density: number; yield_strength: number | null;
    k?: number | null; alpha?: number | null }[];
  results: {
    // estático
    safety_unbounded?: boolean;
    max_displacement?: { value: number; vector: number[]; location: number[] };
    max_von_mises?: { value: number; averaged: number; location: number[]; averaged_location?: number[]; element: number };
    max_principal?: number;
    min_principal?: number;
    min_safety_factor?: number | null;
    safety_coverage?: { complete: boolean; included_bodies: string[]; excluded_bodies: string[] };
    /** Estático: `FemBodyResult[]`; térmico: `FemThermalBodyResult[]` (ver `staticBodies` / `thermalBodies`). */
    body_groups?: FemBodyResult[] | FemThermalBodyResult[];
    /** Estático con `thermal_load`: de dónde sale el campo y su rango. */
    thermal?: { source?: string; run_id?: string; reference_temperature?: number; min_temperature?: number; max_temperature?: number;
      max_delta_t?: number; temperature_sha256?: string; note?: string; [key: string]: unknown };
    reactions?: FemReaction[];
    /** Sólo con `stabilization: "auto"`. */
    stabilization?: FemStabilization;
    applied?: { group: string | null; type: string; resultant: number[]; area?: number }[];
    total_applied?: number[];
    total_reaction?: number[];
    equilibrium_error?: number;
    equilibrium?: { moment_relative_error: number; force_relative_error: number; origin_m: number[] };
    strain_energy?: number;
    energy_error_percent?: number;
    // modal
    modes?: FemModeResult[];
    model_mass?: number;
    free_motions?: string[];
    /** Modal pretensado y Campbell: pretensión aplicada y estático previo. */
    prestress?: FemPrestressResult;
    campbell?: FemCampbellResult;
    buckling?: FemBucklingResult;
    // térmico
    max_temperature?: { value: number; location: number[] };
    min_temperature?: { value: number; location: number[] };
    max_heat_flux?: { value: number; vector: number[]; location: number[]; scope?: string };
    heat_balance?: FemHeatBalance;
    boundaries?: FemThermalBoundary[];
    temperature_scale?: string;
  };
  /** `method`: de los autovalores `lanczos_shift_invert` | `lobpcg_amg` | `arpack_regular_inverse`. */
  solver: { method: string; dof_total: number; dof_free: number; iterations?: number; relative_residual?: number;
    max_eigenvalue_error_estimate?: number };
  timings_s: Record<string, number>;
  warnings: string[];
}

export type FemField = "von_mises" | "displacement_magnitude" | "sigma1" | "sigma3" | "safety_factor"
  | "temperature" | "heat_flux_magnitude";

export interface FemPreview {
  points: [number, number, number][];
  triangles: [number, number, number][];
  groups: { name: string; type: string; triangles: number[] }[];
  fields: Partial<Record<FemField, (number | null)[]>> & { displacement?: [number, number, number][]; heat_flux?: [number, number, number][] };
  /** Modal y Campbell traen `frequency_hz`; el pandeo trae `load_factor`. */
  modes?: { mode: number; frequency_hz?: number; load_factor?: number; shape: [number, number, number][] }[];
  decimated: boolean;
  length: number;
  averaging?: "region" | "element";
  section?: { axis: string; value_m: number; geometry: string };
  triangle_elements?: number[];
  triangle_local_nodes?: [number, number, number][];
}

export interface FemReferencePoint { element_index: number; reference: number[] }

export interface FemSavedCase {
  case_id: string; revision: number; title: string; saved_at: string; request: FemSolveRequest;
  case_hash: string; mesh_sha256: string; geometry_sha256?: string | null;
  source_state: "unchanged" | "changed" | "unavailable";
}
export interface FemComparison {
  reference_run_id: string; same_mesh: boolean; same_geometry: boolean; note: string;
  rows: { run_id: string; title?: string; metrics: Record<string, number | null>; relative_to_first: Record<string, number | null> }[];
}
export interface FemProbe {
  point_m: number[]; outside: boolean; averaging: string;
  hits: { body: string; element: number; point_m: number[]; displacement_m: number[]; stress_Pa: number[];
    von_mises_Pa: number; principal_Pa: number[]; safety_factor: number | null; safety_evaluable: boolean }[];
}
export interface FemStudy {
  study_id: string; status: FemRunStatus["status"]; base_run_id: string; created_at: string; stage?: string;
  levels: { run_id: string; mesh_run_id: string; size_factor: number; dof: number; displacement_m?: number; first_frequency_hz?: number; stress_Pa?: number }[];
  assessment?: { converged: boolean; stress_checked: boolean; note: string;
    intervals: Record<string, { relative_change: number; tolerance: number; passed: boolean }>[] };
  error?: { code: string; message: string };
}

export function defaultSolveRequest(meshRunId: string): FemSolveRequest {
  return {
    contract: "fem-solve/1.0",
    mesh: { mesh_run_id: meshRunId },
    analysis: { type: "static", modes: 6, min_frequency_hz: 0 },
    materials: [{ bodies: ["*"], material: "structural_steel" }],
    supports: [],
    loads: [],
    gravity: null,
    rotation: null,
    solver: "auto",
  };
}

/** Cuerpos del informe de un estático (tensiones por cuerpo). */
export const staticBodies = (r: FemReport["results"]): FemBodyResult[] =>
  r.body_groups ? (r.body_groups as FemBodyResult[]) : [];
/** Cuerpos del informe de un térmico (temperaturas, fuente y flujo por cuerpo). */
export const thermalBodies = (r: FemReport["results"]): FemThermalBodyResult[] =>
  r.body_groups ? (r.body_groups as FemThermalBodyResult[]) : [];

const FACE_SEP = "+";
const hasValue = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

/** Caras (grupos de la malla) de una condición térmica; vacío = aún sin elegir. */
export function thermalFaces(bc: { group?: string | null; groups?: string[] | null }): string[] {
  if (bc.groups) return bc.groups;
  return bc.group ? bc.group.split(FACE_SEP) : [];
}

/**
 * Una condición térmica de la UI (varias caras) → condiciones del contrato, UNA por cara y sólo
 * con los campos de su tipo. El flujo, la temperatura y h se dan por área, así que repartirlos por
 * cara no cambia el problema.
 */
export function expandThermalBCs(bcs: FemThermalBC[]): FemThermalBC[] {
  return bcs.flatMap((bc) => thermalFaces(bc).map((group): FemThermalBC => {
    switch (bc.type) {
      case "temperature": return { group, type: "temperature", temperature: bc.temperature ?? null };
      case "heat_flux": return { group, type: "heat_flux", flux: bc.flux ?? null };
      case "convection": return { group, type: "convection", h: bc.h ?? null, t_inf: bc.t_inf ?? null };
      default: return { group, type: "adiabatic" };
    }
  }));
}

/** El caso usa campos térmicos (análisis térmico o estático con `thermal_load`) ⇒ contrato 1.1. */
export function usesThermal(req: FemSolveRequest): boolean {
  return req.analysis.type === "thermal" || (req.analysis.type === "static" && !!req.thermal_load);
}

/** Sistema de coordenadas tal como viaja: `x_axis` sólo en cartesiano y sólo si se definió. */
function wireSystem(c: FemCoordinateSystem): FemCoordinateSystem {
  return { id: c.id, type: c.type, origin: c.origin, axis: c.axis,
    ...(c.type === "cartesian" && c.x_axis ? { x_axis: c.x_axis } : {}) };
}

/**
 * Apoyo tal como viaja: sólo los campos de su tipo (el validador rechaza `system`, `u1..ua` o
 * `radial/…` donde no valen). Un `displacement` global sigue con `ux/uy/uz`; con sistema, con
 * `u1..u3` (cartesiano) o `ur/ut/ua` (cilíndrico). Un `cylindrical` lleva sus tres direcciones
 * (fijas por defecto) y el eje de su sistema, el explícito o ninguno (se ajusta a la cara).
 */
export function wireSupport(s: FemSupport, systems: FemCoordinateSystem[] | undefined): FemSupport {
  const target = { group: s.group, ...(s.groups ? { groups: s.groups } : {}) };
  if (s.type === "displacement") {
    const family = displacementFamily(s, systems);
    const comps = Object.fromEntries(DISPLACEMENT_KEYS[family].map((k) => [k, hasValue(s[k]) ? s[k] : null]));
    return { ...target, type: "displacement", ...(family === "global" ? {} : { system: s.system }), ...comps };
  }
  if (s.type === "cylindrical") {
    const axis = s.system ? { system: s.system }
      : s.axis_origin && s.axis_direction ? { axis_origin: s.axis_origin, axis_direction: s.axis_direction } : {};
    return { ...target, type: "cylindrical", radial: s.radial ?? "fixed", tangential: s.tangential ?? "fixed", axial: s.axial ?? "fixed", ...axis };
  }
  return { ...target, type: s.type };
}

// ── Modal pretensado, Campbell y pandeo (`fem-solve/1.1`) ─────────────────────

export const EIGEN_TYPES: readonly FemAnalysisType[] = ["modal", "campbell", "buckling"];
export const isEigenType = (type: FemAnalysisType): boolean => EIGEN_TYPES.includes(type);
/** Tolerancia por defecto del eigensolver iterativo (sólo viaja si el usuario la cambia). */
export const DEFAULT_EIGEN_TOLERANCE = 1e-8;

/** De dónde sale el estado de carga: ninguno, un estático terminado de la misma malla o cargas inline. */
export type FemLoadSource = "none" | "run" | "inline";
export function loadSourceOf(ls: FemLoadState | null | undefined): FemLoadSource {
  if (!ls) return "none";
  return typeof ls.run_id === "string" ? "run" : "inline";
}

/** Estado de carga del análisis: pretensión (modal) o carga de referencia (pandeo); el Campbell no lo lleva en la UI. */
export function eigenLoadState(req: Pick<FemSolveRequest, "analysis">): FemLoadState | null | undefined {
  const an = req.analysis;
  return an.type === "modal" ? an.prestress : an.type === "buckling" ? an.reference_load : undefined;
}

/**
 * Las cargas de la petición (`loads`, `gravity`, `rotation`, `thermal_load`) se usan: un estático, un
 * Campbell (cargas constantes; el giro sale de sus rpm), un modal con pretensión inline o un pandeo
 * con carga de referencia inline. En los demás casos la UI las conserva pero no las envía.
 */
export function usesInlineLoads(req: Pick<FemSolveRequest, "analysis">): boolean {
  const type = req.analysis.type;
  if (type === "static" || type === "campbell") return true;
  if (type === "modal") return loadSourceOf(req.analysis.prestress) === "inline";
  if (type === "buckling") return loadSourceOf(req.analysis.reference_load) !== "run";
  return false;
}

/** El caso usa algo de `fem-solve/1.1` propio de los autovalores (pretensión, Campbell, pandeo, solver o tolerancia). */
export function usesEigenFeatures(req: FemSolveRequest): boolean {
  const an = req.analysis;
  if (!isEigenType(an.type)) return false;
  return an.type === "campbell" || an.type === "buckling" || loadSourceOf(an.prestress) !== "none"
    || req.solver !== "auto" || (typeof an.eigen_tolerance === "number" && an.eigen_tolerance !== DEFAULT_EIGEN_TOLERANCE);
}

/** El estático/modal usa algo propio de `fem-solve/1.1` estructural (sistemas locales, cilíndrico o estabilización). */
export function usesLocalFrames(req: FemSolveRequest): boolean {
  const type = req.analysis.type;
  if (type === "thermal") return false;
  return (req.coordinate_systems?.length ?? 0) > 0
    || req.supports.some((s) => s.type === "cylindrical" || (s.type === "displacement" && !!s.system))
    || (req.stabilization === "auto" && (type === "static" || usesInlineLoads(req)));
}

/** Campo de temperatura tal como viaja: uniforme o de una corrida térmica, con su temperatura de referencia. */
function wireThermalLoad(load: FemThermalLoad): FemThermalLoad {
  const { run_id, temperature, reference_temperature } = load;
  return run_id !== null && run_id !== undefined
    ? { run_id, reference_temperature } : { temperature: temperature ?? null, reference_temperature };
}

/**
 * Estado de carga tal como viaja: `{run_id}` de un estático de la misma malla o las cargas inline de
 * la petición (sólo las presentes). `rotation` sólo en modal y pandeo: en un Campbell el giro sale de
 * sus rpm y el backend lo rechaza dentro de la pretensión.
 */
function wireLoadState(ls: FemLoadState, req: FemSolveRequest, withRotation: boolean): FemLoadState {
  const spin = { spin_softening: ls.spin_softening ?? true };
  if (loadSourceOf(ls) === "run") return { run_id: ls.run_id as string, ...spin };
  return {
    ...(req.loads.length ? { loads: req.loads } : {}),
    ...(req.gravity ? { gravity: req.gravity } : {}),
    ...(withRotation && req.rotation ? { rotation: req.rotation } : {}),
    ...(req.thermal_load ? { thermal_load: wireThermalLoad(req.thermal_load) } : {}),
    ...spin,
  };
}

/** `analysis.campbell` tal como viaja (sólo los campos del contrato; los opcionales vacíos se omiten). */
function wireCampbell(c: FemCampbellSpec): FemCampbellSpec {
  return { rpm: c.rpm, orders: c.orders,
    ...(c.blade_count ? { blade_count: c.blade_count } : {}),
    axis_origin: c.axis_origin, axis_direction: c.axis_direction,
    ...(typeof c.operating_rpm === "number" ? { operating_rpm: c.operating_rpm } : {}),
    margin_pct: c.margin_pct, spin_softening: c.spin_softening, refine_crossings: c.refine_crossings };
}

/** Campbell por defecto: 0 → 6000 rpm en 7 velocidades, órdenes 1–4, eje Z. */
export function defaultCampbell(): FemCampbellSpec {
  return { rpm: rpmRange(0, 6000, 7), orders: [1, 2, 3, 4], blade_count: null, axis_origin: [0, 0, 0], axis_direction: [0, 0, 1],
    operating_rpm: null, margin_pct: 10, spin_softening: true, refine_crossings: false };
}

/** `n` velocidades igualmente espaciadas entre `from` y `to` (ambas incluidas; n ≥ 2). */
export function rpmRange(from: number, to: number, n: number): number[] {
  const steps = Math.max(2, Math.round(n));
  return Array.from({ length: steps }, (_, i) => Number((from + ((to - from) * i) / (steps - 1)).toPrecision(10)));
}

/** Cambia el tipo de análisis dejando listo lo que el nuevo tipo necesita (Campbell: sus rpm; pandeo: carga de referencia inline). */
export function withAnalysisType(req: FemSolveRequest, type: FemAnalysisType): FemSolveRequest {
  const analysis = { ...req.analysis, type };
  if (type === "campbell" && !analysis.campbell) analysis.campbell = defaultCampbell();
  if (type === "buckling" && !analysis.reference_load) analysis.reference_load = { spin_softening: true };
  return { ...req, analysis };
}

/**
 * Petición guardada (cable) → petición de la UI: las cargas inline de `analysis.prestress` /
 * `analysis.reference_load` vuelven a `loads`, `gravity`, `rotation` y `thermal_load`, donde viven los
 * editores y los símbolos del visor. Idempotente: una petición ya en forma de UI no cambia.
 */
export function fromWireRequest(req: FemSolveRequest): FemSolveRequest {
  const type = req.analysis.type;
  const key = type === "modal" || type === "campbell" ? "prestress" : type === "buckling" ? "reference_load" : null;
  const ls = key ? req.analysis[key] : null;
  if (!key || !ls || loadSourceOf(ls) === "run") return req;
  const onWire = !!ls.loads?.length || !!ls.gravity || !!ls.rotation || !!ls.thermal_load;
  if (!onWire) return req;
  const { loads, gravity, rotation, thermal_load, ...state } = ls;
  const analysis = { ...req.analysis };
  if (type === "campbell") delete analysis.prestress;
  else analysis[key] = state;
  return { ...req, analysis, loads: loads ?? [], gravity: gravity ?? null, rotation: rotation ?? null,
    ...(thermal_load ? { thermal_load } : {}) };
}

/**
 * Petición lista para el contrato: sin los campos que el tipo de análisis no admite (el
 * validador estricto los rechaza: p. ej. un térmico no admite apoyos ni cargas, y la
 * estabilización sólo vale en estático), condiciones térmicas expandidas por cara, apoyos con
 * sólo los campos de su tipo y `contract: "fem-solve/1.1"` sólo si hay campos térmicos, sistemas
 * locales, apoyos cilíndricos o estabilización (lo demás sigue viajando como `1.0`). La UI
 * conserva lo que no se envía para poder volver a ello.
 */
export function normalizeSolveRequest(req: FemSolveRequest): FemSolveRequest {
  const type = req.analysis.type;
  const thermal = type === "thermal";
  const inline = usesInlineLoads(req);
  const staticThermal = type === "static" && !!req.thermal_load;
  // `thermal_load` también entra en la pretensión / carga de referencia / Campbell inline (necesita α).
  const stateThermal = !staticThermal && inline && type !== "static" && !!req.thermal_load;
  const thermalIn = staticThermal || stateThermal;
  const local = usesLocalFrames(req);
  const { thermal_bcs, heat_sources, thermal_load, coordinate_systems, stabilization, ...rest } = req;
  const { prestress, reference_load, campbell, eigen_tolerance, ...baseAnalysis } = req.analysis;
  const materials = req.materials.map((a) => {
    if (typeof a.material === "string") return a;
    const { k, alpha, ...mat } = a.material;
    return { ...a, material: { ...mat,
      ...((thermal || thermalIn) && hasValue(k) ? { k } : {}),
      ...((thermal || thermalIn) && hasValue(alpha) ? { alpha } : {}) } };
  });
  const out: FemSolveRequest = { ...rest, materials,
    contract: thermal || thermalIn || local || usesEigenFeatures(req) ? "fem-solve/1.1" : "fem-solve/1.0" };
  if (thermal) {
    return { ...out, analysis: baseAnalysis, supports: [], loads: [], gravity: null, rotation: null,
      thermal_bcs: expandThermalBCs(thermal_bcs ?? []),
      heat_sources: (heat_sources ?? []).map((h) => ({ bodies: h.bodies.length ? h.bodies : ["*"], power_density: h.power_density })) };
  }
  // Autovalores: pretensión, Campbell y pandeo llevan sus cargas dentro de `analysis` (el backend rechaza
  // `loads`, `gravity` y `rotation` sueltos en campbell y pandeo) y su eigensolver acepta tolerancia.
  const eigen = isEigenType(type);
  const tolerance = eigen && hasValue(eigen_tolerance) && eigen_tolerance !== DEFAULT_EIGEN_TOLERANCE ? { eigen_tolerance } : {};
  let analysis: FemSolveRequest["analysis"] = { ...baseAnalysis, ...tolerance };
  let moved = false;
  if (type === "modal" && prestress) {
    analysis = { ...analysis, prestress: wireLoadState(prestress, req, true) };
    moved = true;
  } else if (type === "buckling") {
    analysis = { ...analysis, min_frequency_hz: 0, reference_load: wireLoadState(reference_load ?? { spin_softening: true }, req, true) };
    moved = true;
  } else if (type === "campbell") {
    const state = wireLoadState({}, req, false);
    const constant = { ...(state.loads ? { loads: state.loads } : {}), ...(state.gravity ? { gravity: state.gravity } : {}),
      ...(state.thermal_load ? { thermal_load: state.thermal_load } : {}) };
    analysis = { ...analysis, min_frequency_hz: 0, campbell: wireCampbell(campbell ?? defaultCampbell()),
      ...(Object.keys(constant).length ? { prestress: constant } : {}) };
    moved = true;
  }
  const structural: FemSolveRequest = { ...out, analysis,
    ...(moved ? { loads: [], gravity: null, rotation: null } : {}),
    supports: req.supports.map((s) => wireSupport(s, coordinate_systems)),
    ...(coordinate_systems?.length ? { coordinate_systems: coordinate_systems.map(wireSystem) } : {}),
    ...(stabilization === "auto" && (type === "static" || inline) ? { stabilization: "auto" as const } : {}) };
  if (staticThermal && thermal_load) return { ...structural, thermal_load: wireThermalLoad(thermal_load) };
  return structural;
}

// ── Llamadas ──────────────────────────────────────────────────────────────────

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

function errorText(body: unknown, fallback: string): string {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (detail && typeof detail === "object") {
    const d = detail as { errors?: { campo?: string; mensaje?: string }[] };
    if (Array.isArray(d.errors)) return d.errors.map((e) => (e.campo ? `${e.campo}: ${e.mensaje}` : e.mensaje)).join(" · ");
  }
  if (typeof detail === "string") return detail;
  return fallback;
}

export async function listFemMaterials(): Promise<LibraryMaterial[]> {
  return (await getJson<LibraryMaterial[]>(`${BASE}/materials`)) ?? [];
}

export async function startFemSolve(req: FemSolveRequest): Promise<{ run: FemRunStatus } | { error: string }> {
  try {
    const res = await fetchWithAuth(`${BASE}/solve`, { method: "POST", body: JSON.stringify(normalizeSolveRequest(req)) });
    const data = await res.json().catch(() => null);
    return res.ok ? { run: data as FemRunStatus } : { error: errorText(data, `HTTP ${res.status}`) };
  } catch (e) {
    return { error: String(e) };
  }
}

export function getFemRun(runId: string): Promise<FemRunStatus | null> {
  return getJson<FemRunStatus>(`${BASE}/runs/${encodeURIComponent(runId)}`);
}

export function getFemReport(runId: string): Promise<FemReport | null> {
  return getJson<FemReport>(`${BASE}/runs/${encodeURIComponent(runId)}/report`);
}

export function getFemRequest(runId: string): Promise<FemSolveRequest | null> {
  return getJson<FemSolveRequest>(`${BASE}/runs/${encodeURIComponent(runId)}/request`);
}

export function getFemPreview(runId: string, averaging = "region"): Promise<FemPreview | null> {
  return getJson<FemPreview>(`${BASE}/runs/${encodeURIComponent(runId)}/preview?averaging=${averaging}`);
}

export async function listFemRuns(limit = 50, meshRunId?: string, caseId?: string): Promise<FemRunStatus[] | null> {
  return getJson<FemRunStatus[]>(`${BASE}/runs?limit=${limit}${meshRunId ? `&mesh_run_id=${encodeURIComponent(meshRunId)}` : ""}${caseId ? `&case_id=${encodeURIComponent(caseId)}` : ""}`);
}

async function post<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetchWithAuth(`${BASE}${path}`, { method: "POST", ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const data = await res.json();
  if (!res.ok) throw new Error(errorText(data, `HTTP ${res.status}`));
  return data as T;
}
export const listFemCases = (meshRunId: string) => getJson<FemSavedCase[]>(`${BASE}/cases?mesh_run_id=${encodeURIComponent(meshRunId)}`);
export const getFemCase = (id: string, revision?: number) => getJson<FemSavedCase>(`${BASE}/cases/${encodeURIComponent(id)}${revision ? `?revision=${revision}` : ""}`);
export const saveFemCase = (title: string, request: FemSolveRequest, previous?: FemSavedCase | null) =>
  post<FemSavedCase>("/cases", { title, request: normalizeSolveRequest(request), ...(previous ? { case_id: previous.case_id, expected_revision: previous.revision } : {}) });
export const solveFemCase = (saved: FemSavedCase) => post<FemRunStatus>(`/cases/${saved.case_id}/solve?revision=${saved.revision}`);
export const replayFemRun = (id: string) => post<FemRunStatus>(`/runs/${encodeURIComponent(id)}/rerun`);
export const compareFemRuns = (ids: string[]) => post<FemComparison>("/compare", ids);
export const probeFem = (id: string, point: number[], averaging: string, body?: string, reference?: FemReferencePoint) =>
  post<FemProbe>(`/runs/${encodeURIComponent(id)}/probe`, { point, averaging, ...(body ? { body } : {}), ...reference });
export const getFemSection = (id: string, axis: string, value: number, averaging: string) =>
  getJson<FemPreview>(`${BASE}/runs/${encodeURIComponent(id)}/section?axis=${axis}&value=${value}&averaging=${averaging}`);
export const startFemStudy = (base_run_id: string, options: { tolerance: number; stress_tolerance: number; max_dof: number; timeout_s: number; stress_point?: number[]; stress_body?: string }) =>
  post<FemStudy>("/studies", { base_run_id, ...options });
export const getFemStudy = (id: string) => getJson<FemStudy>(`${BASE}/studies/${encodeURIComponent(id)}`);
export const listFemStudies = (base: string) => getJson<FemStudy[]>(`${BASE}/studies?base_run_id=${encodeURIComponent(base)}`);
export const cancelFemStudy = (id: string) => post<FemStudy>(`/studies/${encodeURIComponent(id)}/cancel`);

export async function cancelFemRun(runId: string): Promise<void> {
  const res = await fetchWithAuth(`${BASE}/runs/${encodeURIComponent(runId)}/cancel`, { method: "POST" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

/** Descarga autenticada (VTU para ParaView o el informe JSON). false si falla. */
export async function downloadFem(runId: string, format: "vtu" | "report" | "csv" | "html" | "bundle"): Promise<boolean> {
  if (!getAccessToken()) return false;
  try {
    const res = await fetchWithAuth(`${BASE}/runs/${encodeURIComponent(runId)}/download?format=${format}`);
    if (!res.ok) return false;
    const disposition = res.headers.get("Content-Disposition") ?? "";
    const name = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? `${runId}_${format}`;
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

// ── Formato ───────────────────────────────────────────────────────────────────

/** Tensión en MPa con 3 cifras significativas. */
export function mpa(pa: number | null | undefined): string {
  if (pa === null || pa === undefined || !Number.isFinite(pa)) return "—";
  return `${(pa / 1e6).toPrecision(3)} MPa`;
}

/** Longitud en mm con 3 cifras significativas. */
export function mm(m: number | null | undefined): string {
  if (m === null || m === undefined || !Number.isFinite(m)) return "—";
  return `${(m * 1000).toPrecision(3)} mm`;
}

/** `n` cifras significativas sin notación exponencial (1000 con n = 3 sale «1000», no «1.00e+3»). */
export function sig(v: number, n = 3): string {
  const s = v.toPrecision(n);
  return s.includes("e") ? v.toFixed(0) : s;
}

/** Temperatura con 4 cifras significativas (°C: la escala que usa la UI; el solver admite K si todo el caso lo es). */
export function tempC(t: number | null | undefined): string {
  if (t === null || t === undefined || !Number.isFinite(t)) return "—";
  return `${sig(t, 4)} °C`;
}

/** Potencia térmica en W / kW / MW con 3 cifras significativas. */
export function watts(w: number | null | undefined): string {
  if (w === null || w === undefined || !Number.isFinite(w)) return "—";
  const a = Math.abs(w);
  if (a >= 1e6) return `${sig(w / 1e6)} MW`;
  if (a >= 1e3) return `${sig(w / 1e3)} kW`;
  return `${sig(w)} W`;
}

/** Flujo de calor (W/m²) con la unidad que mejor se lee. */
export function fluxFmt(q: number | null | undefined): string {
  if (q === null || q === undefined || !Number.isFinite(q)) return "—";
  const a = Math.abs(q);
  if (a >= 1e6) return `${sig(q / 1e6)} MW/m²`;
  if (a >= 1e3) return `${sig(q / 1e3)} kW/m²`;
  return `${sig(q)} W/m²`;
}
