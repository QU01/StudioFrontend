"use client";

import { useEffect, useRef, useState } from "react";
import { labelStyle } from "@/components/phy/ui";
import { useLocale, useT } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n";
import { pickL10n } from "@/lib/pipeline/catalogText";
import type { L10n } from "@/lib/pipeline/contracts";

/** D-225: only the metrics that really arrived in the events / manifest. The chart never invents a curve. */
export interface MetricPoint { step: number; value: number }
export interface LiveMetricSeries { name: "train" | "val"; points: MetricPoint[] }

export interface LiveMetricChartProps {
  series: LiveMetricSeries[];
  metric: L10n | string;
  unit: L10n | string;
  height?: number;
}

const CHART_WIDTH = 280;
const CHART_HEIGHT = 120;
const CHART_PADDING = 6;

const text = (value: L10n | string, locale: Locale): string =>
  typeof value === "string" ? value : pickL10n(value, locale);

const seriesColor = (name: LiveMetricSeries["name"]) => (name === "train" ? "var(--chart-1)" : "var(--chart-2)");

/** Straight polyline over the real steps; an empty series returns an empty path (nothing is drawn). */
export function seriesPath(points: MetricPoint[], width = CHART_WIDTH, height = CHART_HEIGHT, padding = CHART_PADDING): string {
  if (points.length === 0) return "";
  const steps = points.map(point => point.step);
  const values = points.map(point => point.value);
  const minStep = Math.min(...steps);
  const maxStep = Math.max(...steps);
  const minValue = Math.min(...values);
  const maxValue = Math.max(...values);
  const spanX = maxStep - minStep || 1;
  const spanY = maxValue - minValue || 1;
  const x = (step: number) => padding + ((step - minStep) / spanX) * (width - padding * 2);
  const y = (value: number) => height - padding - ((value - minValue) / spanY) * (height - padding * 2);
  return points.map((point, index) => `${index === 0 ? "M" : "L"}${x(point.step).toFixed(2)} ${y(point.value).toFixed(2)}`).join(" ");
}

/** Last real value formatted for the legend, with the locale's decimal separator. */
export function legendValue(points: MetricPoint[], locale: Locale): string | null {
  if (points.length === 0) return null;
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(points[points.length - 1].value);
}

export function LiveMetricChartView({ series, metric, unit, height = CHART_HEIGHT }: LiveMetricChartProps) {
  const t = useT();
  const { locale } = useLocale();
  const visible = series
    .map(entry => ({ name: entry.name, points: [...entry.points].sort((a, b) => a.step - b.step) }))
    .filter(entry => entry.points.length > 0);
  const label = t("pipeline.run.liveMetric", { metric: text(metric, locale), unit: text(unit, locale) });
  return (
    <figure className="m-0 flex flex-col gap-2 rounded-xl p-3" style={{ background: "var(--surface-2)" }}>
      <figcaption style={labelStyle}>{label}</figcaption>
      {visible.length === 0 ? (
        <p className="m-0 text-xs text-[var(--ink-muted)]">{t("pipeline.sheet.dataEmptyMetrics")}</p>
      ) : (
        <>
          <svg role="img" aria-label={label} viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`} width="100%" height={height} preserveAspectRatio="none">
            {visible.map(entry => (
              <path key={entry.name} data-series={entry.name} d={seriesPath(entry.points)} fill="none"
                stroke={seriesColor(entry.name)} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            ))}
          </svg>
          <div className="flex flex-wrap items-center gap-3">
            {visible.map(entry => {
              const value = legendValue(entry.points, locale);
              return (
                <span key={entry.name} className="inline-flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                  <span aria-hidden="true" className="h-0.5 w-4 rounded-full" style={{ background: seriesColor(entry.name) }} />
                  {entry.name === "train" ? t("pipeline.run.seriesTrain", { value: value ?? "" }) : t("pipeline.run.seriesVal", { value: value ?? "" })}
                </span>
              );
            })}
          </div>
        </>
      )}
    </figure>
  );
}

const seriesKey = (series: LiveMetricSeries[]) => JSON.stringify(series);

/** UI-SPEC S8: at most four repaints per second, whatever rate the run stream emits metrics at. */
export function useThrottledSeries(series: LiveMetricSeries[], intervalMs = 250): LiveMetricSeries[] {
  const [shown, setShown] = useState(series);
  const latest = useRef(series);
  const lastAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const key = seriesKey(series);
  useEffect(() => {
    latest.current = series;
    const elapsed = Date.now() - lastAt.current;
    if (elapsed >= intervalMs) {
      lastAt.current = Date.now();
      setShown(series);
      return;
    }
    if (timer.current !== null) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      lastAt.current = Date.now();
      setShown(latest.current);
    }, intervalMs - elapsed);
    // The array identity changes on every store update; the serialised series is the real input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, intervalMs]);
  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
  }, []);
  return shown;
}

/** Connected chart: the caller passes the real series; this only throttles the repaints. */
export function LiveMetricChart(props: LiveMetricChartProps) {
  return <LiveMetricChartView {...props} series={useThrottledSeries(props.series)} />;
}
