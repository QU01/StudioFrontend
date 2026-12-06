/**
 * Gráfico del nodo `visualizeOutput`: opciones del nodo + tema de la app sobre la figura Plotly.
 *
 * El backend (`pipeline/viz.py`) guarda `{traces, layout, chart_type, options}`; el layout trae la
 * semántica (títulos, ejes, leyenda, escalas, rangos) y aquí se pinta con el tema. Las opciones de
 * presentación (etiquetas, leyenda, ejes, paleta, marcador) se leen de los parámetros VIVOS del nodo
 * cuando se pasan, así que el panel de opciones cambia el gráfico sin volver a ejecutar. Tipo, columnas
 * e intervalos sí requieren ejecutar: cambian los datos de las trazas.
 *
 * Acepta también figuras antiguas (`xaxis.title` como cadena, sin `options`).
 */

export type LegendPosition = "right" | "top" | "bottom" | "inside";
export type PaletteName = "quasar" | "contrast" | "muted";

export interface VizOptions {
  chart_type: string;
  x_col: string;
  y_col: string;
  color_col: string;
  title: string;
  subtitle: string;
  x_label: string;
  y_label: string;
  show_legend: boolean;
  legend_position: LegendPosition;
  legend_title: string;
  show_grid: boolean;
  log_x: boolean;
  log_y: boolean;
  x_min: number | null;
  x_max: number | null;
  y_min: number | null;
  y_max: number | null;
  palette: PaletteName;
  marker_size: number;
  opacity: number;
  bins: number;
}

export interface VizChartData {
  chart_type: string;
  traces: Record<string, unknown>[];
  layout: Record<string, unknown>;
  options?: Partial<VizOptions>;
}

/** Mismas paletas que el backend (sin magenta; los dos primeros colores difieren en luminosidad). */
export const VIZ_PALETTES: Record<PaletteName, string[]> = {
  quasar: ["#5CC8E8", "#FF6B35", "#3AA0FF", "#F5C451", "#22C55E", "#A78BFA", "#B0BEC5", "#F97316"],
  contrast: ["#3AA0FF", "#F5C451", "#22C55E", "#FF6B35", "#A78BFA", "#5CC8E8", "#F5F7FA", "#EF4444"],
  muted: ["#B0BEC5", "#5CC8E8", "#78909C", "#F5C451", "#90A4AE", "#FF6B35", "#CFD8DC", "#3AA0FF"],
};

export const LEGEND_POSITIONS: LegendPosition[] = ["right", "top", "bottom", "inside"];
export const PALETTE_NAMES: PaletteName[] = ["quasar", "contrast", "muted"];

export const VIZ_DEFAULTS: VizOptions = {
  chart_type: "scatter", x_col: "", y_col: "", color_col: "",
  title: "", subtitle: "", x_label: "", y_label: "",
  show_legend: true, legend_position: "right", legend_title: "",
  show_grid: true, log_x: false, log_y: false,
  x_min: null, x_max: null, y_min: null, y_max: null,
  palette: "quasar", marker_size: 6, opacity: 0.8, bins: 0,
};

/** Claves que sólo cambian la presentación: se aplican en el navegador sin volver a ejecutar. */
export const LIVE_KEYS = [
  "title", "subtitle", "x_label", "y_label", "show_legend", "legend_position", "legend_title",
  "show_grid", "log_x", "log_y", "x_min", "x_max", "y_min", "y_max", "palette", "marker_size", "opacity",
] as const satisfies readonly (keyof VizOptions)[];

const text = (v: unknown): string => (v == null ? "" : String(v).trim());

function bool(v: unknown, fallback: boolean): boolean {
  if (typeof v === "boolean") return v;
  if (typeof v === "string") {
    const low = v.trim().toLowerCase();
    if (["true", "1", "yes", "sí", "si", "on"].includes(low)) return true;
    if (["false", "0", "no", "off", ""].includes(low)) return false;
  }
  if (typeof v === "number") return v !== 0;
  return fallback;
}

