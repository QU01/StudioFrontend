// Cliente de los lotes de corridas CFD y FEM (`/api/sim-batches`, contrato `sim-batch/1.0`, fase 28 del
// plan CFD nativo) y lógica pura de la pantalla 15: formulario → petición, filtros y tiempos.
//
// Mismo patrón que `cfdNative.ts`: todo por `fetchWithAuth`, lecturas tolerantes (null) para el sondeo, y
// los tipos son ESPEJO de `services/sim_batch/contract.py` y de lo que devuelve `service.read`.

import { fetchWithAuth, getAccessToken } from "./auth";
import { API_BASE } from "./api";
import { errorText } from "./cfdNative";

const BASE = `${API_BASE}/api/sim-batches`;

export type BatchEngine = "cfd-native" | "fem";
export type SamplingMethod = "grid" | "sweep1d" | "lhs" | "list" | "design_front";
export type PointState = "pending" | "running" | "done" | "failed" | "unconverged" | "cancelled" | "skipped_budget" | "interrupted";
export type BatchStatus = "queued" | "running" | "done" | "cancelled" | "interrupted" | "error";
export const POINT_STATES: PointState[] = ["pending", "running", "done", "unconverged", "failed", "cancelled", "skipped_budget", "interrupted"];

export interface BatchVariable { name: string; path: string; unit: string; lo?: number | null; hi?: number | null; values?: (number | string)[] | null }
export interface BatchError { campo: string; regla: string; mensaje: string }
export interface BatchWarning { code: string; message: string; variable?: string }

export interface BatchRequest {
  schema: "sim-batch/1.0";
  engine: BatchEngine;
  kind?: "batch" | "mesh_study";
  title: string;
  source_run_id?: string | null;
  template: { solve: Record<string, unknown>; mesh?: Record<string, unknown> | null; cad?: { generator_ref: string; params: Record<string, unknown> } | null };
  variables: BatchVariable[];
  sampling: { method: SamplingMethod; points?: Record<string, number>[]; n?: number | null; seed?: number; design_run_id?: string | null; candidates?: string[] };
  budget: { max_points: number; max_seconds?: number | null };
  concurrency: number;
  warm_start: boolean;
  /** Fase 38: arranque de cada punto; ausente ⇒ se lee de warm_start. */
  initialization?: BatchInitialization | null;
}

export type BatchInitialization = "freestream" | "neighbour" | "interpolated" | "neural" | "neural_or_neighbour";
export const BATCH_INITIALIZATIONS: BatchInitialization[] = ["freestream", "neighbour", "interpolated", "neural", "neural_or_neighbour"];

export interface BatchPoint {
  point_id: string; index: number; theta: Record<string, number | string>; state: PointState; stage?: string | null;
  run_id?: string; mesh_run_id?: string; mesh_ref?: string; mesh_reused?: boolean; cad_reused?: boolean;
  candidate_id?: string; estimate_s?: number | null; elapsed_s?: number; estimated_bytes?: number | null;
  reason?: { code: string; message: string; stage?: string };
  warm_start_from?: string | null;
  /** CFD: `{from, applied, reason{code,message}}`; FEM (fase 40): `{from_run, applied, reason, iterations}` del x0. */
  warm_start?: { from?: string; from_run?: string; applied: boolean; reason?: { code: string; message: string } | string | null;
    iterations?: number | null } | null;
  initialization?: { mode: BatchInitialization; sources?: string[] } | null;
}

export interface BatchTiming {
  estimated_total_s: number | null; prior_s_per_point: number | null; measured_s_per_point: number | null;
  real_elapsed_s: number; remaining_s: number | null; budget_s: number | null;
}

export interface SimBatch {
  batch_id: string; status: BatchStatus; engine: BatchEngine; kind: "batch" | "mesh_study"; title: string;
  source_run_id?: string | null; n_points: number; created_at: string; finished_at?: string | null;
  stopped_reason?: string | null; error?: { code: string; message: string } | null; running: boolean;
  variables: BatchVariable[]; warnings: BatchWarning[];
  progress: { total: number; finished: number; counts: Partial<Record<PointState, number>>; fraction: number };
  timing: BatchTiming; points?: BatchPoint[];
  assessment?: { kind?: string; converged?: boolean; verdict?: string; error?: { code: string; message: string } } | null;
}

