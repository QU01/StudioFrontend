// Cliente genérico de la familia Phy (08-11, D-39/D-134) — UN cliente para los
// diez modelos, dirigido por `api_base`.
//
// Espejo del router genérico `/api/phy-models/{model_id}/...`
// (backend/app/routers/phy_models.py, 08-08): el servicio se resuelve en el
// backend por id de modelo y aquí NO existe ninguna rama por id — el `modelId`
// es siempre el PRIMER parámetro y se interpola en la URL. Sustituye a
// `phycc.ts` y `phyrp.ts` (retirados con las vistas legacy en 08-16). Mismas
// tres reglas de siempre:
//   - todas las llamadas vía fetchWithAuth (Bearer + refresh 401),
//   - lecturas tolerantes (sin token/errores → [] / null) para el polling,
//   - NUNCA redefine el schema del backend: los tipos son espejo del router.
//
// Tres códigos honestos del router, nunca un 500 opaco:
//   - 503 modelo no disponible: `detail = {state, reason, remedy_command}`.
//   - 409 geometría no disponible: `detail = geometry_status`; o `errors[]` si la
//     corrida no terminó / no dejó un θ verificado (D-98).
//   - 422 cfg/θ inválidos: `detail = {errors: [{campo, regla, mensaje}]}`.
// Todo texto que llega de aquí (reason, remedy_command, log, stderr) se pinta
// como texto React escapado — jamás HTML (T-08-40).

import { fetchWithAuth, getAccessToken } from "./auth";
import { API_BASE } from "./api";
import type { PhyReportModel } from "./phyReport";
import type { PhyTrace } from "./phyTrace";

export type { PhyReportModel } from "./phyReport";
export type { PhyTrace, PhyTraceCandidate, PhyTraceRound } from "./phyTrace";

const PHY_MODELS_BASE = `${API_BASE}/api/phy-models`;

/** Base de un modelo: `${API_BASE}/api/phy-models/{modelId}` (id codificado). */
function modelBase(modelId: string): string {
  return `${PHY_MODELS_BASE}/${encodeURIComponent(modelId)}`;
}

// ── Índice de modelos (GET /api/phy-models/ — S1, cinco estados) ──────────────

/** Los cinco estados de S1, derivados del registry (nunca inferidos aquí). */
export type PhyModelState =
  | "available"
  | "source_missing"
  | "no_api"
  | "dependency_missing";

export interface PhyReleaseBlocked {
  version?: string | null;
  criteria?: string[];
  note?: string | null;
  [k: string]: unknown;
}

/** Fila del índice — espejo de `registry.list_models()`. */
export interface PhyModelInfo {
  id: string;
  nombre: string;
  descripcion: string;
  domain: string;
  dir: string | null;
  /** null ⇒ modelo registrado pero sin flujo API en Studio todavía (honesto). */
  api_base: string | null;
  cli?: string | null;
  available: boolean;
  state: PhyModelState;
  /** Causa literal del backend cuando `state !== "available"`. */
  reason: string | null;
  /** Comando de remedio para el humano — se muestra, jamás se ejecuta. */
  remedy_command: string | null;
  capabilities: string[];
  fidelities: string[];
  release_blocked: PhyReleaseBlocked | null;
  source_missing?: boolean;
  /** El manifest declara etapa de geometría. */
  has_geometry: boolean;
}

// ── Schema del spec (GET /{id}/spec-schema — espejo de `spec_schema()`) ───────

export interface PhyField {
  name: string;
  label: string;
  type: "number" | "choice" | "profile" | "bool" | "path";
  default: number | string | boolean | number[][] | null;
  unit: string;
  choices?: string[];
  optional?: boolean;
  note?: string;
  /** Agrupación visual declarada por el modelo (p. ej. "misión"). */
  group?: string;
  /** Campo que sólo aplica a una familia concreta. */
  family?: string;
  /** Rango declarado por el modelo (validación `fuera de rango: {lo}–{hi}`). */
  min?: number | null;
  max?: number | null;
}

