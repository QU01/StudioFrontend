"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import ReactMarkdown from "react-markdown";
import type { Widget, RunSummary } from "./types";
import { customJsConfigOf, designRunOf, resolveNested } from "./types";
import { CustomJsWidget } from "./customjs/CustomJsWidget";
import type { DesignRunResult, ParetoCandidate } from "@/lib/designers";
import { DJANGO_API_BASE, fetchWithAuth } from "@/lib/auth";
import { DemoRunBadge } from "@/components/pipeline/run/DemoRunBadge";

const Plot = dynamic(() => import("react-plotly.js"), { ssr: false });

// ── Colores de marca para data-viz (plotly no resuelve var(); se leen del DOM) ──
// Fallbacks en rgb() (no hex de 6 dígitos) — la regla dura del UI-SPEC prohíbe hex
// hardcodeado. En el navegador siempre gana getComputedStyle; el rgb() sólo cubre
// el paso SSR (donde estos widgets ni siquiera se montan: viven en GridLayout ssr:false).
function tokenColor(name: string, fallback: string): string {
  if (typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

/** Paleta de series: electric (primario) → cyan → tonos ink (data-viz secundaria). */
function seriesPalette(): string[] {
  return [
    tokenColor("--electric", "rgb(58,160,255)"),
    tokenColor("--cyan", "rgb(92,200,232)"),
    tokenColor("--ink-dim", "rgb(120,144,156)"),
    tokenColor("--ink-muted", "rgb(176,190,197)"),
  ];
}
function seriesColor(i: number): string {
  const p = seriesPalette();
  return p[i % p.length];
}

// ── Fetch multi-run cacheado por run_id (D-105) ───────────────────────────────
// El historial de /runs/ ya trae los resultados embebidos; se indexa por id una
// sola vez y se comparte entre widgets (cache módulo). Las corridas de diseño
// llevan el engine anidado en results.design_run (designRunOf).
const runCache = new Map<number, RunSummary>();

interface MultiRunState {
  loading: boolean;
  error: string | null;
  runs: RunSummary[];
}

function useDesignRuns(runIds: number[]): MultiRunState {
  const key = runIds.join(",");
  const [state, setState] = useState<MultiRunState>({ loading: true, error: null, runs: [] });

  useEffect(() => {
    let cancelled = false;
    const ids = key ? key.split(",").map(Number) : [];
    async function load() {
      const missing = ids.filter(id => !runCache.has(id));
      if (missing.length > 0) {
        try {
          const res = await fetchWithAuth(`${DJANGO_API_BASE}/runs/`);
          const data = await res.json();
          if (Array.isArray(data)) for (const r of data) runCache.set(r.id, r as RunSummary);
        } catch {
          if (!cancelled) setState({ loading: false, error: "No se pudieron cargar las corridas.", runs: [] });
          return;
        }
      }
      if (cancelled) return;
      const runs = ids.map(id => runCache.get(id)).filter((r): r is RunSummary => !!r);
      setState({ loading: false, error: null, runs });
    }
    setState(s => ({ ...s, loading: true }));
    load();
    return () => { cancelled = true; };
  }, [key]);

  return state;
}

const EMPTY_COMPARISON = "Selecciona dos o más corridas para comparar QoIs, frentes de Pareto y parámetros θ.";

function ComparisonEmpty() {
  return (
    <div className="flex items-center justify-center h-full px-6 text-center">
      <p className="text-[12px] leading-snug" style={{ color: "var(--ink-dim)" }}>{EMPTY_COMPARISON}</p>
    </div>
  );
}

function ComparisonLoading() {
  return (
    <div className="flex items-center justify-center h-full">
      <div className="animate-pulse text-[11px]" style={{ color: "var(--ink-dim)" }}>Cargando corridas…</div>
    </div>
  );
}

function ComparisonError({ message }: { message: string }) {
  return (
    <div className="flex items-center justify-center h-full px-6 text-center">
      <p className="text-[12px]" style={{ color: "var(--error)" }}>{message}</p>
    </div>
  );
}

/** Candidato recomendado de una corrida (o null si el engine retuvo "No sé"). */
function recommendedOf(dr: DesignRunResult): ParetoCandidate | null {
  const idx = dr.recommended;
  if (idx == null || idx < 0) return null;
  return dr.pareto_front?.[idx] ?? null;
}

function numOf(c: ParetoCandidate | null, name: string): number {
  if (!c) return NaN;
  const v = c[name];
  return typeof v === "number" ? v : NaN;
}

function fmtNum(v: number): string {
  if (!Number.isFinite(v)) return "—";
  return v.toLocaleString(undefined, { maximumSignificantDigits: 4 });
}

/** σ CALIBRADA por candidato (D-75); fallback honesto a la cruda pre-Fase-3. */
function sigmaOf(c: ParetoCandidate | null): { value: number; calibrated: boolean } | null {
  if (!c) return null;
  if (typeof c.sigma_calibrated === "number" && Number.isFinite(c.sigma_calibrated)) {
    return { value: c.sigma_calibrated, calibrated: true };
  }
  if (typeof c.sigma === "number" && Number.isFinite(c.sigma)) {
    return { value: c.sigma, calibrated: false };
  }
  return null;
}

interface RunColumn {
  id: number;
  dr: DesignRunResult;
  candidate: ParetoCandidate | null;
}

function toColumns(runs: RunSummary[]): RunColumn[] {
  const cols: RunColumn[] = [];
  for (const r of runs) {
    const dr = designRunOf(r);
    if (!dr) continue;
    cols.push({ id: r.id, dr, candidate: recommendedOf(dr) });
  }
  return cols;
}

// (1) Tabla comparativa de QoIs con bandas σ — filas=QoIs, columnas=runs.
function QoiComparisonTable({ config }: { config: Record<string, unknown> }) {
  const runIds = (config.run_ids as number[] | undefined) ?? [];
  const { loading, error, runs } = useDesignRuns(runIds);

  if (runIds.length < 2) return <ComparisonEmpty />;
  if (loading) return <ComparisonLoading />;
  if (error) return <ComparisonError message={error} />;

  const cols = toColumns(runs);
  if (cols.length === 0) return <ComparisonError message="Las corridas seleccionadas no son de diseño." />;

  const requested = (config.qois as string[] | undefined) ?? [];
  const allQois = new Set<string>();
  for (const c of cols) for (const q of c.dr.qoi_names ?? []) allQois.add(q);
  const qois = requested.length > 0 ? requested.filter(q => allQois.has(q)) : [...allQois];

  const cyan = "var(--cyan)"; // bandas σ = data-viz secundaria (UI-SPEC § Color)

  return (
    <div className="overflow-auto h-full w-full">
      <table className="text-[11px] border-collapse w-full font-mono tabular-nums">
        <thead className="sticky top-0" style={{ background: "var(--surface-2)" }}>
          <tr>
            <th className="px-2 py-1 text-left font-semibold border-b whitespace-nowrap"
                style={{ color: "var(--ink-dim)", borderColor: "rgba(255,255,255,0.1)" }}>QoI</th>
            {cols.map(c => (
              <th key={c.id} className="px-2 py-1 text-right font-semibold border-b whitespace-nowrap"
                  style={{ color: "var(--ink-muted)", borderColor: "rgba(255,255,255,0.1)" }}>
                Run #{c.id}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {qois.map(q => (
            <tr key={q} className="border-b" style={{ borderColor: "rgba(255,255,255,0.05)" }}>
              <td className="px-2 py-1 whitespace-nowrap" style={{ color: "var(--ink-muted)" }}>{q}</td>
              {cols.map(c => {
                if (!c.candidate) {
                  return <td key={c.id} className="px-2 py-1 text-right" style={{ color: "var(--warning)" }}>No sé</td>;
                }
                const val = numOf(c.candidate, q);
                const s = sigmaOf(c.candidate);
                return (
                  <td key={c.id} className="px-2 py-1 text-right whitespace-nowrap" style={{ color: "var(--ink-primary)" }}>
                    {fmtNum(val)}
                    {s ? (
                      <span style={{ color: cyan }}> ± {fmtNum(2 * s.value)}{s.calibrated ? "" : "*"}</span>
                    ) : (
                      <span style={{ color: "var(--ink-dim)" }}> · σ n/d</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="px-2 py-1 text-[9px]" style={{ color: "var(--ink-dim)" }}>
        Valor del candidato recomendado ± 2σ calibrada. * = σ cruda (pre-Fase-3), no garantía.
      </div>
    </div>
  );
}

// (2) Overlay de frentes de Pareto — una traza scatter por run.
function ParetoOverlay({ config }: { config: Record<string, unknown> }) {
  const runIds = (config.run_ids as number[] | undefined) ?? [];
  const { loading, error, runs } = useDesignRuns(runIds);

  const cols = useMemo(() => toColumns(runs), [runs]);
  const { traces, xAxis, yAxis } = useMemo(() => {
    const allQois = new Set<string>();
    for (const c of cols) for (const q of c.dr.qoi_names ?? []) allQois.add(q);
    const qoiList = [...allQois];
    const xAxis = String(config.x_axis ?? qoiList[0] ?? "");
    const yAxis = String(config.y_axis ?? qoiList[1] ?? qoiList[0] ?? "");
    const traces = cols.map((c, i) => {
      const xs: number[] = [];
      const ys: number[] = [];
      for (const cand of c.dr.pareto_front ?? []) {
        xs.push(numOf(cand, xAxis));
        ys.push(numOf(cand, yAxis));
      }
      return {
        x: xs,
        y: ys,
        mode: "markers" as const,
        type: "scattergl" as const,
        name: `Run #${c.id}`,
        marker: { size: 8, color: seriesColor(i), opacity: 0.8 },
      };
    });
    return { traces, xAxis, yAxis };
  }, [cols, config.x_axis, config.y_axis]);

  if (runIds.length < 2) return <ComparisonEmpty />;
  if (loading) return <ComparisonLoading />;
  if (error) return <ComparisonError message={error} />;
  if (cols.length === 0) return <ComparisonError message="Las corridas seleccionadas no son de diseño." />;

  return (
    <Plot
      data={traces as never[]}
      layout={{
        paper_bgcolor: "transparent",
        plot_bgcolor: tokenColor("--surface-2", "rgb(26,35,50)"),
        font: { color: "rgba(255,255,255,0.5)", size: 10 },
        margin: { t: 20, b: 40, l: 50, r: 10 },
        autosize: true,
        xaxis: { title: { text: xAxis } },
        yaxis: { title: { text: yAxis } },
        legend: { bgcolor: "transparent", font: { color: "rgba(255,255,255,0.5)", size: 9, family: "monospace" } },
      } as never}
      config={{ displayModeBar: false, responsive: true }}
      style={{ width: "100%", height: "100%" }}
      useResizeHandler
    />
  );
}

// (3) Δθ — delta de parámetros θ del candidato recomendado vs. la línea base.
function ThetaDelta({ config }: { config: Record<string, unknown> }) {
  const runIds = (config.run_ids as number[] | undefined) ?? [];
  const { loading, error, runs } = useDesignRuns(runIds);

  if (runIds.length < 2) return <ComparisonEmpty />;
  if (loading) return <ComparisonLoading />;
  if (error) return <ComparisonError message={error} />;

  const cols = toColumns(runs);
  if (cols.length === 0) return <ComparisonError message="Las corridas seleccionadas no son de diseño." />;

  const base = cols[0];
  const baseTheta = base.candidate?.theta ?? [];
  const names = base.dr.theta_names ?? baseTheta.map((_, i) => `θ${i}`);

  return (
    <div className="overflow-auto h-full w-full">
      <table className="text-[11px] border-collapse w-full font-mono tabular-nums">
        <thead className="sticky top-0" style={{ background: "var(--surface-2)" }}>
          <tr>
            <th className="px-2 py-1 text-left font-semibold border-b whitespace-nowrap"
                style={{ color: "var(--ink-dim)", borderColor: "rgba(255,255,255,0.1)" }}>θ</th>
            {cols.map((c, i) => (
              <th key={c.id} className="px-2 py-1 text-right font-semibold border-b whitespace-nowrap"
                  style={{ color: "var(--ink-muted)", borderColor: "rgba(255,255,255,0.1)" }}>
                Run #{c.id}{i === 0 ? " (base)" : ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {names.map((name, ti) => (
            <tr key={name} className="border-b" style={{ borderColor: "rgba(255,255,255,0.05)" }}>
              <td className="px-2 py-1 whitespace-nowrap" style={{ color: "var(--ink-muted)" }}>{name}</td>
              {cols.map((c, ci) => {
                const theta = c.candidate?.theta ?? [];
                const v = theta[ti];
                if (typeof v !== "number") {
                  return <td key={c.id} className="px-2 py-1 text-right" style={{ color: "var(--warning)" }}>No sé</td>;
                }
                const b = baseTheta[ti];
                const showDelta = ci > 0 && typeof b === "number" && b !== 0;
                const deltaPct = showDelta ? ((v - (b as number)) / (b as number)) * 100 : NaN;
                return (
                  <td key={c.id} className="px-2 py-1 text-right whitespace-nowrap" style={{ color: "var(--ink-primary)" }}>
                    {fmtNum(v)}
                    {showDelta && Number.isFinite(deltaPct) && (
                      <span style={{ color: "var(--ink-dim)" }}>
                        {" "}({deltaPct >= 0 ? "+" : ""}{deltaPct.toFixed(1)}%)
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="px-2 py-1 text-[9px]" style={{ color: "var(--ink-dim)" }}>
        θ del candidato recomendado; Δ% relativo a Run #{base.id} (línea base).
      </div>
    </div>
  );
}

function PlotlyChartWidget({ data }: { data: unknown }) {
  if (!data || typeof data !== "object") {
    return <div className="flex items-center justify-center h-full text-white/20 text-xs">No chart data</div>;
  }
  const d = data as Record<string, unknown>;
  const traces = (d.traces ?? [d]) as never[];
  const layout = (d.layout ?? {}) as object;
  return (
    <Plot
      data={traces}
      layout={{
        ...layout,
        paper_bgcolor: "transparent",
        plot_bgcolor: "#1a2030",
        font: { color: "rgba(255,255,255,0.5)", size: 10 },
        margin: { t: 20, b: 40, l: 50, r: 10 },
        autosize: true,
        legend: { bgcolor: "transparent", font: { color: "rgba(255,255,255,0.4)", size: 9 } },
      } as never}
      config={{ displayModeBar: false, responsive: true }}
      style={{ width: "100%", height: "100%" }}
      useResizeHandler
    />
  );
}

function MetricCardWidget({ data, config }: { data: unknown; config: Record<string, unknown> }) {
  const value = data != null ? String(data) : "—";
  const suffix = String(config.suffix ?? "");
  const isNumeric = !isNaN(Number(data));
  return (
    <div className="flex flex-col items-center justify-center h-full px-4">
      <div className="text-3xl font-bold text-[#007bff]" style={{ fontVariantNumeric: "tabular-nums" }}>
        {isNumeric ? Number(data).toLocaleString(undefined, { maximumFractionDigits: 4 }) : value}
        {suffix && <span className="text-lg text-white/40 ml-1">{suffix}</span>}
      </div>
      {!!config.title && <div className="text-[11px] text-white/40 mt-1">{String(config.title)}</div>}
    </div>
  );
}

function DataTableWidget({ data }: { data: unknown }) {
  const rows = Array.isArray(data) ? data as Record<string, unknown>[] : [];
  if (rows.length === 0) return <div className="flex items-center justify-center h-full text-white/20 text-xs">No data</div>;
  const cols = Object.keys(rows[0]);
  return (
    <div className="overflow-auto h-full w-full">
      <table className="text-[11px] border-collapse w-full">
        <thead className="sticky top-0 bg-[#1a2030]">
          <tr>
            {cols.map(c => <th key={c} className="px-2 py-1 text-left text-white/50 font-semibold border-b border-white/10 whitespace-nowrap">{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 100).map((row, i) => (
            <tr key={i} className="border-b border-white/5 hover:bg-white/5">
              {cols.map(c => <td key={c} className="px-2 py-1 text-white/60 whitespace-nowrap max-w-[120px] truncate">{row[c] == null ? <i className="text-white/20">null</i> : String(row[c])}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MarkdownWidget({ config }: { config: Record<string, unknown> }) {
  const content = String(config.content ?? "*No content. Edit this widget to add markdown.*");
  return (
    <div className="overflow-auto h-full p-3 text-[12px] text-white/70 prose prose-invert prose-sm max-w-none">
      <ReactMarkdown>{content}</ReactMarkdown>
    </div>
  );
}

/**
 * D-227(b)/S13: el payload de una corrida persistida trae `con_nodos_demo` y `demo_nodes` (11.5-35).
 * Devuelve los nodos Demo, o null si el payload no viene de una corrida con nodos Demo.
 */
export function demoNodesOf(payload: unknown): string[] | null {
  if (!payload || typeof payload !== "object") return null;
  const { con_nodos_demo, demo_nodes } = payload as { con_nodos_demo?: unknown; demo_nodes?: unknown };
  if (con_nodos_demo !== true) return null;
  return Array.isArray(demo_nodes) ? demo_nodes.filter((n): n is string => typeof n === "string") : [];
}

/** La marca nunca bloquea ni tapa el widget (D-228): flota en la esquina de la cabecera del contenido. */
export function WidgetRenderer({ widget, value }: { widget: Widget; value: unknown }) {
  const demoNodes = demoNodesOf(value);
  if (!demoNodes) return <WidgetBody widget={widget} value={value} />;
  return (
    <div className="relative h-full">
      <div className="absolute left-1.5 top-1.5 z-10">
        <DemoRunBadge nodes={demoNodes} />
      </div>
      <WidgetBody widget={widget} value={value} />
    </div>
  );
}

function WidgetBody({ widget, value }: { widget: Widget; value: unknown }) {
  const resolved = widget.binding.field_path
    ? resolveNested(value, widget.binding.field_path)
    : value;

  switch (widget.type) {
    case "PlotlyChart": return <PlotlyChartWidget data={resolved ?? value} />;
    case "MetricCard":  return <MetricCardWidget data={resolved ?? value} config={widget.config} />;
    case "DataTable":   return <DataTableWidget data={resolved ?? value} />;
    case "Markdown":    return <MarkdownWidget config={widget.config} />;
    case "qoi_comparison_table": return <QoiComparisonTable config={widget.config} />;
    case "pareto_overlay":       return <ParetoOverlay config={widget.config} />;
    case "theta_delta":          return <ThetaDelta config={widget.config} />;
    case "CustomJS": {
      // 260913-dqw: artefacto JS/Three.js. `resolved` ya es el nodo entero si no hay
      // field_path (api.data); el código vacío se explica en vez de montar nada.
      const cfg = customJsConfigOf(widget.config);
      if (!cfg.code.trim()) {
        return <div className="flex items-center justify-center h-full text-white/20 text-xs px-4 text-center">Sin código. Selecciona el widget y pulsa «Editar código».</div>;
      }
      return <CustomJsWidget config={cfg} data={resolved} />;
    }
  }
}
