// Cliente del diff de un Modelo de Dominio antes de publicar (11-32; 11-UI-SPEC §S4, D-207, C-19).
//
// `POST /api/domain-models/{name}/diff` (11-21) compara el spec del editor con la última versión
// NO retirada del modelo (o con `base_version` si se da) y devuelve la vista previa de
// `dm_diff.edit_preview`: secciones del diff unificado (orden fijo del backend), cambios
// numéricos, hallazgos de las puertas del registro, `blocking`, `no_changes`, `base_version` y
// `next_version`. No escribe nada. El diff lo calcula SIEMPRE el backend: el cliente no compara.
//
// Mismo patrón que `lib/domainModels.ts`: todas las llamadas por `fetchWithAuth` (Bearer + refresh).
// A diferencia de los listados tolerantes, aquí un fallo LANZA: la revisión antes de publicar no
// puede degradar a «sin cambios» en silencio (la dirección segura es no dejar publicar a ciegas).

import { fetchWithAuth } from "./auth";
import { API_BASE } from "./api";
import type { DomainModelSpec } from "./domainModels";

/** Cambio numérico (`dm_diff.numeric_changes`): JSON Pointer o `forward_src:L<n>`. */
export interface DomainModelNumericChange {
  path: string;
  before: number | null;
  after: number | null;
  unit: string | null;
}

/** Respuesta de `POST /api/domain-models/{name}/diff` (contrato de 11-21). */
export interface DomainModelDiffResponse {
  /** `name@base_version`, o `null` si el modelo no tiene versión con la que comparar. */
  base_ref: string | null;
  base_version: string | null;
  next_version: string | null;
  /** `DiffSection[]` crudas (`fullContentKind` llega como `python|json`; se mapea al pintar). */
  sections: unknown[];
  numeric_changes: DomainModelNumericChange[];
  /** `{pii, unsourced, assumptions, metadata_errors, migrated_keys, dropped_keys}`. */
  findings: unknown;
  blocking: boolean;
  no_changes: boolean;
}

function detailMessage(body: unknown, status: number): string {
  const detail = body && typeof body === "object" ? (body as Record<string, unknown>).detail : undefined;
  if (typeof detail === "string" && detail) return detail;
  if (detail && typeof detail === "object") {
    const errors = (detail as Record<string, unknown>).errors;
    if (Array.isArray(errors)) {
      const msgs = errors
        .map((e) => (e && typeof e === "object" ? (e as Record<string, unknown>).mensaje : null))
        .filter((m): m is string => typeof m === "string" && m.length > 0);
      if (msgs.length > 0) return msgs.join(" · ");
    }
  }
  return `HTTP ${status}`;
}

/**
 * Diff del spec del editor frente a la última versión publicada del modelo (o `baseVersion`).
 * Lanza `Error(mensaje)` si la red o el backend fallan, o si la respuesta no trae secciones.
 */
export async function fetchPublishDiff(
  name: string,
  spec: DomainModelSpec,
  baseVersion?: string,
): Promise<DomainModelDiffResponse> {
  const res = await fetchWithAuth(`${API_BASE}/api/domain-models/${encodeURIComponent(name)}/diff`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(baseVersion ? { spec, base_version: baseVersion } : { spec }),
  });
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new Error(detailMessage(body, res.status));
  const r = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  if (!r || !Array.isArray(r.sections)) throw new Error("respuesta sin secciones");
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  return {
    base_ref: str(r.base_ref),
    base_version: str(r.base_version),
    next_version: str(r.next_version),
    sections: r.sections,
    numeric_changes: Array.isArray(r.numeric_changes) ? (r.numeric_changes as DomainModelNumericChange[]) : [],
    findings: r.findings ?? null,
    blocking: r.blocking === true,
    no_changes: r.no_changes === true,
  };
}
