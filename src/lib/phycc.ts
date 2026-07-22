// Cliente Phy-CC nativo (pivote D-111, 05-09) — el flujo de la CLI como API.
//
// Espejo del router backend `/api/phy-models/phycc` (backend/app/routers/phy_models.py):
// el contrato es `Phy-Models/Phy-CC/phycc_cli.py` (wizard → run con progreso →
// entregables Capa 5 → STL vía geometry bridge). Patrón de `geometry.ts`:
//   - todas las llamadas vía fetchWithAuth (Bearer + refresh 401),
//   - lecturas tolerantes (sin token/errores → [] / null) para el polling,
//   - NUNCA redefine el schema del backend: los tipos son espejo del router.

import { fetchWithAuth, getAccessToken } from "./auth";
import { API_BASE } from "./api";

const PHY_MODELS_BASE = `${API_BASE}/api/phy-models`;
const PHYCC_BASE = `${PHY_MODELS_BASE}/phycc`;

// ── Índice de modelos Phy (GET /api/phy-models/ — selector del panel) ──────────

export interface PhyModelInfo {
  id: string;
  nombre: string;
  descripcion: string;
  domain: string;
  dir: string;
  /** null ⇒ modelo registrado pero sin flujo API en Studio todavía (honesto). */
  api_base: string | null;
  cli?: string | null;
  available: boolean;
}

/** Lista los modelos Phy registrados (registry-driven). Tolerante → []. */
export async function listPhyModels(): Promise<PhyModelInfo[]> {
  if (!getAccessToken()) return [];
  try {
    const res = await fetchWithAuth(`${PHY_MODELS_BASE}/`);
    if (!res.ok) return [];
    const body = (await res.json()) as { models?: PhyModelInfo[] };
    return Array.isArray(body?.models) ? body.models : [];
  } catch {
    return [];
  }
}

// ── Schema del wizard (GET /spec-schema — espejo de run_wizard de la CLI) ──────

export interface PhyccField {
  name: string;
  label: string;
  type: "number" | "choice";
  default: number | string | null;
  unit: string;
  choices?: string[];
  optional?: boolean;
}

export interface PhyccBudgetPreset {
  rounds: number;
  n_init: number;
  batch_size: number;
}

export interface PhyccSchema {
  source: string;
  fields: PhyccField[];
  budget: { quick: PhyccBudgetPreset; full: PhyccBudgetPreset };
  fidelity: {
    default: string;
    l1_available: boolean;
    l1_unavailable_reason: string | null;
    note: string;
  };
  outputs: {
    map: { default: boolean; label: string };
    voxel_mm_default: number;
  };
}

// ── Config de corrida (POST /runs — espejo de PhyccRunRequest) ─────────────────

export interface PhyccRunConfig {
  pr: number;
  mdot: number;
  rpm_max: number;
  mu_max: number;
  r2_max: number;
  power_max?: number | null;
  t0: number;
  p0: number;
  material?: string | null;
  quick: boolean;
  map?: boolean;
}

// ── Snapshot de una corrida (GET /runs/{id}) ───────────────────────────────────

export type PhyccRunStatus = "running" | "done" | "failed";

export interface PhyccProgress {
  stage?: string;
  round?: number;
  rounds?: number;
  log_tail?: string[];
}

export interface PhyccStructural {
  feasible_struct?: boolean | null;
  material?: string | null;
  burst_margin?: number | null;
  cold_clearance_required_mm?: number | null;
}

export interface PhyccResult {
  /** QoIs escalares del diseño recomendado (PR, eta_poly, Mu, power_W, source…). */
  record: Record<string, number | string | boolean>;
  /** Vector de diseño θ por NOMBRE de variable (VAR_NAMES de physics_core). */
  theta: Record<string, number>;
  feasible: boolean;
  pareto: { total: number; feasible: number };
  pareto_front: Array<Record<string, number | string | boolean | null>>;
  structural?: PhyccStructural | null;
}

export interface PhyccDeliverables {
  report: string | null;
  /** Modelo del reporte para el render in-page. null en corridas anteriores al todo 05-09. */
  report_json?: string | null;
  dataset_csv: string | null;
  dataset_rows: number | null;
  map_csv: string | null;
  map: Array<{
    speed_frac: number;
    rpm: number;
    mdot_surge: number | null;
    mdot_choke: number | null;
  }> | null;
  geometry_dir: string | null;
}

