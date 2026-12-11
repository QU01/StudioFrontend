// Cliente del mallado CFD y estructural FEM (`/api/meshing`, Gmsh en proceso aparte en el backend).
//
// Mismo patrón que `cadGenerators.ts`: todo por `fetchWithAuth`, lecturas tolerantes (null / [])
// para estados y sondeo, y los tipos son ESPEJO de los contratos `cfd-mesh/1.1` (acepta 1.0) y `fem-mesh/1.0`
// del backend (`services/meshing/contract.py`) y de su `report.json` — el frontend no los redefine.

import { fetchWithAuth, getAccessToken } from "./auth";
import { API_BASE } from "./api";
import type { RotationalPeriodicSpec } from "./cfdPeriodic";

const BASE = `${API_BASE}/api/meshing`;

// ── Contrato `cfd-mesh/1.1` ───────────────────────────────────────────────────

export type MeshMode = "internal" | "external";
export type FlowDirection = "+x" | "-x" | "+y" | "-y" | "+z" | "-z";
/** Ángulos de ataque (α) y derrape (β) respecto a un eje base (`cfd-mesh/1.1`, ver `lib/cfdDomain.ts`). */
export interface FlowAngles {
  axis: FlowDirection;
  alpha_deg: number;
  beta_deg: number;
  up?: FlowDirection | null;
}
/** Eje, vector unitario [vx, vy, vz] o ángulos. Un eje solo sigue siendo válido en `cfd-mesh/1.0`. */
export type FlowDirectionSpec = FlowDirection | [number, number, number] | FlowAngles;
export type PatchType = "wall" | "inlet" | "outlet" | "farfield" | "symmetry" | "patch";
export type PlaneSelector = "xmin" | "xmax" | "ymin" | "ymax" | "zmin" | "zmax";
export type CfdOutput = "fluent" | "openfoam" | "su2" | "cgns" | "msh" | "unv" | "vtk";
export type FemOutput = "abaqus" | "nastran" | "med" | "msh" | "unv" | "vtk";
export type MeshOutput = CfdOutput | FemOutput;

export const MESH_OUTPUTS: CfdOutput[] = ["fluent", "openfoam", "su2", "cgns", "msh", "unv", "vtk"];
export const FEM_OUTPUTS: FemOutput[] = ["abaqus", "nastran", "med", "msh", "unv", "vtk"];
export const PATCH_TYPES: PatchType[] = ["wall", "inlet", "outlet", "farfield", "symmetry", "patch"];
export const PLANES: PlaneSelector[] = ["xmin", "xmax", "ymin", "ymax", "zmin", "zmax"];

export interface MeshSelector {
  plane?: PlaneSelector | null;
  bbox?: number[] | null;
  faces?: number[] | null;
}

export interface NamedSelection {
  name: string;
  type: PatchType;
  selector: MeshSelector;
}

export interface YPlusSpec {
  target: number;
  velocity: number;
  density: number;
  viscosity: number;
  reference_length: number | null;
  reference: "cell_centroid" | "cell_height";
}

export interface CfdMeshRequest {
  periodic?: RotationalPeriodicSpec[];
  contract?: "cfd-mesh/1.0" | "cfd-mesh/1.1";
  /** `path` del workspace o `cad_invocation_id` (el STEP de una corrida CAD; exactamente uno). */
  geometry: { path: string; stl_units: "mm" | "m" | "in"; cad_invocation_id?: string | null };
  domain: {
    mode: MeshMode;
    flow_direction: FlowDirectionSpec;
    /** `orientation` (1.1): `axis` deja la caja alineada con el eje base; `flow` la gira con el flujo. */
    enclosure: { upstream: number; downstream: number; lateral: number; orientation?: "axis" | "flow" };
  };
  named_selections: NamedSelection[];
  sizing: {
    max_size: number | null;
    min_size: number | null;
    body_size: number | null;
    curvature_normal_angle_deg: number;
    growth_rate: number;
    local: { selection: string; size: number }[];
    refinement_boxes: { bbox: number[]; size: number }[];
  };
  inflation: {
    enabled: boolean;
    selections: string[];
    first_layer_height: number | null;
    yplus: YPlusSpec | null;
    layers: number;
    growth_rate: number;
  };
  algorithm_3d: "delaunay" | "hxt" | "frontal";
  outputs: CfdOutput[];
  /** Interno (fase 19): "per_solid" conserva cada sólido del STEP como región de volumen (MRF). */
  volume_regions?: "merge" | "per_solid";
  /** Caso 2D o axisimétrico: sección del dominio con UNA celda de espesor (caras `frontAndBack`, simetría). */
  two_d?: TwoDSpec | null;
}

