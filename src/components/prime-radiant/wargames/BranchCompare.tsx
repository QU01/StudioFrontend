"use client";
// Base frente a rama: la corrida padre y la corrida b1 (misma semilla, mismas tiradas) turno a turno,
// desenlaces de ambas simulaciones y cronología de inyecciones.
import type { WargameSimulation } from "@/lib/primeRadiant";
import type { RunRecord, Transcript, TurnRecord } from "./shared";
import { FEW_RUNS, levelColor, pretty, turnLevel, useWg } from "./shared";

function mainAction(turn: TurnRecord | undefined) {
  if (!turn) return "";
  let best: [string, number] | null = null;
  for (const alias of Object.keys(turn.actions)) {
    const l = turn.tension?.[alias] ?? -1;
    if (!best || l > best[1]) best = [alias, l];
  }
  return best ? pretty(turn.actions[best[0]].action) : "";
}
const sig = (t: TurnRecord | undefined) =>
  t ? Object.entries(t.actions).map(([a, x]) => a + ":" + x.action + ">" + (x.target ?? "")).sort().join("|") : "";

export function BranchCompare({
  sim, parentSim, branchTranscript, parentTranscript, names, outcomeIds, outcomeLabel, outcomeColor,
}: {
  sim: WargameSimulation;
  parentSim: WargameSimulation | undefined;
  branchTranscript: Transcript | undefined;
  parentTranscript: Transcript | undefined;
  names: Record<string, string>;
  outcomeIds: string[];
  outcomeLabel: (id: string | null) => string;
  outcomeColor: (id: string | null) => string;
}) {
  const tr = useWg();
  const paired = sim.paired;
  const fromTurn = sim.parent?.turn ?? 1;
  const baseRun: RunRecord | undefined = parentTranscript?.runs.find((r) => r.id === (paired?.parent.run_id ?? sim.parent?.run_id));
  const branchRun: RunRecord | undefined = branchTranscript?.runs.find((r) => r.id === (paired?.same_seed_run ?? "b1"));
  const turnNumbers = [...new Set([...(baseRun?.turns ?? []), ...(branchRun?.turns ?? [])].map((t) => t.turn))].sort((a, b) => a - b);
  const cell = (run: RunRecord | undefined, n: number, other?: RunRecord) => {
    const t = run?.turns.find((x) => x.turn === n);
    if (!t) {
      // Without the turn record, fall back to the paired tension series.
      const series = run === baseRun ? paired?.tension_parent : paired?.tension_branch;
      const l = series?.[String(n)];
      return l === undefined ? <span className="text-[var(--ink-dim)]">—</span> : <span style={{ color: levelColor(l) }}>{l}</span>;
    }
    const o = other?.turns.find((x) => x.turn === n);
    if (other && n < fromTurn && o && sig(o) === sig(t)) return <span className="text-[var(--ink-muted)]">{tr("compare.same")}</span>;
    const l = turnLevel(t);
    return (
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: levelColor(l) }} />
        <span>{l ?? "—"} · {mainAction(t)}</span>
        {t.injects?.length ? <span className="text-[#FBBF24]" title={tr("teletype.inject")}>◆</span> : null}
      </span>
    );
  };
  const columns = turnNumbers.length ? turnNumbers : Object.keys(paired?.tension_parent ?? {}).map(Number).sort((a, b) => a - b);
  const baseResult = parentSim?.result, branchResult = sim.result;
  const keys = [...new Set([...outcomeIds, ...Object.keys(baseResult?.counts ?? {}), ...Object.keys(branchResult?.counts ?? {})])];

  return (
    <div className="min-w-0 space-y-4">
      <section aria-label={tr("compare.title")} className="min-w-0 rounded-[14px] border border-[#1F3340] bg-[#070B10] p-4">
        <h3 className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--ink-muted)]">{tr("compare.title")}</h3>
        {sim.status === "running" && <p className="mt-2 text-[12.5px] text-[#FBBF24]">{tr("compare.running")}</p>}
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[620px] text-left font-mono text-[12px]">
            <thead className="text-[11px] text-[var(--ink-muted)]">
              <tr>
                <th className="py-1.5 pr-3 font-medium" />
                {columns.map((n) => <th key={n} className={"py-1.5 pr-3 font-medium " + (n === fromTurn ? "text-[#FBBF24]" : "")}>T{n}</th>)}
                <th className="py-1.5 font-medium">{tr("compare.outcome")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F3340]">
              <tr>
                <th scope="row" className="py-2 pr-3 font-sans font-medium">{tr("compare.base", { run: paired?.parent.run_id ?? sim.parent?.run_id ?? "—" })}</th>
                {columns.map((n) => <td key={n} className="py-2 pr-3">{cell(baseRun, n)}</td>)}
                <td className="py-2" style={{ color: outcomeColor(paired?.parent.outcome ?? baseRun?.outcome ?? null) }}>{outcomeLabel(paired?.parent.outcome ?? baseRun?.outcome ?? null)}</td>
              </tr>
              <tr>
                <th scope="row" className="py-2 pr-3 font-sans font-medium">{tr("compare.branch", { run: paired?.same_seed_run ?? "b1" })}</th>
                {columns.map((n) => <td key={n} className="py-2 pr-3">{cell(branchRun, n, baseRun)}</td>)}
                <td className="py-2" style={{ color: outcomeColor(paired?.branch_outcome ?? branchRun?.outcome ?? null) }}>{outcomeLabel(paired?.branch_outcome ?? branchRun?.outcome ?? null)}</td>
              </tr>
              {paired && Object.keys(paired.tension_difference).length > 0 && (
                <tr className="text-[var(--ink-muted)]">
                  <th scope="row" className="py-2 pr-3 font-sans font-normal">{tr("compare.difference")}</th>
                  {columns.map((n) => {
                    const d = paired.tension_difference[String(n)];
                    return <td key={n} className="py-2 pr-3">{d === undefined ? "" : (d > 0 ? "+" : "") + d}</td>;
                  })}
                  <td />
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {paired && (
          <p className="mt-2 text-[12.5px] text-[var(--ink-muted)]">
            {paired.identical ? tr("compare.identical") : paired.outcome_changed ? tr("compare.changed") : tr("compare.unchanged")}
          </p>
        )}
      </section>

      {(baseResult || branchResult) && (
        <section aria-label={tr("compare.outcomes")} className="min-w-0 rounded-[14px] border border-[var(--border)] bg-[var(--surface-1)] p-4">
          <h3 className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--ink-muted)]">
            {tr("compare.outcomesTitle", { base: baseResult?.runs ?? 0, branch: branchResult?.runs ?? 0 })}
          </h3>
          <ul className="mt-3 space-y-3">
            {keys.map((id) => {
              const rows: [string, number, number][] = [
                [tr("compare.baseShort"), baseResult?.counts?.[id] ?? 0, baseResult?.runs ?? 0],
                [tr("compare.branchShort"), branchResult?.counts?.[id] ?? 0, branchResult?.runs ?? 0],
              ];
              return (
                <li key={id}>
                  <div className="text-[13px]">{outcomeLabel(id)}</div>
                  {rows.map(([name, k, n]) => (
                    <div key={name} className="mt-1 grid grid-cols-[52px_minmax(0,1fr)_48px] items-center gap-2 text-[11.5px] text-[var(--ink-muted)]">
                      <span>{name}</span>
                      <span className="h-1.5 overflow-hidden rounded bg-[var(--surface-3)]"><span className="block h-full" style={{ width: (n ? (k / n) * 100 : 0) + "%", background: outcomeColor(id) }} /></span>
                      <span className="text-right font-mono">{k}/{n}</span>
                    </div>
                  ))}
                </li>
              );
            })}
          </ul>
          {(branchResult?.runs ?? 0) < FEW_RUNS && <p className="mt-3 text-[11.5px] text-[var(--warning)]">{tr("compare.weak")}</p>}
        </section>
      )}

      {!!sim.injects?.length && (
        <section aria-label={tr("compare.chronology")} className="min-w-0 rounded-[14px] border border-[var(--border)] bg-[var(--surface-1)] p-4">
          <h3 className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--ink-muted)]">{tr("compare.chronology")}</h3>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-[12.5px]">
              <thead className="text-[11px] text-[var(--ink-muted)]">
                <tr>
                  {["turn", "kind", "recipient", "inject", "effect"].map((k) => <th key={k} className="py-1.5 pr-3 font-medium">{tr("compare.col." + k)}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {[...sim.injects].sort((a, b) => a.turn - b.turn).map((inj, i) => {
                  const own = inj.turn === fromTurn;
                  const body = inj.kind === "force_action"
                    ? pretty(inj.action ?? "") + (inj.target ? " → " + (names[inj.target] ?? inj.target) : "")
                    : [inj.text, inj.event && tr("teletype.event", { event: inj.event }), ...(inj.deltas ?? []).map((d) => (names[d.actor] ?? d.actor) + " " + d.track + " " + (d.delta > 0 ? "+" : "") + d.delta)].filter(Boolean).join(" · ");
                  return (
                    <tr key={i} className="align-top">
                      <td className="py-2 pr-3 font-mono">T{inj.turn}</td>
                      <td className="py-2 pr-3">{tr("inject.kind." + inj.kind)}</td>
                      <td className="py-2 pr-3">{inj.actor ? names[inj.actor] ?? inj.actor : tr("inject.everyone")}</td>
                      <td className="py-2 pr-3 break-words">{body || "—"}</td>
                      <td className="py-2 text-[var(--ink-muted)]">
                        {!own
                          ? tr("compare.inherited")
                          : paired
                            ? paired.outcome_changed
                              ? tr("compare.effectChanged", { from: outcomeLabel(paired.parent.outcome), to: outcomeLabel(paired.branch_outcome) })
                              : tr("compare.effectSame")
                            : tr("compare.effectPending")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
