import type { Graph, NodeSchema, OutputPreview } from "./contracts";
import type { NodeRunState } from "./runReducer";

const dtypeOf = (preview: OutputPreview, index: number) =>
  preview.rows.every(row => row[index] == null || typeof row[index] === "number") ? "float64" : "object";

/**
 * Columns the selectors of `nodeId` offer: the inferred schema when it is known, otherwise the table the
 * previous node produced in the last run.
 */
export function inputSchemaOf(
  graph: Graph, nodeId: string, inferred: NodeSchema | undefined, runNodes: Record<string, NodeRunState>,
): NodeSchema | undefined {
  if (inferred?.status === "known") return inferred;
  for (const edge of graph.edges) {
    const preview = edge.target === nodeId ? runNodes[edge.source]?.outputPreview : undefined;
    if (preview && preview.columns.length > 0) {
      return { status: "known", columns: preview.columns.map((name, index) => ({ name, dtype: dtypeOf(preview, index) })) };
    }
  }
  return inferred;
}
