"use client";

// Cabecera de una corrida de campaña (patrón Prime Radiant: la card de detalle de la
// pregunta elegida). Ref del workflow + run_id truncado + estado con texto, un titular y
// una fila de cifras; las acciones (Volver, Parar…) van a la derecha.

import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { chrome } from "@/lib/ui/chrome";
import { StatusPill } from "@/components/shell/StatusPill";

export type RunHeroStatus = "running" | "done" | "stopped" | "interrupted" | "failed";

const TONES: Record<RunHeroStatus, "info" | "ok" | "warn" | "err"> = {
  running: "info",
  done: "ok",
  stopped: "warn",
  interrupted: "warn",
  failed: "err",
};

const LABELS: Record<RunHeroStatus, string> = {
  running: "designWorkflows.layout.run.statusRunning",
  done: "designWorkflows.layout.run.statusDone",
  stopped: "designWorkflows.layout.run.statusStopped",
  interrupted: "designWorkflows.layout.run.statusInterrupted",
  failed: "designWorkflows.layout.run.statusFailed",
};

export interface RunHeroStat {
  value: string;
  label: string;
  /** Color de etapa del punto (UI-SPEC R-6). */
  tone?: string;
}

export function RunHero({
  runId,
  workflowRef,
  status,
  title,
  stats = [],
  actions,
}: {
  runId: string;
  workflowRef?: string | null;
  status: RunHeroStatus;
  title: string;
  stats?: RunHeroStat[];
  actions?: ReactNode;
}) {
  const t = useT();
  return (
    <section className={chrome.card + " px-6 py-5"}>
      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-dim)]">
        {workflowRef ? (
          <>
            <span className="font-mono">{workflowRef}</span>
            <span aria-hidden="true">·</span>
          </>
        ) : null}
        <span className="font-mono" title={runId}>
          run {runId.slice(0, 12)}
        </span>
        <StatusPill tone={TONES[status]} dot ariaLive={status === "running" ? "polite" : undefined}>
          {t(LABELS[status])}
        </StatusPill>
        {actions ? <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      <h2 className="mt-2 text-2xl font-semibold leading-tight tracking-tight">{title}</h2>
      {stats.length > 0 ? (
        <ol className="mt-[18px] grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-2.5">
          {stats.map((s) => (
            <li key={s.label} className="rounded-[10px] border border-[var(--border)] bg-[var(--surface-1)] px-3.5 py-3">
              <span className="block truncate font-mono text-[22px] font-semibold" title={s.value}>
                {s.value}
              </span>
              <span className="mt-1 flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
                {s.tone ? (
                  <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: s.tone }} />
                ) : null}
                {s.label}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}