/**
 * Una fidelidad con su coste MEDIDO. `available: false` ⇒ no ofrecible (coste sin
 * medir o corrida fallida). `requires_ack: true` ⇒ disponible PERO exige confirmar
 * el coste antes de lanzar (L2B, que supera el techo interactivo). `estimates` da
 * el tiempo estimado en segundos por preset de presupuesto.
 */
export interface PhyFidelityOption {
  value: string;
  label: string;
  available: boolean;
  requires_ack?: boolean;
  estimates?: Record<string, number | null | undefined>;
  est_seconds_min_budget?: number | null;
  wall_clock_s: number | null;
  n_evals?: number | null;
  degraded_candidates?: number | null;
  reason?: string | null;
  note?: string | null;
}

/**
 * Variable de diseño de una familia. Las de `operating_point` se fijan con los
 * campos del spec y el backend las rechaza en `fixed_vars`.
 */
export interface PhyDesignVar {
  name: string;
  lo: number;
  hi: number;
  operating_point: boolean;
  fixable: boolean;
}

export interface PhyBudgetPreset {
  rounds: number;
  n_init: number;
  batch_size: number;
}

/**
 * Slot tipado por modelo (UI-SPEC S2.2). `kind` es abierto: un `kind` que esta
 * versión de Studio no sabe pintar se declara como tal, no se oculta.
 */
export interface PhySlot {
  kind: "fixed_vars" | "choice_family" | "field_select" | "sibling_run" | "note" | string;
  title: string;
  note?: string;
  /** `explorer` (F10, World4): una vista propia del modelo a todo el ancho, antes del riel. */
  stage: "spec" | "result" | "explorer";
  [k: string]: unknown;
}

/** Aviso de procedencia (S2.1): texto del backend, sin reformular. */
export interface PhyProvenance {
  title: string;
  source?: string;
  sources?: string[];
  note?: string | null;
  value?: unknown;
  [k: string]: unknown;
}

/** Estado de la etapa Geometría (D-131) — espejo de `geometry_status()`. */
export interface PhyGeometryStatus {
  state: "available" | "missing_cad" | "not_supported";
  reason: string | null;
  remedy_command: string | null;
  /** Generador CAD del modelo en el registro (`name@version`). */
  generator?: string | null;
  note?: string | null;
}

/** Opción de estrategia de búsqueda (`phycore_bridge.search_options`, D-141). */
export interface PhySearchOption {
  id: string;
  value: string;
  label: string;
  available: boolean;
  research: boolean;
  reason: string | null;
  cost_note: string | null;
}

export interface PhySearchSchema {
  default?: string | null;
  options?: PhySearchOption[];
  [k: string]: unknown;
}

/** Procedencia del gas (dinámica en Phy-RP): `fallback_lit` — literatura, no CEA. */
export interface PhyGasProvenance {
  propellant: string;
  sources: string[];
  is_cea: boolean;
  note: string | null;
}

export interface PhySchema {
  source: string;
  model?: { id: string; nombre: string; domain: string | null };
  fields: PhyField[];
  budget: Record<string, PhyBudgetPreset>;
  fidelity: {
    default: string;
    options: PhyFidelityOption[];
    note: string;
  };
  design_vars?: Record<string, PhyDesignVar[]> | null;
  slots?: PhySlot[];
  provenance?: PhyProvenance[];
  honesty: { rq_g_3: string; note: string | null };
  capabilities?: string[];
  geometry?: PhyGeometryStatus & {
    tolerance_mm_default?: number | null;
    contract?: string | null;
  };
  trace?: { source?: string | null; available: boolean; reason: string | null };
  /** ¿Puede el modelo usar cualquier candidato del árbol como diseño de trabajo? */
  candidates?: { available: boolean };
  search?: PhySearchSchema | null;
  release_blocked?: PhyReleaseBlocked | null;
  gas_provenance?: PhyGasProvenance | null;
}

