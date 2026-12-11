import type { Connection, Edge, EdgeChange, Node, NodeChange } from "@xyflow/react";
import type { CatalogResponse, Graph, GraphEdge, GraphNode, GraphOp, Maturity, NodeStatus, Position, Stage } from "./contracts";
import { progressPercent, type NodeRunState, type RunState } from "./runReducer";
import { newOpId } from "./undo";

/** Datos de la tarjeta del lienzo. La sugerencia fantasma lleva `ghost: true` y nunca llega al grafo. */
export interface FlowNodeData extends Record<string, unknown> {
  kind: string;
  params: Record<string, unknown>;
  label?: string;
  status: NodeStatus | "idle";
  progressPct: number | null;
  run?: NodeRunState;
  stage?: Stage;
  maturity?: Maturity;
  touchedByQuo: boolean;
  ghost?: boolean;
}
export type FlowNode = Node<FlowNodeData>;
export interface FlowEdgeData extends Record<string, unknown> { dashed: boolean; ghost?: boolean }
export type FlowEdge = Edge<FlowEdgeData>;

export interface FlowNodeContext {
  catalog?: CatalogResponse | null;
  run?: Pick<RunState, "nodes"> | null;
  /** Nodos tocados por el último turno de QUO. */
  touched?: Iterable<string>;
  selection?: readonly string[];
}

export function toFlowNodes(graph: Graph, ctx: FlowNodeContext = {}): FlowNode[] {
  const specs = new Map((ctx.catalog?.nodes ?? []).map(n => [n.kind, n]));
  const touched = new Set(ctx.touched ?? []);
  const selected = new Set(ctx.selection ?? []);
  return graph.nodes.map(node => {
    const run = ctx.run?.nodes[node.id];
    const spec = specs.get(node.kind);
    return {
      id: node.id,
      type: "pipeline",
      position: { x: node.position.x, y: node.position.y },
      selected: selected.has(node.id),
      data: {
        kind: node.kind,
        params: node.params,
        ...(node.label === undefined ? {} : { label: node.label }),
        status: run?.status ?? "idle",
        progressPct: progressPercent(run?.progress),
        ...(run ? { run } : {}),
        ...(spec ? { stage: spec.stage, maturity: spec.maturity } : {}),
        touchedByQuo: touched.has(node.id),
      },
    };
  });
}

/** Las aristas que entran en un nodo omitido se dibujan discontinuas (UI-SPEC S3). */
export function toFlowEdges(graph: Graph, ctx: { run?: Pick<RunState, "nodes"> | null } = {}): FlowEdge[] {
  return graph.edges.map(edge => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceHandle: edge.sourceHandle,
    targetHandle: edge.targetHandle,
    data: { dashed: ctx.run?.nodes[edge.target]?.status === "skipped" },
  }));
}

/** Grafo persistible desde el estado de React Flow: la sugerencia fantasma (nodo o arista) se ignora. */
export function toGraph(nodes: readonly FlowNode[], edges: readonly FlowEdge[]): Graph {
  const real = nodes.filter(n => !n.data.ghost);
  const ids = new Set(real.map(n => n.id));
  return {
    nodes: real.map(n => ({
      id: n.id,
      kind: n.data.kind,
      params: n.data.params,
      position: { x: n.position.x, y: n.position.y },
      ...(n.data.label === undefined ? {} : { label: n.data.label }),
    })),
    edges: edges
      .filter(e => !e.data?.ghost && ids.has(e.source) && ids.has(e.target))
      .map(e => ({ id: e.id, source: e.source, sourceHandle: e.sourceHandle ?? "", target: e.target, targetHandle: e.targetHandle ?? "" })),
  };
}

/** Id de arista determinista: conectar dos veces lo mismo nunca duplica la conexión. */
export const edgeIdFor = (c: { source: string; sourceHandle?: string | null; target: string; targetHandle?: string | null }) =>
  `e-${c.source}-${c.sourceHandle ?? ""}-${c.target}-${c.targetHandle ?? ""}`;

/** Una conexión nueva sustituye a la que ya ocupaba esa entrada. Devuelve null si ya existe igual. */
export function connectionToOp(connection: Connection, graph?: Graph): GraphOp | null {
  const edge: GraphEdge = {
    id: edgeIdFor(connection), source: connection.source, sourceHandle: connection.sourceHandle ?? "",
    target: connection.target, targetHandle: connection.targetHandle ?? "",
  };
  const same = (e: GraphEdge) => e.id === edge.id || (e.source === edge.source && e.sourceHandle === edge.sourceHandle && e.target === edge.target && e.targetHandle === edge.targetHandle);
  if (graph?.edges.some(same)) return null;
  const occupied = graph?.edges.find(e => e.target === edge.target && e.targetHandle === edge.targetHandle);
  return { op: "connect", op_id: newOpId("connect"), edge, ...(occupied ? { replace_edge_id: occupied.id } : {}) };
}

type FlowChange = NodeChange | EdgeChange;

