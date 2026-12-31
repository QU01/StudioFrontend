// Lógica pura de las exploraciones de un sistema (MD-4): leer el problema, distinguir un punto sin dato de uno
// que incumple, y sacar de las evaluaciones lo que pintan el panel y la tarjeta de QUO. Sin React ni i18n.

import type {
  ExplorationDetail,
  ExplorationEvaluation,
  ExplorationObjective,
  ExplorationProblem,
  ExplorationStatus,
  ExplorationTarget,
  ExplorationVariable,
} from "./systemsTypes";

type Rec = Record<string, unknown>;

export const asRec = (v: unknown): Rec | null =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : null;
export const asText = (v: unknown): string => (typeof v === "string" ? v : "");
export const asNum = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Cifras significativas: un consumo específico de 2e-5 no puede salir como «0». */
export function formatSig(value: number | null | undefined, locale: "es" | "en", digits = 5): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const scientific = abs !== 0 && (abs < 1e-3 || abs >= 1e7);
  return new Intl.NumberFormat(locale === "es" ? "es-ES" : "en-US", {
    maximumSignificantDigits: digits,
    ...(scientific ? { notation: "scientific" as const } : {}),
  }).format(value);
}

/** « K» detrás de un número; nada si la magnitud no tiene dimensión (`1`). */
export const unitSuffix = (unit: string): string => (unit === "1" ? "" : ` ${unit}`);

// ── Problema ─────────────────────────────────────────────────────────────────

export function readObjectives(raw: unknown): ExplorationObjective[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out: ExplorationObjective[] = [];
  for (const item of raw) {
    const o = asRec(item);
    if (!o || !asText(o.qoi) || (o.direccion !== "min" && o.direccion !== "max")) return null;
    out.push({ qoi: asText(o.qoi), direccion: o.direccion });
  }
  return out;
}

function readTarget(raw: unknown): ExplorationTarget | null {
  const d = asRec(raw);
  if (d && asText(d.parametro)) return { parametro: asText(d.parametro) };
  if (d && asText(d.hoja) && asText(d.entrada)) return { hoja: asText(d.hoja), entrada: asText(d.entrada) };
  return null;
}

export function targetText(t: (path: string, vars?: Record<string, string>) => string, d: ExplorationTarget): string {
  return "parametro" in d ? t("exploration.problem.parameter", { name: d.parametro }) : `${d.hoja}.${d.entrada}`;
}

export function readVariables(raw: unknown): ExplorationVariable[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out: ExplorationVariable[] = [];
  for (const item of raw) {
    const v = asRec(item);
    const min = asNum(v?.min), max = asNum(v?.max);
    if (!v || !asText(v.nombre) || !asText(v.unidad) || min === null || max === null || min >= max) return null;
    if (!Array.isArray(v.destinos) || v.destinos.length === 0) return null;
    const destinos = v.destinos.map(readTarget);
    if (destinos.some((d) => d === null)) return null;
    out.push({ nombre: asText(v.nombre), unidad: asText(v.unidad), min, max, inicial: asNum(v.inicial), destinos: destinos as ExplorationTarget[] });
  }
  return out;
}

export function readProblem(raw: unknown): ExplorationProblem | null {
  const p = asRec(raw);
  const objetivos = readObjectives(p?.objetivos), variables = readVariables(p?.variables);
  if (!p || !objetivos || !variables) return null;
  if (p.multipunto === undefined || p.multipunto === null) return { objetivos, variables };
  const m = asRec(p.multipunto), pesos = asRec(m?.pesos);
  if (!m || !pesos || (m.agregado !== "ponderado" && m.agregado !== "peor_caso")) return null;
  if (Object.values(pesos).some((w) => asNum(w) === null)) return null;
  return { objetivos, variables, multipunto: { agregado: m.agregado, pesos: pesos as Record<string, number> } };
}

export type DeclaredProblem = { kind: "absent" } | { kind: "unreadable" } | { kind: "ok"; problem: ExplorationProblem };

/** El problema de `metadatos.optimizacion`; un bloque que no se lee no es lo mismo que no tenerlo. */
export function declaredProblem(spec: { metadatos?: Rec | null }): DeclaredProblem {
  const raw = spec.metadatos?.optimizacion;
  if (raw === undefined || raw === null) return { kind: "absent" };
  const problem = readProblem(raw);
  return problem ? { kind: "ok", problem } : { kind: "unreadable" };
}

// ── Evaluaciones ─────────────────────────────────────────────────────────────

export type PointKind = "cumple" | "incumple" | "sin_dato";

/** Primero el estado: un punto sin dato también trae `factible: false` y no por eso incumple. */
export function pointKind(r: Pick<ExplorationEvaluation, "estado" | "factible">): PointKind {
  if (r.estado !== "dato") return "sin_dato";
  return r.factible ? "cumple" : "incumple";
}

