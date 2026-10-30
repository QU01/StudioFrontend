// Cliente de los datasets de simulación (`/api/sim-datasets`, contrato `sim-dataset/1.0`, fase 29 del plan
// CFD nativo) y lógica pura de la pantalla 16. Tipos ESPEJO de `services/sim_dataset/contract.py` y del
// manifiesto que escribe `service.publish`.

import { fetchWithAuth, getAccessToken } from "./auth";
import { API_BASE } from "./api";
import { BatchCallError, type BatchEngine, type BatchError } from "./simBatch";

const BASE = `${API_BASE}/api/sim-datasets`;

export type RowFlag = "failed" | "unconverged" | "mesh_fail" | "out_of_range" | "extraction_failed" | "input_missing";
export const ROW_FLAGS: RowFlag[] = ["failed", "unconverged", "mesh_fail", "out_of_range", "extraction_failed", "input_missing"];
export type PolicyChoice = "exclude" | "label";
export type ExtractorKind = "report" | "cfd_coefficient" | "cfd_integral" | "cfd_probe" | "fem_max" | "fem_probe" | "fem_mode";

export interface DatasetExtractor {
  name: string; kind: ExtractorKind; engine?: BatchEngine | null; path?: string | null; unit?: string | null;
  quantity?: string | null; index?: number; zones?: string[] | null; field?: string | null; point?: number[] | null; body?: string | null;
}
export interface DatasetSource { kind: "batch" | "runs" | "filter"; batch_id?: string; engine?: BatchEngine; run_ids?: string[]; mesh_run_id?: string }
export interface DatasetInput { name: string; path: string; unit: string }

export interface DatasetRequest {
  schema: "sim-dataset/1.0"; title: string; sources: DatasetSource[]; inputs: DatasetInput[];
  extractors: DatasetExtractor[]; policy: Record<RowFlag, PolicyChoice>; sigma_qoi?: string | null;
  fidelity_label?: string | null; formats: ("csv" | "parquet")[];
}

export interface DatasetColumns {
  inputs: { name: string; unit: string | null }[];
  qois: { name: string; unit: string | null; method: string; kind: ExtractorKind }[];
}
export interface PolicyCounts { selected: number; included: number; excluded: Record<RowFlag, number>; labeled: Record<RowFlag, number> }
export type DatasetRow = Record<string, string | number | null>;

export interface DatasetPreview { columns: DatasetColumns; policy: Record<RowFlag, PolicyChoice> & { counts: PolicyCounts }; rows: DatasetRow[]; n_rows: number; sha256: string }

export interface SimDataset {
  dataset_id: string; version: number; versions: number[]; title: string; created_at: string; sha256: string; n_rows: number;
  stale: boolean; stale_reasons: { code: string; message: string }[]; columns: DatasetColumns;
  data_source: { tipo: "dataset"; path: string }; changed?: boolean;
  policy?: Record<RowFlag, PolicyChoice> & { counts: PolicyCounts };
}

export interface CatalogEntry { label: string; extractor: DatasetExtractor }

async function getJson<T>(url: string): Promise<T | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(url);
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetchWithAuth(`${BASE}${path}`, { method: "POST", body: JSON.stringify(body ?? {}) });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const errors = (data as { detail?: { errors?: BatchError[] } } | null)?.detail?.errors;
    const list = Array.isArray(errors) ? errors : [];
    throw new BatchCallError(list.map((e) => `${e.campo}: ${e.mensaje}`).join(" · ") || `HTTP ${res.status}`, list);
  }
  return data as T;
}

export const getDatasetCatalog = () => getJson<{ extractors: CatalogEntry[] }>(`${BASE}/catalog`);
export const listDatasets = () => getJson<SimDataset[]>(BASE);
export const previewDataset = (body: DatasetRequest) => post<DatasetPreview>("/preview", body);
export const publishDataset = (body: DatasetRequest) => post<SimDataset>("", body);
export const regenerateDataset = (id: string) => post<SimDataset>(`/${encodeURIComponent(id)}/regenerate`, {});

/** Descarga autenticada del CSV (o JSONL/manifiesto) de una versión. false si falla. */
export async function downloadDataset(id: string, version: number, format: "csv" | "jsonl" | "manifest" = "csv"): Promise<boolean> {
  try {
    const res = await fetchWithAuth(`${BASE}/${encodeURIComponent(id)}/download?version=${version}&format=${format}`);
    if (!res.ok) return false;
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = `${id}-v${version}.${format === "manifest" ? "json" : format}`;
    a.click();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}

// Gestión de datos de siempre (`/api/data`): los datasets de simulación se listan y se cargan como df activo.
export const listDataSimDatasets = () => getJson<SimDataset[]>(`${API_BASE}/api/data/sim-datasets`);
export async function loadSimDatasetInData(id: string, version?: number): Promise<{ rows: number; columns: number; version: number }> {
  const res = await fetchWithAuth(`${API_BASE}/api/data/load-sim-dataset`, { method: "POST", body: JSON.stringify({ dataset_id: id, version: version ?? null }) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data as { detail?: string } | null)?.detail ?? `HTTP ${res.status}`);
  return data;
}

// ── Lógica pura ──────────────────────────────────────────────────────────────

export const defaultPolicy = (): Record<RowFlag, PolicyChoice> => ({
  failed: "exclude", unconverged: "label", mesh_fail: "label", out_of_range: "label", extraction_failed: "label", input_missing: "label",
});

/** Extractores del catálogo que tienen sentido para un motor (los `report` sin motor valen para los dos). */
export function catalogFor(entries: CatalogEntry[], engine: BatchEngine | "all"): CatalogEntry[] {
  if (engine === "all") return entries;
  return entries.filter((e) => {
    const k = e.extractor.kind;
    const target = k.startsWith("cfd_") ? "cfd-native" : k.startsWith("fem_") ? "fem" : e.extractor.engine ?? null;
    return target === null || target === engine;
  });
}

/** Nombre libre para un extractor nuevo: `cd`, `cd_2`, `cd_3`… */
export function uniqueName(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base;
  let i = 2;
  while (taken.includes(`${base}_${i}`)) i += 1;
  return `${base}_${i}`;
}

export const parseIds = (text: string) => text.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);

export function parsePoint(text: string): number[] | null {
  const xs = text.split(/[\s,;]+/).filter(Boolean).map(Number);
  return xs.length === 3 && xs.every(Number.isFinite) ? xs : null;
}

export function flagsOf(row: DatasetRow): RowFlag[] {
  const s = String(row.row_state ?? "ok");
  return s === "ok" ? [] : (s.split(";") as RowFlag[]);
}

export function cellText(v: string | number | null | undefined): string {
  if (v === null || v === undefined || v === "") return "—";
  return typeof v === "number" ? String(Number(v.toPrecision(6))) : String(v);
}
