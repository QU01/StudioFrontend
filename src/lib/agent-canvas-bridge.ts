import {
  agentAddPipelineNode,
  agentDesignNN,
  agentDataLoaded,
  agentSwitchView,
  agentNNTrainComplete,
  agentModelEvaluation,
} from "@/lib/agent-events";

// `run_pipeline_graph` NO despacha nada a los canvases a propósito: el grafo que el
// agente construye se pinta como artefacto en el stream (PipelineArtifact) y es el
// ingeniero quien decide abrirlo o guardarlo. Volcarlo al canvas por su cuenta lo
// habría autoguardado en la biblioteca sin preguntar.

// ── Puente tool_end → canvases ──────────────────────────────────────────────────
// Movido VERBATIM desde AgentView.tsx (04-x) al extraer el WS único a
// stores/agentStream.ts: el store es ahora el único consumidor de eventos, y no
// puede importar un símbolo de AgentView sin crear un ciclo en runtime
// (AgentView importa el store). El comportamiento es idéntico — sólo cambia dónde
// vive la función.

/** Dispatch canvas events based on tool name and its inputs/outputs */
export function dispatchCanvasEvent(
  tool: string,
  input: Record<string, unknown>,
  output: string,
): void {
  try {
    if (tool === "load_dataset") {
      // Parse "Rows: N, Columns: M" from output
      const rowsMatch = output.match(/Rows:\s*(\d+)/);
      const colsMatch = output.match(/Columns:\s*(\d+)/);
      const nameMatch = output.match(/Dataset loaded:\s*'([^']+)'/);
      agentDataLoaded({
        filename: nameMatch?.[1] ?? "dataset",
        rows: parseInt(rowsMatch?.[1] ?? "0"),
        columns: parseInt(colsMatch?.[1] ?? "0"),
      });
    } else if (tool === "apply_transformation") {
      const kind = (input.kind as string) ?? "";
      let params: Record<string, unknown> = {};
      try {
        params =
          typeof input.params === "string"
            ? JSON.parse(input.params)
            : ((input.params as Record<string, unknown>) ?? {});
      } catch {
        /* keep empty */
      }
      if (kind) {
        agentAddPipelineNode({ kind, params, connectToLast: true });
      }
    } else if (tool === "train_ml_model") {
      agentAddPipelineNode({
        kind: "trainModel",
        params: {
          algorithm: input.algorithm ?? "logistic_regression",
          target: input.target ?? "",
          features: input.features
            ? String(input.features)
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean)
            : [],
        },
        connectToLast: true,
      });
    } else if (tool === "design_neural_network") {
      let layers: Array<{ kind: string; params: Record<string, unknown> }> = [];
      try {
        layers = JSON.parse((input.layers_json as string) ?? "[]");
      } catch {
        /* keep empty */
      }
      if (layers.length > 0) {
        agentDesignNN({ layers });
        agentSwitchView("neural");
      }
    } else if (tool === "train_neural_network") {
      // Parse final metrics from output text
      const epochsMatch = output.match(/Epochs completed:\s*(\d+)/);
      const lossMatch = output.match(/Final train loss:\s*([\d.]+)/);
      const accMatch = output.match(/Final train accuracy:\s*([\d.]+)/);
      const valLossMatch = output.match(/Final val loss:\s*([\d.]+)/);
      const valAccMatch = output.match(/Final val accuracy:\s*([\d.]+)/);
      agentSwitchView("neural");
      agentNNTrainComplete({
        epochs: parseInt(epochsMatch?.[1] ?? "0"),
        finalLoss: parseFloat(lossMatch?.[1] ?? "0"),
        finalAccuracy: parseFloat(accMatch?.[1] ?? "0"),
        valLoss: valLossMatch ? parseFloat(valLossMatch[1]) : undefined,
        valAccuracy: valAccMatch ? parseFloat(valAccMatch[1]) : undefined,
      });
    } else if (tool === "get_model_evaluation") {
      agentModelEvaluation({ metrics: { raw: output } });
    } else if (tool === "propose_design_workflow" || tool === "launch_design_workflow") {
      // F6: sólo navegación, igual que el precedente de `run_pipeline_graph` de
      // arriba. El agente puede proponer o lanzar una Campaña de Diseño, pero
      // nada de eso se vuelca ni se guarda aquí — el humano sigue siendo quien
      // publica en WorkflowBuilder. Esto sólo abre la pestaña Design para que
      // el ingeniero vea lo que el agente hizo/propuso y decida.
      agentSwitchView("design-workflows");
    }
  } catch {
    // Silently ignore dispatch errors — canvas update is best-effort
  }
}
