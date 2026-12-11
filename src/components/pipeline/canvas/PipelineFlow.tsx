"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Background, BackgroundVariant, MiniMap, ReactFlow, ViewportPortal,
  type Connection, type Edge, type EdgeChange, type NodeChange, type NodeTypes, type EdgeTypes, type OnSelectionChangeParams,
} from "@xyflow/react";
import { NodeViewContext, PipelineNode } from "@/components/pipeline/nodes/PipelineNode";
import { DeleteableEdge } from "@/components/pipeline/DeleteableEdge";
import { NodeToolbar } from "@/components/pipeline/canvas/NodeToolbar";
import { StageStrip } from "@/components/pipeline/canvas/StageStrip";
import { ZoomControls } from "@/components/pipeline/canvas/ZoomControls";
import { CycleNotice, IncompatibleConnectionAlert, ReplaceConnectionPopover, buildReplaceConnect, performAlternative } from "@/components/pipeline/connect/IncompatibleConnectionAlert";
import { useT } from "@/lib/i18n";
import { specOf } from "@/lib/pipeline/catalogText";
import { explainIncompatible, portsFit, wouldCreateCycle } from "@/lib/pipeline/compat";
import type { CatalogResponse, Graph, GraphOp, PortSpec, PortType, Position } from "@/lib/pipeline/contracts";
import { connectionToOp, flowChangesToOps, toFlowEdges, toFlowNodes } from "@/lib/pipeline/graphAdapter";
import { nodeHasOutput } from "@/lib/pipeline/nodeView";
import { isPipelineLocked, usePipelineStore } from "@/stores/pipeline";

export type FlowMode = "edit" | "run" | "readonly";

/** MiniMap only from ten nodes on (C-10, UI-SPEC S4). */
export const MINI_MAP_MIN_NODES = 10;
export const showMiniMap = (nodeCount: number): boolean => nodeCount >= MINI_MAP_MIN_NODES;

/** Same members, whatever the order. */
export const sameIds = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every(id => b.includes(id));

/** For `setState(current => keepSameIds(current, ids))`: an unchanged selection keeps its array, so React bails out. */
export const keepSameIds = (current: string[], ids: string[]): string[] => (sameIds(current, ids) ? current : ids);

export interface Endpoint { nodeId: string; port: string }
export interface IncompatibleDropInfo { source: Endpoint; target: Endpoint }
export interface ReplaceRequest { connection: Connection; replaceEdgeId: string }
export interface AddStepRequest { nodeId?: string; port?: string; type?: PortType; screen?: Position }

/** What the drop of a connection reports. `screen` is where it ended, in viewport pixels. */
export interface ConnectEndInput {
  fromNodeId?: string | null;
  fromHandle?: string | null;
  toNodeId?: string | null;
  toHandle?: string | null;
  isValid?: boolean;
  screen?: Position;
}

export type ConnectOutcome = "applied" | "incompatible" | "cycle" | "occupied" | "duplicate" | "locked" | "unknown";
export type ConnectEndOutcome = "addStep" | "incompatible" | "connected" | "locked" | "unknown";

/** Everything the pure handlers need. The component supplies it from the store; tests with a spy. */
export interface FlowInteractionHost {
  graph: Graph;
  catalog?: CatalogResponse | null;
  mode: FlowMode;
  /** Undo entry of the operation this handler sends. */
  label: string;
  selection?: readonly string[];
  applyUserOps: (ops: GraphOp[], label: string) => Promise<unknown>;
  select?: (ids: readonly string[]) => void;
  onIncompatible?: (info: IncompatibleDropInfo) => void;
  onCycle?: () => void;
  onReplaceRequest?: (request: ReplaceRequest) => void;
  onRequestAddStep?: (request: AddStepRequest) => void;
}

const nodeIdsOf = (graph: Graph) => new Set(graph.nodes.map(node => node.id));

/** The port behind a handle; without a handle the first declared one (the canvas always sends handles). */
function portOf(graph: Graph, catalog: CatalogResponse | null | undefined, nodeId: string, handle: string | null | undefined, dir: "output" | "input"): PortSpec | undefined {
  if (!catalog) return undefined;
  const node = graph.nodes.find(candidate => candidate.id === nodeId);
  const spec = node ? specOf(catalog, node.kind) : undefined;
  const ports = spec ? (dir === "output" ? spec.outputs : spec.inputs) : [];
  return handle ? ports.find(port => port.name === handle) : ports[0];
}