export type Axis3 = "x" | "y" | "z";

export interface TwoDSpec {
  kind: "planar" | "axisymmetric";
  /** Normal del plano de la sección. */
  normal: Axis3;
  /** m, planar: plano de corte a lo largo de la normal; null ⇒ centro del cuerpo. */
  position?: number | null;
  /** m, planar: espesor de la capa; null ⇒ √(tamaño en paredes · tamaño máximo). */
  thickness?: number | null;
  /** Axisimétrico: eje de revolución (en el plano) y un punto suyo (null ⇒ centro del cuerpo). */
  axis?: Axis3;
  axis_origin?: number[] | null;
  wedge_deg?: number;
}

/** Selección reservada de las dos caras de la sección 2D. */
export const TWO_D_PATCH = "frontAndBack";

/** 2D por defecto coherente con el CFD: sección XZ (normal y), flujo en x y «arriba» en z. */
export function defaultTwoD(kind: TwoDSpec["kind"]): TwoDSpec {
  return kind === "planar"
    ? { kind, normal: "y", position: null, thickness: null }
    : { kind, normal: "y", axis: "x", axis_origin: null, wedge_deg: 5 };
}

/** Activa o desactiva una región de volumen por sólido; al activarla se apagan las capas de inflación. */
export function setPerSolid(req: CfdMeshRequest, on: boolean): CfdMeshRequest {
  return on
    ? { ...req, volume_regions: "per_solid", inflation: { ...req.inflation, enabled: false } }
    : { ...req, volume_regions: "merge" };
}

/** Petición por defecto (los mismos defaults que el contrato del backend). */
export function defaultMeshRequest(path = ""): CfdMeshRequest {
  return {
    contract: "cfd-mesh/1.1",
    geometry: { path, stl_units: "mm" },
    domain: { mode: "external", flow_direction: "+x", enclosure: { upstream: 5, downstream: 10, lateral: 5, orientation: "axis" } },
    named_selections: [],
    sizing: {
      max_size: null,
      min_size: null,
      body_size: null,
      curvature_normal_angle_deg: 18,
      growth_rate: 1.2,
      local: [],
      refinement_boxes: [],
    },
    inflation: {
      enabled: true,
      selections: ["wall"],
      first_layer_height: null,
      yplus: { target: 1, velocity: 10, density: 1.225, viscosity: 1.789e-5, reference_length: null, reference: "cell_centroid" },
      layers: 10,
      growth_rate: 1.2,
    },
    algorithm_3d: "delaunay",
    outputs: ["fluent", "openfoam"],
  };
}

// ── Contrato `fem-mesh/1.0` ───────────────────────────────────────────────────

export type FaceGroupType = "fixed" | "load" | "contact" | "symmetry" | "group";
export const FACE_GROUP_TYPES: FaceGroupType[] = ["fixed", "load", "contact", "symmetry", "group"];

export interface FaceGroup {
  name: string;
  type: FaceGroupType;
  selector: MeshSelector;
}

export interface BodyGroup {
  name: string;
  selector: { bodies?: number[] | null; bbox?: number[] | null };
}

export interface FemMeshRequest {
  contract: "fem-mesh/1.0";
  geometry: CfdMeshRequest["geometry"];
  /** Cuerpos en contacto comparten nodos en la interfaz (false ⇒ malla por cuerpo, para contacto). */
  conformal: boolean;
  face_groups: FaceGroup[];
  body_groups: BodyGroup[];
  sizing: CfdMeshRequest["sizing"];
  /** `refine_curved` ausente (peticiones guardadas antes de existir) ⇒ activo, como en el backend. */
  element: { order: 1 | 2; curved: boolean; optimize_high_order: boolean; refine_curved?: boolean };
  algorithm_3d: CfdMeshRequest["algorithm_3d"];
  output_units: "m" | "mm";
  outputs: FemOutput[];
}

export type MeshRequest = CfdMeshRequest | FemMeshRequest;
export type MeshAnalysis = "cfd" | "fem";

export function isFemRequest(r: Partial<MeshRequest> | null | undefined): r is FemMeshRequest {
  return r?.contract === "fem-mesh/1.0";
}

