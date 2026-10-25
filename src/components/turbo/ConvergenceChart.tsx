"use client";

// ConvergenceChart — the run converging (or not) live.
//
// Two axes because they're two different questions and both matter:
//
//   LEFT, log:    EAVG and ECONT, the residuals. They drop several orders of magnitude,
//                 so on a linear scale only the very start is visible.
//   RIGHT, linear: RAT_FLOW, the outlet/inlet mass flow ratio, with a reference line at
//                 1.0. **This is the criterion that actually separates a usable run from
//                 a useless one**: there are runs with a low residual and believable
//                 performance whose mass flow doesn't close, not even close, and to the
//                 eye the two look the same.
//
// The deck's convergence-limit line is drawn so you can see how far there is left to go —
// or, as happens with the sample case shipped in the distribution itself, that it's never
// reached.

import { useMemo } from "react";
import { chartTokens } from "@/lib/turbo/tokens";
import dynamic from "next/dynamic";

// Plotly is heavy and touches `window`: client-only. Without `ssr: false` the static build breaks.
const Plot = dynamic(() => import("react-plotly.js"), { ssr: false });

export interface HistoryRow {
  step: number;
  eavg: number;
  econt: number;
  rat_flow: number;
}

export function ConvergenceChart({
  rows,
  convLimit,
  height = 280,
}: {
  rows: HistoryRow[];
  convLimit?: number | null;
  height?: number;
}) {
  // Colors come from the resolved brand tokens, never from a hex written here.
  const t = useMemo(() => chartTokens(), []);

  const data = useMemo(() => {
    const steps = rows.map((r) => r.step);
    return [
      {
        x: steps, y: rows.map((r) => r.eavg), name: "EAVG",
        type: "scatter" as const, mode: "lines" as const,
        line: { color: t.electric, width: 1.5 },
      },
      {
        x: steps, y: rows.map((r) => r.econt), name: "ECONT",
        type: "scatter" as const, mode: "lines" as const,
        line: { color: t.cyan, width: 1, dash: "dot" as const },
      },
      {
        x: steps, y: rows.map((r) => r.rat_flow), name: "mass flow out/in",
        type: "scatter" as const, mode: "lines" as const, yaxis: "y2",
        line: { color: t.warning, width: 1.5 },
      },
    ];
  }, [rows, t]);

  const shapes = useMemo(() => {
    const s: Record<string, unknown>[] = [
      // Perfect mass-flow closure. Without this reference, a 0.84 looks like just another number.
      {
        type: "line", xref: "paper", x0: 0, x1: 1, yref: "y2", y0: 1, y1: 1,
        line: { color: t.warning, opacity: 0.4, width: 1, dash: "dash" },
      },
    ];
    if (convLimit) {
      s.push({
        type: "line", xref: "paper", x0: 0, x1: 1, yref: "y", y0: convLimit, y1: convLimit,
        line: { color: t.success, opacity: 0.5, width: 1, dash: "dash" },
      });
    }
    return s;
  }, [convLimit, t]);

  if (!rows.length) {
    return (
      <div
        className="flex items-center justify-center rounded-lg"
        style={{
          height, background: "var(--surface-2)",
          border: "1px solid rgba(255,255,255,0.06)",
          color: "var(--ink-dim)", fontSize: "var(--text-sm)",
        }}
      >
        No convergence history yet.
      </div>
    );
  }

  return (
    <div
      className="rounded-lg"
      style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      <Plot
        data={data as never}
        layout={{
          height,
          margin: { l: 56, r: 56, t: 16, b: 36 },
          paper_bgcolor: "transparent",
          plot_bgcolor: "transparent",
          font: { family: "var(--quasar-font-mono)", size: 10, color: t.inkMuted },
          showlegend: true,
          legend: { orientation: "h", y: -0.22, font: { size: 10 } },
          xaxis: { title: { text: "step" }, gridcolor: "rgba(255,255,255,0.06)", zeroline: false },
          yaxis: {
            title: { text: "residual" }, type: "log",
            gridcolor: "rgba(255,255,255,0.06)", zeroline: false,
          },
          yaxis2: {
            title: { text: "mass flow out/in" }, overlaying: "y", side: "right",
            showgrid: false, zeroline: false,
          },
          shapes: shapes as never,
        }}
        config={{ displayModeBar: false, responsive: true }}
        style={{ width: "100%" }}
      />
    </div>
  );
}

export default ConvergenceChart;