export function numberOrNull(v: unknown): number | null {
  if (v == null || typeof v === "boolean" || (typeof v === "string" && !v.trim())) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function clamp(v: unknown, lo: number, hi: number, fallback: number): number {
  const n = numberOrNull(v);
  return n == null ? fallback : Math.min(hi, Math.max(lo, n));
}

/** Parámetros (o `chart.options`) saneados igual que en el backend. */
export function normalizeVizOptions(raw: Record<string, unknown> | undefined | null): VizOptions {
  const p = raw ?? {};
  const legend = text(p.legend_position) as LegendPosition;
  const palette = text(p.palette) as PaletteName;
  return {
    chart_type: text(p.chart_type) || "scatter",
    x_col: text(p.x_col), y_col: text(p.y_col), color_col: text(p.color_col),
    title: text(p.title), subtitle: text(p.subtitle), x_label: text(p.x_label), y_label: text(p.y_label),
    show_legend: bool(p.show_legend, true),
    legend_position: LEGEND_POSITIONS.includes(legend) ? legend : "right",
    legend_title: text(p.legend_title),
    show_grid: bool(p.show_grid, true),
    log_x: bool(p.log_x, false), log_y: bool(p.log_y, false),
    x_min: numberOrNull(p.x_min), x_max: numberOrNull(p.x_max),
    y_min: numberOrNull(p.y_min), y_max: numberOrNull(p.y_max),
    palette: PALETTE_NAMES.includes(palette) ? palette : "quasar",
    marker_size: clamp(p.marker_size, 1, 40, 6),
    opacity: clamp(p.opacity, 0.05, 1, 0.8),
    bins: Math.round(clamp(p.bins, 0, 500, 0)),
  };
}

function titleText(v: unknown): string {
  if (v && typeof v === "object" && "text" in v) return text((v as { text?: unknown }).text);
  return text(v);
}

/**
 * Opciones efectivas: las guardadas en la figura y, encima, las de presentación de los parámetros vivos
 * del nodo. Una figura antigua sin `options` toma títulos de su layout.
 */
export function effectiveVizOptions(chart: VizChartData, liveParams?: Record<string, unknown> | null): VizOptions {
  const layout = chart.layout ?? {};
  const xaxis = (layout.xaxis ?? {}) as Record<string, unknown>;
  const yaxis = (layout.yaxis ?? {}) as Record<string, unknown>;
  const stored = chart.options
    ? normalizeVizOptions(chart.options as Record<string, unknown>)
    : normalizeVizOptions({
      chart_type: chart.chart_type,
      x_label: titleText(xaxis.title), y_label: titleText(yaxis.title),
    });
  if (!liveParams) return stored;
  const live = normalizeVizOptions(liveParams);
  const out: VizOptions = { ...stored };
  for (const key of LIVE_KEYS) (out as unknown as Record<string, unknown>)[key] = live[key];
  return out;
}

export interface VizTheme {
  surface: string;
  ink: string;
  muted: string;
  dim: string;
  grid: string;
  border: string;
  font: string;
}

export const DEFAULT_VIZ_THEME: VizTheme = {
  surface: "#1A2332", ink: "#F5F7FA", muted: "#B0BEC5", dim: "#78909C",
  grid: "rgba(245,247,250,0.07)", border: "#2E3948", font: "Inter, system-ui, sans-serif",
};

function axisRange(lo: number | null, hi: number | null, log: boolean, storedAxis: Record<string, unknown>): [number, number] | undefined {
  if (lo == null && hi == null) return undefined;
  const stored = storedAxis.range;
  const fallback = Array.isArray(stored) && stored.length === 2 ? stored.map(Number) : null;
  // El rango guardado está en log10 sólo si el eje ERA logarítmico al ejecutar; se pasa a valores de datos.
  const storedLog = storedAxis.type === "log";
  const data = fallback ? fallback.map((v) => (storedLog ? 10 ** v : v)) : null;
  let a = lo, b = hi;
  if (a == null && data) a = data[0];
  if (b == null && data) b = data[1];
  if (a == null || b == null || !(a < b)) return undefined;
  if (log) return a > 0 && b > 0 ? [Math.log10(a), Math.log10(b)] : undefined;
  return [a, b];
}

const LEGEND_LAYOUT: Record<LegendPosition, Record<string, unknown>> = {
  right: { orientation: "v", x: 1.02, xanchor: "left", y: 1, yanchor: "top" },
  top: { orientation: "h", x: 0, xanchor: "left", y: 1.02, yanchor: "bottom" },
  bottom: { orientation: "h", x: 0.5, xanchor: "center", y: -0.16, yanchor: "top" },
  inside: { orientation: "v", x: 0.99, xanchor: "right", y: 0.99, yanchor: "top" },
};

/** Recolorea las trazas con la paleta y el marcador elegidos (sin tocar los datos). */
export function styleTraces(traces: Record<string, unknown>[], o: VizOptions): Record<string, unknown>[] {
  const colors = VIZ_PALETTES[o.palette];
  const overlayHist = traces.filter(t => t.type === "histogram").length > 1;
  return traces.map((trace, i) => {
    const marker = { ...((trace.marker ?? {}) as Record<string, unknown>) };
    const continuous = Array.isArray(marker.color);
    const color = colors[i % colors.length];
    if (!continuous) marker.color = color;
    marker.opacity = trace.type === "histogram" && overlayHist ? Math.min(o.opacity, 0.55) : o.opacity;
    const out: Record<string, unknown> = { ...trace, marker };
    if (trace.type === "scatter") marker.size = o.marker_size;
    if (trace.type === "scatter" && String(trace.mode ?? "").includes("lines")) {
      out.line = { ...((trace.line ?? {}) as Record<string, unknown>), color: continuous ? colors[0] : color, width: 2 };
    }
    if (continuous) {
      const bar = (marker.colorbar ?? {}) as Record<string, unknown>;
      marker.colorbar = { ...bar, title: { text: o.legend_title || titleText(bar.title) } };
    }
    return out;
  });
}

/**
 * Figura lista para `<Plot>`: trazas recoloreadas y layout con las opciones y el tema. El título va
 * fuera del lienzo (lo pinta el componente), así que `layout.title` se quita.
 */
export function buildVizFigure(
  chart: VizChartData,
  o: VizOptions,
  theme: VizTheme = DEFAULT_VIZ_THEME,
  { height, compact = false }: { height?: number; compact?: boolean } = {},
): { data: Record<string, unknown>[]; layout: Record<string, unknown> } {
  const stored = chart.layout ?? {};
  const storedX = (stored.xaxis ?? {}) as Record<string, unknown>;
  const storedY = (stored.yaxis ?? {}) as Record<string, unknown>;
  const isHist = chart.chart_type === "histogram";
  const xLabel = o.x_label || o.x_col || titleText(storedX.title);
  const yLabel = o.y_label || (isHist ? titleText(storedY.title) || "Count" : o.y_col || titleText(storedY.title));
  const tick = { color: theme.dim, size: compact ? 10 : 11 };
  const axis = (label: string, log: boolean, range: [number, number] | undefined, base: Record<string, unknown>) => {
    const { title: _title, range: _range, type: _type, ...rest } = base;
    void _title; void _range; void _type;
    return {
      ...rest,
      title: { text: label, font: { color: theme.muted, size: compact ? 11 : 12.5 }, standoff: 10 },
      type: log ? "log" : "linear",
      ...(range ? { range, autorange: false } : { autorange: true }),
      showgrid: o.show_grid,
      gridcolor: theme.grid,
      zeroline: false,
      linecolor: theme.border,
      tickfont: tick,
      automargin: true,
    };
  };
  const legendTitle = o.legend_title || (chart.traces.length > 1 ? o.color_col : "");
  const legend: Record<string, unknown> = {
    ...LEGEND_LAYOUT[o.legend_position],
    font: { color: theme.muted, size: compact ? 11 : 12 },
    bgcolor: o.legend_position === "inside" ? "rgba(15,20,27,0.88)" : "rgba(0,0,0,0)",
    bordercolor: o.legend_position === "inside" ? theme.border : "rgba(0,0,0,0)",
    borderwidth: o.legend_position === "inside" ? 1 : 0,
    ...(legendTitle ? { title: { text: legendTitle, font: { color: theme.dim, size: compact ? 10 : 11 } } } : {}),
  };
  const margin = {
    t: o.show_legend && o.legend_position === "top" ? 36 : 12,
    r: o.show_legend && o.legend_position === "right" ? 12 : 16,
    b: o.show_legend && o.legend_position === "bottom" ? 72 : 48,
    l: 56,
  };
  const { title: _t, xaxis: _x, yaxis: _y, legend: _l, margin: _m, ...restLayout } = stored;
  void _t; void _x; void _y; void _l; void _m;
  return {
    data: styleTraces(chart.traces, o),
    layout: {
      ...restLayout,
      ...(height ? { height } : {}),
      autosize: true,
      margin,
      paper_bgcolor: "rgba(0,0,0,0)",
      plot_bgcolor: theme.surface,
      font: { family: theme.font, color: theme.muted, size: compact ? 11 : 12 },
      xaxis: axis(xLabel, o.log_x, axisRange(o.x_min, o.x_max, o.log_x, storedX), storedX),
      yaxis: axis(yLabel, o.log_y, axisRange(o.y_min, o.y_max, o.log_y, storedY), storedY),
      showlegend: o.show_legend,
      legend,
      hoverlabel: { bgcolor: "#0F141B", bordercolor: theme.border, font: { color: theme.ink, family: theme.font, size: 12 } },
      modebar: { bgcolor: "rgba(0,0,0,0)", color: theme.dim, activecolor: theme.ink, orientation: "h" },
      dragmode: "zoom",
    },
  };
}

/** Configuración de Plotly con la barra de herramientas sobria y sin logotipo. */
export function vizPlotConfig(filename: string, toolbar: boolean): Record<string, unknown> {
  return {
    responsive: true,
    displaylogo: false,
    displayModeBar: toolbar ? "hover" : false,
    modeBarButtonsToRemove: ["lasso2d", "select2d", "autoScale2d", "toggleSpikelines", "hoverCompareCartesian", "hoverClosestCartesian"],
    toImageButtonOptions: { format: "png", filename: filename || "grafico", scale: 2 },
  };
}
