// Cliente API de "Campañas de Diseño" (Design Workflows — registry FastAPI).
//
// Calca el patrón de `designers.ts`:
//   - token-gate con getAccessToken para lecturas tolerantes (sin token → [] / null)
//   - todas las llamadas vía fetchWithAuth (Bearer + refresh 401)
//   - errores 4xx ESPERADOS → uniones discriminadas, NUNCA throw:
//       422 → { validationErrors } (shape {campo, regla, mensaje} del backend —
//             la validación estructurada del backend es la autoridad, el cliente
//             jamás la redefine)
//       409 → { conflict } (inmutabilidad del registry)
//       404 → { error } con el detail del backend (p.ej. modelo de dominio inexistente)
//       red caída → { error } con mensaje accionable
//
// El spec del workflow (DesignWorkflowSpec) es un ESPEJO TS del contrato Pydantic
// del backend (dw_schema_version "1.0"). NUNCA redefinir la validación aquí: el
// 422 estructurado del backend decide; estos tipos sólo dan autocompletado y
// defaults del formulario (skeletonWorkflowSpec espeja los defaults del backend).

import { fetchWithAuth, getAccessToken } from "./auth";
import { API_BASE } from "./api";
import type { ValidationError, DesignRunProgress } from "./designers";

// Re-export para que los consumidores de esta vista no dependan de designers.ts.
export type { ValidationError, DesignRunProgress } from "./designers";

// ── Tipos del spec (espejo del contrato Pydantic del backend) ─────────────────

/** Plan de fidelidad del aprendizaje: fija o escalera init→verify. */
export interface FidelityPlan {
  /** ``residual`` (fase 31 del CFD): barato explora, caro donde aporta más, residuo AR1. */
  mode: "fixed" | "staircase" | "residual";
  level?: string | null;
  init_level?: string | null;
  verify_level?: string | null;
  /** residual: evaluaciones caras reservadas (vacío = el motor decide). */
  expensive_evals?: number | null;
}

/** Config del surrogate (familia/ensemble/backend) + plan de fidelidad. */
export interface LearningSpec {
  surrogate_family?: string | null;
  ensemble_k?: number | null;
  backend?: string | null;
  fidelity: FidelityPlan;
}

/** Estrategia de mejora (búsqueda) y número de arranques. */
export interface ImprovementSpec {
  strategy: "nsga2" | "gradient" | "chained" | "custom" | "phycore_nsga2" | "phycore_psl";
  n_starts: number;
  /** Script `propose_candidates(inputs)` del usuario — sólo relevante si strategy="custom". */
  custom_src?: string | null;
}

/** Criterio de convergencia por estancamiento del hipervolumen. */
export interface ConvergenceSpec {
  hv_stall_rounds: number;
  hv_rel_tol: number;
}

/** Criterios de aceptación de la campaña (convergencia opcional). */
export interface AcceptanceSpec {
  convergencia?: ConvergenceSpec | null;
}

/** Fuente de datos previa (dataset o pool) con mapeo de columnas → θ/QoIs. */
export interface DataSourceSpec {
  tipo: "dataset" | "pool";
  path?: string | null;
  mapeo: { theta?: Record<string, string>; qois?: Record<string, string> };
  fidelity_label: string;
}

/** Política para filas fuera del envelope del modelo de dominio. */
export interface DataPolicySpec {
  fuera_de_envelope: "etiquetar" | "excluir";
}

/** Sección de datos: fuentes previas + política de envelope. */
export interface DataSpec {
  fuentes: DataSourceSpec[];
  politica: DataPolicySpec;
}

/** Objetivo: una QoI con su dirección de optimización. */
export interface WorkflowObjective {
  qoi: string;
  direction: "min" | "max";
}

/** Restricción extra del usuario sobre una QoI (op/valor). */
export interface WorkflowExtraConstraint {
  qoi: string;
  op: "<=" | ">=";
  value: number;
}

