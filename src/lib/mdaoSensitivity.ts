// Sensibilidades por adjunto desde la app (MDAO, MD-5 y MD-8): sobre qué se calculan, lanzar, seguir y leer el resultado.
// Espejo de `services/coupling/sensitivity_jobs.py`. Lecturas tolerantes (null) para el sondeo.

import { API_BASE } from "./api";
import { fetchWithAuth, getAccessToken } from "./auth";
import { errorText } from "./cfdNative";

const BASE = `${API_BASE}/api/mdao/sensitivity`;

export interface SensItem {
  id: string;
  /** Clave del nombre: `mdao.sens.fn.<kind>` o `mdao.sens.param.<kind>`. */
  kind: string;
  /** Lo que distingue a dos del mismo tipo: material, grupo cargado, caja, modo. */
  name: string | null;
  unit: string;
}

export interface SensFunction extends SensItem {
  value: number | null;
  /** Motivo por el que no se puede calcular. */
  blocked: string | null;
}

export interface SensParameter extends SensItem {
  /** Puntos de una caja de forma. */
  count?: number;
  blocked?: string | null;
}

export interface SensSource {
  id: string;
  kind: "coupled" | "static" | "modal";
  title: string | null;
  created_at: string | null;
  cfd_run_id: string | null;
  cfd_mesh_run_id: string | null;
  fem_run_id: string;
  fem_mesh_run_id: string | null;
  blocked: string | null;
  notes: { code: string; value?: number }[];
  batch: boolean;
  functions: SensFunction[];
  parameters: SensParameter[];
}

export interface SensRequest {
  source_id: string;
  functions: string[];
  parameters: string[];
  hold_lift: boolean;
}

export interface SensResultParameter extends SensItem {
  value: number | number[];
  points?: { position: number[]; direction: number[] }[];
}

export interface SensResultFunction extends SensItem {
  value: number;
  /** Máximo real de la corrida, si `value` es uno suavizado. */
  actual: number | null;
  residual: number | null;
  gradients: Record<string, number | number[]>;
}

export interface SensResult {
  functions: SensResultFunction[];
  parameters: SensResultParameter[];
  frozen: string[];
  hold_lift: boolean;
  seconds: number;
}

export type SensStatusName = "queued" | "running" | "done" | "cancelled" | "interrupted" | "error";

export interface SensJob {
  job_id: string;
  status: SensStatusName;
  title: string;
  created_at: string;
  started_at?: string;
  source: Omit<SensSource, "functions" | "parameters">;
  request: SensRequest;
  stage?: string | null;
  error: { code: string; message: string } | null;
  result?: SensResult;
}

export const isActive = (s: SensStatusName) => s === "queued" || s === "running";

// ── qué se propone ──────────────────────────────────────────────────────────

/** Funciones y parámetros de partida: lo que casi siempre se pregunta de ese resultado. */
export function defaults(source: SensSource | undefined): SensRequest {
  const pick = (items: (SensItem & { blocked?: string | null })[], kinds: string[]) => items.filter((x) => kinds.includes(x.kind) && !x.blocked).map((x) => x.id);
  if (!source) return { source_id: "", functions: [], parameters: [], hold_lift: false };
  const functions = source.kind === "coupled" ? ["cl", "cd", "stress"] : source.kind === "static" ? ["deflection", "stress"] : ["frequency"];
  return {
    source_id: source.id,
    functions: pick(source.functions, functions).slice(0, 3),
    parameters: pick(source.parameters, source.kind === "coupled" ? ["alpha", "young", "shape"] : ["young", "load", "air_load", "shape"]).slice(0, 8),
    hold_lift: false,
  };
}

/** El resultado desde el que se llegó a la pantalla, o el primero que sirva (los lazos van delante). */
export function suggestSource(sources: SensSource[], runId?: string, meshRunId?: string): SensSource | undefined {
  const usable = sources.filter((s) => !s.blocked);
  return (
    (runId ? usable.find((s) => s.cfd_run_id === runId || s.fem_run_id === runId) : undefined) ??
    (meshRunId ? usable.find((s) => s.cfd_mesh_run_id === meshRunId || s.fem_mesh_run_id === meshRunId) : undefined) ??
    usable[0]
  );
}

/** A CL fijo, el ángulo lo pone el CL: ni se elige el uno ni se mide el otro. */
export function holdLift(r: SensRequest, on: boolean): SensRequest {
  return on ? { ...r, hold_lift: true, functions: r.functions.filter((f) => f !== "cl"), parameters: r.parameters.filter((p) => p !== "alpha") } : { ...r, hold_lift: false };
}

// ── leer el resultado ───────────────────────────────────────────────────────

const FUNCTION_UNIT: Record<string, [number, string]> = { Pa: [1e6, "MPa"], m: [1e-3, "mm"], "1": [1, ""] };
const PARAM_UNIT: Record<string, [number, string]> = { alpha: [1, "°"], young: [1e9, "GPa"], pressure: [1e3, "kPa"], shape: [1e-3, "mm"], density: [1, "kg/m³"], gravity: [1, "m/s²"] };
/** Cambio con el que se lee cada derivada: `by` en su unidad SI, o `pct` de su valor. */
const STEP: Record<string, { by?: number; pct?: number }> = {
  alpha: { by: 1 }, mach: { by: 0.01 }, temperature: { by: 1 }, poisson: { by: 0.01 }, shape: { by: 1e-3 },
  pressure: { pct: 1 }, young: { pct: 1 }, density: { pct: 1 }, rpm: { pct: 1 }, load: { pct: 10 }, air_load: { pct: 10 }, gravity: { pct: 10 },
};
const isLoad = (kind: string) => kind === "load" || kind === "air_load";

