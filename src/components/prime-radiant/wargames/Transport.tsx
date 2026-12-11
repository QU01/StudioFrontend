"use client";
// Barra de transporte: anterior / reproducir / siguiente, un botón por turno (subrayado con el color
// de su peldaño), velocidad, semilla y variante.
import { levelColor, useWg } from "./shared";

export const SPEEDS = [1, 2, 4];

export function Transport({
  levels, index, onPick, playing, onToggle, speed, onSpeed, seed, variant, control,
}: {
  levels: (number | null)[];
  index: number;
  onPick: (i: number) => void;
  playing: boolean;
  onToggle: () => void;
  speed: number;
  onSpeed: () => void;
  seed?: number;
  variant?: string;
  control?: boolean;
}) {
  const tr = useWg();
  const last = levels.length - 1;
  const step = "inline-flex h-11 w-11 items-center justify-center rounded-[10px] border border-[#2E3A49] bg-[var(--surface-2)] text-[var(--ink-primary)] hover:bg-[var(--surface-3)] disabled:opacity-40";
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-[14px] border border-[var(--border)] bg-[var(--surface-1)] px-3.5 py-2.5" role="group" aria-label={tr("transport.label")}>
      <div className="flex gap-1.5">
        <button type="button" className={step} aria-label={tr("transport.previous")} disabled={index <= 0} onClick={() => onPick(index - 1)}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg>
        </button>
        <button type="button" aria-label={playing ? tr("transport.pause") : tr("transport.play")} aria-pressed={playing} disabled={last < 1} onClick={onToggle}
          className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] bg-[var(--accent)] text-[#06222C] disabled:opacity-40">
          {playing ? (
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 3h3v10H4zM9 3h3v10H9z" /></svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2.5v11l9-5.5z" /></svg>
          )}
        </button>
        <button type="button" className={step} aria-label={tr("transport.next")} disabled={index >= last} onClick={() => onPick(index + 1)}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 3l5 5-5 5" /></svg>
        </button>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <span className="mr-1 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--ink-muted)]">{tr("transport.turn")}</span>
        {levels.map((l, i) => {
          const on = i === index;
          return (
            <button
              key={i}
              type="button"
              aria-label={tr("transport.goTo", { n: i + 1 })}
              aria-current={on ? "step" : undefined}
              onClick={() => onPick(i)}
              className="h-11 w-11 rounded-[10px] border font-mono text-[14px] font-bold"
              style={{
                borderColor: on ? "var(--ink-primary)" : "#2E3A49",
                background: on ? "var(--ink-primary)" : "var(--surface-2)",
                color: on ? "#0A0E14" : "var(--ink-primary)",
                boxShadow: "inset 0 -3px 0 " + levelColor(l),
              }}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-2 text-[12.5px] text-[var(--ink-muted)]">
        <span id="wr-speed">{tr("transport.speed")}</span>
        <button type="button" aria-labelledby="wr-speed" aria-describedby="wr-speed-value" onClick={onSpeed} className="min-h-11 rounded-[10px] border border-[#2E3A49] px-3 font-mono text-[var(--ink-primary)]">
          <span id="wr-speed-value">{speed}×</span>
        </button>
      </div>
      {(seed !== undefined || variant) && (
        <div className="ml-auto min-w-0 break-all font-mono text-[12px] text-[var(--ink-muted)]">
          {seed !== undefined && tr("transport.seed", { seed })}
          {variant && " · " + tr("transport.variant", { variant: control ? tr("transport.control") : variant })}
        </div>
      )}
    </div>
  );
}