/** Sección Pareto: objetivos + restricciones habilitadas/extra. */
export interface ParetoSpec {
  objectives: WorkflowObjective[];
  constraints_enabled?: string[] | null;
  extra_constraints: WorkflowExtraConstraint[];
}

/** Presupuesto de la campaña (evaluaciones + tope de tiempo opcional). */
export interface WorkflowBudget {
  n_evals: number;
  wall_clock_s?: number | null;
  /** Fase 30 del CFD: tope en horas de solver de los niveles CFD/FEM. */
  solver_hours?: number | null;
}

/** Spec completo de una Campaña de Diseño (espejo del backend, versión "1.0"). */
export interface DesignWorkflowSpec {
  dw_schema_version: "1.0";
  domain_model_ref: string;
  bounds: Record<string, [number, number]>;
  datos: DataSpec;
  aprendizaje: LearningSpec;
  mejora: ImprovementSpec;
  aceptacion: AcceptanceSpec;
  pareto: ParetoSpec;
  presupuesto: WorkflowBudget;
  seed: number;
  metadatos: Record<string, unknown>;
}

// ── Tipos del registry (índice / detalle / resultados discriminados) ──────────

/** Fila del índice de workflows (GET /api/design-workflows/). */
export interface WorkflowIndexEntry {
  name: string;
  version: string;
  sha256: string;
  domain_model_ref: string;
  dw_schema_version?: string;
  path?: string;
}

/** Detalle de una versión publicada (GET /{name}/{version}). */
export interface WorkflowVersionDetail {
  name: string;
  version: string;
  spec: DesignWorkflowSpec;
  sha256: string | null;
}

/** Resultado discriminado de publicar (200 / 422 / 409 / 404-error / red). */
export type WorkflowPublishResult =
  | { ok: true; status: "published" | "duplicate"; name: string; version: string; sha256: string }
  | { validationErrors: ValidationError[] }
  | { conflict: string }
  | { error: string };

/** Resultado discriminado de lanzar una campaña (202 / 422 / 404-error / red). */
export type WorkflowRunOutcome =
  | { ok: true; run_id: string; workflow_ref: string }
  | { validationErrors: ValidationError[] }
  | { error: string };

/** Fila del listado de corridas de diseño (GET /api/designers/design-runs). */
export interface DesignRunListEntry {
  run_id: string;
  status: string;
  progress: DesignRunProgress | null;
  domain_model_ref: string;
  strategy: string;
  seed: number | null;
  mode: string;
  persisted: boolean;
  fingerprint?: string;
  no_se?: string | null;
}

// ── Schema (el backend es la única verdad del esquema) ────────────────────────

/**
 * Obtiene el JSON Schema del spec de workflow (GET /api/design-workflows/schema).
 * El backend responde {schema, dw_schema_version}; devolvemos el `schema` (la
 * única verdad del esquema — jamás redefinirlo aquí). Tolerante: sin token,
 * error HTTP o red caída → null.
 */
export async function getWorkflowSchema(): Promise<Record<string, unknown> | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/design-workflows/schema`);
    if (!res.ok) return null;
    const body: unknown = await res.json();
    if (typeof body !== "object" || body === null) return null;
    const schema = (body as { schema?: unknown }).schema;
    if (typeof schema !== "object" || schema === null) return null;
    return schema as Record<string, unknown>;
  } catch {
    return null;
  }
}

// ── Índice (lecturas tolerantes) ──────────────────────────────────────────────

/** Lista las campañas publicadas del registry. Tolerante: sin token/errores → []. */
export async function listWorkflows(): Promise<WorkflowIndexEntry[]> {
  if (!getAccessToken()) return [];
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/design-workflows/`);
    if (!res.ok) return [];
    const body: unknown = await res.json();
    if (typeof body !== "object" || body === null) return [];
    const workflows = (body as { workflows?: unknown }).workflows;
    return Array.isArray(workflows) ? (workflows as WorkflowIndexEntry[]) : [];
  } catch {
    return [];
  }
}

/**
 * Obtiene el detalle de una versión publicada (GET /{name}/{version}).
 * Tolerante: sin token, 404 o red caída → null.
 */
