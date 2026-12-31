import { create } from "zustand";
import type { CadBinding } from "@/lib/cadGenerators";
import type { ViewDoc } from "@/lib/cfdView";

// cadNavigation (09-12, 09-UI-SPEC §Design System / D-161) — puente de navegación
// entre las superficies que piden "Abrir en CAD" (detalle de una corrida, nodo del
// OptimizerTree, card de un generador publicado) y la vista CAD del sidebar. Aquí se
// deja el destino pendiente, `page.tsx` cambia la vista activa a "cad" al verlo, y
// `CadStudioView` lo consume: abre el borrador/generador si existe o crea un
// borrador nuevo con los parámetros y bindings del candidato (etiquetado
// `desde run {id} · candidato #{i}` / `nodo {node_id} (exploratorio)`). Ese borrador
// NO entra en el bundle de la corrida: la cabecera del editor lo dice (D-157).
//
// Store de MÓDULO (misma convención que `stores/phyNavigation.ts` y
// `stores/agentStream.ts`): sobrevive al montaje/desmontaje de cualquier vista, que
// es justo lo que necesita un salto cross-vista.

export type CadOpenTarget =
  /** Vista CAD vacía (inicio: borradores + generadores publicados). */
  | { kind: "home" }
  /** Abrir un borrador existente en el editor. */
  | { kind: "draft"; draftId: string }
  /** Abrir un generador publicado (`name@version`) como borrador nuevo. */
  | { kind: "generator"; ref: string }
  /** Borrador nuevo desde un candidato LIGADO de una corrida (S3 → S2). */
  | {
      kind: "from_run";
      runId: string;
      candidateId: string;
      generatorRef?: string;
      params?: Record<string, number>;
      bindings?: CadBinding[];
    }
  /** Borrador nuevo desde un nodo EXPLORATORIO del árbol del optimizador (S4 → S2). */
  | {
      kind: "from_node";
      runId: string;
      family: string;
      index: number;
      nodeId: string;
      generatorRef?: string;
      params?: Record<string, number>;
    }
  /** Abrir una corrida de mallado CFD (la lance la UI o QUO con `mesh_cfd`). */
  /**
   * CFD de turbomaquinaria: MULTALL (caso/corrida) o ANSYS CFX sobre una malla TurboGrid de un
   * modelo Phy (`cfxSourceId` = `phy--<modelo>--<corrida>`) o una simulación CFX ya lanzada.
   */
  | { kind: "cfd_turbo"; caseId?: string; runId?: string; engine?: "multall" | "cfx"; cfxSourceId?: string; cfxRunId?: string }
  /** Vista MDAO: análisis acoplado y optimización, partiendo de una corrida o de una malla si se conoce. */
  | { kind: "mdao"; cfdRunId?: string; meshRunId?: string }
  | { kind: "mesh"; runId: string; solveRunId?: string; solveEngine?: "quasar" | "fluent"; solveViewId?: string; solveViewSnapshot?: ViewDoc; solveAnalysisId?: string }
  /**
   * Mallado nuevo: desde un borrador abierto (se exporta su STEP antes de mallar) o desde una
   * geometría ya presente en el workspace (subida o artefacto de una corrida CAD).
   */
  | { kind: "mesh_new"; draftId?: string; draftName?: string; geometryPath?: string };

interface CadNavigationState {
  /** Destino que la vista CAD debe abrir al activarse (null si no hay salto pendiente). */
  pendingOpen: CadOpenTarget | null;
  /** Pide abrir un destino en la vista CAD (la vista activa cambia a "cad"). */
  openInCad: (target: CadOpenTarget) => void;
  /** Pide abrir la vista CAD vacía (inicio). */
  openCadHome: () => void;
  /** Devuelve y limpia el destino pendiente (null si no hay). */
  consumePending: () => CadOpenTarget | null;
}

export const useCadNavigation = create<CadNavigationState>((set, get) => ({
  pendingOpen: null,
  openInCad: (target) => set({ pendingOpen: target }),
  openCadHome: () => set({ pendingOpen: { kind: "home" } }),
  consumePending: () => {
    const target = get().pendingOpen;
    if (target !== null) set({ pendingOpen: null });
    return target;
  },
}));

/** Atajo fuera de React (handlers, tests). */
export function openInCad(target: CadOpenTarget): void {
  useCadNavigation.getState().openInCad(target);
}

/** Atajo fuera de React: abrir la vista CAD vacía. */
export function openCadHome(): void {
  useCadNavigation.getState().openCadHome();
}
