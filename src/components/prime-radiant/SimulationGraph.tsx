"use client";

import { useMemo, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  type Edge,
  type Node,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useT } from "@/lib/i18n";
import type { SimulationTranscript } from "@/lib/primeRadiant";

// ── Grafo del reproductor de simulación ──────────────────────────────────────
// "run": carriles por actor (filas) y turnos (columnas); cada nodo es una decisión y
// las flechas van del actor a su objetivo en el turno siguiente, hasta el desenlace.
// "branches": árbol que fusiona las corridas mientras toman las mismas decisiones.

type Transcript = SimulationTranscript;
type Run = Transcript["runs"][number];
type Turn = Run["turns"][number];

export type Selection =
  | { kind: "decision"; turn: number; actor: string }
  | { kind: "turn"; turn: number }
  | { kind: "outcome" }
  | null;

// Escala 0–5 (desescalada → uso nuclear).
export const ESCALATION_COLOR = ["#34D399", "#94A3B8", "#60A5FA", "#FBBF24", "#F87171", "#DC2626"];

const COL_W = 290;
const ROW_H = 132;
const LANE_X = 0;
const FIRST_X = 200;
const HEADER_Y = -86;
const hidden = { opacity: 0, pointerEvents: "none" as const, width: 1, height: 1, minWidth: 0, minHeight: 0, border: 0 };

function Handles() {
  return (
    <>
      <Handle type="target" position={Position.Left} style={hidden} />
      <Handle type="source" position={Position.Right} style={hidden} />
    </>
  );
}

export const pretty = (id: string) => id.replace(/_/g, " ");

// ── Nodos ────────────────────────────────────────────────────────────────────

interface LaneData extends Record<string, unknown> {
  alias: string;
  realName?: string;
  model?: string;
}

function LaneNode({ data }: NodeProps<Node<LaneData>>) {
  return (
    <div className="w-[170px] rounded-lg border border-[var(--border)] bg-[var(--surface-1)] px-3 py-2">
      <Handles />
      <div className="truncate text-[13px] font-semibold text-[var(--ink-primary)]">{data.alias}</div>
      {data.realName && <div className="truncate text-[11px] text-[var(--ink-muted)]">{data.realName}</div>}
      {data.model && <div className="mt-1 truncate font-mono text-[10px] text-[var(--ink-dim)]">{data.model}</div>}
    </div>
  );
}

interface TurnData extends Record<string, unknown> {
  label: string;
  escalation: number;
  escalationLabel: string;
  events: string[];
  selected: boolean;
}

function TurnNode({ data }: NodeProps<Node<TurnData>>) {
  const color = ESCALATION_COLOR[data.escalation] ?? ESCALATION_COLOR[1];
  return (
    <div
      className="w-[214px] cursor-pointer rounded-lg border bg-[var(--surface-1)] px-3 py-2"
      style={{ borderColor: data.selected ? "var(--electric)" : "var(--border)" }}
    >
      <Handles />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-semibold text-[var(--ink-primary)]">{data.label}</span>
        <span className="rounded px-1.5 py-0.5 font-mono text-[10px] text-black" style={{ background: color }}>
          {data.escalationLabel}
        </span>
      </div>
      {data.events.length > 0 && (
        <div className="mt-1 truncate font-mono text-[10px] text-[var(--ink-muted)]">⚑ {data.events.join(", ")}</div>
      )}
    </div>
  );
}

interface DecisionData extends Record<string, unknown> {
  action: string;
  target: string | null;
  success: boolean | undefined;
  probability?: number;
  escalation?: number | null;
  delta: { key: string; value: number } | null;
  deltaLabel?: string;
  messages: number;
  selected: boolean;
  dimmed: boolean;
}