/** Petición FEM por defecto (los mismos defaults que el contrato del backend). */
export function defaultFemRequest(path = ""): FemMeshRequest {
  return {
    contract: "fem-mesh/1.0",
    geometry: { path, stl_units: "mm" },
    conformal: true,
    face_groups: [],
    body_groups: [],
    sizing: {
      max_size: null,
      min_size: null,
      body_size: null,
      curvature_normal_angle_deg: 18,
      growth_rate: 1.2,
      local: [],
      refinement_boxes: [],
    },
    element: { order: 2, curved: true, optimize_high_order: true, refine_curved: true },
    algorithm_3d: "delaunay",
    output_units: "m",
    outputs: ["abaqus", "msh"],
  };
}

// ── Estado, informe y vista previa ────────────────────────────────────────────

export type MeshVerdict = "pass" | "warn" | "fail";

export interface MeshRunSummary {
  kind?: MeshAnalysis;
  elements?: { by_type: Record<string, number>; total: number } | null;
  verdict?: MeshVerdict | null;
  verdict_reason?: string | null;
  skewness_max?: number | null;
  orthogonal_quality_min?: number | null;
  selections?: { name: string; type: PatchType | FaceGroupType | "free" | "interface"; mesh_faces: number }[];
  first_layer_height?: number | null;
  /** FEM */
  element_type?: string | null;
  sicn_min?: number | null;
  min_scaled_jacobian?: number | null;
  body_groups?: { name: string; elements: number; volume_error: number | null }[];
  output_units?: "m" | "mm";
  files?: string[];
  warnings?: string[];
}

export interface MeshRunStatus {
  run_id: string;
  status: "running" | "ok" | "error";
  /** Ausente en corridas anteriores al mallado FEM ⇒ CFD. */
  kind?: MeshAnalysis;
  origin?: string;
  geometry?: string;
  cad_invocation_id?: string | null;
  mode?: MeshMode | "solid";
  outputs?: MeshOutput[];
  started_at?: string;
  finished_at?: string;
  duration_s?: number;
  summary?: MeshRunSummary;
  error?: { code?: string; message?: string } | null;
  /** Corrida cuyo informe llegó a escribirse pero el backend se reinició antes de anotarlo: se recuperó. */
  recovered?: boolean;
  /** Sólo mientras corre (`status: "running"`): etapa del worker (`geometria`, `volumen`, `refinado_1`…). */
  stage?: string;
  worker_pid?: number;
  /** ISO-8601 del último latido del worker. */
  heartbeat_at?: string;
}

/** Código de `error.code` de una corrida cuyo backend se reinició a mitad de mallado. */
export const MESH_INTERRUPTED = "interrupted";

export function isInterruptedRun(run: Pick<MeshRunStatus, "status" | "error"> | null | undefined): boolean {
  return run?.status === "error" && run.error?.code === MESH_INTERRUPTED;
}

/**
 * Clave i18n de una etapa del worker. `refinado_<k>` (pasada k del refinado local) sale con su número;
 * una etapa desconocida (worker más nuevo que la UI) devuelve `null` y se muestra tal cual.
 */
const MESH_STAGES = ["geometria", "selecciones", "superficie", "volumen", "inflacion", "orden_2", "calidad", "exportacion", "fin"];

export function meshStageLabel(
  stage: string | null | undefined,
  t: (path: string, vars?: Record<string, string | number>) => string,
): string | null {
  if (!stage) return null;
  const pass = /^refinado_(\d+)$/.exec(stage);
  if (pass) return t("cad.mesh.stage.refinado", { n: Number(pass[1]) });
  return MESH_STAGES.includes(stage) ? t(`cad.mesh.stage.${stage}`) : stage;
}

export interface SpectrumBin {
  range: [number, number];
  label: string;
  cells: number;
  fraction: number;
}

export interface MetricStats {
  min: number | null;
  max: number | null;
  mean: number | null;
  worst: number | null;
  p05?: number;
  p95?: number;
}

export interface WorstCell {
  cell: number;
  type: string;
  centroid: [number, number, number];
  orthogonal_quality: number;
  skewness: number;
}

