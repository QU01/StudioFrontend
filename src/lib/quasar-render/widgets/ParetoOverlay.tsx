import { useMemo } from "react";
import { darkLayout, seriesColor } from "../plotly";
import type { PublishedWidget } from "../types";
import { ComparisonEmpty } from "./ComparisonEmpty";
import { EMPTY_COMPARISON, allQoisOf, numOf, snapshotRuns, toColumns } from "./comparison";
import { PlotlyHost } from "./PlotlyHost";
import { useRenderT } from "../lang";

/** Overlay de frentes de Pareto — una traza scatter por run (D-105). */
export function ParetoOverlay({ widget }: { widget: PublishedWidget }) {
  const emptyMsg = useRenderT(EMPTY_COMPARISON);
  const config = widget.config ?? {};
  const snapshot = widget.data_snapshot;

  const { cols, traces, layout } = useMemo(() => {
    const cols = toColumns(snapshotRuns(snapshot, config));
    const qoiList = allQoisOf(cols);
    const xAxis = String(config.x_axis ?? qoiList[0] ?? "");
    const yAxis = String(config.y_axis ?? qoiList[1] ?? qoiList[0] ?? "");
    const traces = cols.map((c, i) => {
      const xs: number[] = [];
      const ys: number[] = [];
      for (const cand of c.dr.pareto_front ?? []) {
        xs.push(numOf(cand, xAxis));
        ys.push(numOf(cand, yAxis));
      }
      return {
        x: xs,
        y: ys,
        mode: "markers",
        // scatter (SVG) en vez de scattergl: una página pública con varios overlays no
        // debe agotar contextos WebGL, y el snapshot está acotado a 2000 puntos por run.
        type: "scatter",
        name: `Run #${c.id}`,
        marker: { size: 8, color: seriesColor(i), opacity: 0.8 },
      };
    });
    const layout = darkLayout({
      xaxis: { title: { text: xAxis } },
      yaxis: { title: { text: yAxis } },
      legend: { bgcolor: "transparent", font: { color: "rgba(255,255,255,0.5)", size: 9, family: "monospace" } },
    });
    return { cols, traces, layout };
  }, [snapshot, config]);

  if (cols.length < 2) return <ComparisonEmpty message={emptyMsg} />;
  return <PlotlyHost data={traces} layout={layout} />;
}
