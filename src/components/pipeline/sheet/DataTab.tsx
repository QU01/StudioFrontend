"use client";

import { useMemo } from "react";
import { Notice } from "@/components/phy/ui";
import { formatDuration } from "@/components/pipeline/nodes/PipelineNode";
import { LiveMetricChart, type LiveMetricSeries, type MetricPoint } from "@/components/pipeline/run/LiveMetricChart";
import { useLocale, useT } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n";
import type { L10n, Metric, NodeSpec } from "@/lib/pipeline/contracts";
import type { NodeRunState } from "@/lib/pipeline/runReducer";
import { isPipelineLocked, usePipelineStore } from "@/stores/pipeline";

/** D-217: the last persisted run of the open pipeline, as the sheet reads it. */
export interface DataTabRun {
  runId: string;
  runNumber?: number;
  startedAt?: string;
  entry?: NodeRunState;
  metrics?: Metric[];
}

export interface DataTabViewProps {
  nodeId: string;
  spec: NodeSpec;
  run?: DataTabRun;
  /** Injected clock, so the harness can assert the relative line without waiting. */
  now?: number;
  /** A run is in progress: the pipeline accepts no second one until it ends. */
  locked?: boolean;
  onRunUpToHere: (nodeId: string) => void;
  onViewRun: (runId: string) => void;
  onViewAllData: (runId: string, nodeId: string) => void;
  /** Reads the persisted output by run_id before opening «Ver todos los datos». */
  loadOutput?: (runId: string, nodeId: string) => Promise<unknown>;
}

export interface DataTabProps {
  nodeId: string;
  spec: NodeSpec;
  run?: DataTabRun;
  onRunUpToHere: (nodeId: string) => void;
  onViewRun: (runId: string) => void;
  onViewAllData: (runId: string, nodeId: string) => void;
}

const TRAINING_KINDS = new Set(["trainNeuralNetwork", "trainingLoop"]);
const MAX_ROWS = 5;
const STEP_UNIT: L10n = { es: "paso", en: "step" };

export const isTrainingNode = (spec: NodeSpec) => TRAINING_KINDS.has(spec.kind);

/** «Corrida #3 · hace 5 min · 12 s» — Intl does the relative wording in the active language. */
export function relativeAgo(startedAt: string | undefined, now: number, locale: Locale): string {
  if (!startedAt) return "";
  const started = Date.parse(startedAt);
  if (Number.isNaN(started)) return "";
  const seconds = Math.max(0, Math.round((now - started) / 1000));
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (seconds < 60) return relative.format(-seconds, "second");
  if (seconds < 3600) return relative.format(-Math.floor(seconds / 60), "minute");
  if (seconds < 86_400) return relative.format(-Math.floor(seconds / 3600), "hour");
  return relative.format(-Math.floor(seconds / 86_400), "day");
}

export interface BuiltSeries {
  metric: string;
  unit: L10n;
  series: LiveMetricSeries[];
  latest: { name: LiveMetricSeries["name"]; value: number }[];
}

/**
 * D-225: groups the real per-step metrics into train/val curves. Names such as `train_loss` / `val_loss`
 * keep their family; an unprefixed metric counts as training. Without points it returns null and no curve is drawn.
 */
export function buildMetricSeries(metrics: Metric[] | undefined): BuiltSeries | null {
  const buckets = new Map<string, { train: MetricPoint[]; val: MetricPoint[] }>();
  for (const metric of metrics ?? []) {
    const match = /^(train|training|val|validation|valid)[._-]?(.+)$/i.exec(metric.name);
    const name: LiveMetricSeries["name"] = match?.[1] ? (/^v/i.test(match[1]) ? "val" : "train") : "train";
    const family = match?.[2] ?? metric.name;
    const bucket = buckets.get(family) ?? { train: [], val: [] };
    bucket[name].push({ step: metric.step, value: metric.value });
    buckets.set(family, bucket);
  }
  const ranked = [...buckets.entries()]
    .map(([metric, bucket]) => ({ metric, bucket, points: bucket.train.length + bucket.val.length }))
    .sort((a, b) => b.points - a.points);
  if (ranked.length === 0 || ranked[0].points === 0) return null;
  const { metric, bucket } = ranked[0];
  const series: LiveMetricSeries[] = [];
  if (bucket.train.length > 0) series.push({ name: "train", points: bucket.train });
  if (bucket.val.length > 0) series.push({ name: "val", points: bucket.val });
  if (series.length === 0) return null;
  return {
    metric,
    unit: STEP_UNIT,
    series,
    latest: series.map(entry => ({ name: entry.name, value: entry.points[entry.points.length - 1].value })),
  };
}

const monoNumber: React.CSSProperties = { fontFamily: "var(--quasar-font-mono)" };

