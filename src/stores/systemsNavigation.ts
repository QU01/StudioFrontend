import { create } from "zustand";
import type { WorkspaceTab } from "@/components/systems/WorkspaceView";

// systemsNavigation (22-16, SYS-55) — puente de navegación entre las superficies que piden abrir algo
// en la vista «Sistemas» (la fila resuelta de una tarjeta HITL de `system_propose_draft`: «Abrir en el
// borrador») y la propia vista. Mismo patrón que `stores/cadNavigation.ts`: aquí se deja el destino
// pendiente, `page.tsx` cambia la vista activa a "systems" al verlo, y `SystemsView` lo consume:
//
//   · `draft`: abre la autoría sobre el BORRADOR DEL SERVIDOR que nombra la tarjeta. Con versión base,
//     el modo `copy` de esa versión; sin ella (sistema sin versión publicada, borrador guardado bajo
//     `_new`), el modo `draft-new` con el nombre. Nunca el formulario vacío de «Nuevo sistema», que
//     no lee ningún borrador del servidor.
//   · `workspace`: abre el espacio de trabajo de una versión exacta en una pestaña.
//
// Store de MÓDULO: sobrevive al montaje/desmontaje de cualquier vista, que es lo que necesita un salto
// cross-vista. Sólo navega: aprobar, publicar o firmar siguen siendo actos de la persona en la vista.

export type SystemsOpenTarget =
  /** Borrador del servidor de `name` (`baseVersion` null = sistema sin versión publicada, `_new`). */
  | { kind: "draft"; name: string; baseVersion: string | null }
  /** Espacio de trabajo de `name@version` (pestaña opcional; por defecto, Interfaces). */
  | { kind: "workspace"; name: string; version: string; tab?: WorkspaceTab };

interface SystemsNavigationState {
  /** Destino que la vista Sistemas debe abrir al activarse (null si no hay salto pendiente). */
  pendingOpen: SystemsOpenTarget | null;
  /** Pide abrir un destino en la vista Sistemas (la vista activa cambia a "systems"). */
  openInSystems: (target: SystemsOpenTarget) => void;
  /** Devuelve y limpia el destino pendiente (null si no hay). */
  consumePending: () => SystemsOpenTarget | null;
}

export const useSystemsNavigation = create<SystemsNavigationState>((set, get) => ({
  pendingOpen: null,
  // Objeto nuevo en cada petición: volver a pedir el mismo borrador también dispara el salto.
  openInSystems: (target) => set({ pendingOpen: { ...target } }),
  consumePending: () => {
    const target = get().pendingOpen;
    if (target !== null) set({ pendingOpen: null });
    return target;
  },
}));

/** Atajo fuera de React (handlers, tests). */
export function openInSystems(target: SystemsOpenTarget): void {
  useSystemsNavigation.getState().openInSystems(target);
}
