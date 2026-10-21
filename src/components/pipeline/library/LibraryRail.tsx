"use client";

import { PanelLeftOpen, Plus } from "lucide-react";
import { useT } from "@/lib/i18n";
import { chrome } from "@/lib/ui/chrome";

export interface LibraryRailProps {
  onExpand: () => void;
  /** Opens the add-step picker (S5). */
  onAddStep: () => void;
  className?: string;
}

const buttonClass = "inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] text-[var(--ink-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]";

/** Collapsed library (< 1280 px or folded): a 56 px rail with two 40x40 buttons. */
export function LibraryRail({ onExpand, onAddStep, className = "" }: LibraryRailProps) {
  const t = useT();
  return (
    <div role="toolbar" aria-orientation="vertical" aria-label={t("pipeline.library.railAria")}
      className={"w-14 shrink-0 flex-col items-center gap-2 border-r border-[var(--border)] py-3 " + (className || "flex")}
      style={{ background: chrome.aside }}>
      <button type="button" aria-label={t("pipeline.library.expand")} title={t("pipeline.library.expand")} onClick={onExpand} className={buttonClass}>
        <PanelLeftOpen size={16} aria-hidden="true" />
      </button>
      <button type="button" aria-label={t("pipeline.library.addStep")} title={t("pipeline.library.addStep")} onClick={onAddStep} className={buttonClass}>
        <Plus size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