export async function getWorkflow(
  name: string,
  version: string,
): Promise<WorkflowVersionDetail | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(
      `${API_BASE}/api/design-workflows/${encodeURIComponent(name)}/${encodeURIComponent(version)}`,
    );
    if (!res.ok) return null;
    return (await res.json()) as WorkflowVersionDetail;
  } catch {
    return null;
  }
}

// ── Publicación ───────────────────────────────────────────────────────────────

/**
 * Publica una campaña como `name@version` (POST /api/design-workflows/publish).
 * Unión discriminada — NUNCA throw en 4xx esperados:
 *   - 200 → { ok, status: "published" | "duplicate", ... }
 *   - 422 → { validationErrors } (gate visible; shape {campo, regla, mensaje})
 *   - 409 → { conflict } (inmutabilidad — hash distinto para el mismo name@version)
 *   - 404 → { error } (el modelo de dominio referenciado no existe)
 */
export async function publishWorkflow(
  name: string,
  version: string,
  spec: DesignWorkflowSpec,
): Promise<WorkflowPublishResult> {
  let res: Response;
  try {
    res = await fetchWithAuth(`${API_BASE}/api/design-workflows/publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, version, spec }),
    });
  } catch {
    return { error: "No se pudo contactar el backend. Verifica que esté activo." };
  }

  if (res.status === 422) {
    const body = await res.json().catch(() => ({}));
    const errors = (body?.detail?.errors ?? []) as ValidationError[];
    if (Array.isArray(errors) && errors.length > 0) return { validationErrors: errors };
    const detail = typeof body?.detail === "string" ? body.detail : "El spec de la campaña es inválido.";
    return { error: detail };
  }

  if (res.status === 409) {
    const body = await res.json().catch(() => ({}));
    const detail = typeof body?.detail === "string" ? body.detail : "Conflicto de inmutabilidad.";
    return { conflict: detail };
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
      typeof body?.detail === "string" ? body.detail : "No se pudo publicar la campaña.";
    return { error: detail };
  }

  const data = (await res.json()) as {
    status?: "published" | "duplicate";
    name?: string;
    version?: string;
    sha256?: string;
  };
  return {
    ok: true,
    status: data.status ?? "published",
    name: data.name ?? name,
    version: data.version ?? version,
    sha256: data.sha256 ?? "",
  };
}

// ── Eliminación ───────────────────────────────────────────────────────────────

/**
 * Elimina todas las versiones de una campaña (DELETE /{name}). true si el backend
 * borró (200 con {deleted}); false si no existe (404), falló o no hay red.
 */
export async function deleteWorkflow(name: string): Promise<boolean> {
  try {
    const res = await fetchWithAuth(
      `${API_BASE}/api/design-workflows/${encodeURIComponent(name)}`,
      { method: "DELETE" },
    );
    if (!res.ok) return false;
    const body = (await res.json().catch(() => ({}))) as { deleted?: number };
    return typeof body.deleted === "number" && body.deleted > 0;
  } catch {
    return false;
  }
}

// ── Ejecución (lanza la campaña como corrida de diseño headless) ──────────────

/**
 * Lanza una campaña publicada (POST /{name}/{version}/run). Unión discriminada:
 *   - 202 → { ok, run_id, workflow_ref }
 *   - 422 → { validationErrors } (spec/opciones inválidas contra el backend)
 *   - 404 → { error } (campaña o modelo de dominio inexistente)
 */
export async function runWorkflow(
  name: string,
  version: string,
  opts?: { mode?: "production" | "research"; seed?: number },
): Promise<WorkflowRunOutcome> {
  let res: Response;
  try {
    res = await fetchWithAuth(
      `${API_BASE}/api/design-workflows/${encodeURIComponent(name)}/${encodeURIComponent(version)}/run`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(opts ?? {}),
      },
    );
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

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const detail =
      typeof body?.detail === "string" ? body.detail : "No se pudo lanzar la campaña.";
    return { error: detail };
  }

  const data = (await res.json()) as { run_id?: string; workflow_ref?: string };
  if (!data.run_id) return { error: "El backend no devolvió un run_id." };
  return { ok: true, run_id: data.run_id, workflow_ref: data.workflow_ref ?? "" };
}

// ── Corridas de diseño (listado para la vista de campañas) ────────────────────

/** Lista las corridas de diseño del backend. Tolerante: sin token/errores → []. */
export async function listDesignRuns(): Promise<DesignRunListEntry[]> {
  if (!getAccessToken()) return [];
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/designers/design-runs`);
    if (!res.ok) return [];
    const body: unknown = await res.json();
    if (typeof body !== "object" || body === null) return [];
    const runs = (body as { runs?: unknown }).runs;
    return Array.isArray(runs) ? (runs as DesignRunListEntry[]) : [];
  } catch {
    return [];
  }
}

