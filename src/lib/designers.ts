// Cliente del registry de Diseñadores (D-33/D-39/D-40).
//
// Eleva el patrón de `persistence.ts` (RQ-1.1-1 "Sobre: persistence.ts"):
//   - token-gate con getAccessToken (tolerante: sin token → [] / null)
//   - todas las llamadas vía fetchWithAuth (Bearer + refresh 401) — T-01-12
//   - try/catch tolerante para reads del índice
//
// Dos backends (NUNCA redefinir el schema en el cliente, D-39/T-01-13):
//   - Django (DJANGO_API_BASE): índice CRUD de Designer/DesignerVersion.
//   - FastAPI (API_BASE): GET /api/designers/schema + POST /api/designers/publish.

import { fetchWithAuth, getAccessToken, DJANGO_API_BASE } from "./auth";
import { API_BASE } from "./api";

// ── Tipos del índice (espejo de la serialización Django del plan 02) ──────────

export interface DesignerVersion {
  id: number;
  designer: number;
  version: string;
  sha256: string;
  spec_schema_version: string;
  bundle_path: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface Designer {
  id: number;
  name: string;
  description: string;
  created_at: string;
  versions: DesignerVersion[];
}

// ── Contrato del schema del backend (D-39: la única verdad del esquema) ───────

export interface DesignerSchema {
  schema: Record<string, unknown>;
  spec_schema_version: string;
}

// ── Spec de una entrada del Diseñador (del plan 01; genera el RunForm, D-39) ──
// spec.entradas: [{nombre, tipo: "csv"|"float"|"int"|"str", unidad?, requerido, min?, max?}]

export interface SpecEntrada {
  nombre: string;
  tipo: "csv" | "float" | "int" | "str";
  unidad?: string;
  requerido?: boolean;
  min?: number;
  max?: number;
  [k: string]: unknown;
}

export interface DesignerSpec {
  entradas?: SpecEntrada[];
  [k: string]: unknown;
}

/** Detalle de una versión del registry (FastAPI GET /{name}/{version}). */
export interface DesignerVersionDetail {
  manifest: Record<string, unknown>;
  spec: DesignerSpec;
  sha256: string;
}

// ── Resultado de una corrida headless (POST /{name}/{version}/run) ────────────

export interface RunInputMeta {
  nombre: string;
  tipo: string;
  sha256: string;
}

export interface RunResult {
  results: Record<string, unknown>;
  fingerprint: string;
  seed: number;
  duration_s: number;
  determinism: string; // "cpu-bit-exacta" | "gpu-no-bit-exacta"
  report_file: string;
  inputs: RunInputMeta[];
  designer: { name: string; version: string; sha256: string };
}

export type RunOutcome =
  | { ok: true; data: RunResult }
  | { validationErrors: ValidationError[] }
  | { error: string };

// ── Fila del historial (espejo del ExecutionRunSerializer del plan 02) ────────
// ExecutionRun: {id, user, pipeline, project, designer_version, status, results, started_at, finished_at}
// Los campos de reproducibilidad viven DENTRO de `results` (D-43).

export interface ExecutionRun {
  id: number;
  designer_version: number | null;
  status: "pending" | "running" | "success" | "error";
  results: {
    fingerprint?: string;
    seed?: number;
    duration_s?: number;
    determinism?: string;
    report_file?: string;
    version?: string;
    error?: string;
    metrics?: Record<string, unknown>;
    /** Presente sólo en corridas de DISEÑO (plan 09) — engine.run() completo. */
    design_run?: DesignRunResult;
    design_config?: DesignRunConfig;
    truncated?: boolean;
    [k: string]: unknown;
  };
  started_at: string | null;
  finished_at: string | null;
}

// ── Resultado discriminado de publishDesigner (422 / 409 / ok) ────────────────

export interface ValidationError {
  campo: string;
  regla: string;
  mensaje: string;
}

export interface PublishManifest {
  path?: string;
  custom_nodes?: unknown;
  data_ref?: unknown;
  [k: string]: unknown;
}

export interface PublishSuccess {
  status: "published" | "duplicate";
  name: string;
  version: string;
  sha256: string;
  /** Ruta del bundle en el registry de disco (D-30) — la aporta el backend. */
  path?: string | null;
  manifest: PublishManifest;
}

export type PublishResult =
  | { ok: true; data: PublishSuccess }
  | { validationErrors: ValidationError[] }
  | { conflict: string };

export interface PublishInput {
  name: string;
  version: string;
  description?: string;
  spec: Record<string, unknown>;
  run_id?: string;
}

// ── Corridas de diseño headless (motor autónomo, D-49/D-50/D-52 — plan 05) ────
//
// Espejo TS del contrato del plan 05 (backend/app/routers/designers.py +
// services/design_engine/engine.py). NUNCA redefinir la validación: el 422
// estructurado del backend es la autoridad (mismo shape {campo,regla,mensaje}).

/** Presupuesto de la corrida (espejo de design_engine/budget.py). */
export interface DesignBudget {
  /** Evaluaciones físicas — ÚNICO parámetro que decide el plan (ge 16). */
  n_evals: number;
  /** Tope de tiempo opcional en segundos — solo corta, nunca decide rondas. */
  wall_clock_s?: number | null;
}

/** Objetivo: una QoI con su dirección de optimización. */
export interface DesignObjective {
  qoi: string;
  direction: "min" | "max";
}

/** Restricción extra del usuario sobre una QoI (op/valor). */
export interface ExtraConstraint {
  qoi: string;
  op: "<=" | ">=";
  value: number;
}

/** Overrides ML de la corrida (D-50) — quedan registrados en la procedencia. */
export interface DesignMLOverrides {
  surrogate_family?: "deep_ensemble" | "automl";
  ensemble_k?: number;
  backend?: "core" | "physicsnemo";
}

/** Estrategia de búsqueda (elección libre, D-52). */
export type DesignStrategy = "nsga2" | "gradient" | "chained" | "phycore_nsga2" | "phycore_psl";

/** Config de una corrida de diseño (espejo de DesignRunConfig, engine.py). */
export interface DesignRunConfig {
  domain_model_ref: string; // "name@version"
  objectives: DesignObjective[];
  bounds: Record<string, [number, number]>;
  constraints_enabled?: string[] | null;
  extra_constraints: ExtraConstraint[];
  strategy: DesignStrategy;
  n_starts: number;
  budget: DesignBudget;
  ml: DesignMLOverrides;
  fidelity?: string | null;
  seed: number;
}

/** Confianza calibrada por candidato (engine 03-04): elegibilidad + razones. */
export interface CandidateConfidence {
  recommended_eligible: boolean;
  reasons: Array<{ reason: string; margin: number }>;
}

/** Veredicto de verificación independiente por candidato (engine 03-06). */
export interface CandidateVerification {
  passed: boolean;
  failed: Array<{ name: string; reason: string; margin: number }>;
}

/** Un candidato del frente de Pareto verificado (física real, engine.py). */
export interface ParetoCandidate {
  theta: number[];
  g: number[];
  /**
   * σ CRUDA (sin calibrar) del surrogate — costura Fase 2, NO garantía.
   * NUNCA presentar como confianza; usar `sigma_calibrated` (Fase 3, D-75).
   */
  sigma: number;
  /**
   * σ CALIBRADA (Fase 3, 03-02/03-04) — la incertidumbre honesta. Las barras 2σ
   * y los badges de confianza usan ESTA, no la cruda (D-75/UX-3). Puede faltar en
   * corridas pre-Fase-3 → fallback a `sigma` cruda documentado en el consumidor.
   */
  sigma_calibrated?: number;
  /** El candidato cae dentro del envelope de calibración (03-03/03-04). */
  within_envelope?: boolean;
  /** Hay calibración cercana que respalda la σ (03-03). */
  nearby_calibration?: boolean;
  /** Confianza calibrada: elegibilidad para "recomendado" + razones (03-04). */
  confidence?: CandidateConfidence;
  /** Verificación independiente sandboxed pass/fail por candidato (03-06). */
  verification?: CandidateVerification;
  /** Tinte de linaje (p.ej. "research") — aislamiento estructural (DATA-2/D-70). */
  tint?: string;
  source: string;
  fidelity: string;
  feasible: boolean;
  /** Las QoIs se anidan por nombre en el mismo objeto (…{qoi: valor}). */
  [qoi: string]:
    | number
    | number[]
    | string
    | boolean
    | CandidateConfidence
    | CandidateVerification
    | undefined;
}

/** Degradación de fidelidad (D-59) — nunca silenciosa. */
export interface DesignDegradation {
  fidelity?: string;
  reason?: string;
  [k: string]: unknown;
}

/** Reporte de cobertura 2σ vs banda objetivo a nivel corrida (NFR-2, 03-04). */
export interface CoverageReport {
  /** Cobertura empírica dentro de ±2σ (fracción 0..1). */
  coverage_2sigma?: number;
  /** Banda objetivo [lo, hi] de cobertura aceptable (0..1). */
  band?: [number, number];
  /** La cobertura cae dentro de la banda objetivo (verde) o no (ámbar). */
  within_band?: boolean;
  [k: string]: unknown;
}

/** Veredicto del quality gate no-anulable a nivel corrida (NFR-3, 03-04). */
export interface GateVerdict {
  passed: boolean;
  reasons?: string[];
  [k: string]: unknown;
}

/** Resultado completo de una corrida de diseño (engine.run()). */
export interface DesignRunResult {
  pareto_front: ParetoCandidate[];
  history: Array<Record<string, unknown>>;
  surrogate_metrics?: Record<string, unknown>;
  /** Cobertura 2σ vs banda objetivo (NFR-2) — lo consume TrustSpinePanel. */
  coverage_report?: CoverageReport;
  /** Veredicto del quality gate no-anulable (NFR-3) — pass/fail + razones. */
  gate_verdict?: GateVerdict;
  /** Índice del candidato recomendado en `pareto_front`, o null si "No sé". */
  recommended?: number | null;
  /** Razón del "No sé" a nivel corrida (frente agotado / gate, D-71/D-76). */
  no_se_reason?: string | null;
  /** Modo de la corrida ("production" | "research") — DATA-2/D-70. */
  mode?: string;
  /**
   * run_id de lanzamiento (clave del bundle de procedencia, 03-05) — habilita el
   * Replay desde el historial. Se anida al persistir (recordDesignRun). Puede
   * faltar en corridas pre-Fase-3 → el ReplayButton se omite (degradación honesta).
   */
  run_id?: string;
  /** ∂QoI/∂θ (solo estrategia gradient/chained) — matriz [n_qoi][n_theta]. */
  jacobian: number[][] | null;
  budget_consumed: { n_evals: number; wall_clock_s: number };
  truncated_by_time: boolean;
  truncated_by_user: boolean;
  degradation: DesignDegradation | null;
  /** Filas del dataset del run (θ, QoIs, fidelidad, σ) — export CSV (D-60). */
  dataset_rows: Array<Record<string, unknown>>;
  dataset_pool_path: string;
  ml_effective: Record<string, unknown>;
  seed: number;
  strategy: DesignStrategy;
  fingerprint: string;
  /** Nombres de las QoIs y θ para render (adjuntados client-side, ver enrich). */
  theta_names?: string[];
  qoi_names?: string[];
  objectives?: DesignObjective[];
  /**
   * Traza `phy-trace/1.0` de una corrida `phycore_*` (08-26): el árbol del
   * optimizador de la campaña. Llega como dict abierto del backend (vivo o
   * rehidratado del bundle, 08-33) y se lee SIEMPRE con `readPhyTrace`
   * (`lib/phyTrace.ts`), que exige el contrato — nunca se pinta a ciegas.
   */
  phycore_trace?: unknown;
  /** Bloque `phycore` del resultado (búsqueda/fidelidad de la campaña, 08-26). */
  phycore?: Record<string, unknown>;
}

/** Snapshot de progreso de una corrida (GET /design-runs/{run_id}). */
export interface DesignRunProgress {
  phase: string; // init | lhs | round
  evals_done: number;
  n_evals: number;
  round: number;
  [k: string]: unknown;
}

/** Estado de una corrida de diseño. */
// ``interrupted`` (fase 30 del CFD): corrida con niveles CFD/FEM que quedó a medias por un
// reinicio del backend; se reanuda desde su checkpoint con ``resumeDesignRun``.
export type DesignRunStatus = "running" | "done" | "failed" | "stopped" | "interrupted";

/** Respuesta de polling de una corrida (GET /design-runs/{run_id}). */
export interface DesignRunSnapshot {
  run_id: string;
  status: DesignRunStatus;
  progress: DesignRunProgress;
  result?: DesignRunResult;
  error?: string;
  /** El run tiene bundle de procedencia en disco (08-33). */
  persisted?: boolean;
  /**
   * 08-33: snapshot rehidratado desde el bundle tras un reinicio del backend
   * (disco = verdad). Llega ya `done`, sin `dataset_rows` ni progreso vivo —
   * la UI lo declara, no lo finge.
   */
  rehydrated_from?: "bundle";
  /** Fase 30: hay checkpoint y la corrida se puede reanudar con el mismo id. */
  resumable?: boolean;
}

/** Resultado discriminado de lanzar una corrida (202 / 404 / 422 / error). */
export type LaunchOutcome =
  | { ok: true; run_id: string }
  | { validationErrors: ValidationError[] }
  | { error: string };

/**
 * Lanza una corrida de diseño headless (POST /api/designers/design-runs, D-49).
 * 202 → {run_id}; 404 (modelo de dominio inexistente) → {error}; 422 (config
 * inválida contra el spec) → {validationErrors} para el ValidationPanel compartido.
 */
export async function launchDesignRun(config: DesignRunConfig): Promise<LaunchOutcome> {
  let res: Response;
  try {
    res = await fetchWithAuth(`${API_BASE}/api/designers/design-runs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(config),
    });
  } catch {
    return { error: "No se pudo contactar el backend. Verifica que esté activo." };
  }

  if (res.status === 422) {
    const body = await res.json().catch(() => ({}));
    const errors = (body?.detail?.errors ?? []) as ValidationError[];
    if (Array.isArray(errors) && errors.length > 0) return { validationErrors: errors };
    const detail = typeof body?.detail === "string" ? body.detail : "Configuración inválida.";
    return { error: detail };
  }

  if (res.status === 404) {
    const body = await res.json().catch(() => ({}));
    const detail =
      typeof body?.detail === "string"
        ? body.detail
        : "El Modelo de Dominio referenciado no existe en el registro.";
    return { error: detail };
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const detail =
      typeof body?.detail === "string" ? body.detail : "No se pudo lanzar la corrida de diseño.";
    return { error: detail };
  }

  const data = (await res.json()) as { run_id?: string };
  if (!data.run_id) return { error: "El backend no devolvió un run_id." };
  return { ok: true, run_id: data.run_id };
}

/**
 * Consulta el progreso/resultado de una corrida de diseño (GET /design-runs/{id}).
 * `result` sólo aparece cuando la corrida terminó (done|stopped). null si no existe.
 */
export async function getDesignRun(runId: string): Promise<DesignRunSnapshot | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(
      `${API_BASE}/api/designers/design-runs/${encodeURIComponent(runId)}`,
    );
    if (!res.ok) return null;
    return (await res.json()) as DesignRunSnapshot;
  } catch {
    return null;
  }
}

/**
 * Solicita el cierre limpio de una corrida (POST /design-runs/{id}/stop, D-49).
 * El motor conserva el best-so-far verificado etiquetado por fuente. true si se
 * aceptó el stop; false si el run_id no existe o el backend falló.
 */
export async function stopDesignRun(runId: string): Promise<boolean> {
  try {
    const res = await fetchWithAuth(
      `${API_BASE}/api/designers/design-runs/${encodeURIComponent(runId)}/stop`,
      { method: "POST" },
    );
    if (!res.ok) return false;
    const body = (await res.json().catch(() => ({}))) as { stopped?: boolean };
    return body.stopped === true;
  } catch {
    return false;
  }
}

/**
 * Reanuda desde su checkpoint una corrida con niveles CFD/FEM (fase 30 del CFD). Mismo
 * run_id: lo ya simulado sale de la caché física. ``null`` si se lanzó; si no, el motivo.
 */
export async function resumeDesignRun(runId: string): Promise<string | null> {
  try {
    const res = await fetchWithAuth(
      `${API_BASE}/api/designers/design-runs/${encodeURIComponent(runId)}/resume`,
      { method: "POST" },
    );
    if (res.ok) return null;
    const body = (await res.json().catch(() => ({}))) as { detail?: unknown };
    return typeof body.detail === "string" ? body.detail : `HTTP ${res.status}`;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** Fase 31.4 del CFD: contraste de una corrida CFD/FEM con su modelo barato en el mismo θ. */
export interface SimContrast {
  label: "contraste";
  note: string;
  run_id: string;
  engine: string;
  model_ref: string;
  level: string;
  cheap_level: string;
  cheap_source: string | null;
  out_of_envelope: boolean;
  theta: Record<string, number>;
  design_run: string | null;
  rows: { qoi: string; expensive: number; cheap: number | null; diff: number | null; rel_diff: number | null }[];
}

/** ``null`` si la corrida no salió de un nivel de simulación (404) o si falla la llamada. */
export async function getSimContrast(runId: string): Promise<SimContrast | null> {
  try {
    const res = await fetchWithAuth(
      `${API_BASE}/api/designers/sim-contrast/${encodeURIComponent(runId)}`,
    );
    if (!res.ok) return null;
    return (await res.json()) as SimContrast;
  } catch {
    return null;
  }
}

/** Resultado de un replay de reproducibilidad (POST /design-runs/{id}/replay). */
export interface ReplayResult {
  /** El fingerprint recomputado coincide con el persistido (verde) o no (rojo). */
  match: boolean;
  /** Fingerprint esperado (el persistido del bundle). */
  expected: string;
  /** Fingerprint recomputado en esta máquina. */
  actual: string;
  /** El entorno diverge del de la corrida original (bit-exactitud no garantizada). */
  env_divergent: boolean;
  /** Aviso legible del entorno divergente, o null si el entorno coincide. */
  env_warning: string | null;
}

export type ReplayOutcome =
  | { ok: true; data: ReplayResult }
  | { error: string };

/**
 * Dispara el replay de reproducibilidad de una corrida (POST /design-runs/{id}/replay,
 * D-62/D-63 — endpoint de 03-05). Recomputa el fingerprint sobre el bundle persistido
 * y lo compara con el esperado; reporta divergencia de entorno (aviso, NO bloquea, D-63).
 * `run_id` se pasa por `encodeURIComponent` (allow-list de path en el backend, 03-05).
 */
export async function replayDesignRun(runId: string): Promise<ReplayOutcome> {
  let res: Response;
  try {
    res = await fetchWithAuth(
      `${API_BASE}/api/designers/design-runs/${encodeURIComponent(runId)}/replay`,
      { method: "POST" },
    );
  } catch {
    return { error: "No se pudo contactar el backend. Verifica que esté activo." };
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const detail =
      typeof body?.detail === "string" ? body.detail : "No se pudo reproducir la corrida.";
    return { error: detail };
  }

  const data = (await res.json()) as ReplayResult;
  return { ok: true, data };
}

/**
 * Persiste una corrida de diseño COMPLETA al historial (D-43, mismo mecanismo que
 * recordRun). El resultado del engine se anida en `results.design_run` para que el
 * detalle del historial lo distinga de una corrida headless de Fase 1.
 */
export async function recordDesignRun(
  designerVersionId: number,
  version: string,
  config: DesignRunConfig,
  result: DesignRunResult,
  runId?: string,
): Promise<void> {
  if (!getAccessToken()) return;
  const now = new Date().toISOString();
  const durationS = result.budget_consumed?.wall_clock_s ?? 0;
  const startedAt = new Date(Date.now() - durationS * 1000).toISOString();
  const stopped = result.truncated_by_user || result.truncated_by_time;
  // Anida el run_id de lanzamiento en el result para habilitar el Replay desde el
  // historial (clave del bundle de procedencia, 03-05). Preserva el existente.
  const persistedResult: DesignRunResult =
    runId != null ? { ...result, run_id: result.run_id ?? runId } : result;
  try {
    await fetchWithAuth(`${DJANGO_API_BASE}/runs/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        designer_version: designerVersionId,
        status: "success",
        results: {
          fingerprint: result.fingerprint,
          seed: result.seed,
          duration_s: durationS,
          determinism: "cpu-bit-exacta",
          version,
          design_run: persistedResult,
          design_config: config,
          truncated: stopped,
        },
        started_at: startedAt,
        finished_at: now,
      }),
    });
  } catch {
    // best-effort: la verdad vive en el fingerprint del backend (T-01-21).
  }
}

