"use client";

// Serie por iteración de un presupuesto o KPP (fase 17, UI-SPEC §S7 y §Color «Colores de gráficas»,
// D-339, D-288).
//
// - Plotly con import dinámico sólo en cliente (patrón de `HvSparkline`) y `darkLayout()`; Plotly no
//   resuelve `var()`, así que los colores son hex literales del contrato. Magenta vetado.
// - Sólo se dibujan las referencias que tiene la métrica: límite, objetivo y banda de margen
//   exigido (entre el límite y el límite desplazado ese porcentaje hacia el lado que cumple).
// - Puntos `provisional` como marcador hueco; el último punto con dato, algo mayor.
// - Contenedor con rol de imagen y un `aria-label` de resumen generado (inicio → fin y primer cruce
//   del límite). Plotly sólo recibe números y etiquetas del diccionario (T-17-20).

import { useMemo } from "react";
import dynamic from "next/dynamic";
import { useLocale, useT } from "@/lib/i18n";
import { darkLayout } from "@/lib/quasar-render/plotly";
import { formatNumber } from "@/lib/systemsModel";

const Plot = dynamic(() => import("react-plotly.js"), { ssr: false });

const SERIES = "#5CC8E8";
const LIMIT = "#F87171";
const TARGET = "#4ADE80";
const BAND_FILL = "rgba(245,158,11,0.08)";
const BAND_LABEL = "#FBBF24";
const AXIS = "#2A3442";
const TICKS = "#B0BEC5";
const MONO_FONT = "JetBrains Mono, ui-monospace, monospace";

export interface TpmPoint {
  k: number;
  valor: number | null;
  provisional: boolean;
}

/** `true` = cota superior (≤, <); `false` = inferior (≥, >); `null` = igualdad o desconocido. */
function upperBound(op: string | null): boolean | null {
  if (op === "<=" || op === "<" || op === "≤") return true;
  if (op === ">=" || op === ">" || op === "≥") return false;
  return null;
}

function complies(v: number, limite: number, upper: boolean): boolean {
  return upper ? v <= limite : v >= limite;
}

