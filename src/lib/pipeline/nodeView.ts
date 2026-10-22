// «Ver» de un nodo (lienzo, barra del nodo y tabla de la corrida): qué enseña y cuándo hay algo que enseñar.
import type { NodeStatus } from "@/lib/pipeline/contracts";

export type NodeViewLabel = "viewChart" | "view3d" | "viewMetrics" | "viewData";

const LABELS: Record<string, NodeViewLabel> = {
  visualizeOutput: "viewChart",
  cadGeometry: "view3d",
  trainModel: "viewMetrics",
  clusterModel: "viewMetrics",
  trainNeuralNetwork: "viewMetrics",
  phycoreDesign: "viewMetrics",
};

/** Clave `pipeline.node.<label>` del botón según lo que guarda el nodo; el resto enseña su tabla. */
export function nodeViewLabel(kind: string): NodeViewLabel {
  return LABELS[kind] ?? "viewData";
}

/** Sólo un nodo terminado (o reutilizado de caché) tiene salida guardada en la corrida. */
export function nodeHasOutput(status: NodeStatus | "idle" | undefined): boolean {
  return status === "success" || status === "cached";
}
