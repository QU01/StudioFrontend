import type { DesignRunResult } from "@/lib/designers";

export type WidgetType =
  | "PlotlyChart"
  | "MetricCard"
  | "DataTable"
  | "Markdown"
  // Widgets de comparación de design-runs (D-105, RQ-3.3-1) — multi-run.
  | "qoi_comparison_table"
  | "pareto_overlay"
  | "theta_delta";

/** Los 3 widgets que comparan ≥ 2 corridas de diseño (D-105). */
export const COMPARISON_WIDGET_TYPES: readonly WidgetType[] = [
  "qoi_comparison_table",
  "pareto_overlay",
  "theta_delta",
] as const;

export function isComparisonWidget(type: WidgetType): boolean {
  return (COMPARISON_WIDGET_TYPES as readonly string[]).includes(type);
}

/**
 * Config tipada de los widgets de comparación multi-run. Vive dentro de
 * `Widget.config` (Record<string, unknown>) — estos campos la documentan.
 * La selección exige ≥ 2 `run_ids`; la validación vive en WidgetConfigPanel.
 */
export interface ComparisonWidgetConfig {
  /** run_ids de las corridas de diseño seleccionadas (≥ 2 para comparar). */
  run_ids?: number[];
  /** QoIs a mostrar en la tabla comparativa (vacío = todas las disponibles). */
  qois?: string[];
  /** Eje X del overlay de Pareto (nombre de QoI). */
  x_axis?: string;
  /** Eje Y del overlay de Pareto (nombre de QoI). */
  y_axis?: string;
  title?: string;
  [k: string]: unknown;
}

export interface WidgetBinding {
  run_id: number | null;
  node_id: string;
  field_path: string;
}

export interface Widget {
  id: string;
  type: WidgetType;
  binding: WidgetBinding;
  config: Record<string, unknown>;
}

export interface LayoutItem {
  i: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DashboardDef {
  id?: number;
  name: string;
  project?: number | null;
  layout: LayoutItem[];
  widgets: Widget[];
}

export interface NodeResultMap {
  [nodeId: string]: Record<string, unknown>;
}

/**
 * Extrae el resultado de una corrida de DISEÑO (engine.run()) de una fila del
 * historial. Las corridas de diseño se persisten con el engine anidado en
 * `results.design_run` (ver designers.recordDesignRun). Devuelve undefined si la
 * fila es una corrida headless de Fase 1 (sin design_run) — degradación honesta.
 */
export function designRunOf(run: RunSummary): DesignRunResult | undefined {
  const dr = (run.results as Record<string, unknown> | undefined)?.["design_run"];
  return dr && typeof dr === "object" ? (dr as DesignRunResult) : undefined;
}

export interface RunSummary {
  id: number;
  pipeline: number | null;
  status: string;
  started_at: string | null;
  finished_at: string | null;
  results: NodeResultMap;
}
