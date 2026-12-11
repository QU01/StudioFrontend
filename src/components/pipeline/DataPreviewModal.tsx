"use client";

// @pipeline-ui-gate

import { useEffect, useCallback, useState } from "react";
import dynamic from "next/dynamic";
import {
  X, Database, Filter, Columns2, Eraser, BarChart2, Scissors, Brain, LineChart,
  Atom, Sigma, Waves, Compass, Cuboid, File, Box, Wind, Layers, Table,
} from "lucide-react";
import { NODE_META, type NodeKind } from "./nodeTypes";
import type { NodeResult } from "@/lib/api";
import { readPhyTrace } from "@/lib/phyTrace";
import { OptimizerTree } from "@/components/phy/OptimizerTree";
import type { CadArtifact } from "@/lib/cadGenerators";
import { cadArtifactFilename } from "@/lib/cadGenerators";
import { CadNodeView } from "@/components/pipeline/run/CadNodeView";
import { Badge, Notice } from "@/components/phy/ui";
import { useLocale, useT } from "@/lib/i18n";
import type { PipelineApi } from "@/lib/pipeline/api";
import { isPipelineLocked, usePipelineStore } from "@/stores/pipeline";
import { createParamsChangeHandler } from "@/components/pipeline/canvas/CanvasTab";
import { VizChart } from "@/components/pipeline/viz/VizChart";
import { VizOptionsPanel } from "@/components/pipeline/viz/VizOptionsPanel";
import { DataGrid, DataGridOptionsContext } from "@/components/pipeline/viz/DataGrid";
import { effectiveVizOptions } from "@/lib/pipeline/vizChart";

import { exportPipelineModel, API_BASE } from "@/lib/api";
import { fetchWithAuth } from "@/lib/auth";

const Plot = dynamic(() => import("react-plotly.js"), { ssr: false });

const ICON_MAP: Record<string, React.ElementType> = {
  Database, Filter, Columns2, Eraser, BarChart2, Scissors, Brain, LineChart,
  // Física (D-55) + phycore (08-32) + cadGeometry (09-13): sin estos 5 el preview caía al
  // fallback Database.
  Atom, Sigma, Waves, Compass, Cuboid,
  // Simulación (fase 32.6 del CFD).
  Box, Wind, Layers, Table,
};

/** D-217: «Ver todos los datos» de una corrida guardada; la tabla se pide al backend por páginas. */
export interface DataPreviewSource {
  runId: string;
  nodeId: string;
  port?: string;
}

interface DataPreviewModalProps {
  nodeKind: NodeKind;
  nodeLabel?: string;
  result: NodeResult;
  onClose: () => void;
  /** Con `source` la tabla sale de `getNodeOutput` (corrida persistida), nunca de la memoria del navegador. */
  source?: DataPreviewSource;
  /** Cliente del pipeline; por defecto el del store. */
  api?: Pick<PipelineApi, "getNodeOutput" | "getNodeResult">;
}

// Los gráficos de Plotly no resuelven `var(--x)`: se leen los tokens del documento al pintar y, fuera del
// navegador, se usa el mismo tono en notación rgb().
function tokenColor(name: string, fallback: string): string {
  if (typeof document === "undefined") return fallback;
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return /^(#|rgb|hsl)/i.test(raw) ? raw : fallback;
}

interface PlotTheme {
  surface: string;
  electric: string;
  success: string;
  warning: string;
}

function plotTheme(): PlotTheme {
  return {
    surface: tokenColor("--surface-2", "rgb(26, 35, 50)"),
    electric: tokenColor("--electric", "rgb(58, 160, 255)"),
    success: tokenColor("--success", "rgb(34, 197, 94)"),
    warning: tokenColor("--warning", "rgb(245, 158, 11)"),
  };
}

const PLOT_INK = "rgba(255,255,255,0.5)";
const PLOT_GRID = "rgba(255,255,255,0.06)";

/** Título de un layout de Plotly: cadena o `{text}` (figuras nuevas de visualizeOutput). */
function layoutTitle(title: unknown): string {
  if (title && typeof title === "object" && "text" in title) return String((title as { text?: unknown }).text ?? "");
  return typeof title === "string" ? title : "";
}

function plotBase(theme: PlotTheme) {
  return { paper_bgcolor: "transparent", plot_bgcolor: theme.surface, font: { color: PLOT_INK, size: 12 } };
}

// ── Data table ────────────────────────────────────────────────────────────────
function GridTable({ columns, rows, startIndex = 0, paged = false }: { columns: string[]; rows: unknown[][]; startIndex?: number; paged?: boolean }) {
  return <DataGrid columns={columns} rows={rows} startIndex={startIndex} paged={paged} />;
}

function DataTable({ rows }: { rows: Record<string, unknown>[] }) {
  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
  return <GridTable columns={columns} rows={rows.map((row) => columns.map((c) => row[c]))} />;
}

// ── Salida de una corrida persistida (D-217) ─────────────────────────────────
export const OUTPUT_PAGE_SIZE = 100;

export interface OutputPage {
  columns: string[];
  rows: unknown[][];
  total: number;
}

/** Una página de 100 filas de la salida guardada; sólo viaja la página pedida. */
export function loadOutputPage(
  api: Pick<PipelineApi, "getNodeOutput">,
  source: DataPreviewSource,
  offset: number,
): Promise<OutputPage> {
  return api.getNodeOutput(source.runId, source.nodeId, source.port, offset, OUTPUT_PAGE_SIZE);
}

export type OutputViewState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; page: OutputPage; offset: number };