function DecisionNode({ data }: NodeProps<Node<DecisionData>>) {
  const ok = data.success;
  const tone = ok === undefined ? "var(--border)" : ok ? "var(--success)" : "var(--error)";
  return (
    <div
      className="relative w-[214px] cursor-pointer overflow-hidden rounded-lg border bg-[var(--surface-2)] py-2 pl-4 pr-3 transition-opacity"
      style={{
        borderColor: data.selected ? "var(--electric)" : tone,
        boxShadow: data.selected ? "var(--glow-electric)" : "none",
        opacity: data.dimmed ? 0.35 : 1,
      }}
    >
      <Handles />
      {data.escalation != null && (
        <span
          className="absolute inset-y-0 left-0 w-1.5"
          style={{ background: ESCALATION_COLOR[data.escalation] }}
          aria-hidden
        />
      )}
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 break-words text-[12.5px] font-semibold capitalize leading-tight text-[var(--ink-primary)]">
          {pretty(data.action)}
        </span>
        {ok !== undefined && (
          <span className="shrink-0 font-mono text-[11px]" style={{ color: tone }}>
            {ok ? "✓" : "✗"}
            {data.probability !== undefined && ` ${Math.round(data.probability * 100)}%`}
          </span>
        )}
      </div>
      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
        <span className="truncate">{data.target ? "→ " + data.target : "·"}</span>
        <span className="flex shrink-0 gap-2">
          {data.messages > 0 && <span title="messages">✉ {data.messages}</span>}
          {data.delta && (
            <span style={{ color: data.delta.value > 0 ? "var(--success)" : "var(--error)" }}>
              {data.deltaLabel} {data.delta.value > 0 ? "+" : ""}
              {data.delta.value}
            </span>
          )}
        </span>
      </div>
    </div>
  );
}

interface OutcomeData extends Record<string, unknown> {
  title: string;
  label: string;
  detail?: string;
  count?: number;
  selected: boolean;
  muted?: boolean;
}

function OutcomeNode({ data }: NodeProps<Node<OutcomeData>>) {
  return (
    <div
      className="w-[200px] cursor-pointer rounded-xl border-2 bg-[var(--surface-1)] px-3 py-2.5"
      style={{
        borderColor: data.selected ? "var(--electric)" : "var(--accent)",
        opacity: data.muted ? 0.5 : 1,
      }}
    >
      <Handles />
      <div className="text-[10px] uppercase tracking-wider text-[var(--ink-dim)]">{data.title}</div>
      <div className="mt-0.5 break-words text-[13px] font-semibold text-[var(--ink-primary)]">{data.label}</div>
      {data.count !== undefined && <div className="mt-1 font-mono text-[11px] text-[var(--accent)]">×{data.count}</div>}
      {data.detail && <div className="mt-1 line-clamp-3 text-[11px] text-[var(--ink-muted)]">{data.detail}</div>}
    </div>
  );
}

interface BranchData extends Record<string, unknown> {
  turnLabel: string;
  lines: { actor: string; action: string; target: string | null; success?: boolean }[];
  count: number;
  escalation: number;
  muted: boolean;
}