export function TpmSeriesChart({
  serie,
  unidad,
  limite,
  op,
  objetivo,
  bandaPct,
  labels,
}: {
  serie: TpmPoint[];
  unidad: string | null;
  /** `umbral` (KPP) o `tope` (presupuesto). */
  limite: number | null;
  /** Operador del límite; para un presupuesto, «<=». */
  op: string | null;
  objetivo: number | null;
  /** `margen_exigido_pct` de la fila VCRM del KPP, en %; `null` = sin banda. */
  bandaPct: number | null;
  labels: { name: string };
}) {
  const t = useT();
  const { locale } = useLocale();

  const { data, layout, ariaLabel } = useMemo(() => {
    const fmt = (v: number) => `${formatNumber(v, locale)}${unidad ? ` ${unidad}` : ""}`;
    const withValue = serie.filter((p): p is TpmPoint & { valor: number } => p.valor !== null && Number.isFinite(p.valor));
    const lastK = withValue.length > 0 ? withValue[withValue.length - 1].k : null;

    const upper = upperBound(op);
    const band =
      limite !== null && bandaPct !== null && upper !== null
        ? (() => {
            const edge = upper ? limite - Math.abs(limite) * (bandaPct / 100) : limite + Math.abs(limite) * (bandaPct / 100);
            return { y0: Math.min(limite, edge), y1: Math.max(limite, edge) };
          })()
        : null;

    // Rango del eje y: los datos y las referencias (las formas no entran en el autorange de Plotly).
    const ys = [
      ...withValue.map((p) => p.valor),
      ...(limite !== null ? [limite] : []),
      ...(objetivo !== null ? [objetivo] : []),
      ...(band ? [band.y0, band.y1] : []),
    ];
    let yMin = ys.length > 0 ? Math.min(...ys) : 0;
    let yMax = ys.length > 0 ? Math.max(...ys) : 1;
    const span = yMax - yMin;
    const pad = span > 0 ? span * 0.1 : Math.abs(yMax) * 0.1 || 1;
    yMin -= pad;
    yMax += pad;

    const seriesTrace = {
      x: serie.map((p) => p.k),
      y: serie.map((p) => (p.valor !== null && Number.isFinite(p.valor) ? p.valor : null)),
      type: "scatter" as const,
      mode: "lines+markers" as const,
      connectgaps: false,
      line: { color: SERIES, width: 2.5 },
      marker: {
        color: SERIES,
        // Plotly mide el diámetro: radio 4 → 8 y el último con dato, radio 5 → 10.
        size: serie.map((p) => (p.k === lastK ? 10 : 8)),
        symbol: serie.map((p) => (p.provisional ? "circle-open" : "circle")),
        line: { color: SERIES, width: 2 },
      },
      hovertemplate: `%{x}: %{y}${unidad ? ` ${unidad}` : ""}<extra></extra>`,
      showlegend: false,
    };

    const shapes: Record<string, unknown>[] = [];
    const annotations: Record<string, unknown>[] = [];
    const annotationFont = (color: string) => ({ family: MONO_FONT, size: 12, color });
    if (band) {
      shapes.push({
        type: "rect",
        xref: "paper",
        x0: 0,
        x1: 1,
        yref: "y",
        y0: band.y0,
        y1: band.y1,
        fillcolor: BAND_FILL,
        line: { width: 0 },
        layer: "below",
      });
      annotations.push({
        xref: "paper",
        x: 0,
        xanchor: "left",
        yref: "y",
        y: (band.y0 + band.y1) / 2,
        yanchor: "middle",
        text: t("systems.budgets.chartBand", { m: `${formatNumber(bandaPct, locale, 2)} %` }),
        showarrow: false,
        font: annotationFont(BAND_LABEL),
      });
    }
    if (limite !== null) {
      shapes.push({
        type: "line",
        xref: "paper",
        x0: 0,
        x1: 1,
        yref: "y",
        y0: limite,
        y1: limite,
        line: { color: LIMIT, width: 1.5, dash: "6px,4px" },
      });
      annotations.push({
        xref: "paper",
        x: 1,
        xanchor: "right",
        yref: "y",
        y: limite,
        yanchor: "bottom",
        text: t("systems.budgets.chartLimit"),
        showarrow: false,
        font: annotationFont(LIMIT),
      });
    }
    if (objetivo !== null) {
      shapes.push({
        type: "line",
        xref: "paper",
        x0: 0,
        x1: 1,
        yref: "y",
        y0: objetivo,
        y1: objetivo,
        line: { color: TARGET, width: 1.5, dash: "2px,4px" },
      });
      annotations.push({
        xref: "paper",
        x: 1,
        xanchor: "right",
        yref: "y",
        y: objetivo,
        yanchor: "top",
        text: t("systems.budgets.chartTarget"),
        showarrow: false,
        font: annotationFont(TARGET),
      });
    }

    const axis = {
      linecolor: AXIS,
      gridcolor: AXIS,
      zerolinecolor: AXIS,
      showline: true,
      tickfont: { family: MONO_FONT, size: 12, color: TICKS },
    };
    const lay = {
      ...darkLayout(),
      plot_bgcolor: "transparent",
      margin: { t: 12, b: 36, l: 64, r: 16 },
      showlegend: false,
      xaxis: { ...axis, dtick: 1, tickformat: "d" },
      yaxis: {
        ...axis,
        range: [yMin, yMax],
        title: unidad ? { text: unidad, font: { family: MONO_FONT, size: 12, color: TICKS } } : undefined,
      },
      shapes,
      annotations,
    };

    // Resumen accesible: inicio → fin y primer cruce del límite.
    let aria = "";
    if (withValue.length > 0) {
      aria = t("systems.budgets.chartAria", {
        name: labels.name,
        start: fmt(withValue[0].valor),
        end: fmt(withValue[withValue.length - 1].valor),
      });
      if (limite !== null && upper !== null) {
        for (let i = 1; i < withValue.length; i++) {
          if (complies(withValue[i].valor, limite, upper) !== complies(withValue[i - 1].valor, limite, upper)) {
            aria += t("systems.budgets.chartAriaCross", { k: withValue[i].k });
            break;
          }
        }
      }
    }

    return { data: [seriesTrace], layout: lay, ariaLabel: aria };
  }, [serie, unidad, limite, op, objetivo, bandaPct, labels.name, locale, t]);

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