// ── Corridas (POST/GET /{id}/runs — espejo de `_snapshot`) ────────────────────

export type PhyRunStatus =
  | "running"
  | "done"
  | "failed"
  | "cancelled"
  | "cancelling"
  | "interrupted";

export interface PhyProgress {
  stage?: string;
  round?: number;
  rounds?: number;
  /** Evaluaciones acumuladas, si el modelo las emite en vez de rondas (barra indeterminada). */
  evaluations?: number | null;
  log_tail?: string[];
}

/**
 * Honestidad RQ-G-3 de TRES vías: alcanzada, divergida, no intentada. Un
 * candidato infactible en L0 nunca sube de fidelidad y se cuenta aparte.
 */
export interface PhyDegradation {
  requested_fidelity: string;
  total_candidates: number;
  reached_requested: number;
  diverged_candidates: number;
  not_attempted_candidates: number;
  degraded_candidates: number;
  by_source: Record<string, number>;
  note: string | null;
}

export interface PhyFamilyResult {
  family: string;
  fitness: number | null;
  feasible: boolean;
  winner: boolean;
  [k: string]: number | string | boolean | null | undefined;
}

export interface PhyRunResult {
  family?: string;
  families_run?: string[];
  comparison?: PhyFamilyResult[];
  record: Record<string, number | string | boolean>;
  /** θ por NOMBRE de variable (orden de `design_vars` de la familia). */
  theta: Record<string, number>;
  feasible: boolean;
  pareto?: { total: number; feasible: number };
  pareto_front?: Array<Record<string, number | string | boolean | null>>;
  degradation?: PhyDegradation | null;
  /** Fila S3 del historial: pedida / alcanzada / coste real (PHYF-13). */
  fidelity_requested?: string | null;
  fidelity_reached?: string | null;
  wall_clock_s?: number | null;
  honesty?: string;
  [k: string]: unknown;
}

export interface PhyDeliverables {
  checkpoint?: string[] | string | null;
  report?: string | null;
  report_json?: string | null;
  [k: string]: unknown;
}

export interface PhyRunSnapshot {
  run_id: string;
  model_id?: string;
  created_at?: string | null;
  status: PhyRunStatus;
  config?: Record<string, unknown>;
  fidelity?: string | null;
  family?: string | null;
  search?: string | null;
  provenance?: PhyProvenance[] | null;
  gas_provenance?: PhyGasProvenance | null;
  progress?: PhyProgress;
  result?: PhyRunResult | null;
  deliverables?: PhyDeliverables | null;
  error?: { message?: string; traceback_tail?: string } | null;
  /** Sólo en corridas derivadas: el candidato del árbol de otra corrida usado como diseño. */
  derived_from?: PhyDerivedFrom | null;
}

/** Origen de una corrida derivada (`candidates.derive_run`). */
export interface PhyDerivedFrom {
  run_id: string;
  candidate_index: number;
  /** Suma de restricciones incumplidas del spec completo; 0 ⇒ las cumple todas. */
  violation: number;
  /** QoIs que la reevaluación no reproduce respecto al árbol (vacío = mismo diseño). */
  drift: { key: string; checkpoint: number; reevaluado: number }[];
}

/** Fila del historial unificado (`GET /api/phy-models/runs`, `history.ROW_KEYS`). */
export interface PhyRunRow {
  model_id: string;
  model_name: string;
  run_id: string;
  status: PhyRunStatus | string | null;
  fidelity_requested: string | null;
  fidelity_reached: string | null;
  cost_s: number | null;
  created_at: string | null;
  spec_summary: string | null;
  family: string | null;
}

/** Error de validación del backend (422/409): campo, regla y mensaje literal. */
export interface PhyValidationError {
  campo: string;
  regla: string;
  mensaje: string;
}

// ── Evaluación directa de θ (POST /{id}/evaluate) ─────────────────────────────