function PreviewTable({ columns, rows }: { columns: string[]; rows: unknown[][] }) {
  return (
    <div className="overflow-x-auto rounded-xl border" style={{ borderColor: "var(--border)" }}>
      <table className="w-full border-collapse" style={{ minWidth: "max-content" }}>
        <thead>
          <tr>
            {columns.map(column => (
              <th key={column} className="px-2 py-2 text-left text-xs font-normal text-[var(--ink-muted)]" style={{ background: "var(--surface-1)" }}>{column}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, MAX_ROWS).map((row, index) => (
            <tr key={index} className="border-t" style={{ borderColor: "var(--border)" }}>
              {row.map((cell, column) => (
                <td key={column} className="px-2 py-2 text-xs text-[var(--ink-primary)]" style={typeof cell === "number" ? monoNumber : undefined}>
                  {cell === null || cell === undefined ? "—" : String(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** S6 · «Datos»: the last persisted run's output (≤ 5 rows) or its real training metrics; honest empty otherwise. */
export function DataTabView({ nodeId, spec, run, now = Date.now(), locked = false, onRunUpToHere, onViewRun, onViewAllData, loadOutput }: DataTabViewProps) {
  const t = useT();
  const { locale } = useLocale();
  const entry = run?.entry;
  const preview = entry?.outputPreview;
  const built = useMemo(() => buildMetricSeries(run?.metrics), [run?.metrics]);
  const training = isTrainingNode(spec);
  const error = entry?.status === "error" ? entry.error : undefined;
  const caption = run ? t("pipeline.sheet.dataRunLine", {
    number: run.runNumber ?? 0,
    ago: relativeAgo(run.startedAt, now, locale),
    duration: formatDuration(entry?.durationMs ?? 0, locale),
  }) : "";

  async function openAll() {
    if (!run) return;
    // D-217: the output is read from the persisted run by run_id before the surface opens the modal.
    if (loadOutput) await loadOutput(run.runId, nodeId).catch(() => undefined);
    onViewAllData(run.runId, nodeId);
  }

  if (error && run) {
    const message = locale === "es" ? error.message_es : error.message_en;
    return (
      <div className="flex flex-col gap-3">
        <Notice tone="err">
          <span className="flex flex-col gap-2">
            <span className="text-sm">{message}</span>
            <button type="button" onClick={() => onViewRun(run.runId)}
              className="inline-flex h-8 w-fit items-center rounded-lg border px-2 text-xs font-semibold text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
              style={{ background: "var(--surface-3)", borderColor: "rgba(255,255,255,0.10)" }}>
              {t("pipeline.sheet.viewRun")}
            </button>
          </span>
        </Notice>
      </div>
    );
  }

  if (preview && run) {
    return (
      <div className="flex flex-col gap-3">
        <span className="text-xs text-[var(--ink-muted)]">{t("pipeline.sheet.dataFirstRows")}</span>
        <PreviewTable columns={preview.columns} rows={preview.rows} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-[var(--ink-dim)]" style={monoNumber}>{caption}</span>
          <button type="button" onClick={() => { void openAll(); }}
            className="inline-flex h-8 items-center rounded-lg border px-2 text-xs font-semibold text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
            style={{ background: "var(--surface-3)", borderColor: "rgba(255,255,255,0.10)" }}>
            {t("pipeline.sheet.dataViewAll")}
          </button>
        </div>
        {built && <MetricsBlock built={built} locale={locale} />}
      </div>
    );
  }

  if (built && run) {
    return (
      <div className="flex flex-col gap-3">
        <MetricsBlock built={built} locale={locale} />
        <span className="text-xs text-[var(--ink-dim)]" style={monoNumber}>{caption}</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl p-4" style={{ border: "1px dashed rgba(255,255,255,0.16)" }}>
      <span className="text-sm font-semibold text-[var(--ink-primary)]">{t("pipeline.sheet.dataEmptyTitle")}</span>
      <span className="text-xs text-[var(--ink-muted)]">{training ? t("pipeline.sheet.dataEmptyMetrics") : t("pipeline.sheet.dataEmptyRows")}</span>
      <button type="button" onClick={() => onRunUpToHere(nodeId)} disabled={locked}
        className="inline-flex h-10 w-fit items-center rounded-xl border px-4 text-sm font-semibold text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)] disabled:opacity-50"
        style={{ background: "var(--surface-3)", borderColor: "rgba(255,255,255,0.10)" }}>
        {t("pipeline.sheet.runUpToHere")}
      </button>
      {locked && <span className="text-xs text-[var(--ink-muted)]">{t("pipeline.sheet.readOnlyRunning")}</span>}
    </div>
  );
}

function MetricsBlock({ built, locale }: { built: BuiltSeries; locale: Locale }) {
  const t = useT();
  const seriesLabel = (name: LiveMetricSeries["name"]) =>
    (name === "train" ? t("pipeline.run.seriesTrain", { value: "" }) : t("pipeline.run.seriesVal", { value: "" })).trim();
  const format = (value: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(value);
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2">
        {built.latest.map(item => (
          <div key={item.name} className="flex flex-col gap-1 rounded-xl p-3" style={{ background: "var(--surface-2)" }}>
            <span className="text-xs text-[var(--ink-muted)]">{seriesLabel(item.name)}</span>
            <span className="text-[20px] text-[var(--ink-primary)]" style={{ ...monoNumber, fontWeight: 400 }}>{format(item.value)}</span>
          </div>
        ))}
      </div>
      <LiveMetricChart series={built.series} metric={built.metric} unit={built.unit} />
    </div>
  );
}

/** Connected «Datos»: reads the persisted output by run_id through the API adapter. */
export function DataTab({ nodeId, spec, run, onRunUpToHere, onViewRun, onViewAllData }: DataTabProps) {
  const api = usePipelineStore(s => s.api);
  const locked = usePipelineStore(isPipelineLocked);
  return (
    <DataTabView nodeId={nodeId} spec={spec} run={run} locked={locked} onRunUpToHere={onRunUpToHere} onViewRun={onViewRun}
      onViewAllData={onViewAllData} loadOutput={(runId, id) => api.getNodeOutput(runId, id)} />
  );
}
