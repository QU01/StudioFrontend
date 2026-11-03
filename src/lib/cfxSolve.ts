// Cliente del CFD de turbomaquinaria con ANSYS CFX (`/api/cfx-solve`) y de la capa 5d de
// los modelos Phy (`/api/phy-models/{id}/runs/{run}/mesh`, mallas TurboGrid).
//
// Mismo patrón que `cfdSolve.ts`: todo por `fetchWithAuth`, lecturas tolerantes (null / []) y
// tipos ESPEJO de `services/cfx_solve` (manifiesto `phy-mesh-1`, status.json, results.json).

import { fetchWithAuth, getAccessToken } from "./auth";
import { API_BASE } from "./api";

const BASE = `${API_BASE}/api/cfx-solve`;
const PHY = `${API_BASE}/api/phy-models`;

// ── Manifiesto `phy-mesh-1` ───────────────────────────────────────────────────

export type CfxMachine = "centrifugal_compressor" | "axial_compressor" | "radial_turbine" | "axial_turbine";

export interface CfxMeshRow {
  row_id: string;
  kind: string | null;
  rotating: boolean;
  omega_rad_s: number;
  n_blades: number;
  nodes: number | null;
  ok: boolean;
  gtm: string | null;
  issues: string[] | null;
}

export interface CfxBoundaryConditions {
  inlet: { P0_Pa: number; T0_K: number; flow_direction?: string; alpha_deg?: number };
  outlet: { type: string; P_Pa: number; P_Pa_machine?: number; source?: string };
  massflow_kg_s?: number;
  fluid?: string;
  gamma?: number;
  R?: number;
  turbulence?: string;
}

export interface CfxSource {
  source_id: string;
  model: string | null;
  machine: CfxMachine | null;
  ok: boolean;
  nodes_total: number | null;
  max_nodes: number | null;
  rows: CfxMeshRow[];
  interfaces: { between: string[]; type: string }[];
  boundary_conditions: CfxBoundaryConditions;
  prediction: Record<string, number | string | null | undefined>;
  problems: string[];
  updated_at: number | null;
}

export interface CfxInstallation {
  code: number;
  version: string;
  root: string;
  student: boolean;
  usable: boolean;
  max_partitions: number | null;
  max_nodes: number | null;
  turbogrid: string | null;
  reason: string | null;
}

export interface CfxAvailability {
  available: boolean;
  installations: CfxInstallation[];
  default_version: string | null;
  license_holder: { label?: string; pid?: number } | null;
  gui_sessions: { pid: number; name: string }[];
  runs_root: string;
  free_disk_mb: number | null;
  reason: string | null;
  remedy: string | null;
}

// ── Petición y estado de una simulación ──────────────────────────────────────

export interface CfxRunRequest {
  source_id: string;
  rows?: string[] | null;
  iterations: number;
  residual_target: number;
  partitions: number;
  advection: "High Resolution" | "Upwind";
  turbulence: "SST" | "k epsilon";
  timescale_factor: number;
  double_precision: boolean;
  speed_fraction: number;
  P0_in_Pa?: number | null;
  T0_in_K?: number | null;
  p_out_Pa?: number | null;
}

export function defaultCfxRequest(sourceId: string): CfxRunRequest {
  return {
    source_id: sourceId, rows: null, iterations: 300, residual_target: 1e-5, partitions: 4,
    advection: "High Resolution", turbulence: "SST", timescale_factor: 10, double_precision: true,
    speed_fraction: 1, P0_in_Pa: null, T0_in_K: null, p_out_Pa: null,
  };
}

export interface CfxComparison { cfx: number; l0: number; delta_rel: number }

export interface CfxSummary {
  PR_tt?: number | null; ER_tt?: number | null; ER_ts?: number | null;
  eta_tt?: number | null; eta_ts?: number | null; massflow_kg_s?: number | null;
  blade_power_W?: number | null; torque_Nm?: number | null; mass_imbalance?: number | null;
  flags?: string[]; vs_prediction?: Record<string, CfxComparison>;
  converged?: boolean; iterations_run?: number; last_residuals?: Record<string, number>;
}

export interface CfxRun {
  run_id: string;
  status: "running" | "ok" | "error";
  stage?: string;
  source_id: string;
  model?: string | null;
  machine?: string | null;
  rows?: string[];
  nodes?: number;
  iterations?: number;
  partitions?: number;
  cfx_version?: string;
  warnings?: string[];
  started_at?: string;
  finished_at?: string;
  duration_s?: number;
  waiting_for?: string;
  progress?: { iteration?: number; residuals?: Record<string, number> };
  summary?: CfxSummary;
  error?: { code: string; message: string; log_tail?: string; solver_errors?: string[] };
}

export interface CfxResiduals {
  iterations: number[];
  rms: Record<string, (number | null)[]>;
}

export type CfxDownload =
  | "case" | "def" | "res" | "out" | "results" | "residuals" | "monitors" | "ccl" | "manifest"
  | "bundle" | "bundle_full";

export interface CfxApiError { campo: string; regla: string; mensaje: string }

async function readErrors(res: Response): Promise<CfxApiError[]> {
  try {
    const body = await res.json();
    const d = body?.detail;
    if (Array.isArray(d?.errors)) return d.errors as CfxApiError[];
    if (d && typeof d === "object" && "mensaje" in d) return [d as CfxApiError];
    if (typeof d === "string") return [{ campo: "http", regla: String(res.status), mensaje: d }];
  } catch {
    /* sin cuerpo JSON */
  }
  return [{ campo: "http", regla: String(res.status), mensaje: `HTTP ${res.status}` }];
}

