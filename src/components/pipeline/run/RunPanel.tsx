"use client";

import { Notice } from "@/components/phy/ui";
import { formatDuration } from "@/components/pipeline/nodes/PipelineNode";
import { buildMetricSeries, relativeAgo } from "@/components/pipeline/sheet/DataTab";
import { useLocale, useT } from "@/lib/i18n";
import type { RunManifest } from "@/lib/pipeline/contracts";
import { isRunActive, isTerminalRun, runElapsed, type NodeRunState, type RunState } from "@/lib/pipeline/runReducer";
import { chrome } from "@/lib/ui/chrome";
import { LiveMetricChart } from "./LiveMetricChart";
import { NodeErrorCard } from "./NodeErrorCard";
import { NodeProgressTable } from "./NodeProgressTable";
import { RepeatableCard } from "./RepeatableCard";
import { RunSelector } from "./RunSelector";

export interface RunPanelProps {
  /** The store's run: every state shown here comes from RunEvent / RunManifest through reduceRunEvent. */
  run: RunState;
  /** Persisted runs of this pipeline, newest first. */
  runs: readonly RunManifest[];
  /** Display name of each node (graph label or catalogue name); falls back to the manifest and then the id. */
  labels: Readonly<Record<string, string>>;
  nowMs: number;
  startRun: (opts: { from_node_id?: string; repeat_of?: string }) => unknown;
  onSelectRun: (runId: string) => void;
  onSelectNode: (nodeId: string) => void;
  onViewOnCanvas: (nodeId: string) => void;
  onViewResult: (nodeId: string) => void;
  /** Opens a node's content (chart, table, 3D…) in the dialog; with it «Ver resultado» opens the dialog too. */
  onViewNode?: (nodeId: string) => void;
  onAskQuo: (text: string) => void;
  onFixAction: (nodeId: string, code: string) => void;
  defaultSelectorOpen?: boolean;
}

const neutralStrong = "h-9 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] px-3 text-sm text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-[var(--electric)]";

