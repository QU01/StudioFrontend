// Cliente del solver estructural FEM (`/api/fem`, worker numpy/scipy aislado).
//
// Mismo patrón que `meshing.ts`: todo por `fetchWithAuth`, lecturas tolerantes (null / []) para
// el sondeo, y los tipos son ESPEJO del contrato `fem-solve/1.0` (`services/fem/contract.py`) y
// de su `report.json` / `preview.json`. Unidades SI: m, N, Pa, kg/m³.

import { fetchWithAuth, getAccessToken } from "./auth";
import { API_BASE } from "./api";

const BASE = `${API_BASE}/api/fem`;

// ── Contrato `fem-solve/1.0` ──────────────────────────────────────────────────

export type FemAnalysisType = "static" | "modal";
export type SupportType = "fixed" | "symmetry" | "displacement";
export type LoadType = "pressure" | "force" | "normal_force";

export interface MaterialProps {
  name: string;
  E: number;
  nu: number;
  density: number;
  yield_strength?: number | null;
  ultimate_strength?: number | null;
}

export interface MaterialAssignment {
  bodies: string[];
  material: string | MaterialProps;
}

export interface FemSupport {
  group: string;
  /** Varias caras con el mismo apoyo; `group` es su unión canónica `a+b`. */
  groups?: string[];
  type: SupportType;
  ux?: number | null;
  uy?: number | null;
  uz?: number | null;
}

export interface FemLoad {
  group: string;
  /** Varias caras con la misma carga; `group` es su unión canónica `a+b`. */
  groups?: string[];
  type: LoadType;
  value?: number | null;
  vector?: [number, number, number] | null;
}

export interface FemSolveRequest {
  contract?: "fem-solve/1.0";
  title?: string | null;
  mesh: { mesh_run_id?: string | null; path?: string | null; units?: "m" | "mm" | null };
  analysis: { type: FemAnalysisType; modes: number; min_frequency_hz: number };
  materials: MaterialAssignment[];
  supports: FemSupport[];
  loads: FemLoad[];
  gravity: [number, number, number] | null;
  rotation: { rpm: number; axis_origin: [number, number, number]; axis_direction: [number, number, number] } | null;
  solver: "auto" | "direct" | "iterative";
  quality_policy?: "reject_fail" | "allow_poor";
  preconditioner?: "auto" | "jacobi" | "amg";
  reuse_matrices?: boolean;
  timeout_s?: number;
  memory_mb?: number;
}

export interface LibraryMaterial extends MaterialProps {
  id: string;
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

export interface FemModeResult {
  mode: number;
  frequency_hz: number;
  participation: number[];
  effective_mass_ratio: number[];
  cumulative_mass_ratio: number[];
}

export interface FemReport {
  status: "ok";
  kind: FemAnalysisType;
  title?: string | null;
  mesh: { mesh_run_id?: string; path?: string; nodes: number; elements: number; element_type: string; input_units: string;
    body_groups: string[]; face_groups: string[] };
  materials: { bodies: string[]; material: string; name: string; E: number; nu: number; density: number; yield_strength: number | null }[];
  results: {
    // estático
    safety_unbounded?: boolean;
    max_displacement?: { value: number; vector: number[]; location: number[] };
    max_von_mises?: { value: number; averaged: number; location: number[]; averaged_location?: number[]; element: number };
    max_principal?: number;
    min_principal?: number;
    min_safety_factor?: number | null;
    safety_coverage?: { complete: boolean; included_bodies: string[]; excluded_bodies: string[] };
    body_groups?: FemBodyResult[];
    reactions?: { group: string; type: SupportType; force: number[]; constrained_dofs: number }[];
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
  };
  solver: { method: string; dof_total: number; dof_free: number; iterations?: number; relative_residual?: number };
  timings_s: Record<string, number>;
  warnings: string[];
}

export type FemField = "von_mises" | "displacement_magnitude" | "sigma1" | "sigma3" | "safety_factor";

export interface FemPreview {
  points: [number, number, number][];
  triangles: [number, number, number][];
  groups: { name: string; type: string; triangles: number[] }[];
  fields: Partial<Record<FemField, (number | null)[]>> & { displacement?: [number, number, number][] };
  modes?: { mode: number; frequency_hz: number; shape: [number, number, number][] }[];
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
    const res = await fetchWithAuth(`${BASE}/solve`, { method: "POST", body: JSON.stringify(req) });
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
  post<FemSavedCase>("/cases", { title, request, ...(previous ? { case_id: previous.case_id, expected_revision: previous.revision } : {}) });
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
export async function downloadFem(runId: string, format: "vtu" | "report"): Promise<boolean> {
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
