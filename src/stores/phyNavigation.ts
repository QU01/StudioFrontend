import { create } from "zustand";

// phyNavigation (08-28, UI-SPEC §S4.2 / D-111, D-135) — puente de navegación
// entre Modelos de Dominio y Phy Models. Una card de Modelo de Dominio derivada
// de un modelo Phy ofrece "Abrir en Phy Models": aquí se deja el id pendiente,
// `page.tsx` cambia la vista activa a "phy-models" al verlo, y `PhyModelsView`
// lo consume y selecciona el modelo SÓLO si existe en su índice con `api_base`
// (T-08-97: ids desconocidos se descartan; la verdad del índice es el backend).
//
// Store de MÓDULO (misma convención que `stores/agentStream.ts`): sobrevive al
// montaje/desmontaje de cualquier vista, que es justo lo que necesita un salto
// cross-vista.

//
// 17-07 (D-341): Sistemas abre además la corrida exacta de una hoja Phy de una
// campaña de sistema con `openPhyRun(modelId, runId)`; `PhyModelsView` la
// reabre (D-136) con `consumePendingRunId()` sólo si el modelo es válido.

interface PhyNavigationState {
  /** Id del modelo Phy que la vista Phy Models debe abrir al activarse. */
  pendingModelId: string | null;
  /** Corrida del modelo pendiente que debe reabrirse (null = sólo abrir el modelo). */
  pendingRunId: string | null;
  /** Pide abrir un modelo Phy (la vista activa cambia a "phy-models"). */
  openPhyModel: (id: string) => void;
  /** Pide abrir un modelo Phy con una de sus corridas reabierta. */
  openPhyRun: (modelId: string, runId: string) => void;
  /** Devuelve y limpia el id pendiente (null si no hay). */
  consumePending: () => string | null;
  /** Devuelve y limpia la corrida pendiente (null si no hay). */
  consumePendingRunId: () => string | null;
}

export const usePhyNavigation = create<PhyNavigationState>((set, get) => ({
  pendingModelId: null,
  pendingRunId: null,
  openPhyModel: (id) => set({ pendingModelId: id, pendingRunId: null }),
  // Los dos a la vez: quien se suscribe a `pendingModelId` ya ve la corrida.
  openPhyRun: (modelId, runId) => set({ pendingModelId: modelId, pendingRunId: runId }),
  consumePending: () => {
    const id = get().pendingModelId;
    if (id !== null) set({ pendingModelId: null });
    return id;
  },
  consumePendingRunId: () => {
    const runId = get().pendingRunId;
    if (runId !== null) set({ pendingRunId: null });
    return runId;
  },
}));

/** Atajo fuera de React (handlers, tests). */
export function openPhyModel(id: string): void {
  usePhyNavigation.getState().openPhyModel(id);
}

/** Atajo fuera de React: abre el modelo Phy con la corrida `runId` reabierta. */
export function openPhyRun(modelId: string, runId: string): void {
  usePhyNavigation.getState().openPhyRun(modelId, runId);
}