export interface MeshQuality {
  policy?: { version: string; [key: string]: unknown };
  aspects?: Record<string, { status: string; min?: number | null; max?: number | null; failed?: number; warnings?: number; achieved_thickness_min?: number | null }>;
  cells: number;
  faces: number;
  points: number;
  volume: number;
  skewness: MetricStats & { spectrum: SpectrumBin[] };
  orthogonal_quality: MetricStats & { spectrum: SpectrumBin[] };
  aspect_ratio: MetricStats;
  by_cell_type: Record<string, { cells: number; skewness: MetricStats; orthogonal_quality: MetricStats; aspect_ratio: MetricStats }>;
  worst_cells: { orthogonal_quality: WorstCell[]; skewness: WorstCell[] };
  verdict: MeshVerdict;
  verdict_reason: string;
}

export interface FemWorstElement {
  element: number;
  body: string;
  centroid: [number, number, number];
  sicn: number;
  min_scaled_jacobian: number;
  gamma: number;
}

/** Calidad FEM: SICN, jacobiano escalado mínimo y gamma por elemento (métricas de Gmsh). */
export interface FemQuality {
  elements: number;
  order: 1 | 2;
  sicn: MetricStats & { spectrum: SpectrumBin[] };
  min_scaled_jacobian: MetricStats;
  gamma: MetricStats;
  invalid_elements: number;
  poor_elements: number;
  reoriented_elements?: number;
  worst_elements: { sicn: FemWorstElement[]; min_scaled_jacobian: FemWorstElement[] };
  verdict: MeshVerdict;
  verdict_reason: string;
}

export interface MeshFace {
  id: number;
  selection: string;
  kind: string;
  area: number | null;
  bbox: number[];
  /** FEM: cuerpos que comparten la cara (2 ⇒ interfaz de una malla conforme). */
  bodies?: number[];
  interface?: boolean;
}

/** Una pasada del refinado local de zonas curvas (orden 2). `skipped` ⇒ no se ejecutó (tope de elementos). */
export interface FemRefinementPass {
  pass: number;
  factor: number;
  skipped?: string;
  relaxed?: boolean;
  refined_nodes?: number;
  estimated_elements?: number;
  elements?: number;
  invalid_before?: number;
  invalid_after?: number;
  seconds?: number;
}

/** `report.element` de una malla FEM: tipo de elemento y qué hizo el worker con los curvos invertidos. */
export interface FemElementReport {
  order: 1 | 2;
  nodes_per_element: number;
  abaqus: string;
  nastran: string;
  /** Elementos de orden 2 invertidos al curvar, antes de cualquier arreglo. */
  invalid_before_optimization?: number;
  invalid_after_refinement?: number;
  invalid_after_optimization?: number;
  refinement?: { max_elements?: number; passes: FemRefinementPass[] };
  /** Elementos que conservan aristas rectas (el resto de la malla sigue curvada). */
  locally_straightened_elements?: number;
  /** Último recurso: TODA la malla con aristas rectas. */
  straightened?: boolean;
}

/** Línea de aviso sobre los elementos curvos: clave i18n bajo `cad.mesh.fem.` y sus variables. */
export interface CurvedNote {
  key: "untangled" | "refined" | "refinedLocal" | "localStraight" | "refineCapped" | "straightened" | "straightenedRefined";
  vars: Record<string, number>;
}

/**
 * Qué decir de los elementos de orden 2 que se invertían al curvar, según lo que hizo el worker:
 * refinado local (pasadas ejecutadas, invertidos que quedaron), aristas rectas sólo en los que siguen
 * invertidos (`locally_straightened_elements`; el resto curvado) o, como último recurso, malla entera
 * recta (`straightened`). Sin invertidos al curvar ⇒ lista vacía.
 */
export function curvedNotes(el: FemElementReport | null | undefined): CurvedNote[] {
  const n = el?.invalid_before_optimization ?? 0;
  if (!el || !n) return [];
  const ran = (el.refinement?.passes ?? []).filter((p) => !p.skipped);
  const capped = (el.refinement?.passes ?? []).some((p) => p.skipped);
  const k = ran.length;
  const last = ran.length ? ran[ran.length - 1].invalid_after : undefined;
  const afterRefine = el.invalid_after_refinement ?? last;
  const notes: CurvedNote[] = [];
  if (el.straightened) {
    notes.push(
      k
        ? { key: "straightenedRefined", vars: { n, k, left: afterRefine ?? n } }
        : { key: "straightened", vars: { n } },
    );
    return notes;
  }
  if (k) notes.push({ key: afterRefine ? "refinedLocal" : "refined", vars: { n, k, left: afterRefine ?? 0 } });
  else if (capped) notes.push({ key: "refineCapped", vars: { n } });
  const local = el.locally_straightened_elements ?? 0;
  if (local) notes.push({ key: "localStraight", vars: { n, m: local } });
  if (!notes.length) notes.push({ key: "untangled", vars: { n } });
  return notes;
}

