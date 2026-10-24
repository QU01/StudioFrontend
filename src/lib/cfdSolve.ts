// Cliente de la resolución CFD en Ansys Fluent (`/api/cfd-solve`, PyFluent en proceso aparte en el backend).
//
// Mismo patrón que `meshing.ts`: todo por `fetchWithAuth`, lecturas tolerantes (null / []) y los
// tipos son ESPEJO del contrato `cfd-solve/1.0` (`services/cfd_solve/contract.py`) y del
// `report.json` del worker — el frontend no los redefine.

import { fetchWithAuth, getAccessToken } from "./auth";
import { API_BASE } from "./api";

const BASE = `${API_BASE}/api/cfd-solve`;

// ── Contrato `cfd-solve/1.0` ──────────────────────────────────────────────────

export type FluentModel = "laminar" | "k-omega-sst" | "k-epsilon-realizable";
export type FarfieldTreatment = "symmetry" | "velocity-inlet" | "pressure-far-field";
export type DensityModel = "constant" | "ideal-gas";

export const FLUENT_MODELS: FluentModel[] = ["k-omega-sst", "k-epsilon-realizable", "laminar"];
export const FARFIELD_TREATMENTS: FarfieldTreatment[] = ["symmetry", "velocity-inlet", "pressure-far-field"];

export interface CfdSolveRequest {
  contract?: "cfd-solve/1.0";
  mesh_run_id: string;
  fluent_version: string | null;
  model: FluentModel;
  fluid: { density_model: DensityModel; density: number; viscosity: number; temperature: number; pressure: number };
  velocity: number;
  direction: [number, number, number] | null;
  lift_direction: [number, number, number] | null;
  farfield: FarfieldTreatment;
  turbulence_intensity: number | null;
  iterations: number;
  residual_criterion: number;
  processors: number;
  precision: "double" | "single";
  reference: { area: number | null; length: number | null };
  write_case_data: boolean;
}

export function defaultSolveRequest(meshRunId: string): CfdSolveRequest {
  return {
    contract: "cfd-solve/1.0",
    mesh_run_id: meshRunId,
    fluent_version: null,
    model: "k-omega-sst",
    fluid: { density_model: "constant", density: 1.225, viscosity: 1.789e-5, temperature: 288.15, pressure: 101325 },
    velocity: 20,
    direction: null,
    lift_direction: null,
    farfield: "symmetry",
    turbulence_intensity: null,
    iterations: 200,
    residual_criterion: 1e-4,
    processors: 2,
    precision: "double",
    reference: { area: null, length: null },
    write_case_data: true,
  };
}

// ── Disponibilidad, estado e informe ──────────────────────────────────────────

export interface FluentInstallation {
  code: number;
  version: string;
  root: string;
  student: boolean;
  supported: boolean;
  max_processors: number | null;
  reason: string | null;
}

export interface FluentAvailability {
  available: boolean;
  python: string | null;
  pyfluent_version?: string;
  installations: FluentInstallation[];
  default_version: string | null;
  reason: string | null;
  remedy: string;
}

export interface SolveSummary {
  cd: number | null;
  cl: number | null;
  drag_force: number | null;
  lift_force: number | null;
  force: (number | null)[];
  converged: boolean | null;
  iterations_run: number | null;
  last_residuals: Record<string, number> | null;
  y_plus: { min: number; mean: number; max: number } | null;
  reference: { area: number; area_source: string; length: number; velocity: number; density: number } | null;
  fluent_version: string | null;
  files: string[];
  has_wall_fields: boolean;
  warnings: string[];
}

export interface SolveRunStatus {
  run_id: string;
  status: "running" | "ok" | "error";
  origin: string;
  mesh_run_id: string;
  fluent_version: string;
  model: FluentModel;
  mode: "internal" | "external";
  velocity: number;
  iterations: number;
  processors: number;
  warnings?: string[];
  started_at: string;
  finished_at?: string;
  duration_s?: number;
  stage?: string;
  progress?: { iteration?: number; residuals?: Record<string, number> };
  summary?: SolveSummary;
  error?: { code: string; message: string };
}

