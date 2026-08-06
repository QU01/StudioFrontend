"use client";

import dynamic from "next/dynamic";

// react-plotly.js requires dynamic import (no SSR) — mismo patrón que el resto de la app.
const Plot = dynamic(() => import("react-plotly.js"), { ssr: false });

/** Marcador con el que `create_visualization` (agent_tools.py) prefija el spec Plotly. */
export const VISUALIZATION_MARKER = "VISUALIZATION_SPEC:";

/**
 * Extrae el spec Plotly del resultado de una tool, o null si no lo es.
 *
 * Tolera espacios/saltos por delante: el resultado atraviesa ADK (que envuelve los
 * retornos no-dict en `{"result": ...}`, ya desenvuelto en el backend) y el WS, y un
 * `startsWith` estricto convertía el gráfico en un muro de JSON base64 ante el menor
 * adorno. Sin marcador → null y el llamador pinta el texto tal cual.
 */
export function parseVisualizationSpec(output: string | null | undefined): object | null {
  if (!output) return null;
  const trimmed = output.trimStart();
  if (!trimmed.startsWith(VISUALIZATION_MARKER)) return null;
  try {
    const spec = JSON.parse(trimmed.slice(VISUALIZATION_MARKER.length));
    // Un spec sin trazas no es un gráfico: mejor enseñar el texto que un lienzo vacío.
    return spec && typeof spec === "object" && Array.isArray((spec as { data?: unknown }).data)
      ? (spec as object)
      : null;
  } catch {
    return null;
  }
}

/**
 * Gráfico Plotly interactivo renderizado in situ (chat y stream de operaciones).
 *
 * El backend ya manda el `template="plotly_dark"` aplicado; aquí sólo se fuerzan los
 * fondos transparentes y el color de tinta para que el gráfico se funda con la superficie
 * de la tarjeta en lugar de recortarse como una lámina blanca.
 */
export function VisualizationArtifact({ spec }: { spec: object }) {
  const fig = spec as { data?: unknown[]; layout?: object };
  return (
    <div className="mt-2 rounded-lg overflow-hidden border border-white/10">
      <Plot
        data={(fig.data ?? []) as Plotly.Data[]}
        layout={{
          ...(fig.layout ?? {}),
          paper_bgcolor: "rgba(0,0,0,0)",
          plot_bgcolor: "rgba(24,29,35,0.8)",
          font: { color: "#e2e4e7" },
          margin: { l: 40, r: 20, t: 30, b: 40 },
          autosize: true,
        }}
        config={{ displayModeBar: false, responsive: true }}
        style={{ width: "100%", minHeight: 240 }}
        useResizeHandler
      />
    </div>
  );
}
