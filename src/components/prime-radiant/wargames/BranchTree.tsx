"use client";
// Árbol de simulaciones de la ficha: lotes de corridas como raíces y ramas «¿y si…?» colgando de su
// padre, con la comparación de la misma semilla. Cada nodo abre su transcripción.
import type { WargameSimulation } from "@/lib/primeRadiant";
import { badChip, chip, mutedChip, okChip, useWg, warnChip } from "./shared";

export function statusChip(status: string) {
  return status === "completed" ? okChip : status === "running" ? warnChip : status === "simulation_skipped" ? warnChip : badChip;
}

export function injectSummary(sim: WargameSimulation, names: Record<string, string>, tr: (k: string, v?: Record<string, string | number>) => string) {
  const inj = sim.injects?.find((i) => i.turn === sim.parent?.turn) ?? sim.injects?.[sim.injects.length - 1];
  if (!inj) return tr("branch.noInject");
  if (inj.kind === "force_action") return tr("inject.kind.force_action") + " · " + (names[inj.actor ?? ""] ?? inj.actor) + ": " + (inj.action ?? "");
  return tr("inject.kind." + inj.kind) + (inj.text ? " · " + inj.text : inj.event ? " · " + inj.event : "");
}

interface Ctx {
  open: string;
  onOpen: (simId: string) => void;
  names: Record<string, string>;
  outcomeLabel: (id: string | null) => string;
  outcomeColor: (id: string | null) => string;
  children: (id: string) => WargameSimulation[];
  order: Map<string, number>;
}

function Node({ sim, depth, ctx }: { sim: WargameSimulation; depth: number; ctx: Ctx }) {
  const tr = useWg();
  const { open, onOpen, names, outcomeLabel, outcomeColor, children, order } = ctx;
  const top = Object.entries(sim.result?.counts ?? {}).sort((a, b) => b[1] - a[1])[0];
  const isBranch = sim.kind === "branch";
  return (
    <li className={depth ? "ml-1.5 border-l border-[#2E3A49] pl-3" : ""}>
      <button
        type="button"
        aria-current={sim.sim_id === open}
        onClick={() => onOpen(sim.sim_id)}
        data-sim={sim.sim_id}
        className={"mt-1.5 block w-full min-h-11 rounded-lg border px-3 py-2 text-left text-[13px] " + (sim.sim_id === open ? "border-[var(--accent)] bg-[var(--surface-2)]" : "border-transparent hover:bg-[var(--surface-2)]")}
      >
        <span className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium">
            {isBranch
              ? tr("branch.node", { turn: sim.parent?.turn ?? "—", run: sim.parent?.run_id ?? "—" })
              : tr("branch.root", { n: order.get(sim.sim_id) ?? 0, runs: sim.runs })}
            {sim.control ? " · " + tr("runs.control") : ""}
          </span>
          <span className={chip + " " + statusChip(sim.status)}>{tr("status." + sim.status)}</span>
        </span>
        {isBranch && <span className="mt-0.5 block break-words text-[12.5px] text-[var(--ink-muted)]">{injectSummary(sim, names, tr)}</span>}
        {isBranch && sim.paired && (
          <span className="mt-1 flex flex-wrap justify-between gap-2 text-[12px] text-[var(--ink-muted)]">
            <span>{tr("branch.sameSeed")}</span>
            <span style={{ color: outcomeColor(sim.paired.branch_outcome) }}>
              {outcomeLabel(sim.paired.parent.outcome)} → {outcomeLabel(sim.paired.branch_outcome)}
              {sim.paired.identical ? " · " + tr("branch.identical") : ""}
            </span>
          </span>
        )}
        {top && (
          <span className="mt-0.5 flex justify-between gap-2 text-[12px] text-[var(--ink-muted)]">
            <span>{outcomeLabel(top[0])}</span>
            <span className="font-mono">{top[1]}/{sim.result?.runs ?? sim.runs}</span>
          </span>
        )}
        {(sim.code || sim.message) && <span className={"mt-1 block break-words rounded border px-2 py-1 text-[12px] " + mutedChip}>{sim.code}{sim.message ? ": " + sim.message : ""}</span>}
      </button>
      {children(sim.sim_id).length > 0 && (
        <ul>{children(sim.sim_id).map((c) => <Node key={c.sim_id} sim={c} depth={depth + 1} ctx={ctx} />)}</ul>
      )}
    </li>
  );
}


export function BranchTree({
  simulations, open, onOpen, names, outcomeLabel, outcomeColor,
}: {
  simulations: WargameSimulation[];
  open: string;
  onOpen: (simId: string) => void;
  names: Record<string, string>;
  outcomeLabel: (id: string | null) => string;
  outcomeColor: (id: string | null) => string;
}) {
  const tr = useWg();
  const ids = new Set(simulations.map((s) => s.sim_id));
  const roots = simulations.filter((s) => !s.parent || !ids.has(s.parent.sim_id));
  const children = (id: string) => simulations.filter((s) => s.parent?.sim_id === id);
  const order = new Map(simulations.map((s, i) => [s.sim_id, i + 1]));

  return (
    <section aria-label={tr("branch.treeTitle")} className="min-w-0 rounded-[14px] border border-[var(--border)] bg-[var(--surface-1)] p-4">
      <h3 className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--ink-muted)]">{tr("branch.treeTitle")}</h3>
      <ul>{roots.map((s) => <Node key={s.sim_id} sim={s} depth={0} ctx={{ open, onOpen, names, outcomeLabel, outcomeColor, children, order }} />)}</ul>
    </section>
  );
}
