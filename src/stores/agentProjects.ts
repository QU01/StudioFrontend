import { create } from "zustand";
import { listAgentProjects, type AgentProject } from "@/lib/agent-api";

// agentProjects (ADR 0018) — los proyectos que agrupan chats en la barra lateral.
//
// Mismo contrato que `agentSessions`: vive en memoria del módulo, se pide al backend y se
// vuelve a pedir tras cada mutación. Nada va a localStorage.

interface AgentProjectsState {
  /** `null` = aún no se ha cargado; `[]` = no hay proyectos. */
  projects: AgentProject[] | null;
  refresh: () => Promise<void>;
}

let enVuelo: Promise<void> | null = null;

export const useAgentProjects = create<AgentProjectsState>((set) => ({
  projects: null,
  refresh: () => {
    if (enVuelo) return enVuelo;
    enVuelo = listAgentProjects()
      .then((lista) => set({ projects: lista })) // degrada a [] por contrato
      .finally(() => {
        enVuelo = null;
      });
    return enVuelo;
  },
}));
