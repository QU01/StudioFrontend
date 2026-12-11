/**
 * Helpers compartidos por los 3 widgets de comparación multi-run (D-105), portados
 * de `WidgetRenderer.tsx` pero leyendo de `data_snapshot.runs` en vez de la API.
 */
import { designRunOf, type DataSnapshot, type DesignRunLite, type ParetoCandidate, type RunSummary } from "../types";

export interface RunColumn {
  id: number;
  dr: DesignRunLite;
  candidate: ParetoCandidate | null;
}

/** Candidato recomendado de una corrida (o null si el engine retuvo "No sé"). */
export function recommendedOf(dr: DesignRunLite): ParetoCandidate | null {
  const idx = dr.recommended;
  if (idx == null || idx < 0) return null;
  return dr.pareto_front?.[idx] ?? null;
}

export function numOf(c: ParetoCandidate | null | undefined, name: string): number {
  if (!c) return NaN;
  const v = c[name];
  return typeof v === "number" ? v : NaN;
}

export function fmtNum(v: number): string {
  if (!Number.isFinite(v)) return "—";
  return v.toLocaleString(undefined, { maximumSignificantDigits: 4 });
}

/** σ CALIBRADA por candidato (D-75); fallback honesto a la cruda pre-Fase-3. */
export function sigmaOf(c: ParetoCandidate | null): { value: number; calibrated: boolean } | null {
  if (!c) return null;
  if (typeof c.sigma_calibrated === "number" && Number.isFinite(c.sigma_calibrated)) {
    return { value: c.sigma_calibrated, calibrated: true };
  }
  if (typeof c.sigma === "number" && Number.isFinite(c.sigma)) {
    return { value: c.sigma, calibrated: false };
  }
  return null;
}

export function toColumns(runs: RunSummary[]): RunColumn[] {
  const cols: RunColumn[] = [];
  for (const r of runs) {
    const dr = designRunOf(r);
    if (!dr || !Array.isArray(dr.pareto_front)) continue;
    cols.push({ id: r.id, dr, candidate: recommendedOf(dr) });
  }
  return cols;
}

/**
 * Corridas del snapshot en el orden de `config.run_ids` (si existe); las que no estén
 * en el snapshot se omiten. Sin `run_ids` se usan todas las del snapshot por id.
 */
export function snapshotRuns(snapshot: DataSnapshot | undefined, config: Record<string, unknown>): RunSummary[] {
  const runsMap = snapshot?.runs && typeof snapshot.runs === "object" ? snapshot.runs : {};
  const requested = Array.isArray(config.run_ids) ? (config.run_ids as unknown[]) : [];
  const ids =
    requested.length > 0
      ? requested.map((x) => String(x))
      : Object.keys(runsMap).sort((a, b) => Number(a) - Number(b));
  const out: RunSummary[] = [];
  for (const id of ids) {
    const run = runsMap[id];
    if (run && typeof run === "object") {
      out.push({ ...run, id: typeof run.id === "number" ? run.id : Number(id) });
    }
  }
  return out;
}

export function allQoisOf(cols: RunColumn[]): string[] {
  const set = new Set<string>();
  for (const c of cols) for (const q of c.dr.qoi_names ?? []) set.add(q);
  return [...set];
}

export const EMPTY_COMPARISON = {
  es: "Este widget necesita al menos dos corridas de diseño en el snapshot.",
  en: "This widget needs at least two design runs in the snapshot.",
};

export const TABLE_CLASS = "w-full border-collapse font-mono text-[11px] tabular-nums";
export const TH_CLASS = "whitespace-nowrap border-b border-white/10 bg-quasar-surface px-2 py-1 font-semibold";
export const TD_CLASS = "whitespace-nowrap px-2 py-1";
