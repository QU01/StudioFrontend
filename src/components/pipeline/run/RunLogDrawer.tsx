"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useLocale, useT } from "@/lib/i18n";
import type { NodeError, NodeStatus, Progress } from "@/lib/pipeline/contracts";
import type { LogLine } from "@/lib/pipeline/runReducer";
import { progressPercent } from "@/lib/pipeline/runReducer";
import { chrome } from "@/lib/ui/chrome";

/** Historical event metadata, when supplied by the event source. Never use current node status here. */
export interface RunLogLine extends LogLine { label?: string; status?: NodeStatus; progress?: Progress }
export interface RunProblem { nodeId: string; label: string; error: NodeError }
export interface RunLogDrawerProps {
  logs: readonly RunLogLine[];
  problems: readonly RunProblem[];
  collapsed: boolean;
  onToggle: () => void;
  onViewOnCanvas: (nodeId: string) => void;
}

export function formatLogTime(ms: number): string {
  const tenths = Math.floor(Math.max(0, Number.isFinite(ms) ? ms : 0) / 100);
  return `${String(Math.floor(tenths / 600)).padStart(2, "0")}:${String(Math.floor(tenths / 10) % 60).padStart(2, "0")}.${tenths % 10}`;
}

export function shouldFollowRunLog(viewport: { scrollTop: number; scrollHeight: number; clientHeight: number }): boolean {
  return viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 2;
}

export function RunProblemsList({ problems, onViewOnCanvas }: Pick<RunLogDrawerProps, "problems" | "onViewOnCanvas">) {
  const t = useT();
  const { locale } = useLocale();
  return <ul className="space-y-2 p-3">{problems.map((problem, index) => <li key={`${problem.nodeId}-${problem.error.code}-${index}`} className="flex items-start justify-between gap-3 rounded-lg bg-[var(--surface-2)] p-3 text-sm">
    <div className="min-w-0 break-words"><span style={{ color: chrome.pill.err.text }}>{problem.label}</span>{": "}<span className="text-[var(--ink-muted)]">{locale === "es" ? problem.error.message_es : problem.error.message_en}</span></div>
    <button type="button" className="h-9 shrink-0 rounded-lg border border-[var(--border)] px-3 text-sm text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-[var(--electric)]" onClick={() => onViewOnCanvas(problem.nodeId)}>{t("pipeline.run.viewOnCanvas")}</button>
  </li>)}</ul>;
}

export function RunLogDrawer({ logs, problems, collapsed, onToggle, onViewOnCanvas }: RunLogDrawerProps) {
  const t = useT();
  const { locale } = useLocale();
  const id = useId();
  const [tab, setTab] = useState<"log" | "problems">("log");
  const viewport = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const scrollPosition = useRef(0);
  useEffect(() => {
    if (tab === "log" && !collapsed && viewport.current) viewport.current.scrollTop = following.current ? viewport.current.scrollHeight : scrollPosition.current;
  }, [logs.length, tab, collapsed]);
  const tabs = ["log", "problems"] as const;
  const ToggleIcon = collapsed ? ChevronDown : ChevronUp;
  return (
    <section aria-label={t("pipeline.run.logAria")} aria-live="off" className="m-4 flex flex-col overflow-hidden rounded-xl border border-[var(--border)]" style={{ background: chrome.aside, height: collapsed ? 32 : 160 }}>
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-[var(--border)]">
        <div role="tablist" aria-label={t("pipeline.run.logAria")} className="flex h-full">
          {tabs.map(key => <button key={key} type="button" id={`${id}-${key}-tab`} role="tab" aria-selected={tab === key} aria-controls={`${id}-${key}-panel`} tabIndex={tab === key ? 0 : -1} className="h-8 border-b-2 px-3 text-xs text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-[var(--electric)]" style={{ borderColor: tab === key ? "var(--electric)" : "transparent" }} onClick={() => { setTab(key); if (collapsed) onToggle(); }} onKeyDown={event => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === "Home" ? "log" : event.key === "End" ? "problems" : key === "log" ? "problems" : "log";
            setTab(next);
            const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
            buttons?.[tabs.indexOf(next)].focus();
          }}>{t(key === "log" ? "pipeline.run.logTab" : "pipeline.run.problemsTab")}{key === "problems" && problems.length > 0 && <span style={{ color: chrome.pill.err.text }}>{` ${problems.length}`}</span>}</button>)}
        </div>
        <button type="button" aria-label={t(collapsed ? "pipeline.run.logExpand" : "pipeline.run.logCollapse")} aria-expanded={!collapsed} aria-controls={`${id}-content`} onClick={onToggle} className="flex h-8 w-8 items-center justify-center rounded text-[var(--ink-muted)] focus-visible:outline-2 focus-visible:outline-[var(--electric)]"><ToggleIcon size={14} aria-hidden="true" /></button>
      </div>
      {!collapsed && <div id={`${id}-content`} className="min-h-0 flex-1">
        <div id={`${id}-log-panel`} role="tabpanel" aria-labelledby={`${id}-log-tab`} hidden={tab !== "log"} ref={viewport} tabIndex={0} onScroll={event => { if (tab === "log") { following.current = shouldFollowRunLog(event.currentTarget); scrollPosition.current = event.currentTarget.scrollTop; } }} className="h-full overflow-auto focus-visible:outline-2 focus-visible:outline-[var(--electric)]">
          {logs.map(log => {
            const percent = progressPercent(log.progress);
            const status = log.status === "success" ? t("pipeline.run.logOk") : log.status === "error" ? t("pipeline.run.logError") : log.status === "running" ? (percent === null ? t("pipeline.node.running") : new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(percent / 100).replace(/\u00a0/g, " ")) : log.status === "queued" ? t("pipeline.run.queued") : log.status === "waiting" ? t("pipeline.run.waiting") : log.status === "cached" ? t("pipeline.node.cached") : log.status === "stopped" ? t("pipeline.node.stopped") : undefined;
            return <div key={log.seq} data-node-id={log.node_id} className="flex min-w-max gap-3 px-3 py-1 text-xs" style={{ fontFamily: "var(--quasar-font-mono)" }}>
              <span className="text-[var(--ink-dim)]">{formatLogTime(log.t_ms)}</span>
              {log.node_id && <span className="text-[var(--ink-primary)]">{log.label ?? log.node_id}</span>}
              {status && <span style={{ color: log.status === "success" || log.status === "cached" ? chrome.pill.ok.text : log.status === "error" ? chrome.pill.err.text : log.status === "running" ? "var(--electric-bright)" : "var(--ink-muted)" }}>{status}</span>}
              <span className="whitespace-pre-wrap text-[var(--ink-muted)]">{log.text[locale]}</span>
            </div>;
          })}
        </div>
        <div id={`${id}-problems-panel`} role="tabpanel" aria-labelledby={`${id}-problems-tab`} hidden={tab !== "problems"} tabIndex={0} className="h-full overflow-auto focus-visible:outline-2 focus-visible:outline-[var(--electric)]"><RunProblemsList problems={problems} onViewOnCanvas={onViewOnCanvas} /></div>
      </div>}
    </section>
  );
}
