/**
 * Carga perezosa de Plotly (bundle minificado completo, ~4.8 MB) — sólo en el navegador
 * y una sola vez por página. Los widgets pintan con `Plotly.react(el, data, layout, config)`
 * sobre un ref; no se usa react-plotly.js para que la carpeta siga siendo portable.
 */
export type PlotlyModule = typeof import("plotly.js-dist-min");

let plotlyPromise: Promise<PlotlyModule> | null = null;

export function loadPlotly(): Promise<PlotlyModule> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Plotly sólo está disponible en el navegador."));
  }
  if (!plotlyPromise) {
    plotlyPromise = import("plotly.js-dist-min").then((mod) => {
      const m = mod as unknown as { default?: PlotlyModule };
      return (m.default ?? (mod as unknown as PlotlyModule)) as PlotlyModule;
    });
    plotlyPromise.catch(() => {
      plotlyPromise = null; // permite reintentar si falló la descarga del chunk
    });
  }
  return plotlyPromise;
}

/** Layout base oscuro compartido por los widgets Plotly (paper transparente). */
export function darkLayout(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ...extra,
    paper_bgcolor: "transparent",
    plot_bgcolor: "rgba(26,35,50,1)",
    font: { color: "rgba(255,255,255,0.5)", size: 10 },
    margin: { t: 20, b: 40, l: 50, r: 10 },
    autosize: true,
    legend: { bgcolor: "transparent", font: { color: "rgba(255,255,255,0.4)", size: 9 } },
  };
}

/** Paleta de series (electric → cyan → tonos ink), sin depender de tokens del DOM. */
export const SERIES_PALETTE: readonly string[] = [
  "rgb(58,160,255)",
  "rgb(92,200,232)",
  "rgb(120,144,156)",
  "rgb(176,190,197)",
] as const;

export function seriesColor(i: number): string {
  return SERIES_PALETTE[i % SERIES_PALETTE.length];
}