const endpointOf = (connection: Connection) => ({
  source: { nodeId: connection.source, port: connection.sourceHandle ?? "" },
  target: { nodeId: connection.target, port: connection.targetHandle ?? "" },
});

/**
 * Change events of React Flow -> operations of the contract. Selection goes to the store and never edits;
 * while a run is active (or an old run is shown) only moves are forwarded, so adding, deleting and wiring
 * never reach the backend (C-11).
 */
export async function handleNodesChange(changes: readonly (NodeChange | EdgeChange)[], host: FlowInteractionHost): Promise<GraphOp[]> {
  const nodes = nodeIdsOf(host.graph);
  const forwarded = host.mode === "edit"
    ? [...changes]
    : changes.filter(change => change.type === "position" || change.type === "dimensions" || change.type === "select");

  const selects = forwarded.filter((change): change is NodeChange => change.type === "select" && nodes.has(change.id));
  if (selects.length > 0 && host.select) {
    const next = new Set(host.selection ?? []);
    for (const change of selects) {
      const select = change as Extract<NodeChange, { type: "select" }>;
      if (select.selected) next.add(select.id);
      else next.delete(select.id);
    }
    host.select([...next]);
  }

  const ops = flowChangesToOps(forwarded, host.graph);
  if (ops.length > 0) await host.applyUserOps(ops, host.label);
  return ops;
}

/**
 * Dropping a connection: a fitting pair becomes ONE `connect`; the rest are answered, never applied.
 * An incompatible pair, a cycle and an occupied input are reported so the surface can show S5's notices.
 */
export async function handleConnect(connection: Connection, host: FlowInteractionHost): Promise<ConnectOutcome> {
  if (host.mode !== "edit") return "locked";
  const { source, target } = endpointOf(connection);
  const sourcePort = portOf(host.graph, host.catalog, source.nodeId, source.port, "output");
  const targetPort = portOf(host.graph, host.catalog, target.nodeId, target.port, "input");
  if (!sourcePort || !targetPort) return "unknown";

  if (!portsFit(sourcePort.type, targetPort.type)) {
    host.onIncompatible?.({ source, target });
    return "incompatible";
  }
  if (wouldCreateCycle(host.graph, source.nodeId, target.nodeId)) {
    host.onCycle?.();
    return "cycle";
  }
  const occupied = host.graph.edges.find(edge => edge.target === target.nodeId && edge.targetHandle === target.port);
  if (occupied) {
    const same = occupied.source === source.nodeId && occupied.sourceHandle === source.port;
    if (same) return "duplicate";
    host.onReplaceRequest?.({ connection, replaceEdgeId: occupied.id });
    return "occupied";
  }
  const op = connectionToOp(connection, host.graph);
  if (!op) return "duplicate";
  await host.applyUserOps([op], host.label);
  return "applied";
}

/**
 * Where a dragged connection ended. On empty canvas it asks the surface to open the S5 picker with the
 * dragged port; on an incompatible handle it explains the drop; otherwise React Flow emits `onConnect`.
 */
export async function handleConnectEnd(input: ConnectEndInput, host: FlowInteractionHost): Promise<ConnectEndOutcome> {
  if (host.mode !== "edit") return "locked";
  const fromNodeId = input.fromNodeId ?? undefined;
  const fromHandle = input.fromHandle ?? undefined;
  if (!fromNodeId || !fromHandle) return "unknown";

  const toNodeId = input.toNodeId ?? undefined;
  if (!toNodeId) {
    const sourcePort = portOf(host.graph, host.catalog, fromNodeId, fromHandle, "output");
    if (!sourcePort) return "unknown";
    host.onRequestAddStep?.({
      nodeId: fromNodeId, port: fromHandle, type: sourcePort.type,
      ...(input.screen ? { screen: input.screen } : {}),
    });
    return "addStep";
  }

  if (input.isValid === false) {
    const toHandle = input.toHandle ?? undefined;
    host.onIncompatible?.({ source: { nodeId: fromNodeId, port: fromHandle }, target: { nodeId: toNodeId, port: toHandle ?? "" } });
    return "incompatible";
  }
  return "connected";
}

