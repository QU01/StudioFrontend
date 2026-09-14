/**
 * Fuentes de datos para los widgets del Dashboard Builder (260913-dqw, DW-3).
 *
 * Es la ÚNICA puerta de datos del runtime de widgets CustomJS (`api.sources`): lee de los
 * orígenes ya autenticados de Studio (corridas persistidas en Django, dataset activo en
 * FastAPI) y nada más. El código de un widget no puede hacer `fetch` (denylist estática en
 * el backend), así que todo lo que necesite pasa por aquí.
 *
 * Tolerante por contrato: cualquier fallo devuelve `[]`/`null`, nunca una excepción que
 * tumbe el widget o el builder.
 */
import { DJANGO_API_BASE, fetchWithAuth } from "./auth";
import { API_BASE, type PreviewResponse, type ProfileResponse } from "./api";
import {
  designRunOf,
  resolveNested,
  type RunSummary,
  type WidgetBinding,
} from "@/components/dashboard-builder/types";

const RUNS_TTL_MS = 15_000;
let runsCache: { at: number; runs: RunSummary[] } | null = null;

/** Corridas de pipeline persistidas (Django `/runs/`), más reciente primero. Caché 15 s. */
export async function listRuns(force = false): Promise<RunSummary[]> {
  if (!force && runsCache && Date.now() - runsCache.at < RUNS_TTL_MS) return runsCache.runs;
  try {
    const res = await fetchWithAuth(`${DJANGO_API_BASE}/runs/`);
    if (!res.ok) return runsCache?.runs ?? [];
    const data = (await res.json()) as unknown;
    const runs = Array.isArray(data)
      ? [...(data as RunSummary[])].sort((a, b) => b.id - a.id)
      : [];
    runsCache = { at: Date.now(), runs };
    return runs;
  } catch {
    return runsCache?.runs ?? [];
  }
}

export function invalidateRuns(): void {
  runsCache = null;
}

export async function getRun(id: number): Promise<RunSummary | null> {
  return (await listRuns()).find((r) => r.id === id) ?? null;
}

export async function latestRun(): Promise<RunSummary | null> {
  return (await listRuns())[0] ?? null;
}

/** Resultado de un nodo (o un campo `a.b.c` dentro de él). `runId` null = corrida más reciente. */
export async function getNodeResult(
  runId: number | null,
  nodeId: string,
  fieldPath = "",
): Promise<unknown> {
  const run = runId == null ? await latestRun() : await getRun(runId);
  const node = run?.results?.[nodeId];
  return fieldPath ? resolveNested(node, fieldPath) : node;
}

/** Datos de un binding de widget (mismo criterio que el builder: run null → la más reciente). */
export async function resolveBinding(binding: WidgetBinding | undefined): Promise<unknown> {
  if (!binding?.node_id) return undefined;
  return getNodeResult(binding.run_id, binding.node_id, binding.field_path);
}

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetchWithAuth(url);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** Primeras filas + esquema del dataset activo (FastAPI). */
export function datasetPreview(): Promise<PreviewResponse | null> {
  return getJson<PreviewResponse>(`${API_BASE}/api/data/preview`);
}

/** Perfil por columna del dataset activo (FastAPI). */
export function datasetProfile(): Promise<ProfileResponse | null> {
  return getJson<ProfileResponse>(`${API_BASE}/api/data/profile`);
}

/** Corridas del historial que son de DISEÑO (traen `results.design_run`). */
export async function designRuns(): Promise<RunSummary[]> {
  return (await listRuns()).filter((r) => designRunOf(r) !== undefined);
}

/** Superficie que ve el código de un widget como `api.sources`. */
export const widgetSources = Object.freeze({
  listRuns: () => listRuns(),
  getRun,
  latestRun,
  getNodeResult,
  datasetPreview,
  datasetProfile,
  designRuns,
});

export type WidgetSources = typeof widgetSources;
