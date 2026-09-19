/**
 * Tipos del renderer canónico de publicaciones (Fase 10, PUB-7 / 10-07).
 *
 * Esta carpeta se copia byte a byte a `frontend/src/lib/quasar-render/`: sólo imports
 * relativos dentro de la carpeta y `react` / `react-markdown` / `remark-gfm`. Nada de
 * Next.js, nada de alias `@/`, nada de APIs exclusivas de React 19.
 *
 * Los tipos de widget/layout son un espejo de
 * `frontend/src/components/dashboard-builder/types.ts`; los contratos de publicación son
 * un espejo de `quasar_online/core/publishing.py` + `public_serializers.py`. Lo que el
 * servidor no acepta, aquí se ignora (nunca se lanza).
 */

// ── Widgets del builder (espejo de dashboard-builder/types.ts) ───────────────
export type WidgetType =
  | "PlotlyChart"
  | "MetricCard"
  | "DataTable"
  | "Markdown"
  | "qoi_comparison_table"
  | "pareto_overlay"
  | "theta_delta"
  | "CustomJS";

export const WIDGET_TYPES: readonly WidgetType[] = [
  "PlotlyChart",
  "MetricCard",
  "DataTable",
  "Markdown",
  "qoi_comparison_table",
  "pareto_overlay",
  "theta_delta",
  "CustomJS",
] as const;

export type ParamType = "number" | "range" | "boolean" | "string" | "select" | "color";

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
  /** Valores actuales de los parámetros. */
  values: Record<string, unknown>;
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

/** Resuelve `a.b.c` dentro de un objeto (mismo criterio que el binding de los widgets). */
export function resolveNested(obj: unknown, path: string): unknown {
  if (!path || obj == null) return obj;
  return path.split(".").reduce<unknown>((acc, key) => {
    if (acc != null && typeof acc === "object") return (acc as Record<string, unknown>)[key];
    return undefined;
  }, obj);
}

export const COMPARISON_WIDGET_TYPES: readonly WidgetType[] = [
  "qoi_comparison_table",
  "pareto_overlay",
  "theta_delta",
] as const;

export function isComparisonWidget(type: string): boolean {
  return (COMPARISON_WIDGET_TYPES as readonly string[]).includes(type);
}