/**
 * Handles of the target are ringed in their colour and the incompatible ones fade out while a connection is
 * dragged (S5): React Flow asks this for every handle pair. Unknown ports never block.
 */
export function isValidPipelineConnection(connection: Connection | Edge, graph: Graph, catalog?: CatalogResponse | null): boolean {
  const source = { nodeId: connection.source, port: connection.sourceHandle ?? "" };
  const target = { nodeId: connection.target, port: connection.targetHandle ?? "" };
  if (source.nodeId === target.nodeId) return false;
  const sourcePort = portOf(graph, catalog, source.nodeId, source.port, "output");
  const targetPort = portOf(graph, catalog, target.nodeId, target.port, "input");
  if (!sourcePort || !targetPort) return true;
  return portsFit(sourcePort.type, targetPort.type);
}

const NODE_TYPES: NodeTypes = { pipeline: PipelineNode };
const EDGE_TYPES: EdgeTypes = { deleteable: DeleteableEdge };

type EdgeSelectChange = Extract<EdgeChange, { type: "select" }>;

export interface PipelineFlowProps {
  mode?: FlowMode;
  onSelect?: (ids: readonly string[]) => void;
  onRequestAddStep?: (request: AddStepRequest) => void;
  onAskQuo?: (text: string) => void;
  onDuplicateNode?: (nodeId: string) => void;
  onDeleteNodes?: (nodeIds: string[]) => void;
  onOpenHowItWorks?: (nodeId: string) => void;
  /** Edges selected on the canvas, so the surface can delete them with Supr. */
  onEdgeSelectionChange?: (ids: string[]) => void;
  /** Opens a node's content from the run on screen: the card's «Ver …» tab and the bar's «Visualizar». */
  onViewNode?: (nodeId: string) => void;
  children?: ReactNode;
}

/**
 * S4 — the canvas as a VIEW of the shared graph (D-219): nodes and edges come from `graphAdapter`, every edit
 * goes back as an operation through `applyUserOps`, and the S5 notices decide what happens with a connection.
 */
