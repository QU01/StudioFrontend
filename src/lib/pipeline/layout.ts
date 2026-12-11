import type { CatalogResponse, Graph, NodeSpec, Position } from "./contracts";
import { STAGES } from "./contracts";
import { specOf } from "./catalogText";

/** UI-SPEC S4 / C-4: node cards are 200-240 px; «Ordenar» lays them out for 220 with 48 px between columns and 24 px between rows. */
export const NODE_CARD_WIDTH = 220;
export const COLUMN_GAP = 48;
export const ROW_GAP = 24;
const HEADER_HEIGHT = 44;
const PORT_ROW_HEIGHT = 24;
const CARD_PADDING = 12;

/** Estimated card height: 44 px header plus one 24 px row per port line (inputs and outputs share rows). */
export function nodeCardHeight(spec: NodeSpec | undefined): number {
  const rows = Math.max(1, spec?.inputs.length ?? 0, spec?.outputs.length ?? 0);
  return HEADER_HEIGHT + rows * PORT_ROW_HEIGHT + CARD_PADDING;
}

function topologicalOrder(graph: Graph): string[] {
  const indegree = new Map(graph.nodes.map(n => [n.id, 0]));
  for (const e of graph.edges) if (indegree.has(e.source) && indegree.has(e.target)) indegree.set(e.target, (indegree.get(e.target) as number) + 1);
  const done = new Set<string>();
  const order: string[] = [];
  // Kahn, ties broken by graph order so the result is deterministic; whatever a cycle keeps back follows in graph order.
  for (;;) {
    const next = graph.nodes.find(n => !done.has(n.id) && indegree.get(n.id) === 0);
    if (!next) break;
    done.add(next.id);
    order.push(next.id);
    for (const e of graph.edges) if (e.source === next.id && indegree.has(e.target)) indegree.set(e.target, (indegree.get(e.target) as number) - 1);
  }
  for (const n of graph.nodes) if (!done.has(n.id)) order.push(n.id);
  return order;
}

/**
 * «Ordenar»: one column per stage (STAGE_ORDER, empty stages skipped), topological order down each column.
 * Pure: only positions come back, edges and dependencies are untouched. The top-left corner of the current
 * layout is kept so the view does not jump. Kinds missing from the catalogue go to a last column.
 */
export function arrangeByStage(graph: Graph, catalog: CatalogResponse): { positions: Record<string, Position> } {
  const positions: Record<string, Position> = {};
  if (graph.nodes.length === 0) return { positions };
  const originX = Math.min(...graph.nodes.map(n => n.position.x));
  const originY = Math.min(...graph.nodes.map(n => n.position.y));
  const bucketOf = (kind: string) => {
    const spec = specOf(catalog, kind);
    return spec ? STAGES.indexOf(spec.stage) : STAGES.length;
  };
  const byId = new Map(graph.nodes.map(n => [n.id, n]));
  const columns = new Map<number, string[]>();
  for (const id of topologicalOrder(graph)) {
    const bucket = bucketOf((byId.get(id) as { kind: string }).kind);
    columns.set(bucket, [...(columns.get(bucket) ?? []), id]);
  }
  [...columns.keys()].sort((a, b) => a - b).forEach((bucket, column) => {
    let y = originY;
    for (const id of columns.get(bucket) as string[]) {
      positions[id] = { x: originX + column * (NODE_CARD_WIDTH + COLUMN_GAP), y };
      y += nodeCardHeight(specOf(catalog, (byId.get(id) as { kind: string }).kind)) + ROW_GAP;
    }
  });
  return { positions };
}