export interface MeshReport {
  periodic?: (RotationalPeriodicSpec & { cad_pairs: { master: number; slave: number }[]; method: string })[];
  entity_map?: { format: "quasar-cfd-entity-map/1"; generation: string; cad_faces_mapped: number } | null;
  selectable_faces?: { name: string; type: string; face_id: number; selection: string }[];
  status: "ok" | "error";
  kind?: MeshAnalysis;
  gmsh_version?: string;
  domain?: MeshDomainReport;
  faces?: MeshFace[];
  selections?: { name: string; type: PatchType | FaceGroupType | "free" | "interface"; faces: number[]; mesh_faces: number; nodes?: number }[];
  /** FEM */
  element?: FemElementReport;
  bodies?: { id: number; group: string; cad_volume: number | null; bbox: number[]; elements?: number }[];
  body_groups?: { name: string; bodies: number[]; elements: number; mesh_volume: number; cad_volume: number | null; volume_error: number | null }[];
  output_units?: "m" | "mm";
  sizing?: Record<string, number>;
  inflation?: {
    first_layer_height: number;
    total_thickness: number;
    layers: number;
    growth_rate: number;
    yplus?: { reynolds: number; boundary_layer_thickness: number } | null;
    compressed_nodes?: number;
    smoothing_iterations?: number;
  } | null;
  elements?: { by_type: Record<string, number>; total: number; nodes?: number };
  /** `FemQuality` cuando `kind === "fem"`. */
  quality?: MeshQuality | FemQuality;
  section?: { axis: "x" | "y" | "z"; value: number; faces: number } | null;
  files?: { format: MeshOutput; path: string; bytes: number; unassigned_boundary_faces?: number; units?: string }[];
  timings_s?: Record<string, number>;
  warnings?: string[];
  error?: { code: string; message: string };
}

export interface MeshPreview {
  points: [number, number, number][];
  groups: { name: string; type: string; triangles: [number, number, number][]; selection?: string; face_id?: number }[];
  decimated: boolean;
}

/** Corte del volumen: caras de las celdas que cruzan un plano (`cell_kind`: 0 tetra, 1 prisma, 2 otra). */
export interface MeshSection {
  axis: "x" | "y" | "z";
  value: number;
  points: [number, number, number][];
  faces: number[][];
  cell_kind: number[];
  truncated: boolean;
}

export interface MeshAvailability {
  available: boolean;
  gmsh_version?: string;
  python?: string | null;
  reason?: string | null;
  remedy?: string | null;
}