export interface PhyccRunSnapshot {
  run_id: string;
  status: PhyccRunStatus;
  config?: Record<string, unknown>;
  fidelity?: string | null;
  progress?: PhyccProgress;
  result?: PhyccResult | null;
  deliverables?: PhyccDeliverables | null;
  error?: { message?: string; traceback_tail?: string } | null;
}

// ── Geometría STL (POST/GET /runs/{id}/geometry) ───────────────────────────────

export interface PhyccStlArtifact {
  kind: string;
  path: string;
  filename: string;
  sha256: string;
  size_bytes: number;
}

export interface PhyccGeometryInvocation {
  invocation_id: string;
  status: "running" | "ok" | "error";
  stage?: string;
  voxel_mm?: number;
  backend?: string;
  artifacts?: PhyccStlArtifact[];
  duration_s?: number | null;
  error?: { code?: string; message?: string } | null;
  log?: string[];
}

export interface PhyccArtifact {
  path: string;
  size_bytes: number;
}

// ── Modelo del reporte (report.json — inglés + Quasar, todo 05-09) ─────────────
//
// Espejo de `phycc_report.build_model`: el MISMO modelo que genera el HTML
// descargable, para que in-page y descarga nunca diverjan. Las secciones son
// tipadas por `kind` — el componente recorre la lista, no posiciones fijas.

export interface PhyccReportRow {
  label: string;
  value: string;
}

/**
 * Especificación Plotly emitida por `phycc_figures` (data + layout, JSON puro).
 * Los colores vienen como `var(--token)`: Plotly no resuelve CSS vars, así que el
 * componente los sustituye leyéndolos del DOM antes de montar la figura.
 */
export interface PhyccPlotSpec {
  data: Array<Record<string, unknown>>;
  layout: Record<string, unknown>;
}

export type PhyccReportSection = { id: string; index: number; title: string; subtitle?: string; note?: string } & (
  | { kind: "table"; rows: PhyccReportRow[] }
  | { kind: "tables"; tables: Array<{ caption: string; note?: string; rows: PhyccReportRow[] }> }
  | { kind: "plot"; figure: PhyccPlotSpec; rows?: PhyccReportRow[] }
  | { kind: "plots"; plots: Array<{ id: string; title: string; caption: string; figure: PhyccPlotSpec }> }
  | {
      kind: "structural";
      feasible: boolean;
      verdict: string;
      rows: PhyccReportRow[];
      constraints: Array<{ label: string; value: number; satisfied: boolean }>;
      constraints_caption: string;
      warnings: string[];
      figure: PhyccPlotSpec | null;
    }
  | { kind: "code"; language: string; code: string }
  | { kind: "files"; files: Array<{ kind: string; path: string }> }
  | { kind: "grid"; columns: string[]; rows: string[][] }
);

export interface PhyccReportModel {
  report_version: string;
  language: string;
  run_id: string | null;
  title: string;
  product: string;
  generated_at: string;
  verdict: { feasible: boolean; label: string };
  honesty: { label: string; note: string };
  fidelity: { level: string | null; degraded: boolean };
  sections: PhyccReportSection[];
}

// ── API ────────────────────────────────────────────────────────────────────────

/** Schema del wizard de la CLI. null si el backend no está o Phy-CC no es importable. */
export async function getPhyccSchema(): Promise<PhyccSchema | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(`${PHYCC_BASE}/spec-schema`);
    if (!res.ok) return null;
    return (await res.json()) as PhyccSchema;
  } catch {
    return null;
  }
}

