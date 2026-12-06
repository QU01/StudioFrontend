"use client";

import dynamic from "next/dynamic";
import { useMemo } from "react";
import {
  buildVizFigure, DEFAULT_VIZ_THEME, effectiveVizOptions, vizPlotConfig,
  type VizChartData, type VizOptions, type VizTheme,
} from "@/lib/pipeline/vizChart";

const Plot = dynamic(() => import("react-plotly.js"), { ssr: false });

// Plotly no resuelve `var(--x)`: se leen los tokens del documento al pintar.
function token(name: string, fallback: string): string {
  if (typeof document === "undefined") return fallback;
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return /^(#|rgb|hsl)/i.test(raw) ? raw : fallback;
}

export function vizTheme(): VizTheme {
  return {
    ...DEFAULT_VIZ_THEME,
    surface: token("--surface-2", DEFAULT_VIZ_THEME.surface),
    ink: token("--ink-primary", DEFAULT_VIZ_THEME.ink),
    muted: token("--ink-muted", DEFAULT_VIZ_THEME.muted),
    dim: token("--ink-dim", DEFAULT_VIZ_THEME.dim),
    border: token("--border-strong", DEFAULT_VIZ_THEME.border),
  };
}

interface VizChartProps {
  chart: VizChartData;
  /** Parámetros vivos del nodo: la presentación se aplica sin volver a ejecutar. */
  params?: Record<string, unknown> | null;
  /** Opciones ya resueltas (tienen prioridad sobre `params`). */
  options?: VizOptions;
  height?: number;
  compact?: boolean;
  toolbar?: boolean;
}

/** Título y subtítulo en HTML (tipografía de la app) y la figura con el tema. */
export function VizChart({ chart, params, options, height, compact = false, toolbar = true }: VizChartProps) {
  const o = useMemo(() => options ?? effectiveVizOptions(chart, params), [chart, params, options]);
  const figure = useMemo(() => buildVizFigure(chart, o, vizTheme(), { height, compact }), [chart, o, height, compact]);
  const fill = height == null;
  return (
    <figure className={`m-0 flex min-w-0 flex-col ${fill ? "h-full min-h-0" : ""}`} aria-label={o.title || undefined}>
      {(o.title || o.subtitle) && (
        <figcaption className={`flex flex-col gap-0.5 ${compact ? "px-1 pb-1" : "pb-2"}`}>
          {o.title && (
            <span className={`${compact ? "text-[13px]" : "text-[16px]"} font-semibold tracking-[-0.01em] text-[var(--ink-primary)]`}>
              {o.title}
            </span>
          )}
          {o.subtitle && <span className={`${compact ? "text-[11.5px]" : "text-[12.5px]"} text-[var(--ink-muted)]`}>{o.subtitle}</span>}
        </figcaption>
      )}
      <div className={fill ? "min-h-0 flex-1" : ""}>
        <Plot
          data={figure.data as never[]}
          layout={figure.layout as never}
          config={vizPlotConfig(o.title, toolbar) as never}
          useResizeHandler
          style={{ width: "100%", height: fill ? "100%" : height }}
        />
      </div>
    </figure>
  );
}
