"use client";
// Rejilla de corridas: color por desenlace; borde punteado = control; descartadas tachadas,
// incompletas con borde discontinuo y las que reconocieron el caso con la marca «R».
import type { RunRecord } from "./shared";
import { useWg } from "./shared";

export function RunGrid({
  runs, selected, onPick, outcomeLabel, outcomeColor,
}: {
  runs: RunRecord[];
  selected: string;
  onPick: (id: string) => void;
  outcomeLabel: (id: string | null) => string;
  outcomeColor: (id: string | null) => string;
}) {
  const tr = useWg();
  const hasControl = runs.some((r) => r.control || r.variant === "control");
  return (
    <section aria-label={tr("runs.title")} className="min-w-0 rounded-[14px] border border-[var(--border)] bg-[var(--surface-1)] p-4">
      <div className="flex flex-wrap justify-between gap-2 font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--ink-muted)]">
        <span>{tr("runs.title")}</span>
        <span>{tr("runs.subtitle")}</span>
      </div>
      <div className="mt-2.5 grid gap-1.5 [grid-template-columns:repeat(auto-fill,minmax(48px,1fr))]">
        {runs.map((r) => {
          const control = r.control || r.variant === "control";
          const on = r.id === selected;
          const c = r.status === "completed" ? outcomeColor(r.outcome) : "var(--ink-muted)";
          const state = r.status !== "completed" ? tr("runs.status." + r.status) : outcomeLabel(r.outcome);
          return (
            <button
              key={r.id}
              type="button"
              aria-pressed={on}
              data-run={r.id}
              data-status={r.status}
              aria-label={tr("runs.aria", { id: r.id, state }) + (control ? " · " + tr("runs.control") : "") + (r.recognized ? " · " + tr("runs.recognized") : "")}
              title={state}
              onClick={() => onPick(r.id)}
              className={"relative h-11 rounded-lg bg-[var(--surface-2)] font-mono text-[13px] font-bold " + (r.status === "discarded" ? "line-through opacity-70" : "")}
              style={{
                color: c,
                border: (on ? "2px solid var(--ink-primary)" : "1px " + (control ? "dotted" : r.status === "partial" ? "dashed" : "solid") + " " + c),
                outline: control && on ? "1px dotted var(--ink-muted)" : undefined,
                outlineOffset: 2,
              }}
            >
              {r.id.padStart(2, "0")}
              {r.recognized && <span aria-hidden="true" className="absolute right-0.5 top-0 text-[9px] text-[var(--warning)]">R</span>}
            </button>
          );
        })}
      </div>
      <ul className="mt-2.5 space-y-0.5 text-[11.5px] text-[var(--ink-muted)]">
        {hasControl && <li>{tr("runs.controlNote")}</li>}
        {runs.some((r) => r.status !== "completed") && <li>{tr("runs.statusNote")}</li>}
        {runs.some((r) => r.recognized) && <li>{tr("runs.recognizedNote")}</li>}
      </ul>
    </section>
  );
}
