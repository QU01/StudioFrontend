// Cliente del puente a geometría (Quasar-Bridge, 05-04/05-06, D-97/D-98/D-99/D-104/D-107).
//
// Eleva el patrón de `designers.ts`:
//   - todas las llamadas vía fetchWithAuth (Bearer + refresh 401).
//   - lecturas tolerantes (sin token/errores → [] / null) para el polling del selector/visor.
//   - NUNCA redefine el schema del backend: los tipos son espejo del contrato de 05-04
//     (BridgeResponseV1 / ManifestV1). El gate D-98 vive server-side (409 estructurado);
//     el cliente sólo refleja la barrera y muestra los errores tipados {campo,regla,mensaje}.

import { fetchWithAuth, getAccessToken } from "./auth";
import { API_BASE } from "./api";
import type { ValidationError } from "./designers";

const GEO_BASE = `${API_BASE}/api/designers`;

/** Motivo de retención honesta (D-103). El backend (`geometry_bridge/fidelity.py`) lo manda
 *  como objeto estructurado — `{no_se, missing}` o `{no_se, detail}` —, no como cadena. */
export type RetentionReason =
  | string
  | { no_se?: string; missing?: string[]; detail?: string; [extra: string]: unknown };

/** Texto legible del motivo de retención; `null` si no hay. Nunca devuelve un objeto
 *  (renderizarlo como hijo de React rompe la vista). */
export function retentionReasonText(reason: RetentionReason | null | undefined): string | null {
  if (reason == null) return null;
  if (typeof reason === "string") return reason.trim() || null;
  if (typeof reason.no_se === "string" && reason.no_se.trim()) {
    return typeof reason.detail === "string" && reason.detail.trim()
      ? `${reason.no_se} (${reason.detail})`
      : reason.no_se;
  }
  if (Array.isArray(reason.missing) && reason.missing.length > 0) return reason.missing.join(", ");
  try {
    return JSON.stringify(reason);
  } catch {
    return null;
  }
}

// ── Backend de geometría (manifest declarativo, D-97/D-100) ───────────────────
// Espejo de ManifestV1 tal como lo serializa GET /geometry-backends (05-04).

export interface GeometryBackend {
  name: string;
  backend_version: string;
  contract_version: string;
  domain: string;
  /** Representaciones que el backend declara soportar (STL/STEP/DfM/dominio…). */
  capabilities: string[];
  /** Representaciones declaradas-como-NO-soportadas — degradación explícita (D-100). */
  not_supported: string[];
  /** Rango declarado por voxel (p.ej. {"voxel_0.8": "10-60s"}) — fallback de la estimación. */
  expected_duration: Record<string, string>;
  /**
   * argv del manifest (proceso externo que corre el backend) — transparencia T-05-12/Pitfall 7:
   * el diálogo lo muestra la primera vez que se usa un backend recién registrado.
   */
  command?: string[];
  /**
   * Disponibilidad sondeada por el backend (Fase 9, CAD-21/D-100): la entrada `cadquery`
   * trae `available` + causa y remedio LITERALES (el frontend nunca inventa el comando).
   */
  available?: boolean;
  unavailable_reason?: string | null;
  remedy?: string | null;
  cadquery_version?: string | null;
  ocp_version?: string | null;
}

// ── Estado de una invocación (status.json, disco=verdad) ──────────────────────
// status: running (thread en curso) | ok | retained (contrato incompleto, D-103) | error.

export type GeometryStatusKind = "running" | "ok" | "retained" | "error";

/** Metadatos del backend en una invocación completada (en `running` puede llegar como string). */
export interface GeometryBackendMeta {
  name: string;
  version: string;
  contract_version: string;
}

/** Un artefacto emitido (STL/STEP/bladegen/CSV) — `path` relativo al dir de la invocación. */
export interface GeometryArtifact {
  kind: string | null;
  /** Ruta relativa "geometry/{invocation_id}/{archivo}" dentro del bundle de procedencia. */
  path: string;
  sha256: string | null;
}