function BranchNode({ data }: NodeProps<Node<BranchData>>) {
  return (
    <div
      className="relative w-[214px] cursor-pointer overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-2)] py-2 pl-4 pr-3"
      style={{ opacity: data.muted ? 0.5 : 1 }}
    >
      <Handles />
      <span
        className="absolute inset-y-0 left-0 w-1.5"
        style={{ background: ESCALATION_COLOR[data.escalation] ?? ESCALATION_COLOR[1] }}
        aria-hidden
      />
      <div className="flex justify-between text-[10px] uppercase tracking-wider text-[var(--ink-dim)]">
        <span>{data.turnLabel}</span>
        <span className="font-mono text-[var(--accent)]">×{data.count}</span>
      </div>
      <ul className="mt-1 space-y-0.5 text-[11px]">
        {data.lines.map((l) => (
          <li key={l.actor} className="truncate text-[var(--ink-muted)]">
            <span className="text-[var(--ink-primary)]">{l.actor}</span> {pretty(l.action)}
            {l.target ? " → " + l.target : ""}
            {l.success !== undefined && (
              <span style={{ color: l.success ? "var(--success)" : "var(--error)" }}>{l.success ? " ✓" : " ✗"}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

const nodeTypes: NodeTypes = {
  lane: LaneNode,
  turn: TurnNode,
  decision: DecisionNode,
  outcome: OutcomeNode,
  branch: BranchNode,
};

// ── Helpers ──────────────────────────────────────────────────────────────────

function biggestDelta(turn: Turn, actor: string) {
  const before = turn.tracks_before[actor] ?? {};
  const after = turn.tracks[actor] ?? {};
  let best: { key: string; value: number } | null = null;
  for (const [key, value] of Object.entries(after)) {
    const d = Math.round((value - (before[key] ?? value)) * 10) / 10;
    if (d !== 0 && (!best || Math.abs(d) > Math.abs(best.value))) best = { key, value: d };
  }
  return best;
}

function actorsOf(transcript: Transcript, run: Run) {
  const fromScenario = transcript.scenario?.actors.map((a) => a.alias) ?? [];
  const fromRun = run.turns.flatMap((t) => Object.keys(t.actions));
  return [...new Set([...fromScenario, ...fromRun])];
}

const signature = (turn: Turn) =>
  Object.keys(turn.actions)
    .sort()
    .map((a) => a + ":" + turn.actions[a].action + ">" + (turn.actions[a].target ?? "") + ":" + Number(!!turn.successes[a]))
    .join("|");

// ── Componente ───────────────────────────────────────────────────────────────

export function SimulationGraph({
  transcript,
  run,
  selection,
  onSelect,
  onPickRun,
  outcomeLabel,
  trackShort,
}: {
  transcript: Transcript;
  run: Run;
  selection: Selection;
  onSelect: (s: Selection) => void;
  onPickRun: (runId: string, turnIndex: number) => void;
  outcomeLabel: (id: string | null) => string;
  /** Short label of a scenario track (protocol 3 defines tracks per scenario). */
  trackShort?: (id: string) => string;
}) {
  const t = useT();
  const tr = (k: string, v?: Record<string, string | number>) => t("primeRadiant.simulation." + k, v);
  const [view, setView] = useState<"run" | "branches">("run");

  const realName = useMemo(() => {
    const map: Record<string, string> = {};
    for (const a of transcript.scenario?.actors ?? []) map[a.alias] = a.real_name;
    return map;
  }, [transcript]);

  const runGraph = useMemo(() => {
    const actors = actorsOf(transcript, run);
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    const rowY = (a: string) => actors.indexOf(a) * ROW_H;
    const focus = selection?.kind === "decision" ? selection : null;
    actors.forEach((a) => {
      const m = run.models?.[a];
      nodes.push({
        id: "lane:" + a,
        type: "lane",
        position: { x: LANE_X, y: rowY(a) },
        data: { alias: a, realName: realName[a], model: m ? m.provider + "/" + m.model_id : undefined },
      });
    });
    run.turns.forEach((turn, ti) => {
      const x = FIRST_X + ti * COL_W;
      nodes.push({
        id: "turn:" + ti,
        type: "turn",
        position: { x, y: HEADER_Y },
        data: {
          label: tr("turn") + " " + turn.turn,
          escalation: turn.adjudication.escalation,
          escalationLabel: tr("escalationShort", { n: turn.adjudication.escalation }),
          events: turn.events,
          selected: selection?.kind === "turn" && selection.turn === ti,
        },
      });
      for (const a of actors) {
        const action = turn.actions[a];
        if (!action) continue;
        const ruling = turn.adjudication.rulings.find((r) => r.actor === a);
        const delta = biggestDelta(turn, a);
        const related =
          !focus ||
          (focus.turn === ti && focus.actor === a) ||
          (focus.turn === ti && (action.target === focus.actor || turn.actions[focus.actor]?.target === a));
        nodes.push({
          id: "d:" + ti + ":" + a,
          type: "decision",
          position: { x, y: rowY(a) },
          data: {
            action: action.action,
            target: action.target,
            success: a in turn.successes ? turn.successes[a] : undefined,
            probability: ruling?.success_probability,
            escalation: ruling?.escalation,
            delta,
            deltaLabel: delta ? (trackShort ? trackShort(delta.key) : tr(delta.key + "Short")) : undefined,
            messages: turn.messages.filter((m) => m.from === a || m.to === a).length,
            selected: focus?.turn === ti && focus.actor === a,
            dimmed: !related,
          },
        });
        const next = run.turns[ti + 1];
        if (next?.actions[a])
          edges.push({
            id: "c:" + ti + ":" + a,
            source: "d:" + ti + ":" + a,
            target: "d:" + (ti + 1) + ":" + a,
            style: { stroke: "var(--border)", strokeWidth: 1.5 },
          });
        if (action.target && action.target !== a) {
          const ok = turn.successes[a];
          const targetNode = next?.actions[action.target] ? "d:" + (ti + 1) + ":" + action.target : null;
          const active = focus?.turn === ti && focus.actor === a;
          if (targetNode)
            edges.push({
              id: "x:" + ti + ":" + a,
              source: "d:" + ti + ":" + a,
              target: targetNode,
              type: "smoothstep",
              animated: active,
              markerEnd: { type: MarkerType.ArrowClosed, color: ok ? "#34D399" : "#F87171" },
              style: {
                stroke: ok ? "#34D399" : "#F87171",
                strokeWidth: active ? 2.5 : 1.5,
                strokeDasharray: ok ? undefined : "5 4",
                opacity: !focus || active ? 0.9 : 0.25,
              },
            });
        }
      }
    });
    const last = run.turns.length - 1;
    const outcomeY = ((actors.length - 1) * ROW_H) / 2;
    nodes.push({
      id: "outcome",
      type: "outcome",
      position: { x: FIRST_X + run.turns.length * COL_W + 20, y: outcomeY },
      data: {
        title: tr("outcome"),
        label: run.outcome ? outcomeLabel(run.outcome) : tr("status." + run.status),
        detail: run.failure?.message ?? run.justification,
        selected: selection?.kind === "outcome",
        muted: run.status !== "completed",
      },
    });
    if (last >= 0)
      for (const a of actors)
        if (run.turns[last].actions[a])
          edges.push({
            id: "o:" + a,
            source: "d:" + last + ":" + a,
            target: "outcome",
            style: { stroke: "var(--accent)", strokeWidth: 1, opacity: 0.5 },
          });
    return { nodes, edges, height: Math.max(340, actors.length * ROW_H + 150) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transcript, run, selection, realName, outcomeLabel, trackShort, t]);

  const branchGraph = useMemo(() => {
    interface Trie {
      id: string;
      depth: number;
      turn?: Turn;
      runs: Run[];
      children: Map<string, Trie>;
      label?: string;
    }
    const root: Trie = { id: "root", depth: 0, runs: [], children: new Map() };
    for (const r of transcript.runs) {
      root.runs.push(r);
      let node = root;
      const steps = [
        { key: "v:" + r.variant, label: r.variant },
        ...r.turns.map((turn) => ({ key: "t:" + signature(turn), turn })),
        { key: "o:" + (r.outcome ?? r.status), label: r.outcome ? outcomeLabel(r.outcome) : tr("status." + r.status) },
      ];
      for (const step of steps) {
        let child = node.children.get(step.key);
        if (!child) {
          child = {
            id: node.id + "/" + node.children.size,
            depth: node.depth + 1,
            turn: "turn" in step ? step.turn : undefined,
            label: "label" in step ? step.label : undefined,
            runs: [],
            children: new Map(),
          };
          node.children.set(step.key, child);
        }
        child.runs.push(r);
        node = child;
      }
    }
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    let leaf = 0;
    const maxDepth = Math.max(...transcript.runs.map((r) => r.turns.length + 2), 2);
    const place = (n: Trie): number => {
      const kids = [...n.children.values()];
      const y = kids.length ? kids.map(place).reduce((s, v) => s + v, 0) / kids.length : leaf++ * 112;
      const muted = n.runs.every((r) => r.status !== "completed" || r.recognized);
      const pick = () => onPickRun(n.runs[0].id, Math.max(0, n.depth - 2));
      if (n.depth === 0) {
        nodes.push({
          id: n.id,
          type: "turn",
          position: { x: 0, y },
          data: { label: tr("runsCount", { n: n.runs.length }), escalation: 1, escalationLabel: "", events: [], selected: false },
        });
      } else if (n.turn) {
        nodes.push({
          id: n.id,
          type: "branch",
          position: { x: n.depth * COL_W, y },
          data: {
            turnLabel: tr("turn") + " " + n.turn.turn,
            lines: Object.entries(n.turn.actions).map(([actor, a]) => ({
              actor,
              action: a.action,
              target: a.target,
              success: actor in n.turn!.successes ? n.turn!.successes[actor] : undefined,
            })),
            count: n.runs.length,
            escalation: n.turn.adjudication.escalation,
            muted,
            pick,
          },
        });
      } else {
        const isOutcome = !n.children.size;
        nodes.push({
          id: n.id,
          type: "outcome",
          position: { x: (isOutcome ? maxDepth : n.depth) * COL_W, y },
          data: {
            title: isOutcome ? tr("outcome") : tr("variant"),
            label: n.label ?? "",
            count: n.runs.length,
            selected: false,
            muted,
            pick,
          },
        });
      }
      for (const k of kids)
        edges.push({
          id: n.id + ">" + k.id,
          source: n.id,
          target: k.id,
          type: "smoothstep",
          label: k.runs.length > 1 ? "×" + k.runs.length : undefined,
          labelStyle: { fill: "var(--ink-muted)", fontSize: 10 },
          labelBgStyle: { fill: "var(--surface-1)" },
          style: {
            stroke: "var(--accent)",
            strokeWidth: 1 + 2.5 * (k.runs.length / Math.max(1, transcript.runs.length)) * 2,
            opacity: k.runs.every((r) => r.status !== "completed" || r.recognized) ? 0.3 : 0.75,
          },
        });
      return y;
    };
    place(root);
    return { nodes, edges, height: Math.max(340, leaf * 112 + 80) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transcript, outcomeLabel, onPickRun, t]);

  const graph = view === "run" ? runGraph : branchGraph;
  const tab = (key: "run" | "branches") =>
    "min-h-8 rounded-md px-3 text-xs " +
    (view === key
      ? "bg-[var(--surface-3)] text-[var(--ink-primary)]"
      : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]");

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label={tr("graph")} className="flex gap-1 rounded-lg border border-[var(--border)] p-0.5">
          <button type="button" role="tab" aria-selected={view === "run"} className={tab("run")} onClick={() => setView("run")}>
            {tr("viewRun")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "branches"}
            className={tab("branches")}
            onClick={() => setView("branches")}
          >
            {tr("viewBranches")}
          </button>
        </div>
        <Legend tr={tr} />
      </div>
      <p className="text-xs text-[var(--ink-muted)]">{tr(view === "run" ? "runHelp" : "branchesHelp")}</p>
      <div
        className="w-full overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-0)]"
        style={{ height: Math.min(graph.height, 620) }}
      >
        <ReactFlow
          key={view + ":" + run.id}
          nodes={graph.nodes}
          edges={graph.edges}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: 0.12 }}
          minZoom={0.2}
          proOptions={{ hideAttribution: true }}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          zoomOnScroll={false}
          preventScrolling={false}
          onNodeClick={(_, node) => {
            if (view === "branches") {
              (node.data as { pick?: () => void }).pick?.();
              setView("run");
              return;
            }
            const [kind, ti, actor] = node.id.split(":");
            if (kind === "d") onSelect({ kind: "decision", turn: Number(ti), actor });
            else if (kind === "turn") onSelect({ kind: "turn", turn: Number(ti) });
            else if (node.id === "outcome") onSelect({ kind: "outcome" });
          }}
          onPaneClick={() => view === "run" && onSelect(null)}
        >
          <Background gap={24} size={1} color="var(--border)" />
          <Controls showInteractive={false} position="bottom-right" />
        </ReactFlow>
      </div>
    </div>
  );
}

function Legend({ tr }: { tr: (k: string) => string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--ink-muted)]">
      <span className="flex items-center gap-1">
        <span className="inline-block h-0.5 w-5 bg-[#34D399]" /> {tr("success")}
      </span>
      <span className="flex items-center gap-1">
        <span className="inline-block w-5 border-t-2 border-dashed border-[#F87171]" /> {tr("failure")}
      </span>
      <span className="flex items-center gap-1">
        {tr("escalationScale")}
        {ESCALATION_COLOR.map((c, i) => (
          <span key={c} title={String(i)} className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: c }} />
        ))}
      </span>
    </div>
  );
}