export function number(v: number | null | undefined, digits = 3): string {
  if (typeof v !== "number" || !Number.isFinite(v)) return "—";
  const size = Math.abs(v);
  return size !== 0 && (size < 1e-3 || size >= 1e5) ? v.toExponential(digits - 1) : String(Number(v.toPrecision(digits)));
}

export const signed = (v: number, digits = 3) => (v > 0 ? "+" : "") + number(v, digits);

const withUnit = (text: string, unit: string) => (unit === "°" ? `${text}°` : unit ? `${text} ${unit}` : text);

export function functionValue(unit: string, value: number | null | undefined, digits = 4): string {
  const [factor, shown] = FUNCTION_UNIT[unit] ?? [1, unit];
  return typeof value === "number" ? withUnit(number(value / factor, digits), shown) : "—";
}

export interface SensRow {
  key: string;
  param: SensResultParameter;
  /** Punto de la caja de forma, o null si el parámetro es un número. */
  point: { index: number; position?: number[]; direction?: number[] } | null;
  value: string;
  derivative: string;
  /** Lo que cambia la función con el paso de lectura, ya en la unidad que se enseña; null si no cambia nada. */
  change: { text: string; percent: string | null } | null;
}

function row(fn: SensResultFunction, param: SensResultParameter, value: number, derivative: number, index: number | null): SensRow {
  const [ff, fu] = FUNCTION_UNIT[fn.unit] ?? [1, fn.unit];
  const load = isLoad(param.kind);
  // De una carga se deriva su factor: por 1 % de la carga se entiende, por «1 de factor» no.
  const [pf, pu] = load ? [value / 100, "%"] : (PARAM_UNIT[param.kind] ?? [1, param.unit === "1" ? "" : param.unit]);
  const step = STEP[param.kind];
  const change = derivative * (step?.by ?? (value * (step?.pct ?? 1)) / 100);
  return {
    key: index === null ? param.id : `${param.id}.${index}`,
    param,
    point: index === null ? null : { index, ...param.points?.[index] },
    value: load ? `× ${number(value)}` : withUnit(number(value / pf), pu),
    derivative: withUnit(signed((derivative * pf) / ff), pu ? `${fu}/${pu}` : fu),
    change: change === 0 ? null : { text: withUnit(signed(change / ff), fu), percent: fn.value ? signed((100 * change) / Math.abs(fn.value), 2) : null },
  };
}

/** Filas de la tabla: una por parámetro y, de cada caja de forma, los `max` puntos que más mueven la función. */
export function rows(fn: SensResultFunction, result: SensResult, max = 8): { rows: SensRow[]; hidden: number } {
  let hidden = 0;
  const out = result.parameters.flatMap((p) => {
    const d = fn.gradients[p.id];
    if (!Array.isArray(d)) return result.hold_lift && p.kind === "alpha" ? [] : [row(fn, p, p.value as number, d, null)];
    const order = d.map((_, i) => i).sort((a, b) => Math.abs(d[b]) - Math.abs(d[a]));
    hidden += Math.max(0, order.length - max);
    return order.slice(0, max).map((i) => row(fn, p, (p.value as number[])[i], d[i], i));
  });
  return { rows: out, hidden };
}

/** «x», «−z»… o las tres componentes si no va por un eje. */
export function directionName(d: number[] | undefined): string {
  if (!d) return "";
  const axis = d.findIndex((v) => Math.abs(Math.abs(v) - 1) < 1e-6);
  return axis < 0 ? `(${d.map((v) => number(v, 2)).join("; ")})` : `${d[axis] < 0 ? "−" : ""}${"xyz"[axis]}`;
}

/** Avisos del resultado: los de la partida, lo congelado y lo que depende de qué se pidió. */
export function resultNotes(job: SensJob): { code: string; value?: number }[] {
  const r = job.result;
  if (!r) return [];
  return [
    ...job.source.notes.filter((n) => n.code !== "low_convergence"), // ya pasó el filtro del cálculo
    ...r.frozen.map((code) => ({ code })),
    ...(r.parameters.some((p) => p.kind === "shape") ? [{ code: "mesh_fixed" }] : []),
    ...(r.functions.some((f) => f.kind === "stress") ? [{ code: "stress_smoothed" }] : []),
  ];
}

// ── API ─────────────────────────────────────────────────────────────────────

async function getJson<T>(url: string): Promise<T | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(url);
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export const getSensOptions = () => getJson<{ sources: SensSource[] }>(`${BASE}/options`);
export const listSensJobs = () => getJson<SensJob[]>(BASE);
export const getSensJob = (id: string) => getJson<SensJob>(`${BASE}/${encodeURIComponent(id)}`);

async function post(url: string, body?: unknown): Promise<SensJob> {
  const res = await fetchWithAuth(url, { method: "POST", ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new Error(errorText(data, `HTTP ${res.status}`));
  return data as SensJob;
}

export const startSens = (r: SensRequest) => post(BASE, r);
export const cancelSens = (id: string) => post(`${BASE}/${encodeURIComponent(id)}/cancel`);