/** Error estructurado del round-trip del bridge (backend ausente/deforme, manifest, etc.). */
export interface GeometryError {
  code?: string;
  message?: string;
}

/**
 * Una desviación de la aproximación imprimible respecto del óptimo verificado (D-101/GEO-3).
 * Espejo de la fila que renderiza `report_service` (verified_value/printable_value/delta/reason).
 */
export interface FidelityDeviation {
  /** Nombre del parámetro θ desplazado. */
  param?: string;
  /** Valor del óptimo verificado (θ óptimo). */
  verified_value?: number | string;
  /** Valor de la geometría imprimible (θ imprimible). */
  printable_value?: number | string;
  /** Δ verificado→imprimible. */
  delta?: number | string;
  /** Causa estructurada — típicamente el nombre de la restricción DfM que forzó la desviación. */
  reason?: string;
  /**
   * Desviación de un binding CAD (09-07/09-09): `conversion_unidad` · `redondeo_entero` ·
   * `fuera_de_rango` · `tolerancia_elevada`; `reason`/`detalle` traen el texto del backend.
   */
  causa?: string;
  detalle?: string;
}

/**
 * Relación de fidelidad machine-checkable (GEO-3/D-102) — espejo de `FidelityBlock` del contrato.
 * Studio la renderiza SIEMPRE como badge/panel warning: la aproximación imprimible NUNCA se
 * presenta en success como si fuera el diseño verificado (regla dura de color del UI-SPEC).
 */
export interface FidelityBlock {
  /** Parámetros del óptimo verificado que la geometría respetó (nombre → valor). */
  params_respected?: Record<string, number | string>;
  /** Desviaciones introducidas por la discretización/DfM (cada una con causa). */
  deviations?: FidelityDeviation[];
  /** Resolución de voxel a la que se discretizó (mm). */
  voxel_mm?: number;
  /** Reglas DfM aplicadas por el backend (D-101). */
  dfm_applied?: string[];
  /** Tolerancias del proceso declaradas (nombre → valor con unidad). */
  process_tolerances?: Record<string, unknown>;
}

/** Snapshot de una invocación de geometría (GET geometry / geometry/{invocation_id}). */
export interface GeometryInvocation {
  invocation_id: string;
  status: GeometryStatusKind;
  /** Objeto en invocaciones completadas; string (nombre del backend) mientras corre. */
  backend: GeometryBackendMeta | string;
  voxel_mm?: number;
  artifacts?: GeometryArtifact[];
  duration_s?: number | null;
  request_sha256?: string | null;
  response_sha256?: string | null;
  /** Motivo de retención honesta (D-103) cuando el contrato quedó incompleto. */
  reason?: RetentionReason | null;
  /** Representaciones declaradas-como-no-soportadas y por eso omitidas (D-100). */
  degraded?: string[] | null;
  /** Relación de fidelidad declarada por el backend (D-102/GEO-3). */
  fidelity?: FidelityBlock | null;
  error?: GeometryError | null;
  /**
   * Bloque CAD de una invocación LIGADA (09-09, D-154/D-157a): generador, candidato,
   * bindings aplicados, sha256 del bundle y badge heredado. Ausente en invocaciones voxel.
   */
  cad?: CadInvocationBlock | null;
  /** Marcas de tiempo del status.json (ISO 8601) — historial de invocaciones (09-12). */
  started_at?: string | null;
  completed_at?: string | null;
}

/** Espejo del bloque `cad` que `campaign.run_bound` pliega al bundle (09-09). */
export interface CadInvocationBlock {
  generator_ref?: string | null;
  candidate_id?: string | null;
  bindings_applied?: Array<{
    param: string;
    source: "theta" | "const" | "expr";
    theta_name?: string | null;
    value?: number | null;
    expr?: string | null;
    unit?: string | null;
  }>;
  bundle_sha256?: string | null;
  theta?: Record<string, number>;
  candidate_fidelity?: string | null;
  candidate_feasible?: boolean | null;
  candidate_confidence?: number | null;
  candidate_source?: string | null;
}