export interface PhyEvalRequest {
  theta: number[] | Record<string, number>;
  fidelity?: string;
  family?: string;
}

export interface PhyEvalResponse {
  family?: string;
  theta: Record<string, number> | number[];
  record: Record<string, number | string | boolean>;
  source: string;
  degraded: boolean;
  honesty: string;
  [k: string]: unknown;
}

// ── Artefactos y geometría ───────────────────────────────────────────────────

export interface PhyArtifact {
  path: string;
  size_bytes: number;
}

/** Veredicto de `stl_check` de la fuente portada. Ausente si no pudo correr. */
export interface PhyMeshQuality {
  watertight: boolean;
  manifold: boolean;
  degenerate: number;
  n_boundary_edges: number;
  n_tris: number;
  volume_cm3: number | null;
  printable: boolean;
}

export interface PhyStlArtifact {
  kind: string;
  path: string;
  filename: string;
  sha256: string;
  size_bytes: number;
  mesh?: PhyMeshQuality | null;
}

export interface PhyGeometryInvocation {
  invocation_id: string;
  status: "running" | "ok" | "error";
  stage?: string;
  /** Centinela B-rep: el CAD de Studio no discretiza por voxel. */
  voxel_mm?: number;
  /** Tolerancia lineal de teselado del STL (mm). */
  tolerance_mm?: number;
  /** Desviaciones declaradas por el generador CAD respecto del original. */
  notes?: string[];
  backend?: string;
  contract?: string | null;
  part_name?: string | null;
  artifacts?: PhyStlArtifact[];
  /** Archivos de esta generación que ya no están en disco. */
  artifacts_removed?: number;
  /** Borrador del CAD con estas piezas; QUO lo edita. */
  draft_id?: string;
  duration_s?: number | null;
  error?: { code?: string; message?: string } | null;
  log?: string[];
  /** Campos extra por modelo (p. ej. refrigeración en cohetes): se pintan como datos. */
  [k: string]: unknown;
}

// ── Helpers internos ──────────────────────────────────────────────────────────

async function readDetail(res: Response): Promise<unknown> {
  const body = await res.json().catch(() => ({}));
  return (body as { detail?: unknown })?.detail;
}

function detailErrors(detail: unknown): PhyValidationError[] | null {
  const errors = (detail as { errors?: unknown })?.errors;
  if (!Array.isArray(errors) || errors.length === 0) return null;
  return errors.map((e) => ({
    campo: String((e as PhyValidationError)?.campo ?? ""),
    regla: String((e as PhyValidationError)?.regla ?? ""),
    mensaje: String((e as PhyValidationError)?.mensaje ?? ""),
  }));
}

/** Un error accionable a partir del `detail` del router (string o `{errors}`). */
function detailMessage(detail: unknown, fallback: string): string {
  const errors = detailErrors(detail);
  if (errors) return errors.map((e) => e.mensaje).join(" · ");
  if (typeof detail === "string") return detail;
  const reason = (detail as { reason?: unknown })?.reason;
  if (typeof reason === "string" && reason) return reason;
  return fallback;
}

// ── API: índice e historial ───────────────────────────────────────────────────

/**
 * Índice de modelos con la causa del fallo cuando lo hay: el selector (S1)
 * distingue "sin modelos registrados" (lista vacía, backend vivo) de "no se pudo
 * cargar" (`Notice err` + Reintentar). `listPhyModels` es la lectura tolerante.
 */
export async function fetchPhyModelsIndex(): Promise<{
  models: PhyModelInfo[];
  error: string | null;
}> {
  if (!getAccessToken()) return { models: [], error: "Sin sesión activa." };
  try {
    const res = await fetchWithAuth(`${PHY_MODELS_BASE}/`);
    if (!res.ok) {
      return { models: [], error: `El backend respondió ${res.status} al listar los modelos Phy.` };
    }
    const body = (await res.json()) as { models?: PhyModelInfo[] };
    return { models: Array.isArray(body?.models) ? body.models : [], error: null };
  } catch {
    return { models: [], error: "No se pudo contactar el backend. Verifica que esté activo." };
  }
}

