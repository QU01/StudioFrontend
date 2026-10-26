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
import type { CfdEngine } from "./cfdDomain";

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
  | "farfield";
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
  velocity?: Vec3 | null;
  temperature?: number | null;
  pressure?: number | null;
  total_pressure?: number | null;
  total_temperature?: number | null;
  direction?: Vec3 | null;
  mach?: number | null;
}

/** Valores que admite cada condición (el contrato rechaza los demás). */
export const BOUNDARY_VALUES: Record<BoundaryType, (keyof Omit<BoundarySpec, "type">)[]> = {
  no_slip_wall: ["temperature"],
  slip_wall: [],
  symmetry: [],
  farfield: [],
  velocity_inlet: ["velocity", "temperature"],
  total_pressure_inlet: ["total_pressure", "total_temperature"],
  supersonic_inlet: ["mach", "pressure", "temperature"],
  pressure_outlet: ["pressure"],
};

export interface FluidSpec {
  gamma: number;
  R: number;
  viscosity_law: "sutherland" | "constant";
  mu: number;
  sutherland_T_ref: number;
  sutherland_S: number;
  prandtl: number;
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

export interface CfdNativeRequest {
  contract: "cfd-native/1.0" | "cfd-native/1.1";
  title?: string | null;
  mesh_run_id: string;
  physics: NativePhysics;
  sa_freestream_ratio?: number;
  fluid: FluidSpec;
  freestream: { mach?: number | null; velocity?: number | null; pressure: number; temperature: number; direction?: string | number[] | null };
  boundaries: Record<string, BoundarySpec>;
  numerics: NumericsSpec;
  convergence: ConvergenceSpec;
  reference: ReferenceSpec;
  snapshot_every: number;
}

// ── Malla ────────────────────────────────────────────────────────────────────

export type ZoneKind = "wall" | "inlet" | "outlet" | "farfield" | "symmetry" | "patch";

export interface MeshZone {
  name: string;
  kind: ZoneKind;
  fluent_type?: string;
}

export interface NativeMeshInfo {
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
  directions?: ForceDirections;
  cy?: number | null;
  c_roll?: number | null; c_pitch?: number | null; c_yaw?: number | null;
  mass_imbalance: number;
  s_per_iter?: number;
  second_order?: boolean;
  krylov_iterations?: number;
}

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
}

export interface NativeReport {
  contract?: string;
  historical?: { cl_projection: number[] | null; note: string };
  derived?: { source_run_id: string; source_report_sha256: string };
  assessment?: { termination_reason: string; policy: { version: string; required: string[]; mass_tolerance: number }; accepted: boolean;
    residual_convergence: { status: string }; force_stationarity: { status: string }; conservation: { status: string }; physical_admissibility: { status: string }; mesh_quality: { status: string } };
  physics: NativePhysics;
  turbulence?: { model: string; variant: string; prandtl_t: number; wall_functions: boolean; yplus: { min: number; max: number; mean: number; fraction_above_2: number }; mu_t_max: number };
  convergence: { status: string; converged: boolean; iterations: number; criterion_orders: number; drop_orders: Record<string, number> | null; wall_time_s: number };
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
  warnings?: { code: string; message: string }[];
}