// ── Estimación de costo/tiempo ANTES de gastar (D-107/NFR-5) ──────────────────
// Espejo de estimate_generation (backend/app/services/geometry_bridge/estimate.py).

export interface GeometryEstimate {
  seconds_min: number;
  seconds_max: number;
  /** "historial" (mediana de ≥3 invocaciones) o "manifest" (expected_duration declarado). */
  basis: "historial" | "manifest";
  n_samples: number;
  /** Presente sólo con basis="historial". */
  median_s?: number;
}

// ── Opciones de generación (cuerpo de POST generate-geometry) ──────────────────

export interface GenerateGeometryOptions {
  backend: string;
  /** Ausente → el recomendado del run (el backend lo resuelve). */
  candidate_id?: string;
  voxel_mm: number;
  dfm?: Record<string, unknown> | null;
  requested_outputs?: string[];
}

/**
 * Resultado discriminado de disparar una generación:
 *   - 202 → { ok, invocation_id }
 *   - 409 → { gateErrors } (gate D-98 server-side: veredicto no aprobado / sin recomendado)
 *   - 404 / otro → { error } (mensaje accionable para el panel de error del run)
 */
export type GenerateGeometryOutcome =
  | { ok: true; invocation_id: string }
  | { gateErrors: ValidationError[] }
  | { error: string };

// ── API ────────────────────────────────────────────────────────────────────────

/** Lista los backends de geometría registrados por manifest (D-97). Tolerante → []. */
export async function listGeometryBackends(): Promise<GeometryBackend[]> {
  if (!getAccessToken()) return [];
  try {
    const res = await fetchWithAuth(`${GEO_BASE}/geometry-backends`);
    if (!res.ok) return [];
    const body = (await res.json()) as { backends?: GeometryBackend[] };
    return Array.isArray(body?.backends) ? body.backends : [];
  } catch {
    return [];
  }
}

/**
 * Dispara la generación de geometría para un candidato verificado (POST generate-geometry, D-98).
 * 202 → {invocation_id}; 409 → {gateErrors} (barrera server-side, UX-1); 404/otro → {error}.
 * `runId` va por `encodeURIComponent` (allow-list de path del backend).
 */
export async function generateGeometry(
  runId: string,
  opts: GenerateGeometryOptions,
): Promise<GenerateGeometryOutcome> {
  let res: Response;
  try {
    res = await fetchWithAuth(
      `${GEO_BASE}/design-runs/${encodeURIComponent(runId)}/generate-geometry`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          backend: opts.backend,
          candidate_id: opts.candidate_id ?? null,
          voxel_mm: opts.voxel_mm,
          dfm: opts.dfm ?? null,
          requested_outputs: opts.requested_outputs ?? null,
        }),
      },
    );
  } catch {
    return { error: "No se pudo contactar el backend. Verifica que esté activo." };
  }

  if (res.status === 409) {
    const body = await res.json().catch(() => ({}));
    const errors = (body?.detail?.errors ?? []) as ValidationError[];
    if (Array.isArray(errors) && errors.length > 0) return { gateErrors: errors };
    const detail =
      typeof body?.detail === "string"
        ? body.detail
        : "La geometría requiere un candidato con veredicto aprobado.";
    return { error: detail };
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const detail =
      typeof body?.detail === "string" ? body.detail : "No se pudo iniciar la generación de geometría.";
    return { error: detail };
  }

  const data = (await res.json()) as { invocation_id?: string };
  if (!data.invocation_id) return { error: "El backend no devolvió un invocation_id." };
  return { ok: true, invocation_id: data.invocation_id };
}

/** Lee el estado de una invocación (GET geometry/{invocation_id}). null si no existe. */
export async function getGeometryStatus(
  runId: string,
  invocationId: string,
): Promise<GeometryInvocation | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(
      `${GEO_BASE}/design-runs/${encodeURIComponent(runId)}/geometry/${encodeURIComponent(
        invocationId,
      )}`,
    );
    if (!res.ok) return null;
    return (await res.json()) as GeometryInvocation;
  } catch {
    return null;
  }
}

