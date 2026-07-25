// Cliente Phy-RP nativo (pivote D-111) — el flujo de la CLI de cohetes como API.
//
// Espejo del router backend `/api/phy-models/phyrp` (backend/app/routers/phy_models.py):
// el contrato es `Phy-Models/Phy-RP/phyrp_cli.py` (spec → run con progreso → frente de
// Pareto verificado). Mismo patrón que `phycc.ts`:
//   - todas las llamadas vía fetchWithAuth (Bearer + refresh 401),
//   - lecturas tolerantes (sin token/errores → [] / null) para el polling,
//   - NUNCA redefine el schema del backend: los tipos son espejo del router.
//
// Dos capacidades que Phy-CC no tiene y que son el encargo nuevo:
//   - `getPhyrpTrace`      → el árbol del optimizador (contrato phy-trace/1.0).
//   - `evaluatePhyrpTheta` → diseño custom: evalúa un θ concreto SIN optimizar.

import { fetchWithAuth, getAccessToken } from "./auth";
import { API_BASE } from "./api";
import type { PhyReportModel } from "./phyReport";
import type { PhyTrace } from "./phyTrace";

export type { PhyReportModel } from "./phyReport";

const PHYRP_BASE = `${API_BASE}/api/phy-models/phyrp`;

// ── Schema del spec (GET /spec-schema — espejo de DesignSpec + parse_args) ─────

export interface PhyrpField {
  name: string;
  label: string;
  type: "number" | "choice" | "profile";
  default: number | string | number[][] | null;
  unit: string;
  choices?: string[];
  optional?: boolean;
  note?: string;
}

/**
 * Una fidelidad con su coste MEDIDO. `available: false` ⇒ no ofrecible (coste sin
 * medir o corrida fallida). `requires_ack: true` ⇒ disponible PERO exige confirmar
 * el coste antes de lanzar (L2B, que supera el techo interactivo). `estimates` da
 * el tiempo estimado en segundos por preset de presupuesto.
 */
export interface PhyrpFidelityOption {
  value: string;
  label: string;
  available: boolean;
  requires_ack?: boolean;
  estimates?: { quick?: number | null; full?: number | null };
  est_seconds_min_budget?: number | null;
  wall_clock_s: number | null;
  n_evals?: number | null;
  degraded_candidates?: number | null;
  reason?: string | null;
  note?: string | null;
}

/**
 * Variable de diseño de una familia. Las últimas `N_OPERATING` son punto de
 * operación: `DesignSpec` las rechaza en `fixed_vars` porque se fijan con los
 * campos del spec (pc, Tc, γ, masa molar, rt).
 */
export interface PhyrpDesignVar {
  name: string;
  lo: number;
  hi: number;
  operating_point: boolean;
  fixable: boolean;
}

/** Procedencia del gas: el LUT portado dice `fallback_lit` — literatura, no CEA. */
export interface PhyrpGasProvenance {
  propellant: string;
  sources: string[];
  is_cea: boolean;
  note: string | null;
}

export interface PhyrpBudgetPreset {
  rounds: number;
  n_init: number;
  batch_size: number;
}

export interface PhyrpSchema {
  source: string;
  fields: PhyrpField[];
  budget: { quick: PhyrpBudgetPreset; full: PhyrpBudgetPreset };
  fidelity: {
    default: string;
    options: PhyrpFidelityOption[];
    note: string;
  };
  design_vars: Record<string, PhyrpDesignVar[]>;
  gas_provenance: PhyrpGasProvenance;
  honesty: { rq_g_3: string; note: string };
}

// ── Config de corrida (POST /runs — espejo de PhyrpRunRequest) ────────────────

export interface PhyrpRunConfig {
  family: string;
  F_target: number;
  h_ref_km: number;
  pc: number;
  propellant: string;
  MR: number;
  mission?: number[][] | null;
  h_min_km: number;
  L_max_mm?: number | null;
  De_max_mm?: number | null;
  areal_density: number;
  F_tol: number;
  material?: string | null;
  coolant?: string | null;
  fixed_vars?: Record<string, number> | null;
  fidelity: string;
  rounds: number;
  n_init: number;
  batch_size: number;
  seed?: number | null;
  /** Opt-in de coste: obligatorio para una fidelidad con `requires_ack` (L2B). */
  accept_cost?: boolean;
}

// ── Snapshot de una corrida (GET /runs/{id}) ──────────────────────────────────

