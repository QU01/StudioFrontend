import type { ComponentType } from "react";
import type { PublishedWidget, WidgetType } from "../types";
import { CustomJsFrame } from "./CustomJsFrame";
import { DataTable } from "./DataTable";
import { MarkdownWidget } from "./MarkdownWidget";
import { MetricCard } from "./MetricCard";
import { ParetoOverlay } from "./ParetoOverlay";
import { PlotlyChart } from "./PlotlyChart";
import { QoiComparisonTable } from "./QoiComparisonTable";
import { ThetaDelta } from "./ThetaDelta";

export type WidgetComponent = ComponentType<{ widget: PublishedWidget }>;

/** Mapa `type → componente`. Un tipo desconocido no tiene entrada (el host lo explica). */
export const WIDGET_COMPONENTS: Readonly<Record<WidgetType, WidgetComponent>> = {
  PlotlyChart,
  MetricCard,
  DataTable,
  Markdown: MarkdownWidget,
  qoi_comparison_table: QoiComparisonTable,
  pareto_overlay: ParetoOverlay,
  theta_delta: ThetaDelta,
  CustomJS: CustomJsFrame,
};

export function widgetComponentOf(type: string): WidgetComponent | null {
  return Object.prototype.hasOwnProperty.call(WIDGET_COMPONENTS, type)
    ? WIDGET_COMPONENTS[type as WidgetType]
    : null;
}

export { CustomJsFrame, DataTable, MarkdownWidget, MetricCard, ParetoOverlay, PlotlyChart, QoiComparisonTable, ThetaDelta };
export { PlotlyHost } from "./PlotlyHost";