export interface BatchPreview {
  n_points: number; points: { point_id: string; theta: Record<string, number | string>; candidate_id?: string }[];
  variables: BatchVariable[]; estimate: { seconds_per_point: number | null; total_s: number | null };
  warnings: BatchWarning[];
}

export interface BatchSuggestion { path: string; value: number; unit: string }
export interface BatchTemplate {
  engine: BatchEngine; source_run_id: string; status: string;
  template: BatchRequest["template"]; suggestions: BatchSuggestion[]; notes: string[]; estimate_s_per_point: number | null;
}

/** Error de una llamada con la lista `{campo, regla, mensaje}` del 422 para pintarla campo a campo. */
export class BatchCallError extends Error {
  constructor(message: string, readonly errors: BatchError[] = []) { super(message); }
}

async function getJson<T>(url: string): Promise<T | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(url);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetchWithAuth(`${BASE}${path}`, { method: "POST", body: JSON.stringify(body ?? {}) });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const errors = (data as { detail?: { errors?: BatchError[] } } | null)?.detail?.errors;
    throw new BatchCallError(errorText(data, `HTTP ${res.status}`), Array.isArray(errors) ? errors : []);
  }
  return data as T;
}

export const previewBatch = (body: BatchRequest) => post<BatchPreview>("/preview", body);
export const createBatch = (body: BatchRequest) => post<SimBatch>("", body);
export const cancelBatch = (id: string) => post<SimBatch>(`/${encodeURIComponent(id)}/cancel`, {});
export const resumeBatch = (id: string, body: { retry_failed?: boolean; budget?: { max_seconds?: number } } = {}) =>
  post<SimBatch>(`/${encodeURIComponent(id)}/resume`, body);
export const getBatch = (id: string) => getJson<SimBatch>(`${BASE}/${encodeURIComponent(id)}`);
export const getBatchTemplate = (engine: BatchEngine, runId: string) =>
  getJson<BatchTemplate>(`${BASE}/from-run/${engine}/${encodeURIComponent(runId)}`);
export function listBatches(filter: { engine?: BatchEngine; sourceRunId?: string | null } = {}) {
  const q = new URLSearchParams();
  if (filter.engine) q.set("engine", filter.engine);
  if (filter.sourceRunId) q.set("source_run_id", filter.sourceRunId);
  return getJson<SimBatch[]>(`${BASE}?${q.toString()}`);
}

// ── Lógica pura (la prueba el arnés sin React) ───────────────────────────────

export interface VariableRow { path: string; name: string; unit: string; lo: string; hi: string; values: string }

export interface BatchForm {
  title: string;
  variables: VariableRow[];
  method: SamplingMethod;
  n: string; seed: string;
  points: string;           // lista: una fila por punto, valores separados por comas en el orden de las variables
  designRunId: string; candidates: string;
  maxPoints: string; maxSeconds: string;
  concurrency: string; warmStart: boolean;
  /** Fase 38: sustituye a warmStart (que queda para formularios antiguos). */
  initialization?: BatchInitialization;
}

export const emptyForm = (title = ""): BatchForm => ({
  title, variables: [], method: "grid", n: "8", seed: "0", points: "", designRunId: "", candidates: "",
  maxPoints: "50", maxSeconds: "", concurrency: "1", warmStart: false,
});

/** Nombre por defecto de una variable: la última parte de la ruta que no sea un índice. */
export function variableName(path: string): string {
  const parts = path.split(".").filter((p) => p && !/^\d+$/.test(p));
  return (parts[parts.length - 1] || "v").replace(/[^A-Za-z0-9_]/g, "_").replace(/^(\d)/, "_$1");
}