/** Lista los modelos Phy registrados (registry-driven, cinco estados). Tolerante → []. */
export async function listPhyModels(): Promise<PhyModelInfo[]> {
  return (await fetchPhyModelsIndex()).models;
}

/**
 * Historial unificado de TODOS los modelos (D-136) CON causa del fallo: el
 * historial (S3) debe distinguir "sin corridas" de "no se pudo cargar" para
 * ofrecer `Reintentar` (mismo patrón que `fetchPhyModelsIndex`).
 */
export async function fetchAllPhyRuns(model?: string): Promise<{
  runs: PhyRunRow[];
  error: string | null;
}> {
  if (!getAccessToken()) return { runs: [], error: "Sin sesión activa." };
  try {
    const params = model ? `?${new URLSearchParams({ model }).toString()}` : "";
    const res = await fetchWithAuth(`${PHY_MODELS_BASE}/runs${params}`);
    if (!res.ok) {
      return { runs: [], error: `El backend respondió ${res.status} al listar las corridas Phy.` };
    }
    const body = (await res.json()) as { runs?: PhyRunRow[] };
    return { runs: Array.isArray(body?.runs) ? body.runs : [], error: null };
  } catch {
    return { runs: [], error: "No se pudo contactar el backend. Verifica que esté activo." };
  }
}

/** Historial unificado de TODOS los modelos (D-136); `model` filtra. Tolerante → []. */
export async function listAllPhyRuns(model?: string): Promise<PhyRunRow[]> {
  return (await fetchAllPhyRuns(model)).runs;
}

// ── API: schema y disponibilidad de geometría ─────────────────────────────────

/** Causa de un schema no disponible: `status` HTTP y el `detail` del router (503: `{state, reason, remedy_command}`). */
export interface PhySchemaError {
  status: number | null;
  detail: { state?: string | null; reason?: string | null; remedy_command?: string | null } | null;
  message: string;
}

/**
 * Schema del spec CON la causa del fallo: la etapa 1 (S2.1) distingue "backend
 * caído" de "modelo no disponible (503 con reason + remedy_command)" y pinta el
 * comando de remedio en vez de un aviso genérico. `getPhySchema` es la lectura
 * tolerante.
 */
export async function fetchPhySchema(
  modelId: string,
): Promise<{ schema: PhySchema | null; error: PhySchemaError | null }> {
  if (!getAccessToken()) {
    return { schema: null, error: { status: null, detail: null, message: "Sin sesión activa." } };
  }
  try {
    const res = await fetchWithAuth(`${modelBase(modelId)}/spec-schema`);
    if (!res.ok) {
      const detail = await readDetail(res);
      const obj =
        detail && typeof detail === "object"
          ? (detail as PhySchemaError["detail"])
          : null;
      return {
        schema: null,
        error: {
          status: res.status,
          detail: obj,
          message: detailMessage(detail, `El backend respondió ${res.status} al pedir el spec.`),
        },
      };
    }
    return { schema: (await res.json()) as PhySchema, error: null };
  } catch {
    return {
      schema: null,
      error: { status: null, detail: null, message: "No se pudo contactar el backend. Verifica que esté activo." },
    };
  }
}

/** Schema del spec de la CLI del modelo. null si el backend no está o el modelo no es importable. */
export async function getPhySchema(modelId: string): Promise<PhySchema | null> {
  return (await fetchPhySchema(modelId)).schema;
}

/** Estado de la etapa Geometría del modelo (D-131). null si no se pudo leer. */
export async function getPhyGeometryStatus(modelId: string): Promise<PhyGeometryStatus | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(`${modelBase(modelId)}/geometry-status`);
    if (!res.ok) return null;
    return (await res.json()) as PhyGeometryStatus;
  } catch {
    return null;
  }
}