// ── Índice (Django) ───────────────────────────────────────────────────────────

/** Lista los Diseñadores del índice. Tolerante: sin token/errores → []. */
export async function listDesigners(): Promise<Designer[]> {
  if (!getAccessToken()) return [];
  try {
    const res = await fetchWithAuth(`${DJANGO_API_BASE}/designers/`);
    if (!res.ok) return [];
    const list = await res.json();
    return Array.isArray(list) ? (list as Designer[]) : [];
  } catch {
    return [];
  }
}

// ── Schema (FastAPI — D-39) ────────────────────────────────────────────────────

/** Obtiene el JSON Schema del spec desde el backend (D-39). Jamás redefinirlo aquí. */
export async function getDesignerSchema(): Promise<DesignerSchema | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/designers/schema`);
    if (!res.ok) return null;
    return (await res.json()) as DesignerSchema;
  } catch {
    return null;
  }
}

// ── Publicación (FastAPI — D-32/D-40) ──────────────────────────────────────────

/**
 * Publica la sesión viva como `name@version`. Unión discriminada:
 *   - 200 → { ok, data }
 *   - 422 → { validationErrors } (gate visible, D-40)
 *   - 409 → { conflict } (inmutabilidad, D-37)
 */
export async function publishDesigner(input: PublishInput): Promise<PublishResult> {
  const res = await fetchWithAuth(`${API_BASE}/api/designers/publish`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: input.name,
      version: input.version,
      description: input.description ?? "",
      spec: input.spec,
      ...(input.run_id ? { run_id: input.run_id } : {}),
    }),
  });

  if (res.status === 422) {
    const body = await res.json().catch(() => ({}));
    const errors = (body?.detail?.errors ?? []) as ValidationError[];
    return { validationErrors: Array.isArray(errors) ? errors : [] };
  }

  if (res.status === 409) {
    const body = await res.json().catch(() => ({}));
    const detail = typeof body?.detail === "string" ? body.detail : "Conflicto de inmutabilidad.";
    return { conflict: detail };
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const detail = typeof body?.detail === "string" ? body.detail : "No se pudo publicar el Diseñador.";
    throw new Error(detail);
  }

  const data = (await res.json()) as PublishSuccess;
  return { ok: true, data };
}

// ── Espejo del índice tras publish (D-30 — el disco ya es la verdad) ──────────

/**
 * Tras una publicación exitosa, refleja la versión en el índice Django:
 *   1. find-or-create Designer por `name` (GET lista + POST si falta).
 *   2. POST /designer-versions/ con la fila de versión.
 *
 * Best-effort y tolerante: el registry de disco ya contiene la verdad, así que
 * un fallo del índice no invalida la publicación (no lanza).
 */
export async function mirrorIndexAfterPublish(result: PublishSuccess): Promise<void> {
  if (result.status !== "published") return; // duplicate → nada que reflejar
  if (!getAccessToken()) return;

  try {
    // 1. find-or-create Designer por name.
    const existing = await listDesigners();
    let designer = existing.find((d) => d.name === result.name);

    if (!designer) {
      const createRes = await fetchWithAuth(`${DJANGO_API_BASE}/designers/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: result.name, description: "" }),
      });
      if (!createRes.ok) return;
      designer = (await createRes.json()) as Designer;
    }

    if (!designer?.id) return;

    // 2. POST fila de versión (espejo del índice).
    const manifest = result.manifest ?? {};
    await fetchWithAuth(`${DJANGO_API_BASE}/designer-versions/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        designer: designer.id,
        version: result.version,
        sha256: result.sha256,
        spec_schema_version:
          (manifest.spec_schema_version as string | undefined) ?? "1.0",
        bundle_path: result.path ?? (manifest.path as string | undefined) ?? "",
        metadata: {
          custom_nodes: manifest.custom_nodes,
          data_ref: manifest.data_ref,
        },
      }),
    });
  } catch {
    // best-effort: el disco es la verdad (D-30).
  }
}

// ── Ejecución headless (FastAPI — D-42/D-44) ──────────────────────────────────

/**
 * Obtiene manifest + spec + sha256 de una versión (FastAPI GET /{name}/{version}).
 * El RunForm se genera de `spec.entradas` (D-39: el esquema es del backend).
 */
export async function getDesignerVersion(
  name: string,
  version: string,
): Promise<DesignerVersionDetail | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(
      `${API_BASE}/api/designers/${encodeURIComponent(name)}/${encodeURIComponent(version)}`,
    );
    if (!res.ok) return null;
    return (await res.json()) as DesignerVersionDetail;
  } catch {
    return null;
  }
}

/**
 * Ejecuta un Diseñador guardado con nuevas entradas (RQ-1.4-1, D-42, headless).
 *
 * Multipart: campo "payload" JSON `{inputs, seed}` + un File por cada entrada CSV
 * (mapeado por nombre de entrada). NO fijamos Content-Type: `fetchWithAuth` ya
 * detecta FramData y deja que el browser ponga el boundary (verificado en auth.ts).
 *
 * Unión discriminada: éxito → {ok,data}; 422 spec/entradas → {validationErrors};
 * otro fallo → {error} (mensaje accionable para el panel de error del run).
 */
export async function runDesigner(
  name: string,
  version: string,
  inputs: Record<string, unknown>,
  seed: number,
  files: Record<string, File>,
): Promise<RunOutcome> {
  const form = new FormData();
  form.append("payload", JSON.stringify({ inputs, seed }));
  for (const [nombre, file] of Object.entries(files)) {
    if (file) form.append(nombre, file, file.name);
  }

  let res: Response;
  try {
    res = await fetchWithAuth(
      `${API_BASE}/api/designers/${encodeURIComponent(name)}/${encodeURIComponent(version)}/run`,
      { method: "POST", body: form },
    );
  } catch {
    return { error: "No se pudo contactar el backend. Verifica que esté activo." };
  }

  if (res.status === 422) {
    const body = await res.json().catch(() => ({}));
    const errors = (body?.detail?.errors ?? []) as ValidationError[];
    if (Array.isArray(errors) && errors.length > 0) {
      return { validationErrors: errors };
    }
    const detail = typeof body?.detail === "string" ? body.detail : "Entradas inválidas.";
    return { error: detail };
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const detail =
      typeof body?.detail === "string" ? body.detail : "La corrida falló en el backend.";
    return { error: detail };
  }

  const data = (await res.json()) as RunResult;
  return { ok: true, data };
}

/** URL absoluta del reporte de una corrida (GET /api/designers/reports/{filename}). */
export function reportUrl(reportFile: string): string {
  return `${API_BASE}/api/designers/reports/${encodeURIComponent(reportFile)}`;
}

// ── Import / Export / Eliminar (portabilidad — FastAPI, D-35/D-36/D-37) ───────

/** Un nodo con código custom divulgado por el inspect (D-36). */
export interface CustomNodeDisclosure {
  node_id: string;
  code: string;
}

/** Resultado de inspeccionar un `.qsd` ANTES de importar (POST /import/inspect). */
export interface InspectResult {
  status: "new" | "duplicate" | "conflict";
  name: string;
  version: string;
  sha256: string;
  spec_schema_version: string | null;
  custom_nodes: CustomNodeDisclosure[];
  migration_needed: boolean;
}

/** Resultado de importar un `.qsd` (POST /import). */
export interface ImportResult {
  status: "imported" | "duplicate";
  name: string;
  version: string;
  sha256: string;
  /** Ruta del bundle en el registry de disco (D-30) — la aporta el backend. */
  path?: string | null;
  custom_nodes: CustomNodeDisclosure[];
}

export type InspectOutcome =
  | { ok: true; data: InspectResult }
  | { error: string };

export type ImportOutcome =
  | { ok: true; data: ImportResult }
  | { conflict: string }
  | { validationErrors: ValidationError[] }
  | { error: string };

/**
 * Inspecciona un `.qsd` SIN registrar nada (D-36). Devuelve la clasificación de
 * colisión (new/duplicate/conflict), la divulgación de nodos custom y si necesita
 * migración de esquema. Multipart: campo `file`. NO fijamos Content-Type
 * (`fetchWithAuth` detecta FormData).
 */
export async function inspectQsd(file: File | Blob): Promise<InspectOutcome> {
  const form = new FormData();
  const name = file instanceof File ? file.name : "designer.qsd";
  form.append("file", file, name);
  let res: Response;
  try {
    res = await fetchWithAuth(`${API_BASE}/api/designers/import/inspect`, {
      method: "POST",
      body: form,
    });
  } catch {
    return { error: "No se pudo contactar el backend. Verifica que esté activo." };
  }
  if (res.status === 422) {
    const body = await res.json().catch(() => ({}));
    const detail = typeof body?.detail === "string" ? body.detail : "El archivo .qsd es inválido.";
    return { error: detail };
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const detail = typeof body?.detail === "string" ? body.detail : "No se pudo inspeccionar el archivo.";
    return { error: detail };
  }
  return { ok: true, data: (await res.json()) as InspectResult };
}

/**
 * Importa un `.qsd` al registry (D-37/D-40b). Unión discriminada:
 *   - 200 → { ok, data } (imported | duplicate)
 *   - 409 → { conflict } (inmutabilidad — hash distinto para el mismo name@version)
 *   - 422 → { validationErrors } (spec inválida) | { error } (zip/manifest inválido)
 */
export async function importQsd(file: File | Blob): Promise<ImportOutcome> {
  const form = new FormData();
  const name = file instanceof File ? file.name : "designer.qsd";
  form.append("file", file, name);
  let res: Response;
  try {
    res = await fetchWithAuth(`${API_BASE}/api/designers/import`, {
      method: "POST",
      body: form,
    });
  } catch {
    return { error: "No se pudo contactar el backend. Verifica que esté activo." };
  }
  if (res.status === 409) {
    const body = await res.json().catch(() => ({}));
    const detail = typeof body?.detail === "string" ? body.detail : "Conflicto de inmutabilidad.";
    return { conflict: detail };
  }
  if (res.status === 422) {
    const body = await res.json().catch(() => ({}));
    const errors = body?.detail?.errors;
    if (Array.isArray(errors) && errors.length > 0) {
      return { validationErrors: errors as ValidationError[] };
    }
    const detail = typeof body?.detail === "string" ? body.detail : "El archivo .qsd es inválido.";
    return { error: detail };
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const detail = typeof body?.detail === "string" ? body.detail : "No se pudo importar el Diseñador.";
    return { error: detail };
  }
  return { ok: true, data: (await res.json()) as ImportResult };
}

/**
 * Exporta una versión: descarga el `.qsd` byte-idéntico del registry (D-31/D-35).
 * Descarga vía blob URL con nombre `{name}@{version}.qsd`. Devuelve el nombre del
 * archivo descargado, o lanza si el fetch falla.
 */
export async function exportDesigner(name: string, version: string): Promise<string> {
  const res = await fetchWithAuth(
    `${API_BASE}/api/designers/${encodeURIComponent(name)}/${encodeURIComponent(version)}/export`,
  );
  if (!res.ok) {
    throw new Error("No se pudo exportar el Diseñador.");
  }
  const blob = await res.blob();
  const filename = `${name}@${version}.qsd`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return filename;
}

/**
 * Elimina un Diseñador: borra los bundles del registry FastAPI y las filas espejo
 * del índice Django (DELETE /designers/{id}/). El disco es la verdad (D-30); el
 * borrado del índice Django es best-effort.
 */
export async function deleteDesigner(name: string, djangoId?: number): Promise<number> {
  const res = await fetchWithAuth(
    `${API_BASE}/api/designers/${encodeURIComponent(name)}`,
    { method: "DELETE" },
  );
  if (!res.ok) {
    throw new Error("No se pudo eliminar el Diseñador del registry.");
  }
  const body = (await res.json().catch(() => ({}))) as { deleted_versions?: number };

  // Espejo Django: borra la fila Designer (cascade a sus versiones). Best-effort.
  if (djangoId != null && getAccessToken()) {
    try {
      await fetchWithAuth(`${DJANGO_API_BASE}/designers/${djangoId}/`, {
        method: "DELETE",
      });
    } catch {
      // best-effort: el disco ya es la verdad (D-30).
    }
  }
  return body.deleted_versions ?? 0;
}

/**
 * Refleja en el índice Django un Diseñador recién importado (D-30, espejo). Reusa
 * la mecánica de `mirrorIndexAfterPublish`: find-or-create Designer por name +
 * POST de la fila de versión. Best-effort — no lanza.
 */
export async function mirrorIndexAfterImport(result: ImportResult): Promise<void> {
  if (result.status !== "imported") return; // duplicate → nada que reflejar
  if (!getAccessToken()) return;
  try {
    const existing = await listDesigners();
    let designer = existing.find((d) => d.name === result.name);
    if (!designer) {
      const createRes = await fetchWithAuth(`${DJANGO_API_BASE}/designers/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: result.name, description: "" }),
      });
      if (!createRes.ok) return;
      designer = (await createRes.json()) as Designer;
    }
    if (!designer?.id) return;
    await fetchWithAuth(`${DJANGO_API_BASE}/designer-versions/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        designer: designer.id,
        version: result.version,
        sha256: result.sha256,
        spec_schema_version: "1.0",
        bundle_path: result.path ?? "",
        metadata: { custom_nodes: result.custom_nodes.map((n) => n.node_id) },
      }),
    });
  } catch {
    // best-effort: el disco es la verdad (D-30).
  }
}

// ── Historial de runs (Django ExecutionRun — D-43) ────────────────────────────

/**
 * Persiste una fila de historial en el índice Django (D-43). Best-effort: si el
 * POST falla, el reporte + fingerprint del backend siguen siendo la verdad en
 * disco (T-01-21), así que no lanza.
 */
export async function recordRun(
  designerVersionId: number,
  runResult: RunResult,
): Promise<void> {
  if (!getAccessToken()) return;
  const now = new Date().toISOString();
  const startedAt = new Date(Date.now() - runResult.duration_s * 1000).toISOString();
  try {
    await fetchWithAuth(`${DJANGO_API_BASE}/runs/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        designer_version: designerVersionId,
        status: "success",
        results: {
          fingerprint: runResult.fingerprint,
          seed: runResult.seed,
          duration_s: runResult.duration_s,
          determinism: runResult.determinism,
          report_file: runResult.report_file,
          version: runResult.designer.version,
          metrics: runResult.results,
        },
        started_at: startedAt,
        finished_at: now,
      }),
    });
  } catch {
    // best-effort (T-01-21): la verdad vive en el reporte + fingerprint del backend.
  }
}

