import { create } from "zustand";
import { listAgentSessions, type AgentSession } from "@/lib/agent-api";

// agentSessions (rediseño 2026-09-29) — la lista de chats que pinta la barra lateral.
//
// NO es una copia persistente (D-123): vive en memoria del módulo, se pide al backend y
// se vuelve a pedir tras cada mutación o cuando un turno termina (el backend titula el
// chat al primer mensaje). Nada va a localStorage. La barra lateral y quien mute la
// lista comparten este store para que la fila se actualice sin cablear props.

interface AgentSessionsState {
  /** `null` = aún no se ha cargado; `[]` = el backend dice que no hay chats. */
  sessions: AgentSession[] | null;
  refresh: () => Promise<void>;
}

let enVuelo: Promise<void> | null = null;

export const useAgentSessions = create<AgentSessionsState>((set) => ({
  sessions: null,
  refresh: () => {
    // Varias superficies pueden pedir refresco a la vez (fin de turno + cambio de chat):
    // una sola petición en vuelo basta.
    if (enVuelo) return enVuelo;
    enVuelo = listAgentSessions()
      .then((lista) => set({ sessions: lista })) // degrada a [] por contrato
      .finally(() => {
        enVuelo = null;
      });
    return enVuelo;
  },
}));