export interface SolveReport {
  status: "ok" | "error";
  reports?: Record<string, { value: number; unit: string }>;
  zones?: Record<string, string[]>;
  timings?: Record<string, number>;
  warnings?: string[];
}

export interface ResidualHistory {
  iterations: number[];
  residuals: Record<string, number[]>;
}

/** Superficie de pared con campos por vértice (mismo formato que la vista previa de FEM). */
export interface WallFields {
  points: [number, number, number][];
  triangles: [number, number, number][];
  groups: { name: string; type: string; triangles: number[] }[];
  fields: Record<string, (number | null)[]>;
  ranges: Record<string, [number, number] | null>;
  decimated: boolean;
  length: number;
}

export const WALL_FIELDS = ["pressure", "pressure_coefficient", "wall_shear", "y_plus"] as const;
export type WallField = (typeof WALL_FIELDS)[number];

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
    const d = detail as { errors?: { campo?: string; mensaje?: string }[]; mensaje?: string; remedy?: string };
    if (Array.isArray(d.errors)) return d.errors.map((e) => (e.campo ? `${e.campo}: ${e.mensaje}` : e.mensaje)).join(" · ");
    if (d.mensaje) return d.remedy ? `${d.mensaje}\n${d.remedy}` : d.mensaje;
  }
  if (typeof detail === "string") return detail;
  return fallback;
}

export function getFluentAvailability(refresh = false): Promise<FluentAvailability | null> {
  return getJson<FluentAvailability>(`${BASE}/availability${refresh ? "?refresh=true" : ""}`);
}

export async function startSolve(req: CfdSolveRequest): Promise<{ run: SolveRunStatus } | { error: string }> {
  try {
    const res = await fetchWithAuth(`${BASE}/runs`, { method: "POST", body: JSON.stringify(req) });
    const data = await res.json().catch(() => null);
    return res.ok ? { run: data as SolveRunStatus } : { error: errorText(data, `HTTP ${res.status}`) };
  } catch (e) {
    return { error: String(e) };
  }
}

export async function cancelSolve(runId: string): Promise<SolveRunStatus | null> {
  try {
    const res = await fetchWithAuth(`${BASE}/runs/${encodeURIComponent(runId)}/cancel`, { method: "POST" });
    return res.ok ? ((await res.json()) as SolveRunStatus) : null;
  } catch {
    return null;
  }
}

export function getSolveRun(runId: string): Promise<SolveRunStatus | null> {
  return getJson<SolveRunStatus>(`${BASE}/runs/${encodeURIComponent(runId)}`);
}

export function getSolveRequest(runId: string): Promise<CfdSolveRequest | null> {
  return getJson<CfdSolveRequest>(`${BASE}/runs/${encodeURIComponent(runId)}/request`);
}

export function getSolveReport(runId: string): Promise<SolveReport | null> {
  return getJson<SolveReport>(`${BASE}/runs/${encodeURIComponent(runId)}/report`);
}

export function getResiduals(runId: string): Promise<ResidualHistory | null> {
  return getJson<ResidualHistory>(`${BASE}/runs/${encodeURIComponent(runId)}/residuals`);
}

export function getWallFields(runId: string): Promise<WallFields | null> {
  return getJson<WallFields>(`${BASE}/runs/${encodeURIComponent(runId)}/wall-fields`);
}

export async function listSolveRuns(meshRunId?: string, limit = 50): Promise<SolveRunStatus[] | null> {
  const q = meshRunId ? `&mesh_run_id=${encodeURIComponent(meshRunId)}` : "";
  return getJson<SolveRunStatus[]>(`${BASE}/runs?limit=${limit}${q}`);
}

export type SolveDownload = "case" | "data" | "transcript" | "residuals" | "wall_fields" | "report" | "bundle";

export async function downloadSolve(runId: string, format: SolveDownload): Promise<boolean> {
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
