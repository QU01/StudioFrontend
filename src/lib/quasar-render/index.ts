/**
 * quasar-render — renderer canónico de publicaciones (dashboards y artículos).
 *
 * Copia espejo en `frontend/src/lib/quasar-render/`: mantener ambas idénticas.
 */
export * from "./types";
export { DashboardRenderer, cellsOf } from "./DashboardRenderer";
export { ArticleRenderer, renderNode, safeHref, safeImageSrc } from "./ArticleRenderer";
export { WidgetCard } from "./WidgetCard";
export { WidgetErrorBoundary } from "./WidgetErrorBoundary";
export { useMediaQuery } from "./useMediaQuery";
export { loadPlotly, darkLayout, seriesColor, SERIES_PALETTE, type PlotlyModule } from "./plotly";
export * from "./widgets";
export * from "./sandbox/protocol";