// ── API: corridas ─────────────────────────────────────────────────────────────

/**
 * Lanza la corrida REAL (202 → run_id). Resultado discriminado: `{run_id}`,
 * `{errors}` con la lista literal del 422 (o el 409/503 traducido a un error
 * único accionable), o `null` si el backend no respondió.
 */
export async function launchPhyRun(
  modelId: string,
  cfg: Record<string, unknown>,
): Promise<{ run_id: string } | { errors: PhyValidationError[] } | null> {
  try {
    const res = await fetchWithAuth(`${modelBase(modelId)}/runs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cfg),
    });
    if (!res.ok) {
      const detail = await readDetail(res);
      const errors = detailErrors(detail);
      if (errors) return { errors };
      return {
        errors: [
          {
            campo: "config",
            regla: `http_${res.status}`,
            mensaje: detailMessage(detail, "No se pudo lanzar la corrida."),
          },
        ],
      };
    }
    const data = (await res.json()) as { run_id?: string };
    if (!data.run_id) {
      return {
        errors: [{ campo: "run_id", regla: "respuesta", mensaje: "El backend no devolvió un run_id." }],
      };
    }
    return { run_id: data.run_id };
  } catch {
    return null;
  }
}

/**
 * Snapshot pollable de la corrida con el código HTTP: sólo un 404 significa que la
 * corrida no existe. `status: null` = sin sesión o sin respuesta del backend.
 */
export async function fetchPhyRun(
  modelId: string,
  runId: string,
): Promise<{ run: PhyRunSnapshot | null; status: number | null }> {
  if (!getAccessToken()) return { run: null, status: null };
  try {
    const res = await fetchWithAuth(`${modelBase(modelId)}/runs/${encodeURIComponent(runId)}`);
    if (!res.ok) return { run: null, status: res.status };
    return { run: (await res.json()) as PhyRunSnapshot, status: res.status };
  } catch {
    return { run: null, status: null };
  }
}

/** Snapshot de la corrida, o null si no se pudo obtener (por la razón que sea). */
export async function getPhyRun(modelId: string, runId: string): Promise<PhyRunSnapshot | null> {
  return (await fetchPhyRun(modelId, runId)).run;
}

/** Lista las corridas conocidas del modelo (disco=verdad). Tolerante → []. */
export async function listPhyRuns(modelId: string): Promise<PhyRunSnapshot[]> {
  if (!getAccessToken()) return [];
  try {
    const res = await fetchWithAuth(`${modelBase(modelId)}/runs`);
    if (!res.ok) return [];
    const body = (await res.json()) as { runs?: PhyRunSnapshot[] };
    return Array.isArray(body?.runs) ? body.runs : [];
  } catch {
    return [];
  }
}

/**
 * El árbol del optimizador (`phy-trace/1.0`). Sirve también sobre una corrida
 * `running`: la fuente reescribe el checkpoint en cada ronda, así que la traza
 * es progresiva. null también cuando el modelo no declara traza (404).
 */
export async function getPhyTrace(modelId: string, runId: string): Promise<PhyTrace | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(
      `${modelBase(modelId)}/runs/${encodeURIComponent(runId)}/trace`,
    );
    if (!res.ok) return null;
    return (await res.json()) as PhyTrace;
  } catch {
    return null;
  }
}

/**
 * Cancela una corrida en curso (cooperativo, capability `cancel_run`). Aborta en
 * el siguiente límite de ronda — para fidelidades costosas puede tardar minutos.
 * Idempotente; `ok:false` si la corrida ya terminó o el modelo no expone cancelación.
 */
export async function cancelPhyRun(
  modelId: string,
  runId: string,
): Promise<{ ok: boolean; status?: string | null }> {
  try {
    const res = await fetchWithAuth(
      `${modelBase(modelId)}/runs/${encodeURIComponent(runId)}/cancel`,
      { method: "POST" },
    );
    if (!res.ok) return { ok: false };
    return (await res.json()) as { ok: boolean; status?: string | null };
  } catch {
    return { ok: false };
  }
}

/** Diseño custom: evalúa un θ concreto sin optimizar (capability `evaluate_theta`). */
export async function evaluatePhyTheta(
  modelId: string,
  body: PhyEvalRequest,
): Promise<{ ok: true; data: PhyEvalResponse } | { error: string }> {
  try {
    const res = await fetchWithAuth(`${modelBase(modelId)}/evaluate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const detail = await readDetail(res);
      return { error: detailMessage(detail, "No se pudo evaluar el diseño.") };
    }
    return { ok: true, data: (await res.json()) as PhyEvalResponse };
  } catch {
    return { error: "No se pudo contactar el backend. Verifica que esté activo." };
  }
}