/** Lista las invocaciones de geometría del run (GET geometry). Tolerante → []. */
export async function listGeometryInvocations(runId: string): Promise<GeometryInvocation[]> {
  if (!getAccessToken()) return [];
  try {
    const res = await fetchWithAuth(
      `${GEO_BASE}/design-runs/${encodeURIComponent(runId)}/geometry`,
    );
    if (!res.ok) return [];
    const body = (await res.json()) as { invocations?: GeometryInvocation[] };
    return Array.isArray(body?.invocations) ? body.invocations : [];
  } catch {
    return [];
  }
}

/**
 * URL absoluta de un artefacto de geometría (GET geometry-artifact con guard server-side, T-05-02).
 * El visor STL y las descargas cargan por ESTA URL — el STL nunca viaja embebido en JSON (Pitfall 4).
 * `filename` debe ser el nombre base (sin separadores); el guard del backend rechaza `/`, `\` y `..`.
 */
export function geometryArtifactUrl(
  runId: string,
  invocationId: string,
  filename: string,
): string {
  const params = new URLSearchParams({ filename, invocation_id: invocationId });
  return `${GEO_BASE}/design-runs/${encodeURIComponent(runId)}/geometry-artifact?${params.toString()}`;
}

/**
 * Estima costo/tiempo ANTES de gastar (GET geometry-estimate, D-107/NFR-5). null si falla.
 * `basis="historial"` con ≥3 muestras del mismo backend+voxel; si no, `basis="manifest"`.
 */
export async function getGeometryEstimate(
  runId: string,
  backend: string,
  voxelMm: number,
): Promise<GeometryEstimate | null> {
  if (!getAccessToken()) return null;
  try {
    const params = new URLSearchParams({ backend, voxel_mm: String(voxelMm) });
    const res = await fetchWithAuth(
      `${GEO_BASE}/design-runs/${encodeURIComponent(runId)}/geometry-estimate?${params.toString()}`,
    );
    if (!res.ok) return null;
    return (await res.json()) as GeometryEstimate;
  } catch {
    return null;
  }
}

// ── Desglose de costo POSTERIOR (CMP-5/D-107) ─────────────────────────────────
// Espejo de cost_breakdown (backend/app/services/geometry_bridge/estimate.py), plegado
// al detalle del run por GET /design-runs/{run_id} (05-04 Task 3). Best-effort: campos
// nulos si el bundle no existe todavía (superficie honesta, nunca inventa).

/** Costo de una invocación de geometría dentro del desglose posterior. */
export interface GeometryCostRow {
  invocation_id: string | null;
  backend: string | null;
  duration_s: number | null;
}

export interface CostBreakdown {
  /** Duración total del design-run (s) — el gasto del optimizador. */
  design_run_duration_s: number | null;
  /** Evaluaciones de alta fidelidad consumidas por el design-run. */
  hf_evals: number | null;
  /** Una fila por invocación de geometría plegada al bundle. */
  geometry: GeometryCostRow[];
}

/**
 * Lee el desglose de costo posterior del detalle del run (GET /design-runs/{run_id}).
 * El endpoint lo pliega en `cost_breakdown`. Tolerante → null (sin token / error / ausente).
 */
export async function getGeometryCostBreakdown(runId: string): Promise<CostBreakdown | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(
      `${API_BASE}/api/designers/design-runs/${encodeURIComponent(runId)}`,
    );
    if (!res.ok) return null;
    const body = (await res.json()) as { cost_breakdown?: CostBreakdown };
    return body?.cost_breakdown ?? null;
  } catch {
    return null;
  }
}

// ── Helpers de presentación (compartidos por los componentes de geometría) ────

/** Nombre@versión-de-contrato del backend (referencia de máquina en mono). */
export function backendLabel(b: GeometryBackend): string {
  return `${b.name}@${b.contract_version}`;
}

/** Extrae el nombre base de la ruta de un artefacto (para la URL con guard y la descarga). */
export function artifactFilename(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}
