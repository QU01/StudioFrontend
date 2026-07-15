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
  reason?: string | null;
  /** El backend degradó representaciones prometidas (D-100). */
  degraded?: unknown;
  /** Relación de fidelidad declarada por el backend (D-102/GEO-3). */
  fidelity?: unknown;
  error?: GeometryError | null;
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
