"use client";

import { LayoutGrid } from "lucide-react";
import { useT } from "@/lib/i18n";
import { usePipelineStore, type PipelineState } from "@/stores/pipeline";

/** «Ver plantillas»: switches to the Plantillas tab. */
export function showTemplates(store: Pick<PipelineState, "setTab"> = usePipelineStore.getState()): void {
  store.setTab("templates");
}

export interface CanvasEmptyStateViewProps {
  onAddFirst: () => void;
  onSeeTemplates: () => void;
}

/** S4 · empty canvas: says what to do next and offers the two ways in. The QUO composer stays visible around it. */
export function CanvasEmptyStateView({ onAddFirst, onSeeTemplates }: CanvasEmptyStateViewProps) {
  const t = useT();
  return (
    <div className="nodrag nopan flex max-w-md flex-col items-center gap-3 text-center" style={{ padding: 48 }}>
      <LayoutGrid size={32} aria-hidden="true" data-icon="LayoutGrid" style={{ color: "var(--ink-dim)" }} />
      <h2 className="m-0 text-base font-semibold text-[var(--ink-primary)]">{t("pipeline.canvas.emptyTitle")}</h2>
      <p className="m-0 text-sm text-[var(--ink-muted)]">{t("pipeline.canvas.emptyBody")}</p>
      <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
        <button type="button" onClick={onAddFirst}
          className="inline-flex h-9 items-center rounded-lg border border-[var(--border)] bg-[var(--surface-3)] px-4 text-sm text-[var(--ink-primary)] hover:bg-[var(--surface-2)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--electric)]">
          {t("pipeline.canvas.emptyAdd")}
        </button>
        <button type="button" onClick={onSeeTemplates}
          className="inline-flex h-9 items-center rounded-lg px-4 text-sm text-[var(--ink-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--electric)]">
          {t("pipeline.canvas.emptyTemplates")}
        </button>
      </div>
    </div>
  );
}

/** «Añadir el primer paso» opens the picker (the canvas decides how, via `onAddFirst`); «Ver plantillas» opens the tab. */
export function CanvasEmptyState({ onAddFirst }: { onAddFirst: () => void }) {
  return <CanvasEmptyStateView onAddFirst={onAddFirst} onSeeTemplates={() => showTemplates()} />;
}
