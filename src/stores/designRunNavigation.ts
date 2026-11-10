import { create } from "zustand";

// designRunNavigation (17-07, D-341) — puente de Sistemas a Design para abrir la
// corrida exacta de una hoja de dominio de una campaña de sistema. `RunLink`
// deja aquí el `run_id` pendiente, `page.tsx` cambia la vista activa a
// "design-workflows" al verlo, y `DesignWorkflowsView` lo consume y abre el
// nivel `run` (CampaignRunMonitor) con ese id. La validez del id la decide el
// backend (`GET /api/designers/design-runs/{run_id}` con allow-list, T-17-23).
//
// Store de MÓDULO (calco de `stores/phyNavigation.ts`): sobrevive al montaje y
// desmontaje de cualquier vista, que es lo que necesita un salto entre vistas.

interface DesignRunNavigationState {
  /** Id de la corrida de diseño que la vista Design debe abrir al activarse. */
  pendingRunId: string | null;
  /** Pide abrir una corrida de diseño (la vista activa cambia a "design-workflows"). */
  openDesignRun: (runId: string) => void;
  /** Devuelve y limpia el id pendiente (null si no hay). */
  consumePending: () => string | null;
}

export const useDesignRunNavigation = create<DesignRunNavigationState>((set, get) => ({
  pendingRunId: null,
  openDesignRun: (runId) => set({ pendingRunId: runId }),
  consumePending: () => {
    const id = get().pendingRunId;
    if (id !== null) set({ pendingRunId: null });
    return id;
  },
}));

/** Atajo fuera de React (handlers, tests). */
export function openDesignRun(runId: string): void {
  useDesignRunNavigation.getState().openDesignRun(runId);
}
