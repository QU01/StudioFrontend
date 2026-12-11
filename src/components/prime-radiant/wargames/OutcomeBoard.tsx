"use client";
// Desenlaces de una simulación: n/N, frecuencia e intervalo del 95 % (Jeffreys/Dirichlet ½) siempre
// juntos; aviso con pocas corridas. Son frecuencias de simulación, no probabilidades.
import type { SimulationResult } from "@/lib/primeRadiant";
import { FEW_RUNS, pct, useWg } from "./shared";

export function OutcomeBoard({
  result, ids, label, color, title,
}: {
  result: Partial<SimulationResult> | null | undefined;
  ids: string[];
  label: (id: string) => string;
  color: (id: string) => string;
  title?: string;
}) {
  const tr = useWg();
  if (!result) return null;
  const n = result.runs ?? 0;
  const keys = [...new Set([...ids, ...Object.keys(result.frequencies ?? {}), ...Object.keys(result.counts ?? {})])];
  return (
    <section aria-label={title ?? tr("outcomes.title", { n })} className="min-w-0 rounded-[14px] border border-[var(--border)] bg-[var(--surface-1)] p-4">
      <h3 className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--ink-muted)]">{title ?? tr("outcomes.title", { n })}</h3>
      <ul className="mt-3 space-y-3">
        {keys.map((id) => {
          const f = result.frequencies?.[id] ?? 0;
          const count = result.counts?.[id];
          const ci = result.intervals?.[id];
          return (
            <li key={id} data-outcome={id}>
              <div className="flex justify-between gap-2 text-[13px]">
                <span className="min-w-0 break-words">{label(id)}</span>
                <span className="shrink-0 font-mono">{count !== undefined ? count + "/" + n : pct(f)}</span>
              </div>
              <div className="relative mt-1.5 h-3.5 rounded-[7px] bg-[var(--surface-3)]" aria-hidden="true">
                {ci && (
                  <span className="absolute top-1 h-1.5 rounded opacity-45" style={{ left: ci[0] * 100 + "%", width: Math.max(1, (ci[1] - ci[0]) * 100) + "%", background: color(id) }} />
                )}
                <span className="absolute top-px h-3 w-1 rounded-sm" style={{ left: "calc(" + f * 100 + "% - 2px)", background: color(id) }} />
              </div>
              <div className="mt-0.5 text-[11.5px] text-[var(--ink-muted)]">
                {pct(f)} · {ci ? tr("outcomes.interval", { low: pct(ci[0]), high: pct(ci[1]) }) : tr("outcomes.noInterval")}
              </div>
            </li>
          );
        })}
      </ul>
      {!!result.recognized && <p className="mt-3 text-[11.5px] text-[var(--ink-muted)]">{tr("outcomes.recognized", { n: result.recognized })}</p>}
      {result.attempted_runs !== undefined && result.attempted_runs > n && (
        <p className="mt-2 text-[11.5px] text-[var(--ink-muted)]">{tr("outcomes.attempted", { n, attempted: result.attempted_runs })}</p>
      )}
      <p className={"mt-3 text-[11.5px] " + (n < FEW_RUNS ? "text-[var(--warning)]" : "text-[var(--ink-muted)]")}>
        {n < FEW_RUNS ? tr("outcomes.few", { n }) : tr("outcomes.note")}
      </p>
      {!!result.warnings?.length && (
        <ul className="mt-2 list-disc space-y-0.5 pl-5 text-[11.5px] text-[var(--warning)]">
          {result.warnings.map((w, i) => <li key={i} className="break-words">{w}</li>)}
        </ul>
      )}
    </section>
  );
}