export function OutputView({ view, onPrev, onNext }: { view: OutputViewState; onPrev: () => void; onNext: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  if (view.kind === "loading") {
    return <p role="status" className="text-[var(--ink-muted)] text-[12px] p-4">{t("pipeline.modals.dataPreview.output.loading")}</p>;
  }
  if (view.kind === "error") {
    return (
      <div className="p-4">
        <Notice tone="err">{t("pipeline.modals.dataPreview.output.loadError", { message: view.message })}</Notice>
      </div>
    );
  }
  const { page, offset } = view;
  const from = offset + 1;
  const to = offset + page.rows.length;
  const hasPrev = offset > 0;
  const hasNext = to < page.total;
  const control = "px-3 py-2 rounded-lg text-[12px] font-semibold border border-white/10 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-white/5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors";
  return (
    <>
      <div className="flex items-center justify-between gap-3 px-4 py-2 shrink-0 border-b border-white/5" role="group" aria-label={t("pipeline.modals.dataPreview.output.pagination")}>
        <span className="text-[12px] text-[var(--ink-muted)]" aria-live="polite">
          {page.rows.length > 0 ? t("pipeline.modals.dataPreview.output.range", { from, to, total: page.total.toLocaleString(locale) }) : t("pipeline.modals.dataPreview.noRows")}
        </span>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onPrev} disabled={!hasPrev} className={control}>{t("pipeline.modals.dataPreview.output.previous")}</button>
          <button type="button" onClick={onNext} disabled={!hasNext} className={control}>{t("pipeline.modals.dataPreview.output.next")}</button>
        </div>
      </div>
      <GridTable columns={page.columns} rows={page.rows} startIndex={offset} paged={page.total > page.rows.length} />
    </>
  );
}

export type NodeResultState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; result: Partial<NodeResult> };

/** Gráfico, métricas y demás extras que la corrida guardó para el nodo; sólo viajan los que el modal pinta. */
export function NodeResultNotice({ state, expectsChart }: { state: NodeResultState; expectsChart: boolean }) {
  const t = useT();
  if (state.kind === "loading") {
    return <p role="status" className="text-[var(--ink-muted)] text-[12px] p-4">{t("pipeline.modals.dataPreview.result.loading")}</p>;
  }
  if (state.kind === "error") {
    return <div className="p-4"><Notice tone="err">{t("pipeline.modals.dataPreview.result.loadError", { message: state.message })}</Notice></div>;
  }
  if (expectsChart && !state.result.chart) {
    return <div className="p-4"><Notice tone="info">{t("pipeline.modals.dataPreview.result.noChart")}</Notice></div>;
  }
  return null;
}

function RunOutputPanel({ source, api }: { source: DataPreviewSource; api: Pick<PipelineApi, "getNodeOutput"> }) {
  const [offset, setOffset] = useState(0);
  // El resultado lleva la clave de su petición: mientras no coincide con la actual, la vista está cargando.
  const key = `${source.runId}|${source.nodeId}|${source.port ?? ""}|${offset}`;
  const [loaded, setLoaded] = useState<{ key: string; page?: OutputPage; error?: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadOutputPage(api, source, offset).then(
      (page) => { if (!cancelled) setLoaded({ key, page }); },
      (e: unknown) => { if (!cancelled) setLoaded({ key, error: e instanceof Error ? e.message : String(e) }); },
    );
    return () => { cancelled = true; };
  }, [api, source, offset, key]);

  const view: OutputViewState =
    !loaded || loaded.key !== key ? { kind: "loading" }
    : loaded.page ? { kind: "ready", page: loaded.page, offset }
    : { kind: "error", message: loaded.error ?? "" };

  return (
    <OutputView
      view={view}
      onPrev={() => setOffset((o) => Math.max(0, o - OUTPUT_PAGE_SIZE))}
      onNext={() => setOffset((o) => o + OUTPUT_PAGE_SIZE)}
    />
  );
}

// ── Metric card ───────────────────────────────────────────────────────────────
function MetricCard({ label, value, color = "var(--electric)" }: { label: string; value: string | number; color?: string }) {
  return (
    <div className="bg-[var(--surface-2)] rounded-xl p-4 text-center flex flex-col gap-1">
      <div className="font-semibold text-[20px]" style={{ color }}>{value}</div>
      <div className="text-[var(--ink-dim)] text-[12px] uppercase tracking-widest">{label}</div>
    </div>
  );
}