export interface ComparisonWidgetConfig {
  run_ids?: number[];
  qois?: string[];
  x_axis?: string;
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

// ── Corridas de diseño (subconjunto de frontend/src/lib/designers.ts) ────────
/** Candidato del frente de Pareto; las QoIs se anidan por nombre en el mismo objeto. */
export interface ParetoCandidate {
  theta: number[];
  g?: number[];
  /** σ cruda del surrogate (pre-Fase-3) — no es garantía. */
  sigma?: number;
  /** σ calibrada (D-75) — la incertidumbre honesta. */
  sigma_calibrated?: number;
  feasible?: boolean;
  source?: string;
  fidelity?: string;
  [qoi: string]: unknown;
}

/**
 * Versión "lite" del resultado de una corrida de diseño: lo que el snapshot conserva
 * para los widgets de comparación. Los campos extra se toleran y se ignoran.
 */
export interface DesignRunLite {
  qoi_names?: string[];
  theta_names?: string[];
  pareto_front: ParetoCandidate[];
  /** Índice del candidato recomendado en `pareto_front`, o null si "No sé". */
  recommended?: number | null;
  no_se_reason?: string | null;
  mode?: string;
  run_id?: string;
  [k: string]: unknown;
}

export interface NodeResultMap {
  [nodeId: string]: unknown;
}

export interface RunSummary {
  id: number;
  pipeline?: number | null;
  status: string;
  started_at: string | null;
  finished_at: string | null;
  results: NodeResultMap;
}

/** Resultado de diseño anidado en `results.design_run` (o undefined si no es de diseño). */
export function designRunOf(run: RunSummary | undefined | null): DesignRunLite | undefined {
  const dr = (run?.results as Record<string, unknown> | undefined)?.["design_run"];
  return dr && typeof dr === "object" ? (dr as DesignRunLite) : undefined;
}

// ── Snapshot de datos (espejo de publishing.py: validate_snapshot) ───────────
export interface DatasetPreview {
  columns?: string[];
  rows?: Array<Record<string, unknown>>;
  [k: string]: unknown;
}

export interface DatasetProfile {
  [k: string]: unknown;
}

export interface SnapshotSources {
  runs?: RunSummary[];
  dataset_preview?: DatasetPreview | null;
  dataset_profile?: DatasetProfile | null;
}

export interface SnapshotOrigin {
  run_id?: number | null;
  node_id?: string;
  field_path?: string;
  app_version?: string;
}

export interface SnapshotTruncation {
  rows_dropped?: number;
  candidates_dropped?: number;
  sources_omitted?: string[];
}

export interface DataSnapshot {
  schema: 1;
  captured_at?: string;
  origin?: SnapshotOrigin;
  /** Valor ya resuelto: lo que el WidgetRenderer pintaría tras `resolveNested`. */
  value?: unknown;
  /** Sólo widgets de comparación: corridas indexadas por id (string). */
  runs?: Record<string, RunSummary>;
  /** Sólo CustomJS (opcional): fuentes congeladas para `api.sources`. */
  sources?: SnapshotSources | null;
  bytes?: number;
  truncated?: SnapshotTruncation;
}

export type PublishedWidget = Widget & { data_snapshot: DataSnapshot };

export interface PublicAuthor {
  username: string;
  display_name?: string | null;
  avatar_url?: string | null;
}

export interface RenderMeta {
  schema: 1;
  cols: number;
  row_height: number;
}

export const DEFAULT_RENDER_META: RenderMeta = { schema: 1, cols: 12, row_height: 80 };

export interface PublishedDashboardDoc {
  id: number;
  slug: string;
  title: string;
  summary?: string | null;
  description?: string | null;
  license?: string | null;
  version?: number | string | null;
  layout: LayoutItem[];
  widgets: PublishedWidget[];
  render_meta?: RenderMeta | null;
  widget_count?: number;
  snapshot_bytes?: number;
  published_at?: string | null;
  author: PublicAuthor;
}

// ── Artículo (ProseMirror JSON, whitelist de publishing.py) ──────────────────
export type PMNodeType =
  | "doc"
  | "paragraph"
  | "heading"
  | "text"
  | "bulletList"
  | "orderedList"
  | "listItem"
  | "blockquote"
  | "codeBlock"
  | "horizontalRule"
  | "hardBreak"
  | "image"
  | "widgetEmbed"
  | "dashboardEmbed"
  | "artifactCard";

export type PMMarkType = "bold" | "italic" | "strike" | "code" | "underline" | "link";

export interface PMMark {
  type: PMMarkType | string;
  attrs?: Record<string, unknown>;
}

export interface PMNode {
  type: PMNodeType | string;
  attrs?: Record<string, unknown>;
  content?: PMNode[];
  marks?: PMMark[];
  text?: string;
}

export type ArtifactKind =
  | "dataset"
  | "pipeline"
  | "checkpoint"
  | "designer"
  | "domain_model"
  | "cad_generator"
  | "design_workflow"
  | "phy_run";

export interface ArticleDoc {
  slug: string;
  title: string;
  summary?: string | null;
  excerpt?: string | null;
  tags?: string[];
  license?: string | null;
  cover_url?: string | null;
  reading_time_min?: number | null;
  published_version?: number | null;
  published_at?: string | null;
  author: PublicAuthor;
  content: PMNode;
  /** dashboardEmbed resueltos por el servidor, indexados por id (string). */
  embedded_dashboards?: Record<string, PublishedDashboardDoc>;
}