/** Lanza la corrida REAL (202 → run_id). Resultado discriminado (error accionable). */
export async function launchPhyccRun(
  cfg: PhyccRunConfig,
): Promise<{ ok: true; run_id: string } | { error: string }> {
  try {
    const res = await fetchWithAuth(`${PHYCC_BASE}/runs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cfg),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const detail = body?.detail;
      if (detail?.errors?.length) {
        return { error: detail.errors.map((e: { mensaje?: string }) => e.mensaje).join(" · ") };
      }
      return {
        error: typeof detail === "string" ? detail : "No se pudo lanzar la corrida Phy-CC.",
      };
    }
    const data = (await res.json()) as { run_id?: string };
    if (!data.run_id) return { error: "El backend no devolvió un run_id." };
    return { ok: true, run_id: data.run_id };
  } catch {
    return { error: "No se pudo contactar el backend. Verifica que esté activo." };
  }
}

/** Snapshot pollable de la corrida. null si no existe / sin token. */
export async function getPhyccRun(runId: string): Promise<PhyccRunSnapshot | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(`${PHYCC_BASE}/runs/${encodeURIComponent(runId)}`);
    if (!res.ok) return null;
    return (await res.json()) as PhyccRunSnapshot;
  } catch {
    return null;
  }
}

/** Lista las corridas conocidas (disco=verdad). Tolerante → []. */
export async function listPhyccRuns(): Promise<PhyccRunSnapshot[]> {
  if (!getAccessToken()) return [];
  try {
    const res = await fetchWithAuth(`${PHYCC_BASE}/runs`);
    if (!res.ok) return [];
    const body = (await res.json()) as { runs?: PhyccRunSnapshot[] };
    return Array.isArray(body?.runs) ? body.runs : [];
  } catch {
    return [];
  }
}

/** Dispara la generación STL vía el geometry bridge (202 → invocation_id). */
export async function generatePhyccStl(
  runId: string,
  voxelMm: number,
): Promise<{ ok: true; invocation_id: string } | { error: string }> {
  try {
    const res = await fetchWithAuth(
      `${PHYCC_BASE}/runs/${encodeURIComponent(runId)}/geometry`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voxel_mm: voxelMm }),
      },
    );
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const detail = body?.detail;
      if (detail?.errors?.length) {
        return { error: detail.errors.map((e: { mensaje?: string }) => e.mensaje).join(" · ") };
      }
      return {
        error: typeof detail === "string" ? detail : "No se pudo iniciar la generación STL.",
      };
    }
    const data = (await res.json()) as { invocation_id?: string };
    if (!data.invocation_id) return { error: "El backend no devolvió un invocation_id." };
    return { ok: true, invocation_id: data.invocation_id };
  } catch {
    return { error: "No se pudo contactar el backend. Verifica que esté activo." };
  }
}

/** Estado de una invocación STL. null si no existe. */
export async function getPhyccGeometry(
  runId: string,
  invocationId: string,
): Promise<PhyccGeometryInvocation | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(
      `${PHYCC_BASE}/runs/${encodeURIComponent(runId)}/geometry/${encodeURIComponent(invocationId)}`,
    );
    if (!res.ok) return null;
    return (await res.json()) as PhyccGeometryInvocation;
  } catch {
    return null;
  }
}

/** Lista las invocaciones STL de una corrida. Tolerante → []. */
export async function listPhyccGeometry(runId: string): Promise<PhyccGeometryInvocation[]> {
  if (!getAccessToken()) return [];
  try {
    const res = await fetchWithAuth(
      `${PHYCC_BASE}/runs/${encodeURIComponent(runId)}/geometry`,
    );
    if (!res.ok) return [];
    const body = (await res.json()) as { invocations?: PhyccGeometryInvocation[] };
    return Array.isArray(body?.invocations) ? body.invocations : [];
  } catch {
    return [];
  }
}

/** Inventario de entregables del run (rutas relativas al run dir). Tolerante → []. */
export async function listPhyccArtifacts(runId: string): Promise<PhyccArtifact[]> {
  if (!getAccessToken()) return [];
  try {
    const res = await fetchWithAuth(
      `${PHYCC_BASE}/runs/${encodeURIComponent(runId)}/artifacts`,
    );
    if (!res.ok) return [];
    const body = (await res.json()) as { artifacts?: PhyccArtifact[] };
    return Array.isArray(body?.artifacts) ? body.artifacts : [];
  } catch {
    return [];
  }
}

/**
 * Modelo del reporte del run (report.json) para renderizarlo DENTRO de la vista.
 * null si la corrida es anterior al reporte in-page (sólo tiene report.html) o sin token.
 */
export async function getPhyccReport(runId: string): Promise<PhyccReportModel | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(phyccArtifactUrl(runId, "report.json"));
    if (!res.ok) return null;
    return (await res.json()) as PhyccReportModel;
  } catch {
    return null;
  }
}

/** URL de un entregable (endpoint con guard T-05-02) — `path` relativo al run dir. */
export function phyccArtifactUrl(runId: string, relPath: string): string {
  const params = new URLSearchParams({ path: relPath });
  return `${PHYCC_BASE}/runs/${encodeURIComponent(runId)}/artifact?${params.toString()}`;
}

/**
 * Descarga un entregable AUTENTICADO como blob URL (para el visor STL y descargas):
 * el endpoint exige Bearer y `STLLoader.load(url)` no manda headers — el blob URL
 * desacopla la carga del visor de la auth (revocar con URL.revokeObjectURL al desmontar).
 */
export async function fetchPhyccArtifactBlobUrl(
  runId: string,
  relPath: string,
): Promise<string | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(phyccArtifactUrl(runId, relPath));
    if (!res.ok) return null;
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}
