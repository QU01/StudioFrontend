"use client";

// Tendencia del residual máximo normalizado de una campaña (fase 17, UI-SPEC §S8 y §Color
// «Colores de gráficas», D-340, D-343).
//
// - Toda la serie de la campaña (la manda el monitor completa aunque el historial esté paginado).
// - Plotly con import dinámico sólo en cliente (patrón de `TpmSeriesChart`); eje y logarítmico y
//   tolerancia en 1,0 como forma discontinua. Los residuales nulos o no positivos no se dibujan
//   (no caben en escala logarítmica).
// - Iteración en curso: círculo hueco discontinuo en `x = openK` a la altura del último residual.
// - Contenedor con rol de imagen y un `aria-label` de resumen. Plotly sólo recibe números y
//   etiquetas del diccionario (T-17-25).

import { useMemo } from "react";
import dynamic from "next/dynamic";
import { useLocale, useT } from "@/lib/i18n";
import { darkLayout } from "@/lib/quasar-render/plotly";
import { formatNumber } from "@/lib/systemsModel";

const Plot = dynamic(() => import("react-plotly.js"), { ssr: false });

const SERIES = "#5CC8E8";
const TOL = "#4ADE80";
const OPEN = "#5CB4FF";
const AXIS = "#2A3442";
const TICKS = "#B0BEC5";
const MONO_FONT = "JetBrains Mono, ui-monospace, monospace";

export interface ResidualPoint {
  k: number;
  residual_max: number | null;
  parcial: boolean;
  final: boolean;
}

export function ResidualTrendChart({
  serie,
  openK,
  labels,
}: {
  serie: ResidualPoint[];
  /** `k` de la iteración abierta (null si no hay ninguna en curso). */
  openK: number | null;
  labels: { tol: string; inProgress: string };
}) {
  const t = useT();
  const { locale } = useLocale();

  const { data, layout, ariaLabel } = useMemo(() => {
    const pts = serie.filter(
      (p): p is ResidualPoint & { residual_max: number } =>
        p.residual_max !== null && Number.isFinite(p.residual_max) && p.residual_max > 0,
    );
    const lastK = pts.length > 0 ? pts[pts.length - 1].k : null;
    const openY = pts.length > 0 ? pts[pts.length - 1].residual_max : 1;

    // Rango del eje y en décadas: datos, tolerancia y marcador abierto, con media década de holgura.
    const ys = [1, ...pts.map((p) => p.residual_max), ...(openK !== null ? [openY] : [])];
    const lo = Math.log10(Math.min(...ys)) - 0.5;
    const hi = Math.log10(Math.max(...ys)) + 0.5;

    const traces: Record<string, unknown>[] = [
      {
        x: pts.map((p) => p.k),
        y: pts.map((p) => p.residual_max),
        type: "scatter",
        mode: "lines+markers",
        line: { color: SERIES, width: 2.5 },
        // Plotly mide el diámetro: radio 4 → 8 y el último, radio 5 → 10.
        marker: { color: SERIES, size: pts.map((p) => (p.k === lastK ? 10 : 8)) },
        hovertemplate: "%{x}: %{y} × tol<extra></extra>",
        showlegend: false,
      },
    ];
    if (openK !== null) {
      traces.push({
        x: [openK],
        y: [openY],
        type: "scatter",
        mode: "markers",
        // Radio 6 → diámetro 12; el trazo discontinuo del marcador lo da la forma de abajo.
        marker: { color: "rgba(0,0,0,0)", size: 12, symbol: "circle-open", line: { color: OPEN, width: 2 } },
        hoverinfo: "skip",
        showlegend: false,
      });
    }

    const font = (color: string) => ({ family: MONO_FONT, size: 12, color });
    const shapes: Record<string, unknown>[] = [
      {
        type: "line",
        xref: "paper",
        x0: 0,
        x1: 1,
        yref: "y",
        y0: 1,
        y1: 1,
        line: { color: TOL, width: 1.5, dash: "4px,4px" },
      },
    ];
    const annotations: Record<string, unknown>[] = [
      {
        xref: "paper",
        x: 1,
        xanchor: "right",
        yref: "y",
        y: 0, // log10(1): en ejes logarítmicos las anotaciones van en décadas
        yanchor: "bottom",
        text: labels.tol,
        showarrow: false,
        font: font(TOL),
      },
    ];
    if (openK !== null) {
      // Línea vertical discontinua 3 3 en la iteración abierta y su etiqueta.
      shapes.push({
        type: "line",
        xref: "x",
        x0: openK,
        x1: openK,
        yref: "paper",
        y0: 0,
        y1: 1,
        line: { color: OPEN, width: 2, dash: "3px,3px" },
      });
      annotations.push({
        xref: "x",
        x: openK,
        yref: "paper",
        y: 1,
        yanchor: "bottom",
        text: labels.inProgress,
        showarrow: false,
        font: font(OPEN),
      });
    }

    const nX = pts.length + (openK !== null ? 1 : 0);
    const axis = {
      linecolor: AXIS,
      gridcolor: AXIS,
      zerolinecolor: AXIS,
      showline: true,
      tickfont: font(TICKS),
    };
    const lay = {
      ...darkLayout(),
      plot_bgcolor: "transparent",
      margin: { t: 24, b: 36, l: 64, r: 16 },
      showlegend: false,
      xaxis: { ...axis, tickformat: "d", ...(nX <= 20 ? { dtick: 1 } : {}) },
      yaxis: { ...axis, type: "log", range: [lo, hi] },
      shapes,
      annotations,
    };

    const aria =
      pts.length > 0
        ? t("systems.camp.trendAria", {
            start: formatNumber(pts[0].residual_max, locale, 3),
            end: formatNumber(pts[pts.length - 1].residual_max, locale, 3),
            n: pts.length,
          })
        : t("systems.camp.noClosed");

    return { data: traces, layout: lay, ariaLabel: aria };
  }, [serie, openK, labels.tol, labels.inProgress, locale, t]);

  return (
    <div role="img" aria-label={ariaLabel} style={{ width: "100%", height: 240 }}>
      <Plot
        data={data as unknown as Record<string, unknown>[]}
        layout={layout as unknown as Record<string, unknown>}
        config={{ displayModeBar: false, responsive: true } as unknown as Record<string, unknown>}
        style={{ width: "100%", height: "100%" }}
        useResizeHandler
      />
    </div>
  );
}