/**
 * Persiste una corrida FALLIDA en el historial (D-43). Best-effort, no lanza.
 */
export async function recordFailedRun(
  designerVersionId: number,
  version: string,
  reason: string,
): Promise<void> {
  if (!getAccessToken()) return;
  const now = new Date().toISOString();
  try {
    await fetchWithAuth(`${DJANGO_API_BASE}/runs/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        designer_version: designerVersionId,
        status: "error",
        results: { version, error: reason },
        started_at: now,
        finished_at: now,
      }),
    });
  } catch {
    // best-effort.
  }
}

/**
 * Lista el historial de corridas de un Diseñador filtrando por sus versiones.
 *
 * `ExecutionRunViewSet` no expone filtro por query param, así que traemos las
 * runs del usuario (ya aisladas por UserDataMixin, T-01-20) y filtramos
 * client-side por `designer_version ∈ designerVersionIds`. Orden descendente
 * por `finished_at`/`started_at`.
 */
export async function listRuns(designerVersionIds: number[]): Promise<ExecutionRun[]> {
  if (!getAccessToken()) return [];
  if (designerVersionIds.length === 0) return [];
  const idSet = new Set(designerVersionIds);
  try {
    const res = await fetchWithAuth(`${DJANGO_API_BASE}/runs/`);
    if (!res.ok) return [];
    const list = await res.json();
    if (!Array.isArray(list)) return [];
    return (list as ExecutionRun[])
      .filter((r) => r.designer_version != null && idSet.has(r.designer_version))
      .sort((a, b) => {
        const ta = new Date(a.finished_at ?? a.started_at ?? 0).getTime();
        const tb = new Date(b.finished_at ?? b.started_at ?? 0).getTime();
        return tb - ta;
      });
  } catch {
    return [];
  }
}

// ── Compilador NL→spec (D-48, L1-2 — plan 10) ─────────────────────────────────
//
// Espejo TS del contrato de POST /api/spec-compiler (FastAPI). El backend compila
// TEXTO LIBRE a un spec CANDIDATO tipado con validación Pydantic OBLIGATORIA; el
// output del LLM NUNCA se ejecuta (NFR-16). `requires_confirmation` es siempre true:
// el humano confirma el candidato en el ValidationPanel compartido antes de usarlo —
// NUNCA NL directo al solver. La validación estructurada del backend es la autoridad
// (mismo shape {campo, regla, mensaje}); el cliente jamás la redefine.

export interface SpecCompileResponse {
  /** Spec candidato parseado; null si el LLM no devolvió JSON. */
  candidate: DesignerSpec | null;
  /** Errores/campos inferidos — vacío si el candidato valida sin errores. */
  validation: ValidationError[];
  /** Siempre true: gate de confirmación humana (L1-2/NFR-16). */
  requires_confirmation: boolean;
}

/** Resultado discriminado de compilar (ok con candidato | error de compilación). */
export type SpecCompileOutcome =
  | { ok: true; data: SpecCompileResponse }
  | { error: string };

/**
 * Compila texto libre → spec candidato tipado (POST /api/spec-compiler, D-48).
 * 200 → {candidate, validation, requires_confirmation}; 422 (texto vacío/enorme) o
 * 502 (proveedor) → {error} con mensaje accionable para el copy "No se pudo compilar".
 */
export async function compileSpec(text: string): Promise<SpecCompileOutcome> {
  let res: Response;
  try {
    res = await fetchWithAuth(`${API_BASE}/api/spec-compiler`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, target: "designer_spec" }),
    });
  } catch {
    return { error: "No se pudo contactar el backend. Verifica que esté activo." };
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const detail =
      typeof body?.detail === "string"
        ? body.detail
        : "el modelo no devolvió una spec válida";
    return { error: detail };
  }

  const data = (await res.json()) as SpecCompileResponse;
  return { ok: true, data };
}