export function countKinds(rows: readonly ExplorationEvaluation[]): Record<PointKind, number> {
  const out = { cumple: 0, incumple: 0, sin_dato: 0 };
  for (const r of rows) out[pointKind(r)] += 1;
  return out;
}

/** Requisitos que incumple, de peor a mejor (`g` = −margen). */
export function violations(g: Record<string, number>): [string, number][] {
  return Object.entries(g).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
}

/** Requisitos que cumple con menos de un 1 % de margen: los que frenan la mejora. */
export function atLimit(g: Record<string, number>): string[] {
  return Object.entries(g).filter(([, v]) => v <= 0 && v > -0.01).map(([id]) => id);
}

/** Mismo punto por sus variables: `n` cambia al reanudar. */
export function sameX(a: Record<string, number>, b: Record<string, number>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}

/** Mejor valor acumulado tras cada evaluación, contando sólo puntos que cumplen; `null` hasta el primero. */
export function bestSoFar(rows: readonly ExplorationEvaluation[], o: ExplorationObjective): { n: number; best: number | null }[] {
  let best: number | null = null;
  return rows.map((r) => {
    const v = r.objetivos[o.qoi];
    if (pointKind(r) === "cumple" && (best === null || (o.direccion === "min" ? v < best : v > best))) best = v;
    return { n: r.n, best };
  });
}

/** Puntos que cumplen y que ningún otro que cumpla domina. */
export function front(rows: readonly ExplorationEvaluation[], objectives: readonly ExplorationObjective[]): ExplorationEvaluation[] {
  const ok = rows.filter((r) => pointKind(r) === "cumple");
  const cost = (r: ExplorationEvaluation) => objectives.map((o) => (o.direccion === "min" ? 1 : -1) * r.objetivos[o.qoi]);
  const costs = ok.map(cost);
  return ok.filter((_, i) =>
    !costs.some((c, j) => j !== i && c.every((v, k) => v <= costs[i][k]) && c.some((v, k) => v < costs[i][k])));
}

/** Mejora relativa frente a la partida, positiva si es mejor; `null` si no se puede medir. */
export function improvement(ref: number | null | undefined, final: number, direction: "min" | "max"): number | null {
  if (ref === null || ref === undefined || !Number.isFinite(ref) || ref === 0) return null;
  return (direction === "min" ? ref - final : final - ref) / Math.abs(ref);
}

// ── Exploración ──────────────────────────────────────────────────────────────

export function isActiveExploration(estado: unknown): boolean {
  return estado === "en_cola" || estado === "en_marcha";
}

/** Sólo una parada antes de tiempo se reanuda, y no si el plan aprobado ya no era el vigente. */
export function canResume(st: Pick<ExplorationStatus, "estado" | "causa">): boolean {
  return (st.estado === "interrumpida" || st.estado === "cancelada") && st.causa !== "plan_obsoleto_en_cola";
}

export interface ComparedPoint {
  x: Record<string, number>;
  objetivos: Record<string, number>;
  g: Record<string, number>;
}

export interface Outcome {
  reference: ComparedPoint | null;
  best: ComparedPoint | null;
  /** Con bundle, el recomendado sellado; sin él, lo mejor hasta ahora. */
  sealed: boolean;
  /** El mejor es la propia partida. */
  unchanged: boolean;
}

/** El mejor del frente: con un objetivo, el primero; con varios, el más cercano al ideal (`_best` del backend). */
export function bestOf(rows: readonly ExplorationEvaluation[], objectives: readonly ExplorationObjective[]): ExplorationEvaluation | null {
  const candidates = front(rows, objectives);
  const distance = candidates.map(() => 0);
  for (const o of objectives) {
    const values = candidates.map((r) => (o.direccion === "min" ? 1 : -1) * r.objetivos[o.qoi]);
    const lo = values.reduce((m, v) => Math.min(m, v), Infinity);
    const span = values.reduce((m, v) => Math.max(m, v), -Infinity) - lo || 1;
    values.forEach((v, i) => { distance[i] += ((v - lo) / span) ** 2; });
  }
  let best = -1;
  distance.forEach((v, i) => { if (best < 0 || v < distance[best]) best = i; });
  return candidates[best] ?? null;
}

/**
 * Partida y mejor diseño: del bundle si está sellado y, si no, de las evaluaciones. La `ronda` del estado no sirve
 * mientras corre: no existe hasta acabar el muestreo inicial y luego va una ronda por detrás de las filas.
 */
export function outcomeOf(d: ExplorationDetail, objectives: readonly ExplorationObjective[]): Outcome {
  let reference: ComparedPoint | null;
  let best: ComparedPoint | null;
  if (d.bundle) {
    ({ referencia: reference, mejor: best } = d.bundle);
  } else {
    const first = d.evaluaciones[0];
    reference = first?.estado === "dato" ? first : null;
    best = bestOf(d.evaluaciones, objectives);
  }
  return { reference, best, sealed: d.bundle !== null, unchanged: Boolean(reference && best && sameX(reference.x, best.x)) };
}