/**
 * Usa un candidato del árbol como diseño: el backend crea (o reabre) una corrida derivada
 * y devuelve su snapshot. `theta` sólo se contrasta; el diseño sale de la traza guardada.
 */
export async function derivePhyCandidateRun(
  modelId: string,
  runId: string,
  index: number,
  theta: number[],
): Promise<{ run: PhyRunSnapshot } | { error: string }> {
  try {
    const res = await fetchWithAuth(`${modelBase(modelId)}/runs/${encodeURIComponent(runId)}/candidates`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ index, theta }),
    });
    if (!res.ok) {
      const detail = await readDetail(res);
      const errors = detailErrors(detail);
      return {
        error: errors?.map((e) => e.mensaje).join(" · ") ?? detailMessage(detail, "No se pudo usar el candidato."),
      };
    }
    return { run: (await res.json()) as PhyRunSnapshot };
  } catch {
    return { error: "No se pudo contactar el backend. Verifica que esté activo." };
  }
}

// ── API: entregables ──────────────────────────────────────────────────────────

/**
 * Modelo del reporte del run (`report.json`) para renderizarlo DENTRO de la vista.
 * Es un entregable servido por `/artifact?path=` (no hay ruta de informe aparte).
 * null si la corrida falló al generarlo o si es anterior al reporte in-page.
 */
export async function getPhyReport(modelId: string, runId: string): Promise<PhyReportModel | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(phyArtifactUrl(modelId, runId, "report.json"));
    if (!res.ok) return null;
    return (await res.json()) as PhyReportModel;
  } catch {
    return null;
  }
}

/** Inventario de entregables del run. Tolerante → []. */
export async function listPhyArtifacts(modelId: string, runId: string): Promise<PhyArtifact[]> {
  if (!getAccessToken()) return [];
  try {
    const res = await fetchWithAuth(
      `${modelBase(modelId)}/runs/${encodeURIComponent(runId)}/artifacts`,
    );
    if (!res.ok) return [];
    const body = (await res.json()) as { artifacts?: PhyArtifact[] };
    return Array.isArray(body?.artifacts) ? body.artifacts : [];
  } catch {
    return [];
  }
}

/** URL de un entregable (endpoint con guard T-05-02) — `path` relativo al run dir. */
export function phyArtifactUrl(modelId: string, runId: string, relPath: string): string {
  const params = new URLSearchParams({ path: relPath });
  return `${modelBase(modelId)}/runs/${encodeURIComponent(runId)}/artifact?${params.toString()}`;
}

/**
 * Descarga un entregable AUTENTICADO como blob URL (visor STL y descargas): el
 * endpoint exige Bearer y `STLLoader.load(url)` no manda headers, así que el blob
 * desacopla la carga del visor de la auth. Revocar con `URL.revokeObjectURL`.
 */