// ── Skeleton del spec (defaults espejo del backend) ───────────────────────────

/**
 * Spec vacío con los defaults del backend (espejo 1:1 — si el backend cambia sus
 * defaults, este skeleton debe actualizarse). Sirve para inicializar el editor
 * de campañas; la validación real sigue siendo el 422 estructurado del backend.
 */
export function skeletonWorkflowSpec(domainModelRef = ""): DesignWorkflowSpec {
  return {
    dw_schema_version: "1.0",
    domain_model_ref: domainModelRef,
    bounds: {},
    datos: {
      fuentes: [],
      politica: { fuera_de_envelope: "etiquetar" },
    },
    aprendizaje: {
      fidelity: { mode: "fixed", level: null, init_level: null, verify_level: null },
    },
    mejora: { strategy: "nsga2", n_starts: 8, custom_src: null },
    aceptacion: { convergencia: null },
    pareto: { objectives: [], constraints_enabled: null, extra_constraints: [] },
    presupuesto: { n_evals: 64, wall_clock_s: null },
    seed: 71,
    metadatos: {},
  };
}

// ── Redactar estrategia "custom" con QUO (POST /api/strategy-compiler) ────────
//
// Espeja `generateDomainModelSpec` (lib/domainModels.ts, TB-4): QUO redacta, el
// humano aplica y publica. El candidato llega SELLADO por el servidor como
// origin="agent" / verification_status="inerte" (D-90) — el frontend nunca lo
// ejecuta ni lo publica por su cuenta, sólo lo copia al editor si el humano
// pulsa "Aplicar".

/** Resultado discriminado de pedirle a QUO un script de estrategia. */
export type StrategyCompileResult =
  | {
      ok: true;
      candidateSrc: string;
      validation: ValidationError[];
      origin: string;
      verificationStatus: string;
    }
  | { error: string };

/**
 * Pide a QUO un borrador de `propose_candidates(inputs)` desde texto libre
 * (POST /api/strategy-compiler). El backend nunca ejecuta el script — sólo lo
 * valida y lo sella como inerte. `candidate_src: null` (el proveedor no
 * devolvió código parseable) se traduce a `{ error }`, igual que una red caída.
 */
export async function compileStrategy(text: string): Promise<StrategyCompileResult> {
  let res: Response;
  try {
    res = await fetchWithAuth(`${API_BASE}/api/strategy-compiler`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
  } catch {
    return { error: "No se pudo contactar el backend. Verifica que esté activo." };
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const detail =
      typeof body?.detail === "string" ? body.detail : "No se pudo generar la estrategia.";
    return { error: detail };
  }

  const body = (await res.json()) as {
    candidate_src?: string | null;
    validation?: ValidationError[];
    origin?: string;
    verification_status?: string;
  };

  if (!body.candidate_src) {
    return { error: "El proveedor no devolvió código válido." };
  }

  return {
    ok: true,
    candidateSrc: body.candidate_src,
    validation: Array.isArray(body.validation) ? body.validation : [],
    origin: body.origin ?? "agent",
    verificationStatus: body.verification_status ?? "inerte",
  };
}
