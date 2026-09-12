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

interface PhyNavigationState {
  /** Id del modelo Phy que la vista Phy Models debe abrir al activarse. */
  pendingModelId: string | null;
  /** Pide abrir un modelo Phy (la vista activa cambia a "phy-models"). */
  openPhyModel: (id: string) => void;
  /** Devuelve y limpia el id pendiente (null si no hay). */
  consumePending: () => string | null;
}

export const usePhyNavigation = create<PhyNavigationState>((set, get) => ({
  pendingModelId: null,
  openPhyModel: (id) => set({ pendingModelId: id }),
  consumePending: () => {
    const id = get().pendingModelId;
    if (id !== null) set({ pendingModelId: null });
    return id;
  },
}));

/** Atajo fuera de React (handlers, tests). */
export function openPhyModel(id: string): void {
  usePhyNavigation.getState().openPhyModel(id);
}
