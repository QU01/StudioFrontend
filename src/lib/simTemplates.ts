// Autoría a mano de la plantilla ``sim-template/1.0`` del nivel caro de un Modelo de Dominio (fase 30 del
// CFD). Endpoints en /api/designers/sim-templates: borrador desde una corrida, comprobar, probar un punto real
// y publicar una versión nueva del modelo con el nivel.

import { fetchWithAuth } from "./auth";
import { API_BASE } from "./api";

export type SimEngine = "fem" | "cfd-native";

export interface TemplatePath {
  path: string;
  value: number;
  unit: string | null;
  stage: "cad" | "mesh" | "solve" | string;
  min?: number | null;
  max?: number | null;
  description?: string | null;
}

export interface FaceSelector {
  plane?: "xmin" | "xmax" | "ymin" | "ymax" | "zmin" | "zmax" | null;
  bbox?: number[] | null;
  faces?: number[] | null;
}

export interface FaceGroup {
  name: string;
  type?: string;
  selector: FaceSelector;
  by_face_ids?: boolean;
}

export interface ExtractorSpec {
  name: string;
  kind: string;
  engine?: string | null;
  path?: string | null;
  unit?: string | null;
  quantity?: string | null;
  index?: number;
  zones?: string[] | null;
  field?: string | null;
  point?: number[] | null;
}

export interface CatalogEntry {
  label: string;
  extractor: ExtractorSpec;
}

export interface TemplateDraft {
  engine: SimEngine;
  source_run_id: string;
  template: { solve: Record<string, unknown>; mesh: Record<string, unknown> | null; cad: Record<string, unknown> | null };
  paths: TemplatePath[];
  face_groups: FaceGroup[];
  warnings: string[];
  catalog: CatalogEntry[];
  estimate_s_per_point: number | null;
  has_cad: boolean;
  has_mesh: boolean;
}

export interface SimTemplateDoc {
  schema: "sim-template/1.0";
  engine: SimEngine;
  template: TemplateDraft["template"];
  theta_map: { theta: string; path: string; unit?: string | null }[];
  extractors: ExtractorSpec[];
  constraints: { constraint: string; quantity: string; op: "<=" | ">="; limit: number; scale: number }[];
  concurrency?: number;
  cost_prior_s?: number | null;
  verification: { recommended: boolean; max_candidates: number };
}

export interface FieldError {
  campo: string;
  regla: string;
  mensaje: string;
}

export interface CheckResult {
  ok: boolean;
  errors: FieldError[];
  template_sha256?: string;
  level_exists?: boolean;
}

export interface SmokeResult extends CheckResult {
  ran?: boolean;
  theta?: Record<string, number>;
  cheap_level?: string | null;
  rows?: { qoi: string; expensive: number; cheap: number | null }[];
  g?: number[];
  no_data?: { code: string; message: string };
  sim?: { run_id?: string | null; batch_id?: string | null; cost_s?: number } | null;
  reason?: { code: string; message: string };
}

interface Body {
  model_ref: string;
  level: string;
  descripcion: string;
  sim_template: SimTemplateDoc;
  version?: string;
}

const BASE = () => `${API_BASE}/api/designers/sim-templates`;

async function errorsOf(res: Response): Promise<FieldError[]> {
  const body = (await res.json().catch(() => ({}))) as { detail?: unknown };
  const d = body.detail as { errors?: FieldError[] } | string | undefined;
  if (d && typeof d === "object" && Array.isArray(d.errors)) return d.errors;
  return [{ campo: "—", regla: `http_${res.status}`, mensaje: typeof d === "string" ? d : `HTTP ${res.status}` }];
}

export async function getTemplateDraft(engine: SimEngine, runId: string): Promise<TemplateDraft | null> {
  try {
    const res = await fetchWithAuth(`${BASE()}/draft/${engine}/${encodeURIComponent(runId)}`);
    return res.ok ? ((await res.json()) as TemplateDraft) : null;
  } catch {
    return null;
  }
}

async function post<T>(path: string, body: Body): Promise<T | { ok: false; errors: FieldError[] }> {
  try {
    const res = await fetchWithAuth(`${BASE()}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) return { ok: false, errors: await errorsOf(res) };
    return (await res.json()) as T;
  } catch (e) {
    return { ok: false, errors: [{ campo: "—", regla: "red", mensaje: e instanceof Error ? e.message : String(e) }] };
  }
}

export const checkTemplate = (b: Body) => post<CheckResult>("check", b) as Promise<CheckResult>;
export const smokeTemplate = (b: Body) => post<SmokeResult>("smoke", b) as Promise<SmokeResult>;
export const attachTemplate = (b: Body) =>
  post<{ status: string; model_ref: string; sha256: string }>("attach", b);
