// Estudios MDAO (interfaz manual): la lista común, los pasos de cada pregunta y lo que falta antes de lanzar.
// La lista es espejo de `services/coupling/studies.py`; el resto es lógica pura que prueba `scripts/harness/mdao-studies.mts`.

import { API_BASE } from "./api";
import { fetchWithAuth, getAccessToken } from "./auth";
import type { AeroJob, AeroOptions, AeroRequest } from "./aeroelastic";
import { canLaunch as canLaunchAero, solidsFor } from "./aeroelastic";
import type { SensJob, SensSource } from "./mdaoSensitivity";
import { canLaunch as canLaunchShape, type ShapeRequest, type ShapeStart } from "./mdaoShape";

export type StudyKind = "aero" | "sens" | "shape" | "scenario" | "system";
export type StudyState = "running" | "done" | "stopped" | "failed";

export interface StudyRow {
  kind: StudyKind;
  id: string;
  title: string | null;
  state: StudyState;
  raw_state: string;
  created_at: string;
  seconds: number | null;
  data: Record<string, unknown>;
}

export interface StudyList {
  studies: StudyRow[];
  /** Motores cuya lista no se pudo leer. */
  unread: StudyKind[];
}

export async function getStudies(): Promise<StudyList | null> {
  if (!getAccessToken()) return null;
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/mdao/studies`);
    return res.ok ? ((await res.json()) as StudyList) : null;
  } catch {
    return null;
  }
}

// ── cifras ──────────────────────────────────────────────────────────────────

export type Locale = "en" | "es";
const mark = (text: string, locale: Locale) => (locale === "es" ? text.replace(".", ",") : text);

export function num(v: unknown, digits: number, locale: Locale): string {
  return typeof v === "number" && Number.isFinite(v) ? mark(v.toFixed(digits).replace("-", "−"), locale) : "—";
}

export function percent(from: unknown, to: unknown, locale: Locale): string {
  if (typeof from !== "number" || typeof to !== "number" || from === 0) return "—";
  const p = ((to - from) / Math.abs(from)) * 100;
  // Un cambio pequeño no se redondea a cero: 0,00 % querría decir que no cambió nada.
  return `${p > 0 ? "+" : ""}${num(p, p !== 0 && Math.abs(p) < 0.1 ? 3 : Math.abs(p) < 10 ? 2 : 1, locale)} %`;
}

/** Duración en palabras cortas; por debajo de un minuto, en segundos. */
export function duration(seconds: number | null | undefined, locale: Locale): string {
  if (typeof seconds !== "number" || !Number.isFinite(seconds)) return "—";
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  if (minutes >= 600) return `${Math.round(minutes / 60)} h`;
  return minutes % 60 ? `${num(minutes / 60, 1, locale)} h` : `${minutes / 60} h`;
}

// ── pasos ───────────────────────────────────────────────────────────────────

export type StepId = "model" | "problem" | "coupling" | "method" | "review" | "run" | "result";
/** Acoplar no tiene nada que optimizar: ni problema ni método. */
export const STEPS: Record<"aero" | "shape", StepId[]> = {
  aero: ["model", "coupling", "review", "run", "result"],
  shape: ["model", "problem", "coupling", "method", "review", "run", "result"],
};

export const around = (kind: "aero" | "shape", step: StepId) => {
  const all = STEPS[kind], i = all.indexOf(step);
  return { index: i, prev: all[i - 1] ?? null, next: all[i + 1] ?? null };
};

export interface Check {
  id: "pair" | "fixed" | "start" | "stress" | "problem" | "free" | "order";
  /** `warn` deja lanzar; `stop`, no. */
  level: "ok" | "warn" | "stop";
}

export function aeroChecks(req: AeroRequest, options: AeroOptions, busy: boolean): Check[] {
  const fluid = options.fluids.find((f) => f.run_id === req.cfd_run_id);
  const pair = solidsFor(fluid, options.solids).find((p) => p.solid.run_id === req.fem_mesh_run_id);
  return [
    { id: "pair", level: !fluid || !pair ? "stop" : pair.same ? "ok" : "warn" },
    { id: "fixed", level: canLaunchAero(req) ? "ok" : "stop" },
    { id: "order", level: req.order === 1 ? "warn" : "ok" },
    { id: "free", level: busy ? "stop" : "ok" },
  ];
}

export function shapeChecks(req: ShapeRequest, start: ShapeStart | undefined, busy: boolean): Check[] {
  return [
    { id: "start", level: start ? "ok" : "stop" },
    { id: "problem", level: canLaunchShape(req) ? "ok" : "stop" },
    { id: "order", level: start?.order === 1 ? "warn" : "ok" },
    // Un límite de tensión lejano no guía la búsqueda: con objetivo de resistencia sólo se comprueba.
    { id: "stress", level: req.stress === "yield" && (start?.min_safety_factor ?? 0) > 3 ? "warn" : "ok" },
    { id: "free", level: busy ? "stop" : "ok" },
  ];
}

export const canStart = (checks: Check[]) => checks.every((c) => c.level !== "stop");

/** Segundos por magnitud del último cálculo de sensibilidades que terminó: el tiempo real en este equipo, o null. */
export function gradientSeconds(rows: StudyRow[]): number | null {
  const done = rows.find((r) => r.kind === "sens" && r.state === "done" && r.seconds && Number(r.data.functions) > 0);
  return done ? done.seconds! / Number(done.data.functions) : null;
}

/** Puntos de la caja que se ofrecen: pocos, normales y muchos. */
export const POINT_PRESETS: [number, number, number][] = [[2, 3, 2], [2, 5, 2], [3, 4, 3]];

/** Cuánto del cierre del lazo lleva cada vuelta, 0–1 en escala logarítmica. */
export function closing(residual: number, tolerance: number): number {
  if (!(residual > 0)) return 1;
  return Math.min(1, Math.max(0, Math.log(residual) / Math.log(tolerance)));
}

// ── sensibilidades en tabla ─────────────────────────────────────────────────

/** Trabajo terminado más reciente que tiene esa casilla (sin CL fijo: esas derivadas son otra cosa). */
export function cellJob(jobs: SensJob[], source: string, fn: string, param: string): SensJob | null {
  return jobs.find((j) => j.request.source_id === source && !j.request.hold_lift && j.result && param in (j.result.functions.find((f) => f.id === fn)?.gradients ?? {})) ?? null;
}

/** Columnas de la tabla: lo que se deriva con un solo número. Las cajas de forma tienen su cálculo a medida. */
export const columns = (source: SensSource) => source.parameters.filter((p) => p.count === undefined && !p.blocked);

// ── informe ─────────────────────────────────────────────────────────────────

/** Tabla Markdown; una barra dentro de una celda la rompería. */
export function markdown(title: string, facts: [string, string][], table: { head: string[]; rows: string[][] }, notes: string[]): string {
  const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");
  const line = (cells: string[]) => `| ${cells.map(cell).join(" | ")} |`;
  return [`# ${title}`, "", ...facts.map(([k, v]) => `- **${k}:** ${v}`), "", line(table.head), line(table.head.map(() => "---")), ...table.rows.map(line), "", ...notes.map((n) => `> ${cell(n)}`), ""].join("\n");
}

export const lastLap = (job: AeroJob) => job.laps.at(-1) ?? null;
