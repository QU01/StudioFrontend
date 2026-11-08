// ── Eventos de sub-agente en el stream (`task_event`, ADR 0008) ──────────────────────
//
// Una delegación asíncrona corre DESACOPLADA del turno que la lanzó: sus mensajes y sus tool
// calls no salen por el generador del turno sino por el hub `session_events`, envueltos en
// `{type:"task_event", task_id, agent, event}`. Hasta ahora el frontend ignoraba ese sobre, y
// por eso con codex y claude_code el texto de los sub-agentes no aparecía en el chat salvo en
// modo `sync` (cuando el evento viaja también por el turno).
//
// Este reductor PURO pinta el evento interior en `entries`, atribuido al sub-agente y marcado
// con su `taskId`. El turno de QUO puede seguir hablando a la vez: por eso el texto se funde con
// la ÚLTIMA entrada de ESA tarea (no con la última del stream), y `tool_end` cierra la tool
// abierta de ESA tarea (no la última con el mismo nombre de cualquier agente).

/** Tipos interiores que el chat sabe pintar; el resto (p. ej. `done`) se ignora. */
export const SUBAGENT_EVENT_TYPES = new Set(["text_chunk", "thinking", "tool_start", "tool_end", "error"]);

export interface SubagentInnerEvent {
  type?: string;
  content?: string;
  tool?: string;
  input?: Record<string, unknown>;
  output?: string;
  agent?: string;
  truncated?: boolean;
  result_handle?: string | null;
}

/** Vista laxa de una entrada para leer campos que no todas las variantes tienen. */
type Loose = Record<string, unknown>;
const L = (e: unknown) => e as Loose;

/** Índice de la última entrada de la tarea, o -1. */
function ultimaDeTarea(entries: readonly { kind: string }[], taskId: string): number {
  for (let i = entries.length - 1; i >= 0; i--) {
    if (L(entries[i]).taskId === taskId) return i;
  }
  return -1;
}

/**
 * Aplica un evento interior de sub-agente. Devuelve el MISMO array si no hay nada que pintar.
 *
 * - `text_chunk` / `thinking`: se funden con la última entrada de la tarea si es del mismo tipo;
 *   si no, entrada nueva al final.
 * - `tool_start`: entrada `tool` en curso.
 * - `tool_end`: cierra la última tool en curso de esa tarea con ese nombre (o la crea cerrada si
 *   su `tool_start` se perdió, p. ej. con la cola del hub llena).
 * - `error`: entrada de error.
 */
export function applySubagentEvent<E extends { kind: string }>(
  entries: E[],
  ev: SubagentInnerEvent,
  agent: string,
  taskId: string,
  makeId: () => string,
  now: number,
  outcomeOf?: (tool: string, output: string) => string,
): E[] {
  const tipo = ev.type ?? "";
  if (!SUBAGENT_EVENT_TYPES.has(tipo)) return entries;

  if (tipo === "text_chunk" || tipo === "thinking") {
    const kind = tipo === "text_chunk" ? "text" : "thinking";
    const contenido = ev.content ?? "";
    if (!contenido) return entries;
    const idx = ultimaDeTarea(entries, taskId);
    const previa = idx >= 0 ? entries[idx] : null;
    if (previa && previa.kind === kind && L(previa).agent === agent) {
      const copia = entries.slice();
      copia[idx] = { ...previa, content: String(L(previa).content ?? "") + contenido };
      return copia;
    }
    const nueva = kind === "text"
      ? { kind, id: makeId(), agent, content: contenido, taskId }
      : { kind, id: makeId(), agent, content: contenido, ts: now, taskId };
    return [...entries, nueva as unknown as E];
  }

  if (tipo === "tool_start") {
    const nueva = {
      kind: "tool", id: makeId(), agent, tool: ev.tool ?? "unknown", input: ev.input ?? {},
      output: "", status: "running", ts: now, taskId,
    };
    return [...entries, nueva as unknown as E];
  }

  if (tipo === "tool_end") {
    const tool = ev.tool ?? "unknown";
    const output = ev.output ?? "";
    const recorte = ev.truncated === true
      ? { truncated: true, ...(typeof ev.result_handle === "string" ? { resultHandle: ev.result_handle } : {}) }
      : {};
    const outcome = outcomeOf ? { outcome: outcomeOf(tool, output) } : {};
    for (let i = entries.length - 1; i >= 0; i--) {
      const e = entries[i];
      const x = L(e);
      if (x.taskId === taskId && e.kind === "tool" && x.tool === tool && x.status === "running") {
        const copia = entries.slice();
        copia[i] = { ...e, output, status: "done", ...outcome, ...recorte };
        return copia;
      }
    }
    const huerfana = {
      kind: "tool", id: makeId(), agent, tool, input: ev.input ?? {}, output, status: "done",
      ts: now, taskId, ...outcome, ...recorte,
    };
    return [...entries, huerfana as unknown as E];
  }

  // error
  const err = { kind: "error", id: makeId(), message: ev.content ?? "Error del sub-agente", ts: now, taskId };
  return [...entries, err as unknown as E];
}
