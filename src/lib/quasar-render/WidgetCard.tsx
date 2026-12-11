import type { CSSProperties } from "react";
import type { PublishedWidget } from "./types";
import { WidgetErrorBoundary } from "./WidgetErrorBoundary";
import { widgetComponentOf } from "./widgets";
import { useRenderLang, useRenderT, type RenderDict } from "./lang";

const TYPE_LABEL: Record<string, RenderDict<string>> = {
  PlotlyChart: { es: "Gráfico", en: "Chart" },
  MetricCard: { es: "Métrica", en: "Metric" },
  DataTable: { es: "Tabla", en: "Table" },
  Markdown: { es: "Texto", en: "Text" },
  qoi_comparison_table: { es: "Comparativa de QoIs", en: "QoI comparison" },
  pareto_overlay: { es: "Frentes de Pareto", en: "Pareto fronts" },
  theta_delta: { es: "Δθ", en: "Δθ" },
  CustomJS: { es: "Widget JS", en: "JS widget" },
};

const CARD_TEXT = {
  es: { unsupported: "Tipo de widget no soportado" },
  en: { unsupported: "Unsupported widget type" },
};

/** Tarjeta de un widget publicado: cabecera con título + cuerpo protegido por el boundary. */
export function WidgetCard({
  widget,
  style,
  className = "",
  showHeader = true,
}: {
  widget: PublishedWidget;
  style?: CSSProperties;
  className?: string;
  showHeader?: boolean;
}) {
  const lang = useRenderLang();
  const text = useRenderT(CARD_TEXT);
  const Comp = widgetComponentOf(widget.type);
  const title = typeof widget.config?.title === "string" && widget.config.title.trim() ? widget.config.title : null;
  const typeLabel = TYPE_LABEL[widget.type];
  const label = typeLabel ? typeLabel[lang] : widget.type;

  return (
    <section
      className={`flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-white/10 bg-quasar-elevated/80 ${className}`}
      style={style}
      data-widget-id={widget.id}
      data-widget-type={widget.type}
    >
      {showHeader && (
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-white/5 px-3 py-1.5">
          <h3 className="truncate text-[12px] font-semibold text-ink-primary">{title ?? label}</h3>
          <span className="shrink-0 font-mono text-[9px] uppercase tracking-wider text-ink-dim">{label}</span>
        </header>
      )}
      <div className="relative min-h-0 flex-1">
        <WidgetErrorBoundary resetKey={widget.id} lang={lang}>
          {Comp ? (
            <Comp widget={widget} />
          ) : (
            <div className="flex h-full items-center justify-center px-4 text-center text-xs text-ink-dim">
              {text.unsupported}
            </div>
          )}
        </WidgetErrorBoundary>
      </div>
    </section>
  );
}