export function PipelineFlow({
  mode: modeProp, onSelect, onRequestAddStep, onAskQuo, onDuplicateNode, onDeleteNodes, onOpenHowItWorks,
  onEdgeSelectionChange, onViewNode, children,
}: PipelineFlowProps) {
  const t = useT();
  const graph = usePipelineStore(s => s.graph);
  const catalog = usePipelineStore(s => s.catalog.data);
  const selection = usePipelineStore(s => s.selection);
  const run = usePipelineStore(s => s.run);
  const quoTurn = usePipelineStore(s => s.quoTurn);
  const doc = usePipelineStore(s => s.doc);
  const applyUserOps = usePipelineStore(s => s.applyUserOps);
  const storeSelect = usePipelineStore(s => s.select);

  const mode: FlowMode = modeProp ?? (run.readOnlyRunId ? "readonly" : isPipelineLocked({ run, doc }) ? "run" : "edit");
  const editable = mode === "edit";

  const [incompatible, setIncompatible] = useState<IncompatibleDropInfo | null>(null);
  const [cycle, setCycle] = useState(false);
  const [replace, setReplace] = useState<ReplaceRequest | null>(null);
  const [selectedEdges, setSelectedEdges] = useState<string[]>([]);
  const selectedEdgesRef = useRef<string[]>([]);
  const edgeSelectionHandler = useRef(onEdgeSelectionChange);
  useEffect(() => { edgeSelectionHandler.current = onEdgeSelectionChange; }, [onEdgeSelectionChange]);

  const nodes = useMemo(
    () => toFlowNodes(graph, { catalog, run, touched: quoTurn?.nodeIds, selection }),
    [graph, catalog, run, quoTurn, selection],
  );
  const edges = useMemo(() => toFlowEdges(graph, { run }), [graph, run]);

  const select = useCallback((ids: readonly string[]) => { (onSelect ?? storeSelect)(ids); }, [onSelect, storeSelect]);

  const host = useMemo<FlowInteractionHost>(() => ({
    graph,
    catalog,
    mode,
    label: t("pipeline.connect.addAndConnect"),
    selection,
    applyUserOps: (ops, label) => applyUserOps(ops, label),
    select,
    onIncompatible: info => setIncompatible(info),
    onCycle: () => setCycle(true),
    onReplaceRequest: request => setReplace(request),
    onRequestAddStep: request => onRequestAddStep?.(request),
  }), [graph, catalog, mode, t, selection, applyUserOps, select, onRequestAddStep]);

  const moveLabel = useMemo(() => "Mover nodos", []);
  const moveHost = useMemo<FlowInteractionHost>(() => ({ ...host, label: moveLabel }), [host, moveLabel]);

  const onNodesChange = useCallback((changes: NodeChange[]) => { void handleNodesChange(changes, moveHost); }, [moveHost]);
  const publishEdgeSelection = useCallback((ids: string[]) => {
    if (sameIds(selectedEdgesRef.current, ids)) return;
    selectedEdgesRef.current = ids;
    setSelectedEdges(ids);
    edgeSelectionHandler.current?.(ids);
  }, []);
  const onEdgesChange = useCallback((changes: EdgeChange[]) => {
    const selects = changes.filter((change): change is EdgeSelectChange => change.type === "select");
    if (selects.length > 0) {
      const next = new Set(selectedEdgesRef.current);
      for (const change of selects) { if (change.selected) next.add(change.id); else next.delete(change.id); }
      publishEdgeSelection([...next]);
    }
    void handleNodesChange(changes, moveHost);
  }, [moveHost, publishEdgeSelection]);
  const onSelectionChange = useCallback(({ edges: selectedNow }: OnSelectionChangeParams) => {
    publishEdgeSelection(selectedNow.map(edge => edge.id));
  }, [publishEdgeSelection]);

  const onConnect = useCallback((connection: Connection) => { void handleConnect(connection, host); }, [host]);
  const onConnectEnd = useCallback((event: MouseEvent | TouchEvent, state: unknown) => {
    const connection = state as { fromNode?: { id: string } | null; fromHandle?: { id: string | null } | null; toNode?: { id: string } | null; toHandle?: { id: string | null } | null; isValid?: boolean | null };
    const point = "clientX" in event
      ? { x: event.clientX, y: event.clientY }
      : { x: event.touches[0]?.clientX ?? 0, y: event.touches[0]?.clientY ?? 0 };
    void handleConnectEnd({
      fromNodeId: connection.fromNode?.id ?? null,
      fromHandle: connection.fromHandle?.id ?? null,
      toNodeId: connection.toNode?.id ?? null,
      toHandle: connection.toHandle?.id ?? null,
      isValid: connection.isValid ?? undefined,
      screen: point,
    }, host);
  }, [host]);

  const isValidConnection = useCallback((connection: Connection | Edge) => isValidPipelineConnection(connection, graph, catalog), [graph, catalog]);

  const connectAlternative = () => {
    if (!incompatible || !catalog) return;
    const sourceNode = graph.nodes.find(node => node.id === incompatible.source.nodeId);
    const targetNode = graph.nodes.find(node => node.id === incompatible.target.nodeId);
    const sourceSpec = sourceNode ? specOf(catalog, sourceNode.kind) : undefined;
    const targetSpec = targetNode ? specOf(catalog, targetNode.kind) : undefined;
    if (!sourceSpec || !targetSpec) return;
    const explanation = explainIncompatible({
      sourceSpec, targetSpec, sourcePort: incompatible.source.port, targetPort: incompatible.target.port,
      sourceNodeId: incompatible.source.nodeId, targetNodeId: incompatible.target.nodeId,
    }, catalog, graph);
    void performAlternative(usePipelineStore.getState(), explanation, incompatible.source, { label: t("pipeline.connect.addAndConnect") });
    setIncompatible(null);
  };

  const replaceConnection = () => {
    if (!replace) return;
    const op = buildReplaceConnect({
      source: replace.connection.source, sourceHandle: replace.connection.sourceHandle ?? "",
      target: replace.connection.target, targetHandle: replace.connection.targetHandle ?? "",
    }, replace.replaceEdgeId);
    void applyUserOps([op], t("pipeline.connect.replaceConfirm"));
    setReplace(null);
  };

  const selected = selection.length > 0 ? nodes.find(node => node.id === selection[0]) : undefined;
  const readOnlyRun = mode === "readonly" ? run.readOnlyRunId : undefined;
  const selectedViewable = selected !== undefined && nodeHasOutput(run.nodes[selected.id]?.status);
  // The card's «Ver …» tab sits right above it, so the floating bar goes one tab higher.
  const toolbarLift = onViewNode && (selectedViewable || run.runId !== undefined) ? 80 : 48;

  return (
    <div data-mode={mode} className="relative h-full w-full" style={{ background: "var(--surface-1)" }}>
      <NodeViewContext.Provider value={onViewNode ?? null}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onConnectEnd={onConnectEnd}
        isValidConnection={isValidConnection}
        onSelectionChange={onSelectionChange}
        nodesDraggable={mode !== "readonly"}
        nodesConnectable={editable}
        nodesFocusable
        edgesFocusable
        elementsSelectable
        deleteKeyCode={null}
        proOptions={{ hideAttribution: true }}
        style={{ background: "var(--surface-1)" }}
      >
        <Background variant={BackgroundVariant.Dots} color="var(--surface-3)" gap={20} size={1.5} />
        {showMiniMap(nodes.length) && (
          <MiniMap pannable zoomable nodeColor="var(--surface-3)" maskColor="color-mix(in srgb, var(--surface-0) 70%, transparent)"
            style={{ width: 160, height: 112, background: "var(--surface-0)", border: "1px solid var(--surface-3)", borderRadius: 8 }} />
        )}
        {editable && selected && (
          <ViewportPortal>
            <div style={{ position: "absolute", left: selected.position.x, top: Math.max(0, selected.position.y - toolbarLift) }}>
              <NodeToolbar nodeIds={selection} onHowItWorks={() => onOpenHowItWorks?.(selected.id)}
                onDuplicate={() => onDuplicateNode?.(selected.id)} onAskQuo={() => onAskQuo?.(t("pipeline.node.askQuoExplain"))}
                onDelete={() => onDeleteNodes?.([...selection])}
                {...(onViewNode && selectedViewable ? { onView: () => onViewNode(selected.id) } : {})} />
            </div>
          </ViewportPortal>
        )}
        {children}
      </ReactFlow>
      </NodeViewContext.Provider>

      <div className="absolute left-4 top-4 z-10"><StageStrip /></div>
      <div className="absolute right-4 top-4 z-10"><ZoomControls /></div>

      {mode === "run" && (
        <div role="status" data-chip="locked"
          className="absolute left-1/2 top-4 z-20 -translate-x-1/2 rounded-full px-3 py-1 text-xs text-[var(--ink-primary)]"
          style={{ background: "color-mix(in srgb, var(--surface-0) 92%, transparent)", border: "1px solid var(--border)" }}>
          {t("pipeline.canvas.lockedChip")}
        </div>
      )}
      {mode === "readonly" && readOnlyRun && (
        <div role="status" data-chip="readonly"
          className="absolute left-1/2 top-4 z-20 -translate-x-1/2 rounded-full px-3 py-1 text-xs text-[var(--ink-muted)]"
          style={{ background: "color-mix(in srgb, var(--surface-0) 92%, transparent)", border: "1px solid var(--border)" }}>
          {t("pipeline.canvas.readOnlyRun", { number: run.manifest?.run_number ?? "", version: run.manifest?.version ?? "" })}
        </div>
      )}

      {incompatible && (
        <div className="absolute z-30" style={{ left: 24, top: 72 }}>
          <IncompatibleConnectionAlert target={incompatible.target} source={incompatible.source}
            onConnectAlternative={connectAlternative} onAskQuo={text => onAskQuo?.(text)} onClose={() => setIncompatible(null)} />
        </div>
      )}
      {cycle && <div className="absolute z-30" style={{ left: 24, top: 72 }}><CycleNotice onClose={() => setCycle(false)} /></div>}
      {replace && (
        <div className="absolute z-30" style={{ left: 24, top: 72 }}>
          <ReplaceConnectionPopover onReplace={replaceConnection} onKeep={() => setReplace(null)} />
        </div>
      )}
      {selectedEdges.length > 0 && <span className="sr-only" aria-live="polite">{selectedEdges.length}</span>}
    </div>
  );
}
