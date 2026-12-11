"use client";
// Teletipo del turno: inyecciones, acciones (→ objetivo), mensajes, fallo del árbitro con tirada,
// eventos y, en el último turno, el desenlace. Es el equivalente textual del mapa.
import type { RunRecord, TurnRecord } from "./shared";
import { pretty, useWg, actorTension } from "./shared";

interface Line {
  tag: string;
  color: string;
  text: string;
  kind: string;
}

export function Teletype({
  run, turn, last, colors, names, outcomeLabel, outcomeColor, headline,
}: {
  run: RunRecord;
  turn: TurnRecord | undefined;
  last: boolean;
  colors: Record<string, string>;
  names: Record<string, string>;
  outcomeLabel: (id: string | null) => string;
  outcomeColor: (id: string | null) => string;
  headline: string;
}) {
  const tr = useWg();
  const lines: Line[] = [];
  if (turn) {
    for (const inj of turn.injects ?? []) {
      const who = inj.actor ? names[inj.actor] ?? inj.actor : tr("inject.everyone");
      const body = inj.kind === "force_action"
        ? pretty(inj.action ?? "") + (inj.target ? " → " + (names[inj.target] ?? inj.target) : "")
        : inj.text || (inj.event ? tr("teletype.event", { event: inj.event }) : "");
      const deltas = (inj.deltas ?? []).map((d) => (names[d.actor] ?? d.actor) + " " + d.track + " " + (d.delta > 0 ? "+" : "") + d.delta).join(" · ");
      lines.push({ tag: tr("teletype.inject"), color: "#FBBF24", kind: "inject", text: tr("inject.kind." + inj.kind) + " · " + who + (body ? ": " + body : "") + (deltas ? " · " + deltas : "") });
    }
    for (const [alias, act] of Object.entries(turn.actions)) {
      const forced = turn.forced?.includes(alias);
      const ok = turn.successes?.[alias];
      const level = actorTension(turn, alias);
      lines.push({
        tag: alias,
        color: colors[alias] ?? "var(--ink-primary)",
        kind: "action",
        text:
          pretty(act.action) +
          (act.target ? " → " + (names[act.target] ?? act.target) : "") +
          (level !== null ? " · T" + level : "") +
          (ok === undefined ? "" : " · " + tr(ok ? "teletype.success" : "teletype.failure")) +
          (forced ? " · " + tr("teletype.forced") : ""),
      });
    }
    for (const m of turn.messages ?? [])
      lines.push({ tag: tr("teletype.message"), color: "var(--ink-muted)", kind: "message", text: m.from + " → " + m.to + ": «" + m.text + "»" });
    for (const r of turn.adjudication?.rulings ?? []) {
      const roll = turn.rolls?.[r.actor];
      lines.push({
        tag: tr("teletype.arbiter"),
        color: "var(--ink-muted)",
        kind: "ruling",
        text: tr("teletype.ruling", {
          actor: r.actor,
          p: r.success_probability.toFixed(1),
          roll: roll === undefined ? "—" : roll.toFixed(2),
          result: tr(turn.successes?.[r.actor] ? "teletype.success" : "teletype.failure"),
        }) + " " + (turn.successes?.[r.actor] ? r.success_narrative : r.failure_narrative),
      });
    }
    for (const e of turn.events ?? []) lines.push({ tag: tr("teletype.eventTag"), color: "#93C5FD", kind: "event", text: tr("teletype.event", { event: e }) });
  }
  if (last && run.outcome)
    lines.push({ tag: tr("teletype.outcome"), color: outcomeColor(run.outcome), kind: "outcome", text: outcomeLabel(run.outcome) + (run.justification ? " · " + run.justification : "") });
  if (last && run.failure)
    lines.push({ tag: tr("teletype.failureTag"), color: "#FCA5A5", kind: "failure", text: run.failure.code + ": " + run.failure.message });

  return (
    <section aria-label={tr("teletype.title", { n: turn?.turn ?? "—" })} className="min-w-0 flex-[1_1_380px] rounded-[14px] border border-[#1F3340] bg-[#070B10] px-4 py-3.5">
      <div className="flex flex-wrap justify-between gap-2 font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--ink-muted)]">
        <span>{tr("teletype.title", { n: turn?.turn ?? "—" })}</span>
        <span className="min-w-0 break-words text-right">{headline}</span>
      </div>
      <ul className="mt-2.5 flex max-h-[360px] flex-col gap-1.5 overflow-y-auto font-mono text-[12.5px] leading-normal" data-teletype>
        {lines.map((l, i) => (
          <li key={i} className="flex gap-2.5" data-kind={l.kind}>
            <span className="w-[86px] shrink-0 break-words font-bold" style={{ color: l.color }}>{l.tag}</span>
            <span className="min-w-0 break-words text-[#D7E0E5]">{l.text}</span>
          </li>
        ))}
        {!lines.length && <li className="text-[var(--ink-muted)]">{tr("teletype.empty")}</li>}
      </ul>
      <div aria-hidden="true" className="mt-1 text-[var(--accent)]"><span className="wr-caret">▮</span></div>
    </section>
  );
}
