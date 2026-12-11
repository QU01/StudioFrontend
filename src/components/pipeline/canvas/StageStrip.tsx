"use client";

import { Fragment } from "react";
import { ChevronRight, CircleCheck, LoaderCircle } from "lucide-react";
import { useReactFlow } from "@xyflow/react";
import { STAGE_COLORS, STAGE_ORDER } from "@/components/pipeline/stages";
import { useT } from "@/lib/i18n";
import { specOf } from "@/lib/pipeline/catalogText";
import type { CatalogResponse, Graph, Stage } from "@/lib/pipeline/contracts";
import type { NodeRunState } from "@/lib/pipeline/runReducer";
import { chrome } from "@/lib/ui/chrome";
import { usePipelineStore } from "@/stores/pipeline";

export type StageState = "allOk" | "notRun" | "withErrors" | "running";
export interface StageSummary {
  stage: Stage;
  state: StageState;
  /** Number shown next to the state: all nodes when correct, the failed ones, or those still without a result. */
  count: number;
  nodeIds: string[];
}

/** The stage of a node comes from the catalogue; a kind the catalogue does not know belongs to no stage. */
function stageOfNode(catalog: CatalogResponse, kind: string): Stage | undefined {
  return specOf(catalog, kind)?.stage;
}

export function stageNodeIds(graph: Graph, catalog: CatalogResponse, stage: Stage): string[] {
  return graph.nodes.filter(n => stageOfNode(catalog, n.kind) === stage).map(n => n.id);
}

const ACTIVE = new Set(["queued", "waiting", "running"]);
const DONE = new Set(["success", "cached"]);

/**
 * One entry per stage PRESENT in the graph, in the fixed stage order. State precedence: anything queued, waiting
 * or running is «en curso»; then any error; then «all correct»; otherwise the nodes without a result are counted.
 * Skipped and stopped nodes did not produce a result, so they count as not run.
 */
export function summarizeStages(graph: Graph, catalog: CatalogResponse, runNodes: Record<string, NodeRunState | undefined>): StageSummary[] {
  const summaries: StageSummary[] = [];
  for (const stage of STAGE_ORDER) {
    const nodeIds = stageNodeIds(graph, catalog, stage);
    if (nodeIds.length === 0) continue;
    const statuses = nodeIds.map(id => runNodes[id]?.status);
    const active = statuses.filter(s => s !== undefined && ACTIVE.has(s)).length;
    const failed = statuses.filter(s => s === "error").length;
    const done = statuses.filter(s => s !== undefined && DONE.has(s)).length;
    if (active > 0) summaries.push({ stage, state: "running", count: active, nodeIds });
    else if (failed > 0) summaries.push({ stage, state: "withErrors", count: failed, nodeIds });
    else if (done === nodeIds.length) summaries.push({ stage, state: "allOk", count: done, nodeIds });
    else summaries.push({ stage, state: "notRun", count: nodeIds.length - done, nodeIds });
  }
  return summaries;
}

export interface StageStripViewProps {
  summaries: readonly StageSummary[];
  /** Stage of the selected node: its button gets the surface-2 background. */
  selectedStage?: Stage | undefined;
  onFitStage: (stage: Stage) => void;
}

/** S4 · stage strip. Pure view: the connected `StageStrip` reads graph, catalogue, run and selection from the store. */
export function StageStripView({ summaries, selectedStage, onFitStage }: StageStripViewProps) {
  const t = useT();
  if (summaries.length === 0) return null;
  return (
    <ol aria-label={t("pipeline.stages.stripAria")} className="nodrag nopan m-0 flex list-none items-center"
      style={{ padding: "4px 8px", gap: 2, borderRadius: 12, border: "1px solid var(--border)", background: `color-mix(in srgb, ${chrome.aside} 92%, transparent)` }}>
      {summaries.map((summary, index) => {
        const stageName = t(`pipeline.stages.${summary.stage}`);
        const selected = summary.stage === selectedStage;
        const status = summary.state === "allOk" ? t("pipeline.stages.allOk", { count: summary.count })
          : summary.state === "notRun" ? t("pipeline.stages.notRun", { count: summary.count })
          : summary.state === "withErrors" ? t("pipeline.stages.withErrors", { count: summary.count })
          : t("pipeline.stages.running");
        const color = summary.state === "allOk" ? chrome.pill.ok.text
          : summary.state === "withErrors" ? chrome.pill.err.text
          : summary.state === "running" ? "var(--electric-bright)" : "var(--ink-muted)";
        return (
          <Fragment key={summary.stage}>
            {index > 0 && <ChevronRight size={12} aria-hidden="true" data-icon="ChevronRight" style={{ color: "var(--ink-dim)" }} />}
            <li className="m-0 flex">
              <button type="button" data-stage={summary.stage} data-stage-state={summary.state} data-selected={selected ? "true" : undefined}
                aria-label={`${t("pipeline.stages.fitStage", { stage: stageName })}. ${stageName}: ${status}`}
                title={t("pipeline.stages.fitStage", { stage: stageName })}
                onClick={() => onFitStage(summary.stage)}
                className="inline-flex h-8 items-center gap-2 rounded-lg px-2 text-xs text-[var(--ink-primary)] hover:bg-[var(--surface-3)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--electric)]"
                style={selected ? { background: "var(--surface-2)" } : undefined}>
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: STAGE_COLORS[summary.stage] }} />
                <span>{stageName}</span>
                <span className="inline-flex items-center gap-1" style={{ color }}>
                  {summary.state === "allOk" && <CircleCheck size={12} aria-hidden="true" data-icon="CircleCheck" />}
                  {summary.state === "running" && <LoaderCircle size={12} aria-hidden="true" data-icon="LoaderCircle" className="shrink-0 motion-safe:animate-spin" />}
                  <span>{status}</span>
                </span>
              </button>
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}

/** Stage of the first selected node, if the catalogue knows it. */
function selectedStageOf(graph: Graph, catalog: CatalogResponse | undefined, selection: readonly string[]): Stage | undefined {
  if (!catalog || selection.length === 0) return undefined;
  const kind = graph.nodes.find(n => n.id === selection[0])?.kind;
  return kind ? stageOfNode(catalog, kind) : undefined;
}

export interface StageStripProps {
  /** Called after the stage was framed, so the canvas can react (e.g. close a panel). */
  onFitStage?: (stage: Stage) => void;
}

/** Clicking a stage frames its nodes with the viewport (300 ms). The strip itself never edits the graph. */
export function StageStrip({ onFitStage }: StageStripProps) {
  const graph = usePipelineStore(s => s.graph);
  const catalog = usePipelineStore(s => s.catalog.data);
  const runNodes = usePipelineStore(s => s.run.nodes);
  const selection = usePipelineStore(s => s.selection);
  const flow = useReactFlow();
  if (!catalog) return null;
  const fit = (stage: Stage) => {
    const ids = stageNodeIds(graph, catalog, stage);
    if (ids.length > 0) void flow.fitBounds(flow.getNodesBounds(ids), { duration: 300, padding: 0.2 });
    onFitStage?.(stage);
  };
  return <StageStripView summaries={summarizeStages(graph, catalog, runNodes)} selectedStage={selectedStageOf(graph, catalog, selection)} onFitStage={fit} />;
}
