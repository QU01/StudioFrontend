"use client";

import { useId } from "react";
import { Circle, CircleCheck, CircleX, Eye, Hourglass, LoaderCircle, RotateCcw, SkipForward, Square } from "lucide-react";
import { formatDuration } from "@/components/pipeline/nodes/PipelineNode";
import { useLocale, useT } from "@/lib/i18n";
import type { RunManifest } from "@/lib/pipeline/contracts";
import { nodeHasOutput, nodeViewLabel } from "@/lib/pipeline/nodeView";
import type { NodeRunState } from "@/lib/pipeline/runReducer";
import { chrome } from "@/lib/ui/chrome";

export interface NodeProgressTableProps {
  manifest?: RunManifest;
  nodes: Record<string, NodeRunState & { label?: string }>;
  totalMs: number;
  onSelectNode: (nodeId: string) => void;
  /** «Ver …» per row: the node's content in this run; rows without output keep the cell empty. */
  onViewNode?: (nodeId: string) => void;
}
const ICONS = { queued: Circle, waiting: Hourglass, running: LoaderCircle, success: CircleCheck, cached: RotateCcw, error: CircleX, skipped: SkipForward, stopped: Square };

/** Bars compare measured node durations to measured run time, never simulated completion. */
export function NodeProgressTable({ manifest, nodes, totalMs, onSelectNode, onViewNode }: NodeProgressTableProps) {
  const t = useT();
  const { locale } = useLocale();
  const id = useId();
  const ids = [...new Set([...(manifest?.nodes.map(node => node.node_id) ?? []), ...Object.keys(nodes)])];
  const entries = new Map(manifest?.nodes.map(node => [node.node_id, node]));
  const nodeLabel = (nodeId: string) => nodes[nodeId]?.label ?? entries.get(nodeId)?.label ?? nodeId;
  return (
    <section className={`${chrome.card} p-4`} aria-labelledby={`${id}-title`}>
      <div className="mb-3 flex items-center justify-between gap-3"><h3 id={`${id}-title`} className="text-sm font-semibold text-[var(--ink-primary)]">{t("pipeline.run.progressTitle")}</h3><span className="font-mono text-xs text-[var(--ink-muted)]">{formatDuration(totalMs, locale)}</span></div>
      <div role="table" aria-labelledby={`${id}-title`}>
        {ids.map(nodeId => {
          const entry = entries.get(nodeId);
          const live = nodes[nodeId];
          const status = live?.status ?? entry!.status;
          const durationMs = live ? live.durationMs : entry?.duration_ms;
          const pending = status === "waiting" || status === "queued";
          const validDuration = durationMs !== undefined && Number.isFinite(durationMs) && durationMs >= 0;
          const measured = !pending && validDuration && Number.isFinite(totalMs) && totalMs > 0;
          const fraction = measured ? Math.min(100, 100 * durationMs / totalMs) : 0;
          const color = status === "error" ? chrome.pill.err.text : pending || status === "skipped" || status === "stopped" ? "var(--ink-muted)" : status === "running" ? "var(--electric-bright)" : chrome.pill.ok.text;
          const statusLabel = status === "waiting" ? t("pipeline.run.waiting") : status === "queued" ? t("pipeline.run.queued") : status === "success" ? t("pipeline.run.logOk") : status === "error" ? t("pipeline.run.logError") : status === "running" ? t("pipeline.node.running") : status === "cached" ? t("pipeline.node.cached") : status === "stopped" ? t("pipeline.node.stopped") : t("pipeline.node.skipped", { node: live?.skippedBecause ? nodeLabel(live.skippedBecause) : "—" });
          const duration = pending ? statusLabel : validDuration ? formatDuration(durationMs, locale) : "—";
          const label = nodeLabel(nodeId);
          const Icon = ICONS[status];
          const viewable = onViewNode !== undefined && nodeHasOutput(status);
          const viewHint = viewable ? `${t(`pipeline.node.${nodeViewLabel(entry?.kind ?? "")}`)} — ${label}` : "";
          return <div role="row" key={nodeId} data-node-id={nodeId} tabIndex={0} aria-label={t("pipeline.run.progressRow", { node: label, status: statusLabel, duration })} className="grid cursor-pointer items-center gap-2 rounded focus-visible:outline-2 focus-visible:outline-[var(--electric)]" style={{ height: 24, gridTemplateColumns: onViewNode ? "16px minmax(0, 1fr) 112px 48px 24px" : "16px minmax(0, 1fr) 112px 48px" }} onClick={() => onSelectNode(nodeId)} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelectNode(nodeId); } }}>
            <div role="cell" title={statusLabel} style={{ color }}><Icon size={16} aria-hidden="true" /></div>
            <div role="cell" className="truncate text-sm" title={label} style={{ color: status === "error" || pending ? color : "var(--ink-primary)" }}>{label}</div>
            <div role="cell" style={{ width: 112 }}>{measured && <div data-duration-bar className="overflow-hidden rounded-full bg-[var(--surface-1)]" style={{ height: 4 }}><div style={{ width: `${fraction}%`, height: 4, background: color }} /></div>}</div>
            <div role="cell" className="whitespace-nowrap text-right font-mono text-xs text-[var(--ink-muted)]" title={duration}>{duration}</div>
            {onViewNode && <div role="cell">{viewable && (
              <button type="button" data-node-view aria-label={t("pipeline.node.viewAria", { node: label })} title={viewHint}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--electric-bright)] hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-[var(--electric)]"
                onClick={event => { event.stopPropagation(); onViewNode(nodeId); }} onKeyDown={event => event.stopPropagation()}>
                <Eye size={14} aria-hidden="true" />
              </button>
            )}</div>}
          </div>;
        })}
      </div>
    </section>
  );
}
