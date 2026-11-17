import type { AgentProject, AgentSession } from "@/lib/agent-api";

// Agrupación de chats por proyecto (ADR 0018), compartida por la barra lateral y el
// SessionPicker del drawer para que las dos listas no diverjan.

export interface ProjectGroup {
  project: AgentProject;
  /** Chats del proyecto, en el orden en que llegaron (el backend los da recientes primero). */
  sessions: AgentSession[];
}

export interface GroupedSessions {
  /** Proyectos con sus chats; los proyectos vacíos también, para poder abrir chats en ellos. */
  projects: ProjectGroup[];
  /** Chats sin proyecto (o cuyo proyecto ya no está en la lista). */
  loose: AgentSession[];
}

/**
 * Reparte `sessions` entre `projects`. Un chat cuyo `project_id` no corresponde a ningún
 * proyecto cargado se trata como suelto: así nunca desaparece de la lista.
 *
 * Orden de los proyectos: el del chat más reciente de cada uno, y los vacíos detrás en el
 * orden del backend.
 */
export function groupSessionsByProject(
  sessions: readonly AgentSession[],
  projects: readonly AgentProject[],
): GroupedSessions {
  const porId = new Map<string, ProjectGroup>();
  for (const p of projects) porId.set(p.id, { project: p, sessions: [] });
  const loose: AgentSession[] = [];
  for (const s of sessions) {
    const grupo = s.project_id ? porId.get(s.project_id) : undefined;
    if (grupo) grupo.sessions.push(s);
    else loose.push(s);
  }
  const grupos = [...porId.values()];
  const reciente = (g: ProjectGroup) =>
    g.sessions.reduce((max, s) => Math.max(max, s.last_update_time || 0), 0);
  const conChats = grupos.filter((g) => g.sessions.length > 0).sort((a, b) => reciente(b) - reciente(a));
  const vacios = grupos.filter((g) => g.sessions.length === 0);
  return { projects: [...conChats, ...vacios], loose };
}

/** Filtra por texto: un proyecto entra si su nombre coincide (con todos sus chats) o si
 * coincide alguno de sus chats (sólo esos). Un chat sin título se busca por
 * `defaultTitle`, que es lo que la lista pinta. */
export function filterGrouped(grouped: GroupedSessions, query: string, defaultTitle = ""): GroupedSessions {
  const q = query.trim().toLowerCase();
  if (!q) return grouped;
  const coincide = (texto: string) => texto.toLowerCase().includes(q);
  const chatCoincide = (s: AgentSession) => coincide(s.title || defaultTitle);
  const projects: ProjectGroup[] = [];
  for (const g of grouped.projects) {
    if (coincide(g.project.name)) {
      projects.push(g);
      continue;
    }
    const chats = g.sessions.filter(chatCoincide);
    if (chats.length) projects.push({ project: g.project, sessions: chats });
  }
  return { projects, loose: grouped.loose.filter(chatCoincide) };
}
