import { useMemo } from "react";
import { darkLayout } from "../plotly";
import type { PublishedWidget } from "../types";
import { PlotlyHost } from "./PlotlyHost";
import { useRenderT } from "../lang";

/**
 * Gráfico Plotly a partir de `data_snapshot.value`: `{traces, layout}`, una lista de
 * trazas o directamente una traza (`{x, y, type}`) — mismo criterio que el builder.
 */
export function PlotlyChart({ widget }: { widget: PublishedWidget }) {
  const tx = useRenderT({ es: { none: "Sin datos de gráfico" }, en: { none: "No chart data" } });
  const value = widget.data_snapshot?.value;
  const { traces, layout } = useMemo(() => {
    if (!value || typeof value !== "object") return { traces: null, layout: {} };
    if (Array.isArray(value)) return { traces: value as unknown[], layout: darkLayout({}) };
    const d = value as Record<string, unknown>;
    const traces = Array.isArray(d.traces) ? d.traces : [d];
    const layout = d.layout && typeof d.layout === "object" ? (d.layout as Record<string, unknown>) : {};
    return { traces, layout: darkLayout(layout) };
  }, [value]);

  if (!traces) {
    return <div className="flex h-full items-center justify-center text-xs text-white/20">{tx.none}</div>;
  }
  return <PlotlyHost data={traces} layout={layout} />;
}
