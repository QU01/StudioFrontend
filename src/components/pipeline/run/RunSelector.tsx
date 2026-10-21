"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { formatDuration } from "@/components/pipeline/nodes/PipelineNode";
import { StatusPill } from "@/components/shell/StatusPill";
import { useLocale, useT } from "@/lib/i18n";
import type { RunManifest } from "@/lib/pipeline/contracts";
import { chrome } from "@/lib/ui/chrome";
import { DemoRunBadge } from "./DemoRunBadge";

export interface RunSelectorProps {
  /** Persisted runs of this pipeline, newest first (api.listRuns). */
  runs: readonly RunManifest[];
  currentRunId?: string;
  /** Server-render the open popover (used by the harness and screenshots). */
  defaultOpen?: boolean;
  onSelect: (runId: string) => void;
}

type Translate = ReturnType<typeof useT>;
type Pill = { tone: "ok" | "err" | "warn" | "info" | "neutral"; text: string };

/** One status pill per run, from the persisted manifest only. */
export function runStatusPill(run: RunManifest, t: Translate, locale: "es" | "en"): Pill {
  if (run.status === "success") return { tone: "ok", text: t("pipeline.status.succeeded", { duration: run.duration_ms === undefined ? "" : formatDuration(run.duration_ms, locale) }).replace(/\s*·\s*$/, "") };
  if (run.status === "error") {
    const failed = run.nodes.find(n => n.status === "error");
    return { tone: "err", text: t("pipeline.status.failedAt", { node: failed?.label ?? failed?.node_id ?? "—" }) };
  }
  if (run.status === "stopped") return { tone: "neutral", text: t("pipeline.status.stopped") };
  if (run.status === "interrupted") return { tone: "warn", text: t("pipeline.status.interrupted") };
  return { tone: "info", text: t(run.status === "queued" ? "pipeline.run.queued" : "pipeline.node.running") };
}

/** C-13 / D-217: pick one of the pipeline's persisted runs; an old one is shown read only. */
export function RunSelector({ runs, currentRunId, defaultOpen = false, onSelect }: RunSelectorProps) {
  const t = useT();
  const { locale } = useLocale();
  const id = useId();
  const [open, setOpen] = useState(defaultOpen);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (root.current && !root.current.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  return (
    <div ref={root} className="relative" onKeyDown={event => { if (event.key === "Escape" && open) { event.stopPropagation(); setOpen(false); } }}>
      <button type="button" aria-label={t("pipeline.run.switchRun")} title={t("pipeline.run.switchRun")} aria-haspopup="listbox" aria-expanded={open} aria-controls={`${id}-list`}
        onClick={() => setOpen(value => !value)}
        className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] text-[var(--ink-muted)] focus-visible:outline-2 focus-visible:outline-[var(--electric)]">
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <ul id={`${id}-list`} role="listbox" aria-label={t("pipeline.run.switchRun")} className="absolute right-0 z-20 mt-2 flex max-h-80 w-80 flex-col gap-1 overflow-auto rounded-xl border border-[var(--border)] p-2" style={{ background: chrome.composer, boxShadow: chrome.composerShadow }}>
          {runs.map(run => {
            const pill = runStatusPill(run, t, locale);
            const selected = run.run_id === currentRunId;
            return (
              <li key={run.run_id} role="presentation">
                <button type="button" role="option" aria-selected={selected} data-run-id={run.run_id} onClick={() => { setOpen(false); onSelect(run.run_id); }}
                  className="flex w-full flex-col gap-1 rounded-lg px-3 py-2 text-left text-sm focus-visible:outline-2 focus-visible:outline-[var(--electric)]"
                  style={{ background: selected ? "var(--surface-2)" : "transparent" }}>
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--ink-primary)]">{t("pipeline.run.panelTitle", { number: run.run_number })}</span>
                    <StatusPill tone={pill.tone}>{pill.text}</StatusPill>
                  </span>
                  <span className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-muted)]">
                    <time dateTime={run.started_at}>{Number.isNaN(Date.parse(run.started_at)) ? run.started_at : date.format(new Date(run.started_at))}</time>
                    {run.duration_ms !== undefined && <span className="font-mono">{formatDuration(run.duration_ms, locale)}</span>}
                    {run.con_nodos_demo && <DemoRunBadge nodes={run.demo_nodes} />}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