// ── Charts section ────────────────────────────────────────────────────────────
function ModelCharts({ result, nodeKind, runId, nodeId }: { result: NodeResult; nodeKind: string; runId?: string; nodeId: string }) {
  const t = useT();
  const { metrics, confusion_matrix, roc_curve, feature_importance, residuals, train_rows, test_rows } = result;
  const theme = plotTheme();
  const base = plotBase(theme);
  const m = (key: string) => t(`pipeline.modals.dataPreview.metrics.${key}`);
  const c = (key: string) => t(`pipeline.modals.dataPreview.charts.${key}`);
  const actionClass = "flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-[12px] font-semibold transition-all";

  return (
    <div className="space-y-6 p-4">
      {/* Save Checkpoint / Export Buttons for Neural Networks */}
      {nodeKind === "trainNeuralNetwork" && (
        <div className="flex items-center gap-3 bg-[var(--surface-2)] p-4 rounded-xl border border-white/5">
          <button
            onClick={() => {
              const name = window.prompt(t("pipeline.modals.dataPreview.checkpointPrompt"), "pipeline_checkpoint") || "pipeline_checkpoint";
              fetchWithAuth(`${API_BASE}/api/nn/checkpoint/save`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name })
              })
                .then(res => res.json())
                .then(data => alert(t("pipeline.modals.dataPreview.checkpointSaved", { filename: data.filename })))
                .catch(e => alert(t("pipeline.modals.dataPreview.saveFailed", { message: e.message })));
            }}
            className={`${actionClass} text-[var(--success)] hover:bg-[var(--success)]/20`}
            style={{ background: "color-mix(in oklch, var(--success) 10%, transparent)", border: "1px solid color-mix(in oklch, var(--success) 30%, transparent)" }}
          >
            {t("pipeline.modals.dataPreview.saveCheckpoint")}
          </button>
          <button
            disabled={!runId || !nodeId}
            title={runId ? undefined : t("pipeline.run.noRunsTitle")}
            onClick={() => runId && exportPipelineModel(runId, nodeId, "onnx").catch((e) => alert(t("pipeline.modals.dataPreview.exportFailed", { message: e.message })))}
            className={`${actionClass} text-[var(--electric)] hover:bg-[var(--electric)]/20 disabled:opacity-50 disabled:cursor-not-allowed`}
            style={{ background: "color-mix(in oklch, var(--electric) 10%, transparent)", border: "1px solid color-mix(in oklch, var(--electric) 30%, transparent)" }}
          >
            {t("pipeline.modals.dataPreview.exportOnnx")}
          </button>
        </div>
      )}
      {/* Classification metrics */}
      {metrics && (metrics.task === "classification" || (!metrics.task && metrics.accuracy != null)) && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {metrics.accuracy != null && (
              <MetricCard label={m("accuracy")} value={`${(metrics.accuracy * 100).toFixed(2)}%`} color="var(--success)" />
            )}
            {metrics.f1 != null && (
              <MetricCard label={m("f1")} value={metrics.f1.toFixed(4)} color="var(--electric)" />
            )}
            {metrics.target && (
              <MetricCard label={m("target")} value={metrics.target} color="var(--warning)" />
            )}
            {metrics.algorithm && (
              <MetricCard label={m("algorithm")} value={metrics.algorithm.replace(/_/g, " ")} color="var(--electric-bright)" />
            )}
          </div>
        </>
      )}

      {/* Regression metrics */}
      {metrics && metrics.task === "regression" && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {metrics.r2 != null && <MetricCard label="R²" value={metrics.r2.toFixed(4)} color="var(--electric)" />}
          {metrics.rmse != null && <MetricCard label="RMSE" value={metrics.rmse.toFixed(4)} color="var(--warning)" />}
          {metrics.mse != null && <MetricCard label="MSE" value={metrics.mse.toFixed(4)} color="var(--success)" />}
          {metrics.target && <MetricCard label={m("target")} value={metrics.target} color="var(--electric-bright)" />}
          {metrics.algorithm && <MetricCard label={m("algorithm")} value={metrics.algorithm.replace(/_/g, " ")} color="var(--cyan)" />}
        </div>
      )}

      {/* Clustering metrics */}
      {metrics && metrics.task === "clustering" && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {metrics.n_clusters_found != null && <MetricCard label={m("clustersFound")} value={metrics.n_clusters_found} color="var(--electric-bright)" />}
          {metrics.silhouette != null && <MetricCard label={m("silhouette")} value={metrics.silhouette.toFixed(3)} color="var(--electric)" />}
          {metrics.inertia != null && <MetricCard label={m("inertia")} value={metrics.inertia.toFixed(2)} color="var(--warning)" />}
          {metrics.algorithm && <MetricCard label={m("algorithm")} value={metrics.algorithm.replace(/_/g, " ")} color="var(--cyan)" />}
        </div>
      )}

      {/* Train / Test split */}
      {train_rows != null && (
        <div className="grid grid-cols-2 gap-3">
          <MetricCard label={m("trainRows")} value={train_rows.toLocaleString()} color="var(--success)" />
          <MetricCard label={m("testRows")} value={(test_rows ?? 0).toLocaleString()} color="var(--warning)" />
        </div>
      )}

      {/* Confusion matrix */}
      {confusion_matrix && (
        <div>
          <SectionHeader>{c("confusionMatrix")}</SectionHeader>
          <Plot
            data={[{
              type: "heatmap",
              z: confusion_matrix.matrix,
              x: confusion_matrix.labels,
              y: confusion_matrix.labels,
              colorscale: [[0, theme.surface], [1, theme.electric]],
              showscale: true,
              text: confusion_matrix.matrix.map(row => row.map(String)) as unknown as string[],
              texttemplate: "%{text}",
              hovertemplate: `${c("actual")}: %{y}<br>${c("predicted")}: %{x}<br>${c("count")}: %{z}<extra></extra>`,
            } as never]}
            layout={{
              ...base,
              height: 320,
              margin: { t: 12, b: 60, l: 80, r: 16 },
              xaxis: { title: { text: c("predicted") } },
              yaxis: { title: { text: c("actual") }, autorange: "reversed" },
            } as never}
            config={{ displayModeBar: false, responsive: true }}
            style={{ width: "100%" }}
          />
        </div>
      )}

      {/* ROC curve */}
      {roc_curve && (
        <div>
          <SectionHeader>{c("rocCurve")} — {c("auc")}: {roc_curve.auc.toFixed(4)}</SectionHeader>
          <Plot
            data={[
              {
                type: "scatter", mode: "lines",
                x: roc_curve.fpr, y: roc_curve.tpr,
                line: { color: theme.electric, width: 2 },
                name: `${c("auc")} = ${roc_curve.auc.toFixed(3)}`,
              },
              {
                type: "scatter", mode: "lines",
                x: [0, 1], y: [0, 1],
                line: { color: "rgba(255,255,255,0.2)", width: 1, dash: "dash" },
                showlegend: false,
              },
            ] as never[]}
            layout={{
              ...base,
              height: 300,
              margin: { t: 12, b: 50, l: 50, r: 16 },
              xaxis: { title: { text: "FPR" }, range: [0, 1], gridcolor: PLOT_GRID },
              yaxis: { title: { text: "TPR" }, range: [0, 1], gridcolor: PLOT_GRID },
              showlegend: false,
            } as never}
            config={{ displayModeBar: false, responsive: true }}
            style={{ width: "100%" }}
          />
        </div>
      )}

      {/* Feature importance */}
      {feature_importance && (
        <div>
          <SectionHeader>{c("featureImportance")}</SectionHeader>
          <Plot
            data={[{
              type: "bar", orientation: "h",
              y: feature_importance.features,
              x: feature_importance.importances,
              marker: { color: theme.success, opacity: 0.85 },
            } as never]}
            layout={{
              ...base,
              height: Math.max(160, feature_importance.features.length * 32 + 60),
              margin: { t: 12, b: 36, l: 120, r: 16 },
              xaxis: { gridcolor: PLOT_GRID, zeroline: false },
              yaxis: { autorange: "reversed" },
            } as never}
            config={{ displayModeBar: false, responsive: true }}
            style={{ width: "100%" }}
          />
        </div>
      )}

      {/* Residual plot */}
      {residuals && (
        <div>
          <SectionHeader>{c("residualPlot")}</SectionHeader>
          <Plot
            data={[{
              type: "scatter", mode: "markers",
              x: residuals.predicted, y: residuals.residuals,
              marker: { color: theme.warning, opacity: 0.6, size: 5 },
              hovertemplate: `${c("predicted")}: %{x}<br>${c("residual")}: %{y}<extra></extra>`,
            } as never, {
              type: "scatter", mode: "lines",
              x: [Math.min(...residuals.predicted), Math.max(...residuals.predicted)],
              y: [0, 0],
              line: { color: "rgba(255,255,255,0.3)", width: 1, dash: "dash" },
              showlegend: false,
            } as never]}
            layout={{
              ...base,
              height: 260,
              margin: { t: 12, b: 50, l: 60, r: 16 },
              xaxis: { title: { text: c("predicted") }, gridcolor: PLOT_GRID },
              yaxis: { title: { text: c("residual") }, gridcolor: PLOT_GRID, zeroline: false },
              showlegend: false,
            } as never}
            config={{ displayModeBar: false, responsive: true }}
            style={{ width: "100%" }}
          />
        </div>
      )}

      {/* Embedded Chart (e.g., PCA from clustering) */}
      {result.chart && (
        <div>
          <SectionHeader>
            {layoutTitle(result.chart.layout?.title) || t("pipeline.modals.dataPreview.visualization")}
          </SectionHeader>
          <Plot
            data={result.chart.traces as never[]}
            layout={{
              ...(result.chart.layout as object),
              ...base,
              height: 380,
              margin: { t: 20, b: 50, l: 60, r: 20 },
              xaxis: { ...(result.chart.layout as Record<string, Record<string, unknown>>).xaxis, gridcolor: PLOT_GRID },
              yaxis: { ...(result.chart.layout as Record<string, Record<string, unknown>>).yaxis, gridcolor: PLOT_GRID },
              legend: { bgcolor: "transparent", font: { color: PLOT_INK, size: 12 } },
            } as never}
            config={{ displayModeBar: false, responsive: true }}
            style={{ width: "100%" }}
          />
        </div>
      )}
    </div>
  );
}