export async function fetchPhyArtifactBlobUrl(
  modelId: string,
  runId: string,
  relPath: string,
): Promise<string | null> {
  // El endpoint de entregables es PUBLICO (ejecucion local): `fetch` sin `Authorization`
  // = peticion simple sin preflight CORS, que era lo que Chrome rechazaba con los STL
  // de cientos de MB (`Failed to fetch` inmediato, 2026-09-18). El guard de path vive
  // en el backend.
  try {
    const res = await fetch(phyArtifactUrl(modelId, runId, relPath));
    if (!res.ok) return null;
    return URL.createObjectURL(await res.blob());
  } catch {
    return null;
  }
}

// ── API: geometría (D-98 / D-130 / D-131) ─────────────────────────────────────

/**
 * Dispara la generación de geometría vía el bridge (202 → invocation_id).
 * Resultado discriminado: `{invocation_id}`; `{unavailable}` con el
 * `geometry_status` del 409 (DLL/SDK ausente — la etapa se DECLARA, no se
 * repara); `{errors}` con la lista del 409/422 (corrida sin terminar, sin θ,
 * tolerancia fuera de rango); o `null` si el backend no respondió.
 */
/** Crea un borrador del CAD de Studio con el generador del modelo y el contrato de la corrida. */
export async function openPhyGeometryDraft(modelId: string, runId: string): Promise<string | null> {
  try {
    const res = await fetchWithAuth(
      `${modelBase(modelId)}/runs/${encodeURIComponent(runId)}/geometry/cad-draft`,
      { method: "POST" },
    );
    if (!res.ok) return null;
    const body = (await res.json()) as { draft_id?: string };
    return body.draft_id ?? null;
  } catch {
    return null;
  }
}

export async function generatePhyGeometry(
  modelId: string,
  runId: string,
  toleranceMm: number,
): Promise<
  | { invocation_id: string }
  | { unavailable: PhyGeometryStatus }
  | { errors: PhyValidationError[] }
  | null
> {
  try {
    const res = await fetchWithAuth(
      `${modelBase(modelId)}/runs/${encodeURIComponent(runId)}/geometry`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tolerance_mm: toleranceMm }),
      },
    );
    if (!res.ok) {
      const detail = await readDetail(res);
      const errors = detailErrors(detail);
      if (errors) return { errors };
      const state = (detail as { state?: unknown })?.state;
      if (res.status === 409 && typeof state === "string") {
        return { unavailable: detail as PhyGeometryStatus };
      }
      return {
        errors: [
          {
            campo: "geometry",
            regla: `http_${res.status}`,
            mensaje: detailMessage(detail, "No se pudo iniciar la generación de geometría."),
          },
        ],
      };
    }
    const data = (await res.json()) as { invocation_id?: string };
    if (!data.invocation_id) {
      return {
        errors: [
          { campo: "invocation_id", regla: "respuesta", mensaje: "El backend no devolvió un invocation_id." },
        ],
      };
    }
    return { invocation_id: data.invocation_id };
  } catch {
    return null;
  }
}

/** Estado de una invocación de geometría. null si no existe. */
export async function getPhyGeometry(
  modelId: string,
  runId: string,
  invocationId: string,
): Promise<PhyGeometryInvocation | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(
      `${modelBase(modelId)}/runs/${encodeURIComponent(runId)}/geometry/${encodeURIComponent(invocationId)}`,
    );
    if (!res.ok) return null;
    return (await res.json()) as PhyGeometryInvocation;
  } catch {
    return null;
  }
}

/** Lista las invocaciones de geometría de una corrida. Tolerante → []. */
export async function listPhyGeometry(
  modelId: string,
  runId: string,
): Promise<PhyGeometryInvocation[]> {
  if (!getAccessToken()) return [];
  try {
    const res = await fetchWithAuth(
      `${modelBase(modelId)}/runs/${encodeURIComponent(runId)}/geometry`,
    );
    if (!res.ok) return [];
    const body = (await res.json()) as { invocations?: PhyGeometryInvocation[] };
    return Array.isArray(body?.invocations) ? body.invocations : [];
  } catch {
    return [];
  }
}