export type PhyrpRunStatus =
  | "running"
  | "done"
  | "failed"
  | "cancelled"
  | "interrupted";

export interface PhyrpProgress {
  stage?: string;
  round?: number;
  rounds?: number;
  log_tail?: string[];
}

/**
 * Honestidad RQ-G-3 de TRES vías. `physics_core.evaluate` sólo intenta subir de
 * fidelidad si el candidato es factible en L0, así que un infactible se queda en
 * L0 sin tag de divergencia: contarlo como "no degradado" declararía una
 * fidelidad que nunca tuvo.
 */
export interface PhyrpDegradation {
  requested_fidelity: string;
  total_candidates: number;
  reached_requested: number;
  diverged_candidates: number;
  not_attempted_candidates: number;
  degraded_candidates: number;
  by_source: Record<string, number>;
  note: string | null;
}

/** Una familia corrida, para comparar bell vs aerospike cuando se corren ambas. */
export interface PhyrpFamilyResult {
  family: string;
  Isp_vac: number | null;
  Isp_SL: number | null;
  fitness: number | null;
  feasible: boolean;
  winner: boolean;
}

export interface PhyrpResult {
  /** La familia GANADORA por fitness cuando se corrieron ambas. */
  family: string;
  families_run: string[];
  /** Vacío salvo con `family='both'` — comparar es el motivo de correr las dos. */
  comparison: PhyrpFamilyResult[];
  record: Record<string, number | string | boolean>;
  /** θ por NOMBRE de variable — POR FAMILIA (bell 14, aerospike 12). */
  theta: Record<string, number>;
  feasible: boolean;
  pareto: { total: number; feasible: number };
  pareto_front: Array<Record<string, number | string | boolean | null>>;
  degradation: PhyrpDegradation;
  honesty: string;
}

export interface PhyrpDeliverables {
  /** Un checkpoint por familia corrida: `family='both'` produce dos. */
  checkpoint: string[] | null;
  /** null si el reporte falló: la corrida sigue válida, pero no hay qué ofrecer. */
  report: string | null;
  report_json: string | null;
}

export interface PhyrpRunSnapshot {
  run_id: string;
  status: PhyrpRunStatus;
  config?: Record<string, unknown>;
  fidelity?: string | null;
  family?: string | null;
  gas_provenance?: PhyrpGasProvenance | null;
  progress?: PhyrpProgress;
  result?: PhyrpResult | null;
  deliverables?: PhyrpDeliverables | null;
  error?: { message?: string; traceback_tail?: string } | null;
}

// ── Árbol del optimizador (GET /runs/{id}/trace — contrato phy-trace/1.0) ──────
//
// El tipo es COMPARTIDO con Phy-CC (`lib/phyTrace.ts`): un solo componente
// `OptimizerTree` sirve a ambos modelos. Los QoIs de Phy-RP viajan en el dict
// genérico `qois` del candidato, y los ejes en `trace.axes`.
export type { PhyTrace, PhyTraceCandidate, PhyTraceRound } from "./phyTrace";
/** Alias del contrato compartido — la traza de Phy-RP ES `phy-trace/1.0`. */
export type PhyrpTrace = PhyTrace;

// ── Evaluación directa de θ (POST /evaluate — diseño custom) ───────────────────

export interface PhyrpEvalResponse {
  family: string;
  theta: Record<string, number>;
  record: Record<string, number | string | boolean>;
  source: string;
  degraded: boolean;
  honesty: string;
}

export interface PhyrpArtifact {
  path: string;
  size_bytes: number;
}

// ── API ───────────────────────────────────────────────────────────────────────

/** Schema del spec de la CLI. null si el backend no está o Phy-RP no es importable. */
export async function getPhyrpSchema(): Promise<PhyrpSchema | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(`${PHYRP_BASE}/spec-schema`);
    if (!res.ok) return null;
    return (await res.json()) as PhyrpSchema;
  } catch {
    return null;
  }
}

