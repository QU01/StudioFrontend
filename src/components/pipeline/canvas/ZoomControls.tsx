"use client";

import { LayoutGrid, Maximize, Minus, Plus } from "lucide-react";
import { useReactFlow, useStore } from "@xyflow/react";
import { useT } from "@/lib/i18n";
import type { Graph } from "@/lib/pipeline/contracts";
import { arrangeByStage } from "@/lib/pipeline/layout";
import { newOpId } from "@/lib/pipeline/undo";
import { chrome } from "@/lib/ui/chrome";
import { isPipelineLocked, usePipelineStore, type PipelineState } from "@/stores/pipeline";

/** What «Ordenar» needs from the store: lets tests spy on `applyUserOps`. */
export type ArrangeHost = Pick<PipelineState, "graph" | "catalog" | "applyUserOps"> & {
  run: Pick<PipelineState["run"], "runId" | "status" | "readOnlyRunId">;
  doc: Pick<NonNullable<PipelineState["doc"]>, "running_run_id"> | null;
};

const samePosition = (a: { x: number; y: number }, b: { x: number; y: number } | undefined) => b !== undefined && a.x === b.x && a.y === b.y;

/** C-11: editing (and so arranging) is not available while a run is active or while an old run is shown read-only. */
export const isArrangeBlocked = (host: Pick<ArrangeHost, "run" | "doc">) =>
  isPipelineLocked(host as Pick<PipelineState, "run" | "doc">) || Boolean(host.run.readOnlyRunId);

/**
 * «Ordenar»: ONE `applyUserOps` call carrying ONE `move_nodes` with the positions `arrangeByStage` computes, so Ctrl+Z
 * undoes the whole arrangement. Nothing is sent for an empty graph, a missing catalogue, a locked canvas or a layout
 * that is already in order (no empty undo entry). Resolves true only when the layout changed.
 */
export async function performArrange(host: ArrangeHost, label: string): Promise<boolean> {
  const catalog = host.catalog.data;
  if (!catalog || host.graph.nodes.length === 0 || isArrangeBlocked(host)) return false;
  const { positions } = arrangeByStage(host.graph as Graph, catalog);
  const moves = host.graph.nodes.some(n => positions[n.id] !== undefined && !samePosition(n.position, positions[n.id]));
  if (!moves) return false;
  const outcome = await host.applyUserOps([{ op: "move_nodes", op_id: newOpId("arrange"), positions }], label);
  return outcome.applied;
}

export interface ZoomControlsViewProps {
  /** Rounded zoom level shown as «100 %». */
  zoomPercent: number;
  /** A run is active (or an old one is shown): zoom stays, «Ordenar» does not. */
  locked: boolean;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onFit: () => void;
  onArrange: () => void;
}

const ICON_BUTTON = "nodrag nopan inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--electric)]";

/** S4 · zoom, fit and «Ordenar». Pure view; `ZoomControls` below binds it to React Flow and the store. */
export function ZoomControlsView({ zoomPercent, locked, onZoomOut, onZoomIn, onFit, onArrange }: ZoomControlsViewProps) {
  const t = useT();
  const shell = { borderRadius: 12, border: "1px solid var(--border)", background: `color-mix(in srgb, ${chrome.aside} 92%, transparent)` };
  return (
    <div className="nodrag nopan flex items-center gap-2">
      <div role="group" aria-label={t("pipeline.canvas.zoomAria")} className="flex items-center" style={{ ...shell, padding: 0 }}>
        <button type="button" aria-label={t("pipeline.canvas.zoomOut")} title={t("pipeline.canvas.zoomOut")} onClick={onZoomOut} className={ICON_BUTTON}>
          <Minus size={16} aria-hidden="true" data-icon="Minus" />
        </button>
        <span title={t("pipeline.canvas.zoomLevel", { percent: `${zoomPercent} %` })} className="min-w-12 text-center text-xs text-[var(--ink-muted)]"
          style={{ fontFamily: "var(--quasar-font-mono)" }}>{`${zoomPercent} %`}</span>
        <button type="button" aria-label={t("pipeline.canvas.zoomIn")} title={t("pipeline.canvas.zoomIn")} onClick={onZoomIn} className={ICON_BUTTON}>
          <Plus size={16} aria-hidden="true" data-icon="Plus" />
        </button>
        <button type="button" aria-label={t("pipeline.canvas.fitAll")} title={t("pipeline.canvas.fitAll")} onClick={onFit} className={ICON_BUTTON}>
          <Maximize size={16} aria-hidden="true" data-icon="Maximize" />
        </button>
      </div>
      <button type="button" aria-label={t("pipeline.canvas.arrange")} aria-disabled={locked ? "true" : undefined}
        title={locked ? t("pipeline.header.lockedWhileRunning") : t("pipeline.canvas.arrangeHint")}
        onClick={() => { if (!locked) onArrange(); }}
        className="nodrag nopan inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs text-[var(--ink-primary)] hover:bg-[var(--surface-3)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--electric)] aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        style={shell}>
        <LayoutGrid size={16} aria-hidden="true" data-icon="LayoutGrid" />
        <span>{t("pipeline.canvas.arrange")}</span>
      </button>
    </div>
  );
}

/** Zoom, fit-all and «Ordenar» over the React Flow viewport and the pipeline store. */
export function ZoomControls() {
  const t = useT();
  const flow = useReactFlow();
  const zoom = useStore(s => s.transform[2]);
  const graph = usePipelineStore(s => s.graph);
  const catalog = usePipelineStore(s => s.catalog);
  const run = usePipelineStore(s => s.run);
  const doc = usePipelineStore(s => s.doc);
  const applyUserOps = usePipelineStore(s => s.applyUserOps);
  const locked = isArrangeBlocked({ run, doc });
  const arrange = async () => {
    const moved = await performArrange({ graph, catalog, run, doc, applyUserOps }, t("pipeline.canvas.arrange"));
    if (moved) void flow.fitView({ duration: 300 });
  };
  return (
    <ZoomControlsView zoomPercent={Math.round(zoom * 100)} locked={locked}
      onZoomOut={() => void flow.zoomOut({ duration: 150 })} onZoomIn={() => void flow.zoomIn({ duration: 150 })}
      onFit={() => void flow.fitView({ duration: 300 })} onArrange={() => void arrange()} />
  );
}