// ── Artefactos del nodo cadGeometry (09-13, D-156) ────────────────────────────
// `extras.artifacts` (09-10) llega como `result.artifacts = {invocation_id, artifacts, fidelity,
// origin, generator_ref, outputs, output_dir, …}`. Misma fila que S3 (icono por kind, nombre mono,
// sha256[:12]) + `Badge dim` «geometría de pipeline — sin badge de campaña». Esta lista queda para el
// resultado en memoria (sin corrida); con una corrida guardada `CadNodeView` pinta el visor 3D y las
// descargas por `GET /runs/{run}/nodes/{node}/artifacts/{fichero}`.
interface CadNodeArtifacts {
  invocation_id?: string;
  artifacts?: CadArtifact[];
  generator_ref?: string | null;
  output_dir?: string;
  outputs?: string[];
  duration_s?: number | null;
  params?: Record<string, unknown>;
}

function readCadNodeArtifacts(result: NodeResult): CadNodeArtifacts | null {
  // A persisted run keeps `artifacts` as named pickles; its JSON copy travels as `cad`.
  const record = result as unknown as Record<string, unknown>;
  const raw = record.cad ?? record.artifacts;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = raw as CadNodeArtifacts;
  return Array.isArray(out.artifacts) ? out : null;
}

function CadNodeArtifactsList({ data }: { data: CadNodeArtifacts }) {
  const t = useT();
  const artifacts = data.artifacts ?? [];
  return (
    <div className="p-4 shrink-0 flex flex-col gap-3">
      <div className="flex items-center gap-3 flex-wrap">
        <SectionHeader>{t("cad.node.artifacts")}</SectionHeader>
        <Badge tone="dim">{t("cad.node.pipelineBadge")}</Badge>
        {data.generator_ref ? <Badge tone="dim">{data.generator_ref}</Badge> : null}
        {data.invocation_id ? (
          <span className="text-[12px] text-[var(--ink-dim)]" style={{ fontFamily: "var(--quasar-font-mono)" }} title={data.invocation_id}>
            {data.invocation_id.slice(0, 8)}
          </span>
        ) : null}
      </div>
      {artifacts.length === 0 ? (
        <span className="text-[12px] text-[var(--ink-muted)]">{t("cad.node.artifactsEmpty")}</span>
      ) : null}
      {artifacts.map((a) => {
        const fname = cadArtifactFilename(a.path);
        const kind = (a.kind ?? a.path.split(".").pop() ?? "").toLowerCase();
        const Icon = kind === "stl" || kind === "step" || kind === "stp" ? Cuboid : File;
        return (
          <div
            key={a.path}
            className="flex items-center justify-between gap-3 rounded-lg"
            style={{ padding: "12px", background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
          >
            <div className="flex items-center gap-3 overflow-hidden">
              <Icon size={16} style={{ color: "var(--ink-muted)", flexShrink: 0 }} aria-hidden />
              <div className="flex flex-col gap-0.5 overflow-hidden">
                <span
                  className="text-[12px] text-[var(--ink-primary)] whitespace-nowrap overflow-hidden text-ellipsis"
                  style={{ fontFamily: "var(--quasar-font-mono)" }}
                >
                  {fname}
                </span>
                <span className="text-[12px] text-[var(--ink-dim)]" style={{ fontFamily: "var(--quasar-font-mono)" }}>
                  {kind}
                  {a.sha256 ? (
                    <>
                      {" · "}
                      <span title={a.sha256}>{a.sha256.slice(0, 12)}</span>
                    </>
                  ) : null}
                  {typeof a.size_bytes === "number" ? ` · ${(a.size_bytes / 1024).toFixed(1)} KB` : ""}
                </span>
              </div>
            </div>
          </div>
        );
      })}
      {data.output_dir ? (
        <div className="flex flex-col gap-0.5">
          <span className="text-[12px] text-[var(--ink-dim)] uppercase tracking-widest font-semibold">{t("cad.node.outputDir")}</span>
          <code className="text-[12px] text-[var(--ink-muted)] break-all" style={{ fontFamily: "var(--quasar-font-mono)" }}>
            {data.output_dir}
          </code>
          <span className="text-[12px] text-[var(--ink-dim)]">{t("cad.node.downloadPending")}</span>
        </div>
      ) : null}
    </div>
  );
}

function SectionHeader({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-[12px] text-[var(--ink-dim)] uppercase tracking-widest font-semibold mb-3">
      {children}
    </div>
  );
}

// ── Main modal ────────────────────────────────────────────────────────────────
const MODEL_KINDS: NodeKind[] = ["trainModel", "clusterModel", "trainNeuralNetwork", "trainTestSplit", "visualizeOutput"];

const RESULT_KINDS: NodeKind[] = [...MODEL_KINDS, "phycoreDesign", "cadGeometry"];

export function DataPreviewModal({ nodeKind, nodeLabel, result: baseResult, onClose, source, api }: DataPreviewModalProps) {
  const t = useT();
  const { locale } = useLocale();
  const storeApi = usePipelineStore((s) => s.api);
  const outputApi = api ?? storeApi;
  const [activeTab, setActiveTab] = useState<"train" | "test">("train");
  const [chartView, setChartView] = useState<"chart" | "table">("chart");
  // visualizeOutput: las opciones de presentación se leen de los parámetros VIVOS del nodo y se editan aquí.
  const vizNodeId = nodeKind === "visualizeOutput" ? source?.nodeId ?? ((baseResult as { id?: string }).id || "") : "";
  const vizParams = usePipelineStore((s) => (vizNodeId ? s.graph.nodes.find((n) => n.id === vizNodeId)?.params : undefined));
  const vizLocked = usePipelineStore((s) => isPipelineLocked(s) || Boolean(s.run.readOnlyRunId));
  const applyUserOps = usePipelineStore((s) => s.applyUserOps);

  // Con `source` los extras del nodo (gráfico, métricas…) se piden a la corrida guardada, no a la memoria del navegador.
  const resultRunId = RESULT_KINDS.includes(nodeKind) ? source?.runId : undefined;
  const resultNodeId = source?.nodeId;
  const resultKey = `${resultRunId}|${resultNodeId}`;
  const [loadedResult, setLoadedResult] = useState<{ key: string; result?: Partial<NodeResult>; error?: string } | null>(null);
  useEffect(() => {
    if (!resultRunId || !resultNodeId) return;
    let cancelled = false;
    outputApi.getNodeResult(resultRunId, resultNodeId).then(
      (loaded) => { if (!cancelled) setLoadedResult({ key: resultKey, result: loaded }); },
      (e: unknown) => { if (!cancelled) setLoadedResult({ key: resultKey, error: e instanceof Error ? e.message : String(e) }); },
    );
    return () => { cancelled = true; };
  }, [outputApi, resultRunId, resultNodeId, resultKey]);
  const resultState: NodeResultState | null =
    !resultRunId ? null
    : !loadedResult || loadedResult.key !== resultKey ? { kind: "loading" }
    : loadedResult.result ? { kind: "ready", result: loadedResult.result }
    : { kind: "error", message: loadedResult.error ?? "" };
  const result: NodeResult = resultState?.kind === "ready" ? { ...resultState.result, ...baseResult } : baseResult;

  // Multi-output custom Python: list of output names (in declaration order), or [] when not applicable
  const outputNames = result.outputs_meta ? Object.keys(result.outputs_meta) : [];
  const isMultiOutput = outputNames.length > 1;
  const [activeOutput, setActiveOutput] = useState<string>(outputNames[0] ?? "");

  const meta = NODE_META[nodeKind];
  const Icon = ICON_MAP[meta.iconName] ?? Database;
  const isModelNode = MODEL_KINDS.includes(nodeKind);
  const isChartNode = nodeKind === "visualizeOutput";
  const isCadNode = nodeKind === "cadGeometry";

  // Which preview rows to display:
  //   • trainTestSplit → its hardcoded train/test tabs
  //   • multi-output customPython → the selected output's preview from outputs_meta
  //   • otherwise → result.preview
  const activeRows: Record<string, unknown>[] = (() => {
    if (nodeKind === "trainTestSplit") {
      return (activeTab === "test" ? result.test_preview : result.preview) ?? [];
    }
    if (isMultiOutput && result.outputs_meta && activeOutput in result.outputs_meta) {
      return result.outputs_meta[activeOutput].preview ?? [];
    }
    return result.preview ?? [];
  })();

  // Con `source` la tabla es la salida persistida de la corrida (paginada); sin ella, la vista previa heredada.
  const hasTable = !source && !isModelNode && !isChartNode && activeRows.length > 0;

  // 08-34 (SC-3/PHYF-9): el nodo phycoreDesign expone `phy_trace` (phy-trace/1.0) en
  // su resultado vía extras (08-27, pipeline_service `result.update(extras)`) — sin
  // contrato nuevo de puertos. Rama por TIPO de nodo, no por id de modelo; se lee con
  // `readPhyTrace` (null si no cumple el contrato → no se pinta un árbol vacío). El
  // resultado del nodo NO persiste tras reiniciar (modelo de sesión del pipeline).
  const phyTrace =
    nodeKind === "phycoreDesign"
      ? readPhyTrace((result as unknown as Record<string, unknown>).phy_trace)
      : null;

  // 09-13 (D-156/CAD-14): el nodo cadGeometry expone `artifacts` (extras de 09-10); se lista
  // como filas de artefactos (no visor 3D) y la tabla kind·path·sha256 sigue debajo.
  const cadArtifacts = nodeKind === "cadGeometry" ? readCadNodeArtifacts(result) : null;

  // Close on Escape
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    },
    [onClose]
  );

  useEffect(() => {
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  const number = (value: number) => value.toLocaleString(locale);
  const tabClass = "px-4 py-3 text-[12px] uppercase tracking-widest font-semibold flex-1 border-b-2";
  const tabStyle = (active: boolean): React.CSSProperties => ({
    borderColor: active ? meta.color : "transparent",
    color: active ? "var(--ink-primary)" : "var(--ink-dim)",
    background: active ? "rgba(255,255,255,0.02)" : "transparent",
  });

  return (
    /* Backdrop */
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.75)", backdropFilter: "blur(4px)" }}
      onClick={onClose}
    >
      {/* Panel */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={meta.label}
        className="relative flex flex-col rounded-2xl overflow-hidden"
        style={{
          width: isChartNode ? "min(96vw, 1240px)" : "min(96vw, 1100px)",
          height: "min(90vh, 820px)",
          background: "var(--surface-1)",
          border: "1px solid var(--border)",
          boxShadow: "0 24px 80px rgba(0,0,0,0.6)",
          animation: "modalIn 0.18s ease-out",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <style>{`
          @keyframes modalIn {
            from { opacity: 0; transform: scale(0.96) translateY(8px); }
            to   { opacity: 1; transform: scale(1) translateY(0); }
          }
        `}</style>

        {/* Header */}
        <div className="flex shrink-0 items-center gap-4 border-b border-[var(--border)] py-3.5 pl-5 pr-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
            style={{ background: `${meta.color}24`, border: `1px solid ${meta.color}59`, color: meta.color }}>
            <Icon size={18} aria-hidden="true" />
          </div>
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex items-center gap-2">
              <h2 className="m-0 truncate text-[15px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">{nodeLabel || meta.label}</h2>
              <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em]" style={{ color: meta.color, background: `${meta.color}1F` }}>
                {meta.category}
              </span>
            </div>
            {result.rows != null && (
              <span className="text-[12px] text-[var(--ink-dim)]">
                {t("pipeline.modals.dataPreview.rowsCols", { rows: number(result.rows), cols: result.cols ?? 0 })}
              </span>
            )}
          </div>

          {isChartNode && result.status === "success" && (
            <div role="tablist" aria-label={t("pipeline.config.visualizeOutput.viewTabs")}
              className="ml-4 flex gap-0.5 rounded-lg border border-[var(--border)] bg-[var(--surface-0)] p-[3px]">
              {(["chart", "table"] as const).map((view) => (
                <button key={view} type="button" role="tab" aria-selected={chartView === view} onClick={() => setChartView(view)}
                  className="flex h-[30px] items-center gap-1.5 rounded-md px-3 text-[13px] font-medium transition-colors"
                  style={{ background: chartView === view ? "var(--surface-3)" : "transparent", color: chartView === view ? "var(--ink-primary)" : "var(--ink-muted)" }}>
                  {view === "chart" ? <LineChart size={14} aria-hidden="true" /> : <Table size={14} aria-hidden="true" />}
                  {t(`pipeline.config.visualizeOutput.${view === "chart" ? "tabChart" : "tabTable"}`)}
                </button>
              ))}
            </div>
          )}

          <button
            onClick={onClose}
            className="ml-auto flex h-8 w-8 items-center justify-center rounded-md text-[var(--ink-muted)] transition-colors hover:bg-white/10 hover:text-[var(--ink-primary)]"
            aria-label={t("pipeline.modals.dataPreview.close")}
          >
            <X size={16} />
          </button>
        </div>

        {/* Error state */}
        {result.status === "error" && (
          <div className="m-4">
            <Notice tone="err">{result.error ?? t("pipeline.modals.dataPreview.errorFallback")}</Notice>
          </div>
        )}

        {/* Content — split: charts on left (model nodes), table always on right */}
        {result.status === "success" && (
          <>
          {/* Árbol del optimizador del nodo phycoreDesign (08-34): el MISMO OptimizerTree
              de la superficie Phy (D-134, sin cambios); la tabla de la población sigue debajo. */}
          {phyTrace ? (
            <div className="p-4 overflow-y-auto custom-scrollbar shrink-0" style={{ maxHeight: "55%" }}>
              <SectionHeader>{t("pipeline.modals.dataPreview.optimizerTree")}</SectionHeader>
              <OptimizerTree trace={phyTrace} />
            </div>
          ) : null}
          {/* A cadGeometry node of a saved run shows the part in 3D and its files (STEP first) to download. */}
          {isCadNode && source && cadArtifacts ? <CadNodeView data={cadArtifacts} runId={source.runId} nodeId={source.nodeId} />
            : isCadNode && source && resultState && resultState.kind !== "ready" ? <NodeResultNotice state={resultState} expectsChart={false} />
            : cadArtifacts ? <CadNodeArtifactsList data={cadArtifacts} /> : null}
          <div className={`flex flex-1 min-h-0 ${isModelNode ? "divide-x divide-white/5" : ""} ${isCadNode && source ? "hidden" : ""}`}>

            {/* Left: model metrics + charts OR full chart for visualizeOutput */}
            {isChartNode && chartView === "table" ? (
              <div className="flex min-w-0 flex-1 flex-col">
                <DataGridOptionsContext.Provider value>
                  {source ? <RunOutputPanel source={source} api={outputApi} /> : <DataTable rows={activeRows} />}
                </DataGridOptionsContext.Provider>
              </div>
            ) : isChartNode && result.chart ? (
              <div className="flex min-w-0 flex-1">
                <div className="flex min-w-0 flex-1 flex-col px-6 pb-4 pt-5">
                  <VizChart chart={result.chart} params={vizParams ?? null} />
                </div>
                <aside aria-label={t("pipeline.config.visualizeOutput.optionsTitle")}
                  className="custom-scrollbar w-[320px] shrink-0 overflow-y-auto border-l border-[var(--border)]">
                  <VizOptionsPanel
                    options={effectiveVizOptions(result.chart, vizParams ?? null)}
                    disabled={!vizParams || vizLocked}
                    note={!vizParams || vizLocked ? t("pipeline.config.visualizeOutput.lockedNote") : t("pipeline.config.visualizeOutput.dataNeedsRun")}
                    onChange={(patch) => {
                      if (!vizNodeId || !vizParams) return;
                      void createParamsChangeHandler(applyUserOps, t("pipeline.config.visualizeOutput.optionsTitle"))(vizNodeId, { ...vizParams, ...patch });
                    }}
                  />
                </aside>
              </div>
            ) : isChartNode && resultState ? (
              <div className="flex-1 flex flex-col">
                <NodeResultNotice state={resultState} expectsChart />
              </div>
            ) : isModelNode && (
              <div className="flex-1 flex justify-center p-4 overflow-y-auto custom-scrollbar">
                <div className="w-full max-w-2xl">
                  {resultState && <NodeResultNotice state={resultState} expectsChart={false} />}
                  <ModelCharts result={result} nodeKind={nodeKind} runId={source?.runId} nodeId={source?.nodeId ?? ((result as { id?: string }).id || "")} />
                </div>
              </div>
            )}

            {/* Right: salida persistida de la corrida (D-217). «Ver gráfico» y «Ver 3D» enseñan sólo su contenido. */}
            {source && !isChartNode && !isCadNode && (
              <div className="flex-1 flex flex-col min-w-0">
                <div className="px-4 pt-3 pb-2 shrink-0 border-b border-white/5">
                  <span className="text-[12px] text-[var(--ink-dim)] uppercase tracking-widest font-semibold">
                    {t("pipeline.modals.dataPreview.output.heading")}
                  </span>
                </div>
                <RunOutputPanel source={source} api={outputApi} />
              </div>
            )}

            {/* Right: data table */}
            {hasTable && (
              <div className="flex-1 flex flex-col min-w-0">
                {nodeKind === "trainTestSplit" ? (
                  <div className="flex border-b border-white/5 shrink-0">
                    <button
                      onClick={() => setActiveTab("train")}
                      aria-pressed={activeTab === "train"}
                      className={tabClass}
                      style={tabStyle(activeTab === "train")}
                    >
                      {t("pipeline.modals.dataPreview.trainDataset", { count: number(result.train_rows || result.rows || 0) })}
                    </button>
                    <button
                      onClick={() => setActiveTab("test")}
                      aria-pressed={activeTab === "test"}
                      className={tabClass}
                      style={tabStyle(activeTab === "test")}
                    >
                      {t("pipeline.modals.dataPreview.testDataset", { count: number(result.test_rows || 0) })}
                    </button>
                  </div>
                ) : isMultiOutput && result.outputs_meta ? (
                  <div className="flex border-b border-white/5 shrink-0 overflow-x-auto custom-scrollbar">
                    {outputNames.map((name) => {
                      const info = result.outputs_meta![name];
                      const isActive = activeOutput === name;
                      return (
                        <button
                          key={name}
                          onClick={() => setActiveOutput(name)}
                          aria-pressed={isActive}
                          className={`${tabClass} whitespace-nowrap`}
                          style={tabStyle(isActive)}
                          title={t("pipeline.modals.dataPreview.outputTabTitle", { rows: info.rows, cols: info.cols })}
                        >
                          {name} ({number(info.rows)})
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="px-4 pt-3 pb-2 shrink-0 border-b border-white/5">
                    <span className="text-[12px] text-[var(--ink-dim)] uppercase tracking-widest font-semibold">
                      {t("pipeline.modals.dataPreview.datasetPreview")}
                    </span>
                  </div>
                )}

                <DataTable rows={activeRows} />
              </div>
            )}
          </div>
          </>
        )}
      </div>
    </div>
  );
}
