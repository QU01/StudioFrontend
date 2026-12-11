import { API_BASE } from "./api";
import { fetchWithAuth } from "./auth";
import { errorText } from "./cfdNative";

export type AnalysisKind = "probe" | "profile" | "section" | "integral" | "glyphs";
export interface AnalysisRow {
  point?: number[]; inside?: boolean; reason?: string | null; value?: number | null;
  cell_id?: number | null; face_id?: number | null; zone?: string | null; distance?: number; x_over_c?: number;
}
export interface GlyphData { points: number[][]; vectors: number[][]; entity_ids: number[]; unit: string; length_per_unit: number; instances: number }
export interface AnalysisDoc {
  schema: string; analysis_id: string; run_id: string; name: string; kind: AnalysisKind;
  spec: Record<string, unknown>; dataset: { run_id: string; solution_sha256: string; mesh_sha256: string };
  precision: string; assessment: unknown;
  result: { rows?: AnalysisRow[]; branches?: { branch: number; closed: boolean; rows: AnalysisRow[] }[];
    unit?: string; method?: string; force?: number[]; moment?: number[] | null; force_pressure?: number[]; force_viscous?: number[];
    moment_reason?: string | null;
    mean?: number | null; area?: number; mass_flow?: number | null; discrete_balance?: boolean; balance_reason?: string | null;
  } & Partial<GlyphData>;
}
export interface ComparisonDoc {
  a: string; b: string; compatible: boolean; controlled: boolean; same_mesh?: boolean; reasons: string[];
  configuration_differences: { path: string; a: unknown; b: unknown }[];
  deltas: { quantity: string; unit: string; a: number | null; b: number | null; delta: number | null; percent: number | null; reason?: string | null }[];
  mapping?: { method: string; coverage: number | null; reason: string | null };
  field_delta?: { field: string; unit: string; association: string; values: (number | null)[]; ids: string } | null;
  metadata_b?: unknown;
  profiles?: { a: { rows: AnalysisRow[]; unit: string }; b: { rows: AnalysisRow[]; unit: string }; common_coverage: number };
  integrals_a?: unknown; integrals_b?: unknown; assessment_a?: unknown; assessment_b?: unknown;
}
export interface StudyMember { run_id: string; engine: "quasar" | "fluent"; condition: string; title?: string; view_id?: string | null; analysis_id?: string | null; mesh_run_id?: string; link?: string; view?: unknown }
export interface StudyDoc { study_id: string; title: string; revision: number; members: StudyMember[] }
export interface FlightConditions { model: "ISA-1976"; altitude_m: number; mach: number; alpha_deg: number; beta_deg: number; pressure_temperature: "manual" | "isa"; base_direction?: number[] }
export interface FlightPreview extends FlightConditions { isa_pressure: number; isa_temperature: number; speed: number; density: number; direction: number[]; axes: string }
export interface RegistryEntry { run_id: string; engine: "quasar" | "fluent" | "multall"; mesh_run_id?: string; title?: string; status: string }

export function meshDirectionVector(direction: string | number[] | null | undefined): number[] | null {
  const axes: Record<string, number[]> = { "+x": [1, 0, 0], "-x": [-1, 0, 0], "+y": [0, 1, 0], "-y": [0, -1, 0], "+z": [0, 0, 1], "-z": [0, 0, -1] };
  const v = typeof direction === "string" ? axes[direction] : direction;
  if (!v || v.length !== 3 || !v.every(Number.isFinite)) return null;
  const n = Math.hypot(...v);
  return n > 1e-12 ? v.map(x => x / n) : null;
}

export async function analysisApi<T>(path: string, body?: unknown, signal?: AbortSignal, method = "POST"): Promise<T> {
  const response = await fetchWithAuth(`${API_BASE}/api/cfd${path}`, {
    method: body === undefined ? "GET" : method, signal,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
  });
  const json = await response.json();
  if (!response.ok) throw new Error(errorText(json, `HTTP ${response.status}`));
  return json as T;
}
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function downloadAnalysisFile(path: string, name: string) {
  const r = await fetchWithAuth(`${API_BASE}/api/cfd${path}`);
  if (!r.ok) throw new Error(errorText(await r.json(), `HTTP ${r.status}`));
  saveBlob(await r.blob(), name);
}
export function vec(text: string): number[] {
  const values = text.trim().split(/[,;\s]+/).map(Number);
  if (values.length !== 3 || !values.every(Number.isFinite)) throw new Error("x, y, z: tres números finitos / three finite numbers");
  return values;
}
