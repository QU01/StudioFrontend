"use client";

import { X } from "lucide-react";
import { ViewportPortal } from "@xyflow/react";
import { performAdd, planAddNode, type AddHost, type AddResult } from "@/components/pipeline/library/NodeLibrary";
import { useLocale, useT } from "@/lib/i18n";
import { pickL10n, specOf } from "@/lib/pipeline/catalogText";
import { suggestedAfter, type SuggestedStep } from "@/lib/pipeline/compat";
import type { CatalogResponse, Graph, GraphNode, Position } from "@/lib/pipeline/contracts";
import { NODE_CARD_WIDTH } from "@/lib/pipeline/layout";
import { isPipelineLocked, usePipelineStore, type PipelineState } from "@/stores/pipeline";

/** The proposal: the node it hangs from, the catalogue step to add, and where the new card would land. */
export interface GhostPlan {
  anchor: GraphNode;
  step: SuggestedStep;
  position: Position;
}

export interface GhostPlanInput {
  graph: Graph;
  catalog: CatalogResponse;
  selection: readonly string[];
  /** Node kinds whose suggestion the user hid during this session. */
  hidden: ReadonlySet<string>;
  /** A run is in progress or an old run is shown read-only: no suggestion. */
  locked: boolean;
  /** Overrides the anchor chosen from the selection. */
  anchorNodeId?: string | undefined;
}

/** The end of the main chain: of the nodes nothing leaves from, the right-most (the later one in the graph on a tie). */
function chainEnd(graph: Graph): GraphNode | undefined {
  const sources = new Set(graph.edges.map(e => e.source));
  let best: GraphNode | undefined;
  for (const node of graph.nodes) if (!sources.has(node.id) && (!best || node.position.x >= best.position.x)) best = node;
  return best;
}

function anchorOf(input: GhostPlanInput): GraphNode | undefined {
  const { graph, selection, anchorNodeId } = input;
  if (anchorNodeId !== undefined) return graph.nodes.find(n => n.id === anchorNodeId);
  if (selection.length === 1) return graph.nodes.find(n => n.id === selection[0]);
  if (selection.length === 0) return chainEnd(graph);
  return undefined;
}

/**
 * «Siguiente paso sugerido»: the first `suggestedNext` of the anchor that the catalogue knows, accepts the output it hangs
 * from and is not already downstream (`suggestedAfter` applies those three filters, so a suggestion already present
 * gives way to the next one in the list). Pure and graph-free: nothing here writes anywhere, and the ghost is only
 * ever drawn, never a node of the document, so it is not saved, validated or counted in the stage strip.
 */
export function planGhost(input: GhostPlanInput): GhostPlan | null {
  if (input.locked) return null;
  const anchor = anchorOf(input);
  if (!anchor || input.hidden.has(anchor.kind)) return null;
  const spec = specOf(input.catalog, anchor.kind);
  if (!spec) return null;
  const step = suggestedAfter(spec, input.catalog, input.graph, anchor.id)[0];
  if (!step) return null;
  // Exactly where accepting would put the card: 48 px to the right of the anchor, past anything in the way.
  const { position } = planAddNode(step.spec, input.catalog, input.graph, { anchor: { nodeId: anchor.id, port: step.viaOutput } });
  return { anchor, step, position };
}

/** Accepting adds and connects in ONE `applyUserOps` call (one undo entry), then selects the new node like any other add. */
export function acceptGhost(host: AddHost, plan: GhostPlan, label: string): Promise<AddResult | null> {
  return performAdd(host, plan.step.spec.kind, { label, anchor: { nodeId: plan.anchor.id, port: plan.step.viaOutput } });
}

/** «Ocultar sugerencia»: remembered per node type for the session; sends nothing. */
export function hideSuggestion(store: Pick<PipelineState, "hideGhost">, anchorKind: string): void {
  store.hideGhost(anchorKind);
}

export interface GhostSuggestionViewProps {
  nodeName: string;
  why: string;
  /** Top-left corner in flow coordinates; without it the card is drawn in the normal flow (tests, previews). */
  position?: Position | undefined;
  onAccept: () => void;
  onHide: () => void;
}

const DASHED = "1px dashed color-mix(in srgb, var(--cyan) 50%, transparent)";

/** S4 · the ghost card. A button as wide as a card with the dashed cyan border; the X sits beside it, never inside. */
export function GhostSuggestionView({ nodeName, why, position, onAccept, onHide }: GhostSuggestionViewProps) {
  const t = useT();
  return (
    <div className="nodrag nopan" data-ghost="true"
      style={{ width: NODE_CARD_WIDTH, pointerEvents: "all", ...(position ? { position: "absolute", transform: `translate(${position.x}px, ${position.y}px)` } : { position: "relative" }) }}>
      <button type="button" aria-label={t("pipeline.canvas.ghostAria", { node: nodeName })} onClick={onAccept}
        className="block w-full text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--cyan)]"
        style={{ padding: 12, borderRadius: 12, border: DASHED, background: "color-mix(in srgb, var(--cyan) 6%, transparent)", cursor: "pointer" }}>
        <span className="block text-xs" style={{ color: "var(--cyan)" }}>{t("pipeline.canvas.ghostLabel")}</span>
        <span className="mt-1 block pr-6 text-sm font-semibold text-[var(--ink-primary)]">{t("pipeline.canvas.ghostAdd", { node: nodeName })}</span>
        <span className="mt-1 block text-xs text-[var(--ink-muted)]">{why}</span>
      </button>
      <button type="button" aria-label={t("pipeline.canvas.ghostHide")} title={t("pipeline.canvas.ghostHide")} onClick={onHide}
        className="absolute inline-flex items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--cyan)]"
        style={{ top: 8, right: 8, width: 24, height: 24 }}>
        <X size={14} aria-hidden="true" data-icon="X" />
      </button>
    </div>
  );
}

export interface GhostSuggestionProps {
  /** Node the suggestion hangs from; defaults to the selected node, or the end of the main chain. */
  anchorNodeId?: string;
}

/** The ghost over the open pipeline, drawn in the React Flow viewport so it follows pan and zoom. */
export function GhostSuggestion({ anchorNodeId }: GhostSuggestionProps) {
  const t = useT();
  const { locale } = useLocale();
  const graph = usePipelineStore(s => s.graph);
  const catalog = usePipelineStore(s => s.catalog.data);
  const selection = usePipelineStore(s => s.selection);
  const hidden = usePipelineStore(s => s.ghostHidden);
  const run = usePipelineStore(s => s.run);
  const doc = usePipelineStore(s => s.doc);
  const locked = isPipelineLocked({ run, doc }) || Boolean(run.readOnlyRunId);
  const plan = catalog ? planGhost({ graph, catalog, selection, hidden, locked, anchorNodeId }) : null;
  if (!plan) return null;
  const name = pickL10n(plan.step.spec.label, locale);
  const accept = () => { void acceptGhost(usePipelineStore.getState(), plan, `${t("pipeline.library.addStep")}: ${name}`); };
  return (
    <ViewportPortal>
      <GhostSuggestionView nodeName={name} why={pickL10n(plan.step.why, locale)} position={plan.position} onAccept={accept}
        onHide={() => hideSuggestion(usePipelineStore.getState(), plan.anchor.kind)} />
    </ViewportPortal>
  );
}