/**
 * Cambios de React Flow -> operaciones del contrato. Sólo producen operaciones el borrado, la conexión
 * quitada y el soltar de un arrastre; selección, dimensiones y movimientos intermedios no editan el grafo.
 */
export function flowChangesToOps(changes: readonly FlowChange[], graph: Graph): GraphOp[] {
  const nodeIds = new Set(graph.nodes.map(n => n.id));
  const edgeById = new Map(graph.edges.map(e => [e.id, e]));
  const removedNodes = new Set<string>();
  const removedEdges = new Set<string>();
  const moved: Record<string, Position> = {};
  for (const change of changes) {
    if (change.type === "remove") {
      if (nodeIds.has(change.id)) removedNodes.add(change.id);
      else if (edgeById.has(change.id)) removedEdges.add(change.id);
    } else if (change.type === "position" && change.dragging === false && change.position && nodeIds.has(change.id)) {
      const current = graph.nodes.find(n => n.id === change.id)!.position;
      if (current.x !== change.position.x || current.y !== change.position.y) moved[change.id] = { x: change.position.x, y: change.position.y };
    }
  }
  const ops: GraphOp[] = [];
  const survivors = Object.fromEntries(Object.entries(moved).filter(([id]) => !removedNodes.has(id)));
  if (Object.keys(survivors).length) ops.push({ op: "move_nodes", op_id: newOpId("move"), positions: survivors });
  // Quitar un nodo ya arrastra sus aristas: no se emite un disconnect aparte para ellas.
  for (const id of removedEdges) {
    const edge = edgeById.get(id)!;
    if (!removedNodes.has(edge.source) && !removedNodes.has(edge.target)) ops.push({ op: "disconnect", op_id: newOpId("disconnect"), edge_id: id });
  }
  for (const id of removedNodes) ops.push({ op: "remove_node", op_id: newOpId("remove"), node_id: id });
  return ops;
}

const cloneNode = (n: GraphNode): GraphNode => ({ ...n, params: { ...n.params }, position: { ...n.position } });

/**
 * Aplica operaciones al grafo local (optimista y eventos del canal). Tolerante: una operación que ya no
 * encaja (nodo inexistente, id repetido) se ignora, la fuente de verdad es el servidor.
 */
export function applyOpsToGraph(graph: Graph, ops: readonly GraphOp[]): Graph {
  let nodes = graph.nodes, edges = graph.edges;
  for (const op of ops) {
    switch (op.op) {
      case "add_node":
        if (!nodes.some(n => n.id === op.node.id)) nodes = [...nodes, cloneNode(op.node)];
        break;
      case "remove_node":
        nodes = nodes.filter(n => n.id !== op.node_id);
        edges = edges.filter(e => e.source !== op.node_id && e.target !== op.node_id);
        break;
      case "connect": {
        const kept = op.replace_edge_id ? edges.filter(e => e.id !== op.replace_edge_id) : edges;
        const ends = nodes.some(n => n.id === op.edge.source) && nodes.some(n => n.id === op.edge.target);
        edges = ends && !kept.some(e => e.id === op.edge.id) ? [...kept, { ...op.edge }] : kept;
        break;
      }
      case "disconnect":
        edges = edges.filter(e => e.id !== op.edge_id);
        break;
      case "set_params":
        nodes = nodes.map(n => (n.id === op.node_id ? { ...n, params: op.replace ? { ...op.params } : { ...n.params, ...op.params } } : n));
        break;
      case "move_nodes":
        nodes = nodes.map(n => (op.positions[n.id] ? { ...n, position: { ...op.positions[n.id] } } : n));
        break;
      case "rename_node":
        nodes = nodes.map(n => (n.id === op.node_id ? { ...n, label: op.label } : n));
        break;
      case "replace_graph":
        nodes = op.graph.nodes.map(cloneNode);
        edges = op.graph.edges.map(e => ({ ...e }));
        break;
    }
  }
  return { nodes, edges };
}

/** Nodos y aristas que las operaciones dejaron tocados (los que siguen existiendo en `graph`). */
export function touchedEntities(ops: readonly GraphOp[], graph: Graph): { nodeIds: string[]; edgeIds: string[] } {
  const nodes = new Set<string>(), edges = new Set<string>();
  for (const op of ops) {
    switch (op.op) {
      case "add_node": nodes.add(op.node.id); break;
      case "set_params": case "rename_node": nodes.add(op.node_id); break;
      case "move_nodes": Object.keys(op.positions).forEach(id => nodes.add(id)); break;
      case "connect": edges.add(op.edge.id); nodes.add(op.edge.source); nodes.add(op.edge.target); break;
      case "disconnect": case "remove_node": break;
      case "replace_graph": op.graph.nodes.forEach(n => nodes.add(n.id)); op.graph.edges.forEach(e => edges.add(e.id)); break;
    }
  }
  return {
    nodeIds: graph.nodes.filter(n => nodes.has(n.id)).map(n => n.id),
    edgeIds: graph.edges.filter(e => edges.has(e.id)).map(e => e.id),
  };
}
