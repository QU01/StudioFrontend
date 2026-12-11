// Criterios de aceptación del usuario sobre los resultados FEM, y su veredicto.
//
// PENDIENTE DE BACKEND: el contrato `fem-solve/1.0` (`services/fem/contract.py`) es estricto
// (`extra="forbid"`), así que los criterios NO viajan en la petición ni en el caso guardado: se
// guardan sólo en este navegador (localStorage), ligados al `case_id` del caso guardado o, si es
// un borrador, a la malla. Cuando el contrato admita un bloque `acceptance`, bastará con leer y
// escribir `FemCriterion[]` ahí en lugar de en `loadCriteria` / `saveCriteria`.
//
// La evaluación es pura: criterios + informe ⇒ filas con el valor medido y CUMPLE / NO CUMPLE.

import { useSyncExternalStore } from "react";
import type { FemAnalysisType, FemReport } from "./fem";

export type CriterionMetric = "min_safety_factor" | "max_displacement_mm" | "max_von_mises_mpa" | "first_frequency_hz" | "max_temperature_c"
  | "first_load_factor" | "min_operating_separation_pct";
export type CriterionOp = ">=" | "<=";

export interface FemCriterion {
  id: string;
  metric: CriterionMetric;
  op: CriterionOp;
  limit: number;
}

export type CriterionStatus = "pass" | "fail" | "na";

export interface CriterionResult {
  criterion: FemCriterion;
  /** Valor medido en las unidades del criterio (∞ si el factor de seguridad no tiene cota). */
  value: number | null;
  status: CriterionStatus;
  /** Factor de seguridad evaluado sólo sobre una parte de los cuerpos. */
  partial: boolean;
}

export type Verdict = "pass" | "fail" | "incomplete" | "none";

/** Qué análisis admite cada métrica y su desigualdad natural. */
export const METRICS: Record<CriterionMetric, { kind: FemAnalysisType; op: CriterionOp; unit: string }> = {
  min_safety_factor: { kind: "static", op: ">=", unit: "" },
  max_displacement_mm: { kind: "static", op: "<=", unit: "mm" },
  max_von_mises_mpa: { kind: "static", op: "<=", unit: "MPa" },
  first_frequency_hz: { kind: "modal", op: ">=", unit: "Hz" },
  max_temperature_c: { kind: "thermal", op: "<=", unit: "°C" },
  /** Pandeo: primer factor de carga λ₁ sobre la carga de referencia (≥ 1 = no pandea con ella). */
  first_load_factor: { kind: "buckling", op: ">=", unit: "" },
  /** Campbell: separación mínima (%) entre la frecuencia de cada modo y su orden más cercano a la rpm de operación. */
  min_operating_separation_pct: { kind: "campbell", op: ">=", unit: "%" },
};

export const METRIC_ORDER: CriterionMetric[] = ["min_safety_factor", "max_displacement_mm", "max_von_mises_mpa", "first_frequency_hz", "max_temperature_c",
  "first_load_factor", "min_operating_separation_pct"];

export function newCriterion(metric: CriterionMetric, limit: number): FemCriterion {
  return { id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, metric, op: METRICS[metric].op, limit };
}

/** Valor medido de una métrica, o null si el informe no lo tiene (otro tipo de análisis o no evaluable). */
export function measure(metric: CriterionMetric, report: FemReport): { value: number | null; partial: boolean } {
  const r = report.results;
  if (METRICS[metric].kind !== report.kind) return { value: null, partial: false };
  switch (metric) {
    case "min_safety_factor":
      if (r.safety_unbounded) return { value: Infinity, partial: false };
      return { value: r.min_safety_factor ?? null, partial: r.safety_coverage?.complete === false };
    case "max_displacement_mm":
      return { value: r.max_displacement ? r.max_displacement.value * 1e3 : null, partial: false };
    case "max_von_mises_mpa":
      return { value: r.max_von_mises ? r.max_von_mises.value / 1e6 : null, partial: false };
    case "first_frequency_hz": {
      const f = r.modes?.[0]?.frequency_hz;
      return { value: f ?? null, partial: false };
    }
    case "max_temperature_c":
      return { value: r.max_temperature?.value ?? null, partial: false };
    case "first_load_factor":
      return { value: r.buckling?.first_load_factor ?? r.modes?.[0]?.load_factor ?? null, partial: false };
    case "min_operating_separation_pct": {
      const seps = (r.campbell?.operating_point ?? []).map((p) => Math.abs(p.separation_pct)).filter(Number.isFinite);
      return { value: seps.length ? Math.min(...seps) : null, partial: false };
    }
  }
}