/** Lanza la corrida REAL (202 → run_id). Resultado discriminado (error accionable). */
export async function launchPhyrpRun(
  cfg: Partial<PhyrpRunConfig>,
): Promise<{ ok: true; run_id: string } | { error: string }> {
  try {
    const res = await fetchWithAuth(`${PHYRP_BASE}/runs`, {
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
        error: typeof detail === "string" ? detail : "No se pudo lanzar la corrida Phy-RP.",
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
export async function getPhyrpRun(runId: string): Promise<PhyrpRunSnapshot | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(`${PHYRP_BASE}/runs/${encodeURIComponent(runId)}`);
    if (!res.ok) return null;
    return (await res.json()) as PhyrpRunSnapshot;
  } catch {
    return null;
  }
}

/** Lista las corridas conocidas (disco=verdad). Tolerante → []. */
export async function listPhyrpRuns(): Promise<PhyrpRunSnapshot[]> {
  if (!getAccessToken()) return [];
  try {
    const res = await fetchWithAuth(`${PHYRP_BASE}/runs`);
    if (!res.ok) return [];
    const body = (await res.json()) as { runs?: PhyrpRunSnapshot[] };
    return Array.isArray(body?.runs) ? body.runs : [];
  } catch {
    return [];
  }
}

/**
 * El árbol del optimizador. Sirve también sobre una corrida `running`: la fuente
 * reescribe el checkpoint en cada ronda, así que la traza es progresiva.
 */
export async function getPhyrpTrace(runId: string): Promise<PhyrpTrace | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(`${PHYRP_BASE}/runs/${encodeURIComponent(runId)}/trace`);
    if (!res.ok) return null;
    return (await res.json()) as PhyrpTrace;
  } catch {
    return null;
  }
}

/**
 * Cancela una corrida en curso (cooperativo). Aborta en el siguiente límite de
 * ronda — para L2B puede tardar un par de minutos. Idempotente.
 */
export async function cancelPhyrpRun(
  runId: string,
): Promise<{ ok: boolean; status?: string | null }> {
  try {
    const res = await fetchWithAuth(
      `${PHYRP_BASE}/runs/${encodeURIComponent(runId)}/cancel`,
      { method: "POST" },
    );
    if (!res.ok) return { ok: false };
    return (await res.json()) as { ok: boolean; status?: string | null };
  } catch {
    return { ok: false };
  }
}

