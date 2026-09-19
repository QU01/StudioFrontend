import type { DesignRunResult } from "@/lib/designers";

export type WidgetType =
  | "PlotlyChart"
  | "MetricCard"
  | "DataTable"
  | "Markdown"
  // Widgets de comparación de design-runs (D-105, RQ-3.3-1) — multi-run.
  | "qoi_comparison_table"
  | "pareto_overlay"
  | "theta_delta"
  // Artefacto parametrizable en JavaScript/Three.js (260913-dqw, DW-1) — lo escribe el
  // ingeniero en el editor o lo propone QUO con `propose_dashboard_widget`.
  | "CustomJS";

// ── Widget CustomJS (260913-dqw) ─────────────────────────────────────────────
// Espejo del contrato de backend/app/services/dashboard_artifacts.py: mismos tipos de
// parámetro y misma forma de config. Todo vive en `Widget.config` (JSONField en Django),
// así que no hay migración.

export type ParamType = "number" | "range" | "boolean" | "string" | "select" | "color";

export const PARAM_TYPES: readonly ParamType[] = ["number", "range", "boolean", "string", "select", "color"] as const;

export interface ParamSpec {
  /** Identificador JS (es la clave en `api.params`). */
  name: string;
  type: ParamType;
  label?: string;
  description?: string;
  default?: unknown;
  min?: number;
  max?: number;
  step?: number;
  options?: Array<string | number>;
}

export interface CustomJsWidgetConfig {
  title?: string;
  description?: string;
  /** Cuerpo de `function (api) { ... }`; puede devolver `{ update, dispose }`. */
  code: string;
  params: ParamSpec[];
  /** Valores actuales de los parámetros (los controles del panel escriben aquí). */
  values: Record<string, unknown>;
  /** Quién lo escribió: propuesta de QUO (inerte hasta que el humano la añade) o a mano. */
  source?: "quo" | "user";
  version?: number;
  [k: string]: unknown;
}

/** Lee la config tipada de un widget CustomJS con defaults seguros. */
export function customJsConfigOf(config: Record<string, unknown>): CustomJsWidgetConfig {
  const params = Array.isArray(config.params) ? (config.params as ParamSpec[]) : [];
  const values =
    config.values && typeof config.values === "object" ? (config.values as Record<string, unknown>) : {};
  return {
    ...config,
    code: typeof config.code === "string" ? config.code : "",
    params,
    values,
    source: config.source === "quo" ? "quo" : "user",
  };
}

/** Valor por defecto de un parámetro sin `default` explícito (mismo criterio que el backend). */
export function paramDefault(spec: ParamSpec): unknown {
  if (spec.default !== undefined) return spec.default;
  switch (spec.type) {
    case "number":
    case "range":
      return spec.min ?? 0;
    case "boolean":
      return false;
    case "select":
      return spec.options?.[0] ?? "";
    case "color":
      return "#3aa0ff";
    default:
      return "";
  }
}

/** `api.params` = defaults del esquema + valores guardados (sólo los declarados). */
export function paramValuesWithDefaults(
  params: ParamSpec[],
  values: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const spec of params) {
    out[spec.name] = spec.name in values ? values[spec.name] : paramDefault(spec);
  }
  return out;
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Valida un esquema de parámetros escrito a mano en el editor. Devuelve los specs
 * normalizados o la lista de errores (mismo criterio que `validate_params` del backend).
 */
export function validateParamSpecs(raw: unknown): { specs: ParamSpec[]; errors: string[] } {
  if (raw == null || raw === "") return { specs: [], errors: [] };
  if (!Array.isArray(raw)) return { specs: [], errors: ["El esquema debe ser una lista de objetos {name, type, …}"] };
  const specs: ParamSpec[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  raw.forEach((item, i) => {
    if (!item || typeof item !== "object") { errors.push(`params[${i}] no es un objeto`); return; }
    const it = item as Record<string, unknown>;
    const name = it.name;
    if (typeof name !== "string" || !IDENT.test(name)) { errors.push(`params[${i}].name inválido: ${JSON.stringify(name)}`); return; }
    if (seen.has(name)) { errors.push(`params[${i}].name duplicado: ${name}`); return; }
    const type = it.type as ParamType;
    if (!PARAM_TYPES.includes(type)) { errors.push(`params[${i}].type inválido: ${JSON.stringify(it.type)}`); return; }
    const spec: ParamSpec = { name, type, label: typeof it.label === "string" && it.label ? it.label : name };
    if (type === "select") {
      if (!Array.isArray(it.options) || it.options.length === 0) { errors.push(`params[${i}] (${name}): select requiere options`); return; }
      spec.options = it.options as Array<string | number>;
    }
    if (type === "number" || type === "range") {
      for (const key of ["min", "max", "step"] as const) {
        const v = it[key];
        if (v != null) {
          if (typeof v !== "number") { errors.push(`params[${i}] (${name}).${key} debe ser numérico`); return; }
          spec[key] = v;
        }
      }
      if (type === "range" && (spec.min == null || spec.max == null)) { errors.push(`params[${i}] (${name}): range requiere min y max`); return; }
    }
    if (typeof it.description === "string" && it.description) spec.description = it.description;
    spec.default = "default" in it ? it.default : paramDefault(spec);
    seen.add(name);
    specs.push(spec);
  });
  return { specs, errors };
}

/** Resuelve `a.b.c` dentro de un objeto (mismo criterio que el binding de los widgets). */
export function resolveNested(obj: unknown, path: string): unknown {
  if (!path || obj == null) return obj;
  return path.split(".").reduce<unknown>((acc, key) => {
    if (acc != null && typeof acc === "object") return (acc as Record<string, unknown>)[key];
    return undefined;
  }, obj);
}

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

// ── Publicación (Fase 10, PUB-4) ─────────────────────────────────────────────
// Un widget publicado es el widget del builder + sus datos congelados. El esquema
// completo del snapshot vive en @/lib/publishing (mismos caps que core/publishing.py).
export type { DataSnapshot, PublishedWidget } from "@/lib/publishing";
