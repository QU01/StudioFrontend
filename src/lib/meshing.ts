// Cliente del mallado CFD (`/api/meshing`, Gmsh en proceso aparte en el backend).
//
// Mismo patrón que `cadGenerators.ts`: todo por `fetchWithAuth`, lecturas tolerantes (null / [])
// para estados y sondeo, y los tipos son ESPEJO del contrato `cfd-mesh/1.0` del backend
// (`services/meshing/contract.py`) y de su `report.json` — el frontend no los redefine.

import { fetchWithAuth, getAccessToken } from "./auth";
import { API_BASE } from "./api";

const BASE = `${API_BASE}/api/meshing`;

// ── Contrato `cfd-mesh/1.0` ───────────────────────────────────────────────────

export type MeshMode = "internal" | "external";
export type FlowDirection = "+x" | "-x" | "+y" | "-y" | "+z" | "-z";
export type PatchType = "wall" | "inlet" | "outlet" | "farfield" | "symmetry" | "patch";
export type PlaneSelector = "xmin" | "xmax" | "ymin" | "ymax" | "zmin" | "zmax";
export type MeshOutput = "fluent" | "openfoam" | "su2" | "cgns" | "msh" | "unv" | "vtk";

export const MESH_OUTPUTS: MeshOutput[] = ["fluent", "openfoam", "su2", "cgns", "msh", "unv", "vtk"];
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
  contract?: "cfd-mesh/1.0";
  /** `path` del workspace o `cad_invocation_id` (el STEP de una corrida CAD; exactamente uno). */
  geometry: { path: string; stl_units: "mm" | "m" | "in"; cad_invocation_id?: string | null };
  domain: {
    mode: MeshMode;
    flow_direction: FlowDirection;
    enclosure: { upstream: number; downstream: number; lateral: number };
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
  outputs: MeshOutput[];
}

/** Petición por defecto (los mismos defaults que el contrato del backend). */
export function defaultMeshRequest(path = ""): CfdMeshRequest {
  return {
    contract: "cfd-mesh/1.0",
    geometry: { path, stl_units: "mm" },
    domain: { mode: "external", flow_direction: "+x", enclosure: { upstream: 5, downstream: 10, lateral: 5 } },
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

// ── Estado, informe y vista previa ────────────────────────────────────────────

export type MeshVerdict = "pass" | "warn" | "fail";

export interface MeshRunSummary {
  elements?: { by_type: Record<string, number>; total: number } | null;
  verdict?: MeshVerdict | null;
  verdict_reason?: string | null;
  skewness_max?: number | null;
  orthogonal_quality_min?: number | null;
  selections?: { name: string; type: PatchType; mesh_faces: number }[];
  first_layer_height?: number | null;
  files?: string[];
  warnings?: string[];
}

export interface MeshRunStatus {
  run_id: string;
  status: "running" | "ok" | "error";
  origin?: string;
  geometry?: string;
  cad_invocation_id?: string | null;
  mode?: MeshMode;
  outputs?: MeshOutput[];
  started_at?: string;
  finished_at?: string;
  duration_s?: number;
  summary?: MeshRunSummary;
  error?: { code?: string; message?: string } | null;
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

export interface MeshFace {
  id: number;
  selection: string;
  kind: string;
  area: number | null;
  bbox: number[];
}

export interface MeshReport {
  status: "ok" | "error";
  gmsh_version?: string;
  domain?: { mode: MeshMode; body_box: number[]; domain_box: number[]; body_length: number; units: string };
  faces?: MeshFace[];
  selections?: { name: string; type: PatchType; faces: number[]; mesh_faces: number }[];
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
  elements?: { by_type: Record<string, number>; total: number };
  quality?: MeshQuality;
  section?: { axis: "x" | "y" | "z"; value: number; faces: number } | null;
  files?: { format: MeshOutput; path: string; bytes: number; unassigned_boundary_faces?: number }[];
  timings_s?: Record<string, number>;
  warnings?: string[];
  error?: { code: string; message: string };
}

export interface MeshPreview {
  points: [number, number, number][];
  groups: { name: string; type: PatchType; triangles: [number, number, number][] }[];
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

export function getMeshRun(runId: string): Promise<MeshRunStatus | null> {
  return getJson<MeshRunStatus>(`${BASE}/runs/${encodeURIComponent(runId)}`);
}

export function getMeshReport(runId: string): Promise<MeshReport | null> {
  return getJson<MeshReport>(`${BASE}/runs/${encodeURIComponent(runId)}/report`);
}

export function getMeshRequest(runId: string): Promise<CfdMeshRequest | null> {
  return getJson<CfdMeshRequest>(`${BASE}/runs/${encodeURIComponent(runId)}/request`);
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
export async function downloadMesh(runId: string, format: MeshOutput): Promise<boolean> {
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