/** Diseño custom: evalúa un θ concreto sin optimizar (espejo de `--eval-theta`). */
export async function evaluatePhyrpTheta(
  family: string,
  theta: number[],
  fidelity: string,
  hMinKm = 0,
): Promise<{ ok: true; data: PhyrpEvalResponse } | { error: string }> {
  try {
    const res = await fetchWithAuth(`${PHYRP_BASE}/evaluate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ family, theta, fidelity, h_min_km: hMinKm }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const detail = body?.detail;
      if (detail?.errors?.length) {
        return { error: detail.errors.map((e: { mensaje?: string }) => e.mensaje).join(" · ") };
      }
      return { error: typeof detail === "string" ? detail : "No se pudo evaluar el diseño." };
    }
    return { ok: true, data: (await res.json()) as PhyrpEvalResponse };
  } catch {
    return { error: "No se pudo contactar el backend. Verifica que esté activo." };
  }
}

/**
 * Modelo del reporte del run (`report.json`) para renderizarlo DENTRO de la vista.
 * null si la corrida falló al generarlo o si es anterior al reporte in-page.
 */
export async function getPhyrpReport(runId: string): Promise<PhyReportModel | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(phyrpArtifactUrl(runId, "report.json"));
    if (!res.ok) return null;
    return (await res.json()) as PhyReportModel;
  } catch {
    return null;
  }
}

/** Inventario de entregables del run. Tolerante → []. */
export async function listPhyrpArtifacts(runId: string): Promise<PhyrpArtifact[]> {
  if (!getAccessToken()) return [];
  try {
    const res = await fetchWithAuth(`${PHYRP_BASE}/runs/${encodeURIComponent(runId)}/artifacts`);
    if (!res.ok) return [];
    const body = (await res.json()) as { artifacts?: PhyrpArtifact[] };
    return Array.isArray(body?.artifacts) ? body.artifacts : [];
  } catch {
    return [];
  }
}

/** URL de un entregable (endpoint con guard T-05-02) — `path` relativo al run dir. */
export function phyrpArtifactUrl(runId: string, relPath: string): string {
  const params = new URLSearchParams({ path: relPath });
  return `${PHYRP_BASE}/runs/${encodeURIComponent(runId)}/artifact?${params.toString()}`;
}

/**
 * Descarga un entregable AUTENTICADO como blob URL (visor STL y descargas): el
 * endpoint exige Bearer y `STLLoader.load(url)` no manda headers, así que el blob
 * desacopla la carga del visor de la auth. Revocar con `URL.revokeObjectURL`.
 */
export async function fetchPhyrpArtifactBlobUrl(
  runId: string,
  relPath: string,
): Promise<string | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(phyrpArtifactUrl(runId, relPath));
    if (!res.ok) return null;
    return URL.createObjectURL(await res.blob());
  } catch {
    return null;
  }
}

// ── Geometría STL (Slice B) ───────────────────────────────────────────────────

/**
 * Veredicto de `stl_check` de la fuente portada. Ausente si el chequeo no pudo
 * correr. Una malla no-manifold se dibuja igual de bien en el visor: sin este
 * dato, un defecto de fabricación es invisible hasta que llega a la impresora.
 */
export interface PhyrpMeshQuality {
  watertight: boolean;
  manifold: boolean;
  degenerate: number;
  n_boundary_edges: number;
  n_tris: number;
  volume_cm3: number | null;
  printable: boolean;
}

export interface PhyrpStlArtifact {
  kind: string;
  path: string;
  filename: string;
  sha256: string;
  size_bytes: number;
  mesh?: PhyrpMeshQuality | null;
}

export interface PhyrpGeometryInvocation {
  invocation_id: string;
  status: "running" | "ok" | "error";
  stage?: string;
  voxel_mm?: number;
  backend?: string;
  /** Esquema del contrato que consumió el DLL (`phy-rp/1.1`). */
  contract?: string | null;
  part_name?: string | null;
  /** Refrigerante y material REALES con los que se dimensionó la camisa. */
  coolant?: string | null;
  material?: string | null;
  /**
   * `false` ⇒ la refrigeración no cierra: la pieza es geométricamente válida pero
   * térmicamente imposible. El STL se ve perfectamente bien, así que hay que
   * decirlo explícitamente (RQ-G-3).
   */
  thermally_feasible?: boolean | null;
  T_wg_max_K?: number | null;
  /**
   * `false` ⇒ el circuito regenerativo NO cierra: el refrigerante se descarga
   * al ambiente en vez de reinyectarse por los inyectores, así que el motor
   * quema combustible que no empuja. Como el defecto térmico, no se ve en el
   * STL (RQ-G-3).
   */
  circuit_closes?: boolean | null;
  /** Estado del refrigerante al salir de la camisa. Con RP1 debe seguir
   * líquido — si vaporiza, coquiza y obstruye el canal. */
  coolant_phase_out?: string | null;
  dp_circuit_bar?: number | null;
  /** Presión de descarga que el circuito exige a la bomba, en fracción de pc. */
  p_pump_frac_pc?: number | null;
  /**
   * Rasgos por debajo de la feature mínima imprimible: la voxelización NO los
   * resuelve, así que el STL no los contiene aunque el contrato los describa.
   */
  unresolved_features?: string[] | null;
  artifacts?: PhyrpStlArtifact[];
  duration_s?: number | null;
  error?: { code?: string; message?: string } | null;
  log?: string[];
}

/** Dispara la generación STL vía el geometry bridge (202 → invocation_id). */
export async function generatePhyrpStl(
  runId: string,
  voxelMm: number,
): Promise<{ ok: true; invocation_id: string } | { error: string }> {
  try {
    const res = await fetchWithAuth(
      `${PHYRP_BASE}/runs/${encodeURIComponent(runId)}/geometry`,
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
export async function getPhyrpGeometry(
  runId: string,
  invocationId: string,
): Promise<PhyrpGeometryInvocation | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(
      `${PHYRP_BASE}/runs/${encodeURIComponent(runId)}/geometry/${encodeURIComponent(invocationId)}`,
    );
    if (!res.ok) return null;
    return (await res.json()) as PhyrpGeometryInvocation;
  } catch {
    return null;
  }
}

/** Lista las invocaciones STL de una corrida. Tolerante → []. */
export async function listPhyrpGeometry(runId: string): Promise<PhyrpGeometryInvocation[]> {
  if (!getAccessToken()) return [];
  try {
    const res = await fetchWithAuth(
      `${PHYRP_BASE}/runs/${encodeURIComponent(runId)}/geometry`,
    );
    if (!res.ok) return [];
    const body = (await res.json()) as { invocations?: PhyrpGeometryInvocation[] };
    return Array.isArray(body?.invocations) ? body.invocations : [];
  } catch {
    return [];
  }
}