export function evaluateCriteria(criteria: FemCriterion[], report: FemReport): CriterionResult[] {
  return criteria.map((criterion) => {
    const { value, partial } = measure(criterion.metric, report);
    if (value === null || Number.isNaN(value)) return { criterion, value: null, status: "na", partial };
    const ok = criterion.op === ">=" ? value >= criterion.limit : value <= criterion.limit;
    return { criterion, value, status: ok ? "pass" : "fail", partial };
  });
}

/** NO CUMPLE si alguno falla; CUMPLE si todos pasan; «incompleto» si alguno no se pudo evaluar. */
export function verdictOf(results: CriterionResult[]): Verdict {
  if (!results.length) return "none";
  if (results.some((r) => r.status === "fail")) return "fail";
  if (results.some((r) => r.status === "na")) return "incomplete";
  return "pass";
}

// ── Persistencia local ────────────────────────────────────────────────────────

const STORAGE_KEY = "quasar.fem.criteria.v1";

export const criteriaKey = (caseId: string | null | undefined, meshRunId: string | null | undefined): string | null =>
  caseId ? `case:${caseId}` : meshRunId ? `mesh:${meshRunId}` : null;

function sanitize(raw: unknown): FemCriterion[] {
  if (!Array.isArray(raw)) return [];
  const out: FemCriterion[] = [];
  for (const c of raw as Partial<FemCriterion>[]) {
    if (!c || typeof c.id !== "string" || !c.metric || !(c.metric in METRICS) || typeof c.limit !== "number" || !Number.isFinite(c.limit)) continue;
    out.push({ id: c.id, metric: c.metric, op: METRICS[c.metric].op, limit: c.limit });
  }
  return out;
}

type Store = Record<string, FemCriterion[]>;
const EMPTY: Store = {};
let cache: { raw: string | null; value: Store } = { raw: null, value: EMPTY };
const listeners = new Set<() => void>();

/** Sin almacenamiento utilizable (modo privado, bloqueado): los cambios viven sólo en memoria. */
let memoryOnly = false;

function readStore(): Store {
  if (memoryOnly) return cache.value;
  let raw: string | null = null;
  try { raw = typeof localStorage === "undefined" ? null : localStorage.getItem(STORAGE_KEY); } catch { raw = null; }
  if (raw === cache.raw) return cache.value;
  let value: Store = EMPTY;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      value = Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, sanitize(v)]));
    } catch { value = EMPTY; }
  }
  cache = { raw, value };
  return value;
}

function writeStore(next: Store) {
  const raw = JSON.stringify(next);
  try { localStorage.setItem(STORAGE_KEY, raw); memoryOnly = false; } catch { memoryOnly = true; }
  cache = { raw, value: next };
  listeners.forEach((l) => l());
}

export function loadCriteria(key: string | null): FemCriterion[] {
  return key ? readStore()[key] ?? [] : [];
}

export function saveCriteria(key: string | null, criteria: FemCriterion[]) {
  if (!key) return;
  const next = { ...readStore() };
  if (criteria.length) next[key] = criteria;
  else delete next[key];
  writeStore(next);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => { if (e.key === STORAGE_KEY) listener(); };
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

const NONE: FemCriterion[] = [];

/** Criterios del caso (o del borrador de la malla) y su setter; `[]` en el servidor. */
export function useFemCriteria(key: string | null): [FemCriterion[], (next: FemCriterion[]) => void] {
  const store = useSyncExternalStore(subscribe, readStore, () => EMPTY);
  return [key ? store[key] ?? NONE : NONE, (next) => saveCriteria(key, next)];
}