const num = (s: string): number | null => {
  const t = s.trim();
  if (!t) return null;
  const x = Number(t);
  return Number.isFinite(x) ? x : null;
};
// Valores separados por comas, punto y coma o espacios; el decimal va con punto.
const list = (s: string): number[] => s.split(/[;,\s]+/).map((x) => num(x)).filter((x): x is number => x !== null);

/** Petición `sim-batch/1.0` desde el formulario. No valida: eso lo hace el backend y vuelve con 422. */
export function buildBatchRequest(engine: BatchEngine, tpl: BatchTemplate, form: BatchForm): BatchRequest {
  const variables: BatchVariable[] = form.variables.map((v) => {
    const values = list(v.values);
    return { name: v.name.trim() || variableName(v.path), path: v.path, unit: v.unit.trim() || "1",
      lo: num(v.lo), hi: num(v.hi), values: values.length ? values : null };
  });
  const sampling: BatchRequest["sampling"] = { method: form.method, seed: Math.max(0, Math.trunc(num(form.seed) ?? 0)) };
  if (form.method === "lhs" || form.method === "sweep1d") sampling.n = num(form.n);
  if (form.method === "list") {
    sampling.points = form.points.split(/\n+/).map((line) => line.trim()).filter(Boolean).map((line) => {
      const xs = line.split(/[;,\s]+/).map((x) => num(x));
      return Object.fromEntries(variables.map((v, i) => [v.name, xs[i]]).filter(([, x]) => x !== null && x !== undefined)) as Record<string, number>;
    });
  }
  if (form.method === "design_front") {
    sampling.design_run_id = form.designRunId.trim() || null;
    sampling.candidates = form.candidates.split(/[,\s]+/).map((c) => c.trim()).filter(Boolean);
  }
  return {
    schema: "sim-batch/1.0", engine, kind: "batch", title: form.title, source_run_id: tpl.source_run_id,
    template: tpl.template, variables, sampling,
    budget: { max_points: Math.max(1, Math.trunc(num(form.maxPoints) ?? 50)), max_seconds: num(form.maxSeconds) },
    concurrency: engine === "fem" ? 1 : Math.min(4, Math.max(1, Math.trunc(num(form.concurrency) ?? 1))),
    // Fase 40: el FEM sólo arranca del vecino (x0 del CG / modos de LOBPCG); el resto de arranques es del CFD.
    warm_start: (form.initialization ?? (form.warmStart ? "neighbour" : "freestream")) === "neighbour",
    ...(engine === "cfd-native" && form.initialization ? { initialization: form.initialization } : {}),
  };
}

export function filterPoints(points: BatchPoint[], state: PointState | "all"): BatchPoint[] {
  return state === "all" ? points : points.filter((p) => p.state === state);
}

/** Segundos legibles: 42 s, 3 min 05 s, 2 h 07 min. */
export function duration(s: number | null | undefined): string {
  if (s === null || s === undefined || !Number.isFinite(s)) return "—";
  if (s < 60) return `${s.toFixed(s < 10 ? 1 : 0)} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, "0")} s`;
  return `${Math.floor(s / 3600)} h ${String(Math.round((s % 3600) / 60)).padStart(2, "0")} min`;
}

export const batchActive = (b: SimBatch | null | undefined) => b?.status === "queued" || b?.status === "running";
export const canResume = (b: SimBatch | null | undefined) =>
  !!b && !b.running && b.status !== "queued" && b.status !== "running" &&
  (["pending", "cancelled", "skipped_budget", "interrupted", "failed", "unconverged"] as PointState[]).some((s) => (b.progress.counts[s] ?? 0) > 0);

export function thetaText(theta: Record<string, number | string>, variables: BatchVariable[]): string {
  return variables.filter((v) => v.name in theta).map((v) => {
    const x = theta[v.name];
    return `${v.name} = ${typeof x === "number" ? Number(x.toPrecision(5)) : x}${v.unit && v.unit !== "1" ? ` ${v.unit}` : ""}`;
  }).join(" · ");
}
