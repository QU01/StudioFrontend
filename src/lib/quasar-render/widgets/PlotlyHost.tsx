import { useEffect, useRef, useState } from "react";
import { loadPlotly, type PlotlyModule } from "../plotly";
import { useRenderT } from "../lang";

/**
 * Contenedor que pinta trazas Plotly con `Plotly.react` sobre un div propio.
 * Carga Plotly en diferido, re-pinta cuando cambian los datos y sigue al tamaño del
 * contenedor con ResizeObserver. Nunca lanza: los errores se muestran como texto.
 */
export function PlotlyHost({
  data,
  layout,
  config,
}: {
  data: unknown[];
  layout: Record<string, unknown>;
  config?: Record<string, unknown>;
}) {
  const tx = useRenderT({
    es: { failed: "No se pudo cargar el gráfico", loading: "Cargando gráfico…" },
    en: { failed: "Could not load the chart", loading: "Loading chart…" },
  });
  const ref = useRef<HTMLDivElement | null>(null);
  const [plotly, setPlotly] = useState<PlotlyModule | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    loadPlotly().then(
      (mod) => {
        if (alive) setPlotly(mod);
      },
      (e: unknown) => {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      },
    );
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!plotly || !el) return;
    let cancelled = false;
    const draw = () => {
      if (cancelled) return;
      try {
        void plotly.react(
          el,
          data as Parameters<PlotlyModule["react"]>[1],
          layout as Parameters<PlotlyModule["react"]>[2],
          { displayModeBar: false, responsive: true, ...(config ?? {}) } as Parameters<
            PlotlyModule["react"]
          >[3],
        );
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    };
    draw();
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            if (cancelled || !el.clientWidth || !el.clientHeight) return;
            try {
              void plotly.Plots.resize(el);
            } catch {
              /* el gráfico aún no existe */
            }
          })
        : null;
    ro?.observe(el);
    return () => {
      cancelled = true;
      ro?.disconnect();
    };
  }, [plotly, data, layout, config]);

  useEffect(() => {
    const el = ref.current;
    return () => {
      if (plotly && el) {
        try {
          plotly.purge(el);
        } catch {
          /* ya purgado */
        }
      }
    };
  }, [plotly]);

  if (error) {
    return (
      <div className="flex h-full items-center justify-center px-4 text-center text-xs text-red-300">
        {tx.failed}: {error}
      </div>
    );
  }
  return (
    <div className="relative h-full w-full">
      {!plotly && (
        <div className="absolute inset-0 flex items-center justify-center text-[11px] text-ink-dim animate-pulse">
          {tx.loading}
        </div>
      )}
      <div ref={ref} className="h-full w-full" />
    </div>
  );
}