async function getJson<T>(url: string): Promise<T | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(url);
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

async function postJson<T>(url: string, body: unknown): Promise<{ ok: T } | { errors: CfxApiError[] }> {
  try {
    const res = await fetchWithAuth(url, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}),
    });
    if (!res.ok) return { errors: await readErrors(res) };
    return { ok: (await res.json()) as T };
  } catch (e) {
    return { errors: [{ campo: "red", regla: "sin_backend", mensaje: String(e) }] };
  }
}

async function downloadBlob(url: string, fallbackName: string): Promise<boolean> {
  if (!getAccessToken()) return false;
  try {
    const res = await fetchWithAuth(url);
    if (!res.ok) return false;
    const disposition = res.headers.get("Content-Disposition") ?? "";
    const name = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? fallbackName;
    const href = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = href;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 30_000);
    return true;
  } catch {
    return false;
  }
}

// ── CFX ──────────────────────────────────────────────────────────────────────

export const getCfxAvailability = () => getJson<CfxAvailability>(`${BASE}/availability`);
export const listCfxSources = async (model?: string) =>
  (await getJson<CfxSource[]>(`${BASE}/sources${model ? `?model=${encodeURIComponent(model)}` : ""}`)) ?? [];
export const getCfxSource = (sourceId: string) => getJson<CfxSource>(`${BASE}/sources/${encodeURIComponent(sourceId)}`);
export const listCfxRuns = async (sourceId?: string) =>
  (await getJson<CfxRun[]>(`${BASE}/runs${sourceId ? `?source_id=${encodeURIComponent(sourceId)}` : ""}`)) ?? [];
export const getCfxRun = (runId: string) => getJson<CfxRun>(`${BASE}/runs/${encodeURIComponent(runId)}`);
export const getCfxResiduals = (runId: string) =>
  getJson<CfxResiduals>(`${BASE}/runs/${encodeURIComponent(runId)}/residuals`);

export const startCfxRun = (req: CfxRunRequest) => postJson<CfxRun>(`${BASE}/runs`, req);
export const cancelCfxRun = (runId: string) => postJson<CfxRun>(`${BASE}/runs/${encodeURIComponent(runId)}/cancel`, {});

/** «Abrir en CFX»: CFX-Pre con el caso o la malla, o CFD-Post con los resultados. */
export const openInCfx = (target: { run_id?: string; source_id?: string; what?: "case" | "results" }) =>
  postJson<{ launched: boolean; program: string; pid: number }>(`${BASE}/open`, target);

/** «Descargar malla»: zip con los `.gtm` de TurboGrid, el manifiesto y el informe. */
export const downloadCfxMesh = (sourceId: string) =>
  downloadBlob(`${BASE}/sources/${encodeURIComponent(sourceId)}/download`, `${sourceId}_mesh.zip`);

export const downloadCfxRun = (runId: string, format: CfxDownload) =>
  downloadBlob(`${BASE}/runs/${encodeURIComponent(runId)}/download?format=${format}`, `${runId}_${format}`);

// ── Capa 5d de los Phy (malla TurboGrid de una corrida) ──────────────────────

export interface PhyMeshAvailability {
  available: boolean;
  reason: string | null;
  remedy: string | null;
  turbogrid?: string | null;
  capabilities?: string[];
}

export interface PhyMeshStatus {
  status: "running" | "ok" | "warning" | "error";
  stage?: string;
  started_at?: string;
  finished_at?: string;
  ok?: boolean;
  nodes_total?: number | null;
  rows?: { row: string; ok: boolean; nodes: number | null; gtm: string | null; issues: string[] | null; attempts: number }[];
  log?: string[];
  error?: { code: string; message: string };
  manifest?: { rows: CfxMeshRow[]; boundary_conditions: CfxBoundaryConditions; max_nodes?: number };
  source_id?: string;
}

export const getPhyMeshAvailability = (modelId: string) =>
  getJson<PhyMeshAvailability>(`${PHY}/${encodeURIComponent(modelId)}/mesh-status`);

export const getPhyMesh = (modelId: string, runId: string) =>
  getJson<PhyMeshStatus | null>(`${PHY}/${encodeURIComponent(modelId)}/runs/${encodeURIComponent(runId)}/mesh`);

export async function launchPhyMesh(
  modelId: string, runId: string, body: { max_nodes?: number; rows?: string; max_attempts?: number } = {},
): Promise<{ ok: PhyMeshStatus } | { errors: CfxApiError[] }> {
  try {
    const res = await fetchWithAuth(`${PHY}/${encodeURIComponent(modelId)}/runs/${encodeURIComponent(runId)}/mesh`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (!res.ok) {
      try {
        const d = (await res.clone().json())?.detail;
        if (d && typeof d === "object" && "reason" in d) {
          return { errors: [{ campo: "mesh", regla: String(d.state ?? res.status), mensaje: String(d.reason) }] };
        }
      } catch {
        /* sigue con el lector genérico */
      }
      return { errors: await readErrors(res) };
    }
    return { ok: (await res.json()) as PhyMeshStatus };
  } catch (e) {
    return { errors: [{ campo: "red", regla: "sin_backend", mensaje: String(e) }] };
  }
}

export const sourceIdForPhyRun = (modelId: string, runId: string) => `phy--${modelId}--${runId}`;

export const rpmOf = (omegaRadS: number) => (omegaRadS * 30) / Math.PI;
