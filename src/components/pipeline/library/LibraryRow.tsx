"use client";

import { useId, type DragEvent } from "react";
import { ArrowRight } from "lucide-react";
import { MaturityBadge } from "@/components/pipeline/MaturityBadge";
import { STAGE_COLORS, STAGE_ICONS } from "@/components/pipeline/stages";
import { labelStyle } from "@/components/phy/ui";
import { useLocale, useT } from "@/lib/i18n";
import { pickL10n } from "@/lib/pipeline/catalogText";
import type { L10n, NodeSpec, PortSpec } from "@/lib/pipeline/contracts";

/** Drag payload: the catalogue kind. The canvas validates it against the catalogue before creating anything (T-11.5-14-02). */
export const NODE_KIND_DRAG_TYPE = "application/x-quasar-node-kind";

export interface LibraryRowProps {
  spec: NodeSpec;
  expanded: boolean;
  onToggle: () => void;
  onAdd: () => void;
  /** With `connectedTo`, the row inside «Encaja después de» adds the node wired to that one instead of loose. */
  onAddConnected?: () => void;
  connectedTo?: string;
  onOpenSheet: () => void;
  /** Contextual reason (from `suggestedNext`) shown instead of the generic «por qué usarlo». */
  why?: L10n;
  /** A run is in progress: the row stays readable but nothing can be added or dragged (C-11). */
  disabled?: boolean;
}

const buttonClass = "inline-flex h-8 items-center justify-center rounded-lg border px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]";

/** Distinct port types in declaration order, as the translated labels. */
function typeLabels(ports: PortSpec[], translate: (path: string) => string): string[] {
  return [...new Set(ports.map(p => p.type))].map(type => translate(`pipeline.portTypes.${type}`));
}

/** S2 row: stage tile, name, maturity badge and one-line description; opened it shows ENTRA → SALE, why, and actions. */
export function LibraryRow({ spec, expanded, onToggle, onAdd, onAddConnected, connectedTo, onOpenSheet, why, disabled = false }: LibraryRowProps) {
  const t = useT();
  const { locale } = useLocale();
  const panelId = useId();
  const Icon = STAGE_ICONS[spec.stage];
  const color = STAGE_COLORS[spec.stage];
  const lockedHint = disabled ? t("pipeline.header.lockedWhileRunning") : undefined;
  const inputs = typeLabels(spec.inputs, t);
  const outputs = typeLabels(spec.outputs, t);
  const nothing = t("pipeline.library.nothingIn");
  const inText = inputs.length ? inputs.join(", ") : nothing;
  const outText = outputs.length ? outputs.join(", ") : nothing;
  const guard = (action: () => void) => () => { if (!disabled) action(); };

  function onDragStart(event: DragEvent<HTMLDivElement>) {
    if (disabled) { event.preventDefault(); return; }
    event.dataTransfer.setData(NODE_KIND_DRAG_TYPE, spec.kind);
    event.dataTransfer.effectAllowed = "copy";
  }

  const connected = connectedTo !== undefined && onAddConnected !== undefined;
  return (
    <div draggable={!disabled} onDragStart={onDragStart} className="rounded-xl border"
      style={{ background: expanded ? "var(--surface-2)" : "transparent", borderColor: expanded ? "rgba(255,255,255,0.10)" : "transparent", opacity: disabled ? 0.6 : 1 }}>
      <button type="button" aria-expanded={expanded} aria-controls={panelId} aria-disabled={disabled || undefined} title={lockedHint}
        onClick={guard(onToggle)} onDoubleClick={guard(onAdd)}
        className="flex w-full items-start gap-3 rounded-xl p-3 text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]">
        <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
          style={{ background: `color-mix(in oklch, ${color} 14%, transparent)`, color }}>
          <Icon size={16} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-sm font-semibold text-[var(--ink-primary)]" title={pickL10n(spec.label, locale)}>{pickL10n(spec.label, locale)}</span>
            <MaturityBadge maturity={spec.maturity} variant="compact" />
          </span>
          <span className="truncate text-xs text-[var(--ink-muted)]">{pickL10n(spec.summary, locale)}</span>
        </span>
      </button>
      {expanded && (
        <div id={panelId} className="flex flex-col gap-2 px-3 pb-3">
          <div role="group" aria-label={t("pipeline.library.inOutAria", { inputs: inText, outputs: outText })} className="flex items-center gap-2">
            <span className="flex min-w-0 flex-1 flex-col rounded-lg border border-[var(--border)] bg-[var(--surface-1)] px-2 py-1">
              <span style={labelStyle}>{t("pipeline.library.enters")}</span>
              <span className="truncate text-xs text-[var(--ink-primary)]">{inText}</span>
            </span>
            <ArrowRight size={14} aria-hidden="true" className="shrink-0 text-[var(--ink-dim)]" />
            <span className="flex min-w-0 flex-1 flex-col rounded-lg border border-[var(--border)] bg-[var(--surface-1)] px-2 py-1">
              <span style={labelStyle}>{t("pipeline.library.exits")}</span>
              <span className="truncate text-xs text-[var(--ink-primary)]">{outText}</span>
            </span>
          </div>
          <p className="m-0 text-xs text-[var(--ink-muted)]">{pickL10n(why ?? spec.why, locale)}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" aria-disabled={disabled || undefined} title={lockedHint} onClick={guard(connected ? onAddConnected : onAdd)}
              className={buttonClass} style={{ background: "var(--surface-3)", borderColor: "rgba(255,255,255,0.10)", color: "var(--ink-primary)" }}>
              {connected ? t("pipeline.library.addConnected", { node: connectedTo }) : t("pipeline.library.addToCanvas")}
            </button>
            <button type="button" onClick={onOpenSheet}
              className="text-xs text-[var(--electric-bright)] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]">
              {t("pipeline.library.fullSheet")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
