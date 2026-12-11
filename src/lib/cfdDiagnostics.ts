import { API_BASE } from "./api";
import { fetchWithAuth } from "./auth";
import type { CfdMeshRequest } from "./meshing";

export interface DiagnosticGeometry { points: number[][]; faces: number[][]; cell_ids: number[] }
export interface DiagnosticEntity {
  generation: string; cell_id: number; face_id?: number; neighbours: number[];
  geometry: DiagnosticGeometry; neighbour_geometry: DiagnosticGeometry; bbox: number[];
  boundary_faces: { face_id: number; solver_face_id: number; quality_face_id: number | null; zone: string }[];
  cad: { status: string; domain_faces: number[]; scope: string; geometry: { path?: string; cad_invocation_id?: string } | null };
  quality: Record<string, number | null>;
}
export interface DiagnosticStats { min: number | null; max: number | null; nonfinite: number; count: number; percentiles: number[] }
export interface DiagnosticField extends DiagnosticStats {
  field: string; component: string | null; association: string; unit: string;
  undefined: number; violations: Record<string, number>; minimum_exclusive: number | null; minimum_inclusive: number | null;
}
export interface Anomaly {
  field: string; component: string | null; association: string; rule: string; entity_id: number;
  face_id: number | null; cell_id: number; zone: string | null; cad_domain_face: number | null;
  value: number | null; centroid: number[];
}
export interface MeshEvidence {
  policy: { version: string; [k: string]: unknown };
  orientation: Aspect; closure: Aspect; volumes: Aspect; transitions: Aspect;
  layers: { status: string; quality_status?: string; requested_thickness: number | null; achieved_thickness_min: number | null; yplus: DiagnosticStats | null };
  distribution: Record<string, unknown>; quality_ids: string;
}
interface Aspect extends DiagnosticStats { status: string; failed: number; warnings: number }
export interface Diagnostics {
  format: "quasar-cfd-diagnostics/1"; run_id: string; generation: string;
  dataset: { kind: "final"; surface_sha256: string; solution_sha256: string };
  rules: { version: string; [k: string]: unknown }; fields: DiagnosticField[];
  anomalies: Anomaly[]; total: number; offset: number; limit: number; groups: Record<string, number>;
  entity_map: { status?: string; reason?: string; geometry?: unknown }; mesh: MeshEvidence;
}
export interface RefinementProposal {
  proposal_id: string; generation: string; cell_id: number; source_mesh_id: string;
  request: CfdMeshRequest; before: MeshEvidence;
  runs?: { mesh_run_id: string; solver_run_id: string | null }[];
}
export interface MeshComparison {
  status: string; before: MeshEvidence; after_quality: Record<string, unknown> | null;
  after_inflation: Record<string, unknown> | null;
  solver_response: { before: Record<string, unknown>; after: Record<string, unknown> } | null;
  comparable_solver?: boolean | null;
  quality_changes?: Record<string, { before: { min: number | null; max: number | null }; after: { min: number | null; max: number | null } }>;
}
export type DiagnosticQuery = { field?: string; association?: string; zone?: string; rule?: string; threshold?: number; offset?: number };
export const diagnosticPath = (id: string) => `/api/cfd/runs/${encodeURIComponent(id)}`;
export function queryString(query: object): string {
  return new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)])).toString();
}
export async function diagnosticApi<T>(path: string, signal?: AbortSignal, body?: unknown): Promise<T> {
  const res = await fetchWithAuth(`${API_BASE}${path}`, { signal, ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail?.errors?.map((e: { mensaje: string }) => e.mensaje).join(" · ") || data.detail || `HTTP ${res.status}`);
  return data as T;
}
export function meshDiagnosticEntity(id: string, cell: number, signal?: AbortSignal, generation?: string) {
  return diagnosticApi<DiagnosticEntity>(`/api/meshing/runs/${encodeURIComponent(id)}/entities/${cell}?${queryString({ generation })}`, signal);
}
