"use client";

// HvSparkline — serie de hipervolumen por ronda de una campaña de diseño.
// Línea Plotly (react-plotly.js con import dinámico ssr:false — patrón
// ParetoPanel) sobre la serie acumulada client-side por el CampaignRunMonitor.
//
// HONESTIDAD: con ≥3 objetivos el hipervolumen llega null; en ese caso se
// pinta el tamaño del frente (n_front) por ronda con una nota explícita en
// lugar de inventar un indicador. Plotly no resuelve var(), así que los
// colores del chart son hex literales del contrato (#5CC8E8, #3AA0FF,
// #78909C, #B0BEC5); el resto de la superficie usa tokens CSS.

import { useMemo } from "react";
import dynamic from "next/dynamic";

import { useT } from "@/lib/i18n";

const Plot = dynamic(() => import("react-plotly.js"), { ssr: false });

/** Punto de la serie acumulada por el polling (uno por ronda cerrada). */
export interface HvPoint {
  round: number;
  hypervolume: number | null;
  n_front: number;
  gate_passed: boolean | null;
}

interface HvSparklineProps {
  points: HvPoint[];
}

export function HvSparkline({ points }: HvSparklineProps) {
  const t = useT();
  // Si NINGUNA ronda trae hipervolumen (≥3 objetivos), degradamos a n_front.
  const hasHv = points.some((p) => p.hypervolume != null);

  const { data, layout } = useMemo(() => {
    const xs = points.map((p) => p.round);
    const ys = hasHv
      ? points.map((p) => (p.hypervolume != null ? p.hypervolume : NaN))
      : points.map((p) => p.n_front);

    const lineTrace = {
      x: xs,
      y: ys,
      mode: "lines+markers" as const,
      type: "scatter" as const,
      line: { color: "#5CC8E8", width: 2 },
      marker: { size: 5, color: "#5CC8E8" },
      hovertemplate: hasHv
        ? t("designWorkflows.run.sparkline.hvHover")
        : t("designWorkflows.run.sparkline.frontHover"),
    };

    // Último punto marcado en azul eléctrico para leer el estado actual.
    const last = points[points.length - 1];
    const lastTrace =
      last != null
        ? {
            x: [last.round],
            y: [hasHv ? (last.hypervolume != null ? last.hypervolume : NaN) : last.n_front],
            mode: "markers" as const,
            type: "scatter" as const,
            marker: { size: 9, color: "#3AA0FF" },
            hoverinfo: "skip" as const,
            showlegend: false,
          }
        : null;

    const lay = {
      paper_bgcolor: "transparent",
      plot_bgcolor: "transparent",
      font: { color: "#B0BEC5", size: 11, family: "monospace" },
      margin: { l: 52, r: 12, t: 8, b: 36 },
      showlegend: false,
      xaxis: {
        title: { text: t("designWorkflows.run.sparkline.xAxis"), font: { size: 11 } },
        gridcolor: "#ffffff12",
        zerolinecolor: "#ffffff12",
        tickfont: { size: 10 },
        dtick: 1,
      },
      yaxis: {
        // "n_front" es un identificador del spec: se muestra verbatim.
        title: {
          text: hasHv ? t("designWorkflows.run.sparkline.hvAxis") : "n_front",
          font: { size: 11 },
        },
        gridcolor: "#ffffff12",
        zerolinecolor: "#ffffff12",
        tickfont: { size: 10 },
      },
    };

    return { data: lastTrace ? [lineTrace, lastTrace] : [lineTrace], layout: lay };
  }, [points, hasHv, t]);

  if (points.length === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      <span
        style={{
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "11px",
          textTransform: "uppercase",
          letterSpacing: "0.15em",
          color: "var(--ink-dim)",
        }}
      >
        {hasHv
          ? t("designWorkflows.run.sparkline.hvTitle")
          : t("designWorkflows.run.sparkline.frontTitle")}
      </span>
      <div style={{ width: "100%", height: 180 }}>
        <Plot
          data={data}
          layout={layout}
          config={{ displayModeBar: false, responsive: true } as unknown as Record<string, unknown>}
          style={{ width: "100%", height: "100%" }}
          useResizeHandler
        />
      </div>
      {!hasHv && (
        <p style={{ fontSize: "12px", color: "var(--ink-dim)", lineHeight: 1.5 }}>
          {t("designWorkflows.run.sparkline.note")}
        </p>
      )}
    </div>
  );
}