export interface ResidualHistory {
  run_id: string;
  history: LiveMonitor[];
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
  | "wall_distance";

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
  sampling?: { mode: SliceSampling; association: "point" | "triangle"; method: string; smooths_discontinuities: boolean; beyond_cell_range: number; beyond_cell_range_max?: number };
  precision?: string;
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

export type PostJobKind = "slice" | "streamlines";
export interface PostJob<T = SliceResult | StreamlinesResult> {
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
export const getNativeResiduals = (id: string) => getJson<ResidualHistory>(`${run(id)}/residuals`);
export const listNativeRuns = (meshRunId: string) => getJson<NativeRunStatus[]>(`${BASE}/runs?mesh_run_id=${encodeURIComponent(meshRunId)}`);
type Component = "x" | "y" | "z" | "magnitude";
export const postSlice = (id: string, body: { axis?: "x" | "y" | "z"; normal?: number[]; position?: number; origin?: number[]; field: VolumeField; component?: Component | null }, signal?: AbortSignal) =>
  post<SliceResult>(`/runs/${encodeURIComponent(id)}/slice`, body, signal);
export const postStreamlines = (id: string, body: { count?: number; seeds?: number[][]; field: VolumeField; component?: Component | null; max_steps?: number }, signal?: AbortSignal) =>
  post<StreamlinesResult>(`/runs/${encodeURIComponent(id)}/streamlines`, body, signal);

/** Trabajo de posproceso (13.7): encola, espera con `?wait=` y, si se aborta, lo cancela en el servidor. */
export async function runPostJob<T extends SliceResult | StreamlinesResult>(id: string, kind: PostJobKind, spec: SliceSpec | StreamlineSpec, signal?: AbortSignal): Promise<T> {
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
export function formIssues(form: CfdCaseForm, zones: MeshZone[], engine: CfdEngine): FormIssue[] {
  const out: FormIssue[] = [];
  const pos = (x: number | null | undefined) => typeof x === "number" && Number.isFinite(x) && x > 0;
  if (!pos(form.pressure) || !pos(form.temperature)) out.push({ key: "cad.cfd.physics.issue.state" });
  if (form.speedMode === "velocity" ? !(form.velocity >= 0) : !(form.mach >= 0)) out.push({ key: "cad.cfd.physics.issue.speed" });
  const model = engineModelLimit(engine, form.physics);
  if (model) out.push({ key: model });
  if (engine === "fluent") return out;
  const fs = freestream(form, null);
  if (form.physics === "sa" && !zones.some((z) => zoneCondition(form, z).type === "no_slip_wall")) out.push({ key: "cad.cfd.physics.issue.saWall" });
  const outletP = zones.map((z) => zoneCondition(form, z)).filter((b) => b.type === "pressure_outlet").map((b) => b.pressure ?? form.pressure);
  for (const z of zones) {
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

/** Petición `cfd-native/1.0` a partir del formulario (sólo para el motor Quasar). */
export function buildNativeRequest(form: CfdCaseForm, meshRunId: string, zones: MeshZone[], direction?: string | number[] | null): CfdNativeRequest {
  const boundaries: Record<string, BoundarySpec> = {};
  const names = new Set(zones.map((z) => z.name));
  for (const [name, b] of Object.entries(form.boundaries)) {
    if (!names.has(name)) continue;
    const spec: BoundarySpec = { type: b.type };
    for (const k of BOUNDARY_VALUES[b.type]) {
      const v = b[k];
      if (v !== null && v !== undefined) (spec as unknown as Record<string, unknown>)[k] = v;
    }
    boundaries[name] = spec;
  }
  return {
    contract: "cfd-native/1.1",
    mesh_run_id: meshRunId,
    physics: form.physics,
    ...(form.physics === "sa" ? { sa_freestream_ratio: form.saFreestreamRatio ?? 3 } : {}),
    fluid: { ...form.fluid },
    freestream: {
      ...(form.speedMode === "velocity" ? { velocity: form.velocity } : { mach: form.mach }),
      pressure: form.pressure,
      temperature: form.temperature,
      ...(direction !== undefined && direction !== null ? { direction } : {}),
    },
    boundaries,
    numerics: { ...form.numerics },
    convergence: { ...form.convergence },
    reference: { ...form.reference, area: form.refArea, length: form.refLength },
    snapshot_every: 25,
  };
}

/** Formulario a partir de una petición ya lanzada (para reabrir una corrida). */
export function formFromRequest(req: CfdNativeRequest): CfdCaseForm {
  const base = defaultCaseForm();
  const fs = req.freestream;
  return {
    ...base,
    physics: req.physics,
    saFreestreamRatio: req.sa_freestream_ratio ?? 3,
    speedMode: fs.mach !== null && fs.mach !== undefined ? "mach" : "velocity",
    velocity: fs.velocity ?? base.velocity,
    mach: fs.mach ?? base.mach,
    pressure: fs.pressure,
    temperature: fs.temperature,
    refLength: req.reference?.length ?? null,
    refArea: req.reference?.area ?? null,
    reference: { ...req.reference, ...(req.contract === "cfd-native/1.0" ? { lift_direction: req.reference.lift_direction ?? [0, 1, 0] } : {}) },
    fluid: { ...base.fluid, ...req.fluid },
    boundaries: { ...req.boundaries },
    numerics: { ...base.numerics, ...req.numerics },
    convergence: { ...base.convergence, ...req.convergence },
  };
}

// ── Pantalla 4: ejecución ────────────────────────────────────────────────────

export type RunPhase = "queued" | "solving" | "converged" | "unconverged" | "cancelled" | "error";

export function runPhase(st: NativeRunStatus | null): RunPhase | null {
  if (!st) return null;
  if (st.status === "queued") return "queued";
  if (st.status === "running") return "solving";
  if (st.status === "ok") return (st.summary?.convergence_status ? st.summary.convergence_status === "converged" : st.summary?.converged) ? "converged" : "unconverged";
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
  if (report.convergence.status !== "converged") reasons.push("notConverged");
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
