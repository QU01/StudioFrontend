// Forma por gradiente desde la app (MDAO, MD-9): de qué lazo partir, qué se mueve, lanzar, seguir y parar.
// Espejo de `services/coupling/shape_opt_jobs.py`. Lecturas tolerantes (null) para el sondeo.

import { API_BASE } from "./api";
import { fetchWithAuth, getAccessToken } from "./auth";
import { errorText } from "./cfdNative";

const BASE = `${API_BASE}/api/mdao/shape`;

export type ShapeAxis = "x" | "y" | "z";

export interface ShapeStart {
  job_id: string;
  title: string;
  created_at: string;
  cl: number | null;
  cd: number | null;
  /** null: el material no tiene límite elástico y no se puede pedir margen ≥ 0. */
  min_safety_factor: number | null;
  order: 1 | 2;
  size_m: number;
  up: ShapeAxis;
  /** Vueltas que se estiman para cerrar el lazo a la tolerancia del gradiente. */
  laps: number;
  lap_seconds: number;
}

export interface ShapeRequest {
  title: string;
  start_job_id: string;
  objective: "cd" | "mass";
  stress: "keep" | "yield";
  max_move_mm: number;
  steps: number;
  points: [number, number, number];
  direction: ShapeAxis;
}

export type ShapeVerdict = "start" | "checking" | "best" | "valid" | "violates" | "rejected" | "failed";
export type ShapeStatusName = "queued" | "running" | "done" | "cancelled" | "interrupted" | "error";

export interface ShapePoint {
  k: number;
  verdict: ShapeVerdict;
  /** Sólo en los que fallaron; entonces no hay cifras. */
  error?: string;
  q?: number;
  cl?: number;
  cd?: number;
  mass?: number;
  max_von_mises?: number;
  margin?: number | null;
  max_displacement_m?: number;
  violation: number | null;
  cfd_run_id?: string;
  fem_run_id?: string;
}

export interface ShapeJobSummary {
  job_id: string;
  status: ShapeStatusName;
  title: string;
  created_at: string;
  request: ShapeRequest;
}

export interface ShapeJob extends ShapeJobSummary {
  points: ShapePoint[];
  current: { step: number; phase: "preparing" | "loop" | "adjoint"; run_id?: string; lap?: number; iteration?: number | null; drop_orders?: number | null; function?: string } | null;
  runs: number;
  notes: string[];
  meshes: { cfd: string; fem: string | null } | null;
  final: { outcome: "improved" | "no_improvement" | "infeasible"; best: number | null; stop: string | null } | null;
  error: { code: string; stage?: string; message: string } | null;
}

export const isActive = (s: ShapeStatusName) => s === "queued" || s === "running";

/** Dos cifras: basta para una propuesta de recorrido. */
const tidy = (v: number) => Number(v.toPrecision(2));

/** Lo que cambia al elegir otra partida: el eje de la sustentación, un recorrido prudente y una tensión que se pueda pedir. */
export function startDefaults(start: ShapeStart | undefined, stress: ShapeRequest["stress"]): Pick<ShapeRequest, "start_job_id" | "direction" | "max_move_mm" | "stress"> {
  return {
    start_job_id: start?.job_id ?? "",
    direction: start?.up ?? "z",
    max_move_mm: start ? tidy(start.size_m * 1000 * 0.003) : 1,
    stress: start?.min_safety_factor == null ? "keep" : stress,
  };
}

/** De entrada, tensión hasta el límite elástico: suele quedar lejos, así que no frena la forma ni gasta su gradiente. */
export function suggest(starts: ShapeStart[], title: string): ShapeRequest {
  return { title, objective: "cd", steps: 5, points: [2, 3, 2], ...startDefaults(starts[0], "yield") };
}

export function canLaunch(r: ShapeRequest): boolean {
  const whole = (n: number, max: number) => Number.isInteger(n) && n >= 1 && n <= max;
  return !!r.title.trim() && !!r.start_job_id && r.max_move_mm > 0 && r.max_move_mm <= 1000 && whole(r.steps, 30) && r.points.every((n) => whole(n, 6)) && variables(r) <= 100;
}

export const variables = (r: ShapeRequest) => r.points.reduce((a, b) => a * b, 1);

/** Lo que se gastará: la partida y cada paso son un lazo entero. El tiempo es un suelo: la convergencia es más estricta y faltan los adjuntos. */
export function estimate(start: ShapeStart | undefined, r: ShapeRequest): { cfd: number; fem: number; adjoints: number; minutes: number } | null {
  if (!start || !Number.isInteger(r.steps) || r.steps < 1) return null;
  const loops = r.steps + 1;
  return { cfd: loops * start.laps, fem: loops, adjoints: r.steps * 3, minutes: Math.ceil((loops * start.laps * start.lap_seconds) / 60) };
}

export function progress(job: ShapeJob): number {
  if (job.status === "done") return 1;
  return Math.min(0.97, job.points.length / (job.request.steps + 1));
}

/** Cambio relativo (%) respecto de la partida, o null si no se puede comparar. */
export function change(from: number | null | undefined, to: number | null | undefined): number | null {
  return from == null || to == null || from === 0 ? null : ((to - from) / Math.abs(from)) * 100;
}

export interface PlotPoint {
  k: number;
  x: number;
  y: number;
  value: number;
  verdict: ShapeVerdict;
}

/** Puntos de la gráfica en una caja `width × height`, y la línea en escalera del mejor diseño que cumple hasta cada paso. */
export function plot(points: ShapePoint[], width: number, height: number): { dots: PlotPoint[]; best: string; min: number; max: number } | null {
  const known = points.filter((p) => typeof p.q === "number" && Number.isFinite(p.q));
  if (known.length < 2) return null;
  const values = known.map((p) => p.q as number);
  const [min, max] = [Math.min(...values), Math.max(...values)];
  const span = max - min || Math.abs(max) || 1;
  const last = points[points.length - 1].k;
  const x = (k: number) => (k / last) * width;
  const y = (v: number) => (max === min ? height / 2 : ((max - v) / span) * height);
  const dots = known.map((p) => ({ k: p.k, x: x(p.k), y: y(p.q as number), value: p.q as number, verdict: p.verdict }));
  const good = dots.filter((d) => d.verdict === "start" || d.verdict === "best");
  const best = good.map((d, i) => (i ? `H${d.x}V${d.y}` : `M${d.x},${d.y}`)).join("") + (good.length ? `H${width}` : "");
  return { dots, best, min, max };
}

async function getJson<T>(url: string): Promise<T | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(url);
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export const getShapeOptions = () => getJson<{ starts: ShapeStart[] }>(`${BASE}/options`);
export const listShapeJobs = () => getJson<ShapeJobSummary[]>(BASE);
export const getShapeJob = (id: string) => getJson<ShapeJob>(`${BASE}/${encodeURIComponent(id)}`);

async function post(url: string, body?: unknown): Promise<ShapeJob> {
  const res = await fetchWithAuth(url, { method: "POST", ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new Error(errorText(data, `HTTP ${res.status}`));
  return data as ShapeJob;
}

export const startShape = (r: ShapeRequest) => post(BASE, r);
export const cancelShape = (id: string) => post(`${BASE}/${encodeURIComponent(id)}/cancel`);
