"use client";
// Indicadores del escenario por actor (0–10) con el delta del turno (frente a `tracks_before`).
import type { TrackDef } from "@/lib/primeRadiant";
import type { TurnRecord } from "./shared";
import { signed, useWg } from "./shared";

export function TrackBoard({
  turn, actors, colors, names, tracks,
}: {
  turn: TurnRecord | undefined;
  actors: string[];
  colors: Record<string, string>;
  names: Record<string, string>;
  tracks: TrackDef[];
}) {
  const tr = useWg();
  return (
    <section aria-label={tr("tracks.title")} className="min-w-0 flex-[1_1_380px] rounded-[14px] border border-[var(--border)] bg-[var(--surface-1)] px-4 py-3.5">
      <div className="flex flex-wrap justify-between gap-2 font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--ink-muted)]">
        <span>{tr("tracks.title")}</span>
        <span>{tr("tracks.scale")}</span>
      </div>
      <div className="mt-2.5 grid gap-x-5 gap-y-3.5 [grid-template-columns:repeat(auto-fill,minmax(min(100%,220px),1fr))]">
        {actors.map((a) => {
          const after = turn?.tracks?.[a] ?? {};
          const before = turn?.tracks_before?.[a] ?? after;
          return (
            <div key={a} className="min-w-0">
              <div className="flex items-center gap-2 text-[13px] font-semibold">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colors[a] }} />
                <span className="truncate">{names[a] ?? a}</span>
              </div>
              {tracks.map((d) => {
                const v = after[d.id];
                const prev = before[d.id] ?? v;
                const delta = typeof v === "number" && typeof prev === "number" ? Math.round((v - prev) * 10) / 10 : 0;
                return (
                  <div key={d.id} className="mt-1.5 grid grid-cols-[minmax(0,88px)_minmax(0,1fr)_44px] items-center gap-2 text-[11.5px] text-[var(--ink-muted)]" title={d.low || d.high ? `0 = ${d.low ?? ""} · 10 = ${d.high ?? ""}` : undefined}>
                    <span className="truncate">{d.label}</span>
                    <span className="h-1.5 overflow-hidden rounded bg-[var(--surface-3)]" role="meter" aria-valuemin={0} aria-valuemax={10} aria-valuenow={typeof v === "number" ? v : undefined} aria-label={(names[a] ?? a) + " · " + d.label}>
                      <span className="block h-full" style={{ width: (typeof v === "number" ? v * 10 : 0) + "%", background: colors[a] }} />
                    </span>
                    <span className="text-right font-mono" style={{ color: delta > 0 ? "#86EFAC" : delta < 0 ? "#FCA5A5" : "var(--ink-muted)" }}>
                      {typeof v !== "number" ? "—" : delta === 0 ? "·" : signed(delta)}
                    </span>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </section>
  );
}
