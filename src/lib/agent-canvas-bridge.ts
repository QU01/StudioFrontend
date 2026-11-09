import {
  agentDesignNN,
  agentDataLoaded,
  agentSwitchView,
  agentNNTrainComplete,
  agentModelEvaluation,
  agentCadDraftChanged,
} from "@/lib/agent-events";
import { openInCad } from "@/stores/cadNavigation";

// Los nodos de pipeline NO se crean aquí (D-219): las tools de QUO aplican sus cambios sobre el
// documento compartido en el backend y el lienzo los recibe por el canal de documentos. Este
// puente tampoco despacha `run_pipeline_graph`: su grafo se pinta como artefacto en el stream
// y es el ingeniero quien decide abrirlo.
//
// El llamador (agentStream) sólo invoca el puente con tools de resultado «success»: una tool
// fallida o rechazada no llega hasta aquí.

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
    if (tool === "turbo_open_in_ui") {
      const result = JSON.parse(output);
      if (result.panel === "cfd_turbo") {
        openInCad({kind: "cfd_turbo", caseId: result.case_id || undefined, runId: result.run_id || undefined});
      }
    } else if (tool === "load_dataset") {
      // Parse "Rows: N, Columns: M" from output
      const rowsMatch = output.match(/Rows:\s*(\d+)/);
      const colsMatch = output.match(/Columns:\s*(\d+)/);
      const nameMatch = output.match(/Dataset loaded:\s*'([^']+)'/);
      agentDataLoaded({
        filename: nameMatch?.[1] ?? "dataset",
        rows: parseInt(rowsMatch?.[1] ?? "0"),
        columns: parseInt(colsMatch?.[1] ?? "0"),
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
    } else if (tool === "cad_solids_update") {
      // QUO nombró sólidos o les asignó materiales: el editor abierto recarga el borrador
      // (sin regenerar la geometría: el script no cambia).
      const result = JSON.parse(output);
      if (result.applied === true && typeof result.draft_id === "string") {
        agentCadDraftChanged({ draftId: result.draft_id, rev: typeof result.rev === "number" ? result.rev : null });
      }
    } else if (tool === "cad_script_edit") {
      // El script aprobado ya está guardado en disco: el editor CAD abierto sobre ese borrador
      // se recarga (las propuestas de árbol tienen su propio sondeo; las de script no).
      const result = JSON.parse(output);
      if (result.applied === true && typeof result.draft_id === "string") {
        agentCadDraftChanged({ draftId: result.draft_id, rev: typeof result.rev === "number" ? result.rev : null });
      }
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
