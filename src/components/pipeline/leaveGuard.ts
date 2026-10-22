import type { PipelineState, SaveStateName } from "@/stores/pipeline";

/**
 * D-220 / C-19 / S12: lo que la app necesita saber del módulo Pipelines fuera de él. Sin React: `page.tsx`
 * lo cablea con estado local y el harness lo ejercita con el store real.
 */

type Listener = (state: PipelineState, prev: PipelineState) => void;

/** D-220: cuando QUO crea o abre un pipeline (`pendingOpen` nuevo) se avisa para cambiar a la vista. No consume el destino: lo hace PipelineView. */
export function watchPipelineOpen(store: { subscribe(listener: Listener): () => void }, onOpen: () => void): () => void {
  return store.subscribe((state, prev) => {
    if (state.pendingOpen && state.pendingOpen !== prev.pendingOpen) onOpen();
  });
}

export interface LeaveSnapshot { saveState: SaveStateName; graphEmpty: boolean; name: string }

export function leaveSnapshot(state: Pick<PipelineState, "save" | "graph" | "doc">): LeaveSnapshot {
  return { saveState: state.save.state, graphEmpty: state.graph.nodes.length === 0, name: state.doc?.name ?? "" };
}

/** Hay trabajo fuera de toda versión sólo si el estado no es «guardado» (ni «guardando») y el grafo no está vacío. */
export function decideLeave(saveState: SaveStateName, graphEmpty: boolean): "leave" | "confirm" {
  if (graphEmpty) return "leave";
  return saveState === "saved" || saveState === "saving" ? "leave" : "confirm";
}

export type LeaveChoice = "save" | "discard" | "cancel";

export interface LeaveGateDeps {
  snapshot(): LeaveSnapshot;
  /** Guarda una versión y devuelve el estado de guardado resultante. */
  saveVersion(): Promise<SaveStateName>;
  onAsk(vars: { name: string }): void;
  onClose(): void;
}

export interface LeaveGate {
  /** Ejecuta `proceed` ya si no hay nada que perder (devuelve true); si no, abre la confirmación y lo guarda hasta la elección. */
  request(proceed: () => void): boolean;
  choose(choice: LeaveChoice): Promise<void>;
  readonly pending: boolean;
}

export function createLeaveGate(deps: LeaveGateDeps): LeaveGate {
  let pending: (() => void) | null = null;
  return {
    get pending() { return pending !== null; },
    request(proceed) {
      const snap = deps.snapshot();
      if (decideLeave(snap.saveState, snap.graphEmpty) === "leave") { proceed(); return true; }
      const wasOpen = pending !== null;
      pending = proceed;
      if (!wasOpen) deps.onAsk({ name: snap.name });
      return false;
    },
    async choose(choice) {
      const proceed = pending;
      if (!proceed) return;
      if (choice === "save") {
        // El diálogo sigue abierto mientras se guarda; si no queda guardado, el usuario se queda donde está.
        const state = await deps.saveVersion();
        pending = null;
        deps.onClose();
        if (state === "saved") proceed();
        return;
      }
      pending = null;
      deps.onClose();
      if (choice === "discard") proceed();
    },
  };
}