export interface YPlusEstimate {
  reynolds: number;
  skin_friction: number;
  first_layer_height: number;
  boundary_layer_thickness: number;
  layers_to_cover_boundary_layer: number | null;
  total_thickness?: number;
  warnings: string[];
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

/** Mensajes de un 422 (`{errors:[{campo, mensaje}]}`) o del `detail` de un 503. */
function errorText(body: unknown, fallback: string): string {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (detail && typeof detail === "object") {
    const d = detail as { errors?: { campo?: string; mensaje?: string }[]; mensaje?: string; remedy?: string };
    if (Array.isArray(d.errors)) return d.errors.map((e) => (e.campo ? `${e.campo}: ${e.mensaje}` : e.mensaje)).join(" · ");
    if (d.mensaje) return d.remedy ? `${d.mensaje}\n${d.remedy}` : d.mensaje;
  }
  if (typeof detail === "string") return detail;
  return fallback;
}

export interface MeshDomainReport {
  mode: MeshMode | "solid";
  body_box: number[];
  domain_box: number[];
  body_length: number;
  units: string;
  /** `cfd-mesh/1.1`: eje base y recinto (vacío en interno). */
  flow_axis?: FlowDirection;
  enclosure?: {
    orientation?: "axis" | "flow";
    flow_vector?: [number, number, number];
    frame?: number[][];
    frame_lo?: number[];
    frame_hi?: number[];
  };
}

/** `POST /meshing/inspect`: construye el dominio sin mallar (aquí sólo interesa el cuerpo medido). */
export async function inspectMeshDomain(req: CfdMeshRequest): Promise<{ domain: MeshDomainReport } | { error: string }> {
  try {
    const res = await fetchWithAuth(`${BASE}/inspect`, { method: "POST", body: JSON.stringify(req) });
    const data = await res.json().catch(() => null);
    if (!res.ok) return { error: errorText(data, `HTTP ${res.status}`) };
    const domain = (data as { domain?: MeshDomainReport } | null)?.domain;
    return domain ? { domain } : { error: "sin dominio" };
  } catch (e) {
    return { error: String(e) };
  }
}

export function getMeshAvailability(refresh = false): Promise<MeshAvailability | null> {
  return getJson<MeshAvailability>(`${BASE}/availability${refresh ? "?refresh=true" : ""}`);
}

export async function estimateYPlus(body: {
  target: number;
  velocity: number;
  reference_length: number;
  density: number;
  viscosity: number;
  layers?: number;
  growth_rate?: number;
}): Promise<YPlusEstimate | { error: string }> {
  try {
    const res = await fetchWithAuth(`${BASE}/yplus`, { method: "POST", body: JSON.stringify(body) });
    const data = await res.json().catch(() => null);
    return res.ok ? (data as YPlusEstimate) : { error: errorText(data, `HTTP ${res.status}`) };
  } catch (e) {
    return { error: String(e) };
  }
}

export async function uploadMeshGeometry(file: File): Promise<{ path: string } | { error: string }> {
  const form = new FormData();
  form.append("file", file);
  try {
    const res = await fetchWithAuth(`${BASE}/geometry`, { method: "POST", body: form });
    const data = await res.json().catch(() => null);
    return res.ok ? { path: (data as { path: string }).path } : { error: errorText(data, `HTTP ${res.status}`) };
  } catch (e) {
    return { error: String(e) };
  }
}

export async function startCfdMesh(req: CfdMeshRequest): Promise<{ run: MeshRunStatus } | { error: string }> {
  try {
    const res = await fetchWithAuth(`${BASE}/cfd`, { method: "POST", body: JSON.stringify(req) });
    const data = await res.json().catch(() => null);
    return res.ok ? { run: data as MeshRunStatus } : { error: errorText(data, `HTTP ${res.status}`) };
  } catch (e) {
    return { error: String(e) };
  }
}

export async function startFemMesh(req: FemMeshRequest): Promise<{ run: MeshRunStatus } | { error: string }> {
  try {
    const res = await fetchWithAuth(`${BASE}/fem`, { method: "POST", body: JSON.stringify(req) });
    const data = await res.json().catch(() => null);
    return res.ok ? { run: data as MeshRunStatus } : { error: errorText(data, `HTTP ${res.status}`) };
  } catch (e) {
    return { error: String(e) };
  }
}

export function getMeshRun(runId: string): Promise<MeshRunStatus | null> {
  return getJson<MeshRunStatus>(`${BASE}/runs/${encodeURIComponent(runId)}`);
}

export function getMeshReport(runId: string): Promise<MeshReport | null> {
  return getJson<MeshReport>(`${BASE}/runs/${encodeURIComponent(runId)}/report`);
}

export function getMeshRequest(runId: string): Promise<MeshRequest | null> {
  return getJson<MeshRequest>(`${BASE}/runs/${encodeURIComponent(runId)}/request`);
}

export function getMeshPreview(runId: string): Promise<MeshPreview | null> {
  return getJson<MeshPreview>(`${BASE}/runs/${encodeURIComponent(runId)}/preview`);
}

export function getMeshSection(runId: string): Promise<MeshSection | null> {
  return getJson<MeshSection>(`${BASE}/runs/${encodeURIComponent(runId)}/section`);
}

export async function listMeshRuns(limit = 50): Promise<MeshRunStatus[] | null> {
  return getJson<MeshRunStatus[]>(`${BASE}/runs?limit=${limit}`);
}

/** Descarga autenticada de un formato (OpenFOAM llega en zip). false si falla. */
export async function downloadMesh(runId: string, format: MeshOutput | "html" | "csv" | "bundle"): Promise<boolean> {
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

/** Nombre corto de una ruta de geometría (último componente, con `/` o `\`). */
export function geometryLabel(path: string | undefined | null): string {
  if (!path) return "—";
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}