/** S8 «Corrida #N»: who started it, errors, per-node progress, live chart, repeatability and how it ended. */
export function RunPanel({ run, runs, labels, nowMs, startRun, onSelectRun, onSelectNode, onViewOnCanvas, onViewResult, onViewNode, onAskQuo, onFixAction, defaultSelectorOpen }: RunPanelProps) {
  const t = useT();
  const { locale } = useLocale();
  const manifest = run.manifest ?? runs.find(r => r.run_id === run.runId);
  const manifestLabels = Object.fromEntries((manifest?.nodes ?? []).flatMap(n => (n.label ? [[n.node_id, n.label] as const] : [])));
  const nameOf = (id: string) => labels[id] ?? run.labels?.[id] ?? manifestLabels[id] ?? id;
  const order = [...new Set([...(manifest?.nodes.map(n => n.node_id) ?? []), ...Object.keys(run.nodes)])];
  const statusOf = (id: string) => run.nodes[id]?.status ?? manifest?.nodes.find(n => n.node_id === id)?.status;
  const status = run.status ?? manifest?.status;
  const terminal = isTerminalRun(status);
  const readOnly = run.readOnlyRunId !== undefined;
  const active = isRunActive(run);
  const selector = runs.length > 0 && <RunSelector runs={runs} currentRunId={run.runId} defaultOpen={defaultSelectorOpen} onSelect={onSelectRun} />;

  if (!run.runId) {
    return (
      <aside aria-label={t("pipeline.run.logAria")} className="flex h-full flex-col gap-4 overflow-y-auto border-l border-[var(--border)] p-4" style={{ width: 380, background: chrome.aside }}>
        {runs.length === 0 ? (
          <div className="flex flex-col gap-2">
            <h2 className="text-base font-semibold text-[var(--ink-primary)]">{t("pipeline.run.noRunsTitle")}</h2>
            <p className="text-sm text-[var(--ink-muted)]">{t("pipeline.run.noRunsBody")}</p>
          </div>
        ) : <div className="flex justify-end">{selector}</div>}
      </aside>
    );
  }

  const who = manifest
    ? manifest.started_by === "usuario" ? t("pipeline.run.byYou")
      : manifest.started_by === "quo" ? t("pipeline.run.byQuo")
        : t("pipeline.run.byMcp", { agent: manifest.started_by.replace(/^mcp:/, "") })
    : "";
  const startedBy = manifest
    ? t(manifest.draft ? "pipeline.run.startedByDraft" : "pipeline.run.startedBy", { who, ago: relativeAgo(manifest.started_at, nowMs, locale), version: manifest.version ?? manifest.base_version })
    : "";
  const title = t("pipeline.run.panelTitle", { number: manifest?.run_number ?? "—" });

  const errorIds = order.filter(id => run.nodes[id]?.error);
  const failedId = order.find(id => statusOf(id) === "error");
  const stoppedId = order.find(id => statusOf(id) === "stopped");
  const lastDoneId = [...order].reverse().find(id => statusOf(id) === "success") ?? [...order].reverse().find(id => statusOf(id) === "cached");
  const ranMs = runElapsed(run, nowMs);
  const nodes: Record<string, NodeRunState & { label?: string }> = Object.fromEntries(Object.entries(run.nodes).map(([id, state]) => [id, { ...state, label: nameOf(id) }]));
  const entries = manifest ? { ...manifest, nodes: manifest.nodes.map(n => ({ ...n, label: nameOf(n.node_id) })) } : undefined;

  const liveId = active ? order.find(id => statusOf(id) === "running" && (run.metrics[id]?.length ?? 0) > 0) : undefined;
  const built = liveId ? buildMetricSeries(run.metrics[liveId]) : null;

  const lostAt = lastDoneId ?? order[0];
  const transport = run.transportError === "session_expired" ? t("pipeline.errors.sessionExpired")
    : run.transportError === "backend_down" ? t("pipeline.errors.backendDown")
      : run.transportError === "connection_lost" ? t("pipeline.errors.connectionLost", { node: lostAt ? nameOf(lostAt) : "—" })
        : null;

  const retryId = !readOnly && terminal ? (status === "error" ? failedId : status === "stopped" || status === "interrupted" ? stoppedId : undefined) : undefined;
  const retry = retryId !== undefined && (
    <button type="button" className={`${neutralStrong} w-full`} onClick={() => { void startRun({ from_node_id: retryId }); }}>{t("pipeline.run.retryFrom", { node: nameOf(retryId) })}</button>
  );
  const announce = status === "success" ? t("pipeline.run.successAnnounce", { duration: formatDuration(ranMs, locale) })
    : status === "error" && failedId ? t("pipeline.run.failedAnnounce", { node: nameOf(failedId) }) : "";

  return (
    <aside aria-label={title} className="flex h-full flex-col gap-4 overflow-y-auto border-l border-[var(--border)] p-4" style={{ width: 380, background: chrome.aside }}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-[var(--ink-primary)]">{title}</h2>
          {startedBy && <p className="mt-1 text-xs text-[var(--ink-muted)]">{startedBy}</p>}
        </div>
        {selector}
      </div>
      {transport && <Notice tone="err">{transport}</Notice>}
      {active && !readOnly && <p className="text-xs text-[var(--ink-muted)]">{t("pipeline.run.stopNote")}</p>}
      {errorIds.map(id => (
        <NodeErrorCard key={id} nodeId={id} label={nameOf(id)} error={run.nodes[id].error!}
          onFixAction={code => onFixAction(id, code)} onViewOnCanvas={() => onViewOnCanvas(id)} onAskQuoFix={onAskQuo} />
      ))}
      {status === "error" && retry}
      {status === "stopped" && stoppedId && <p className="text-sm text-[var(--ink-primary)]">{t("pipeline.run.stoppedBody", { node: nameOf(stoppedId) })}</p>}
      {status === "interrupted" && stoppedId && <p className="text-sm text-[var(--ink-primary)]">{t("pipeline.run.interruptedBody", { node: nameOf(stoppedId) })}</p>}
      {(status === "stopped" || status === "interrupted") && retry}
      <NodeProgressTable manifest={entries} nodes={nodes} totalMs={ranMs} onSelectNode={onSelectNode} {...(onViewNode ? { onViewNode } : {})} />
      {built && liveId && <LiveMetricChart series={built.series} metric={built.metric} unit={built.unit} />}
      {manifest && !active && <RepeatableCard manifest={manifest} onRepeat={() => { void startRun({ repeat_of: manifest.run_id }); }} />}
      {status === "success" && lastDoneId && (
        <button type="button" className={`${neutralStrong} w-full`} onClick={() => (onViewNode ?? onViewResult)(lastDoneId)}>{t("pipeline.run.viewResult", { node: nameOf(lastDoneId) })}</button>
      )}
      <div aria-live="polite" role="status" className="sr-only">{announce}</div>
    </aside>
  );
}
