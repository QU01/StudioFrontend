"use client";
// Escalera de tensión 0–5 del escenario: peldaño del turno resaltado y, en cada peldaño, los actores
// cuya acción cayó ahí.
import type { TensionStep } from "@/lib/primeRadiant";
import { ESCALATION_COLOR, useWg } from "./shared";

export function AlertLadder({
  scale, level, byActor, colors, computed,
}: {
  scale: TensionStep[];
  level: number | null;
  byActor: Record<string, number | null>;
  colors: Record<string, string>;
  /** False for older transcripts, where the arbiter scored escalation. */
  computed: boolean;
}) {
  const tr = useWg();
  return (
    <section aria-label={tr("ladder.title")} className="flex min-w-0 flex-[1_1_200px] flex-col gap-1.5 border-[#1F3340] bg-[#0B1118] p-3.5 max-[640px]:border-t min-[641px]:border-l">
      <h3 className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--ink-muted)]">{tr("ladder.title")}</h3>
      <ol className="flex flex-1 flex-col gap-1.5">
        {[...scale].sort((a, b) => b.level - a.level).map((step) => {
          const on = step.level === level;
          const here = Object.entries(byActor).filter(([, l]) => l === step.level).map(([a]) => a);
          return (
            <li
              key={step.level}
              aria-current={on ? "step" : undefined}
              className="flex min-h-11 flex-1 items-center gap-2.5 rounded-lg border px-2.5"
              style={{
                borderColor: on ? ESCALATION_COLOR[step.level] : "#1F2A36",
                background: on ? ESCALATION_COLOR[step.level] : "transparent",
                color: on ? "#0A0E14" : "var(--ink-muted)",
              }}
            >
              <span className="w-4 font-heading text-[18px] font-bold">{step.level}</span>
              <span className="min-w-0 flex-1 text-[12px] leading-tight">{step.label}</span>
              <span className="flex gap-1" aria-label={here.length ? tr("ladder.actors", { list: here.join(", ") }) : undefined}>
                {here.map((a) => (
                  <span key={a} title={a} className="h-2.5 w-2.5 rounded-full border border-[#070B10]" style={{ background: colors[a] }} />
                ))}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mt-1 text-[11.5px] text-[var(--ink-muted)]">{computed ? tr("ladder.computed") : tr("ladder.legacy")}</p>
    </section>
  );
}
