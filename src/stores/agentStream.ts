import { create } from "zustand";
import {
  createAgentWebSocket,
  type AgentEvent,
  type AgentVerdict,
  type AgentWebSocket,
  type ChatMessage,
  type SendMessageOptions,
  type ToolCallDisplay,
} from "@/lib/agent-api";
import { dispatchAgentEvent } from "@/lib/agent-events";
import { dispatchCanvasEvent } from "@/lib/agent-canvas-bridge";
// Tipos del cockpit — import SÓLO de tipos (se borra en compilación: no hay ciclo
// en runtime aunque AgentPage importe este store). Es el mismo patrón que ya usan
// OperationsStream/TopologyGraph/AgentCards para StreamEntry.
import type { AgentDisplayState, AgentStates, StreamEntry } from "@/components/agent/AgentPage";

// ── AG-10 real: UNA conexión WS para toda la app ────────────────────────────────
// Antes de 05.1 la vista Agente (AgentPage) y el drawer (AgentView) abrían cada
// una su propio socket → DOS conexiones al mismo endpoint, dos reductores
// duplicados y dos estados que divergían al desmontar una vista.
//
// Este store es de MÓDULO (create() fuera de todo componente): su estado sobrevive
// al desmontaje de cualquier vista, que es justo lo que necesitan el mini-panel
// cross-vista (D-128) y el selector de sesiones. El transporte NO se reimplementa:
// se ENVUELVE el cliente de agent-api.ts (reconexión incluida). La ÚNICA llamada a
// createAgentWebSocket de toda la app es la de connect(), aquí abajo.

/** Handle del socket ÚNICO. Vive en el módulo, no en el estado: no es dato de UI. */
let socket: AgentWebSocket | null = null;

function nanoid(): string {
  return Math.random().toString(36).slice(2, 10);
}

const AGENT_FALLBACK = "quo";

/** Snapshot de una corrida en curso — alimentado por `run_progress` (bloque C). */
export interface ActiveRun {
  run_id: string;
  status: string;
  progress: Record<string, unknown>;
}

/** Confirmación HITL pendiente (shape del drawer, conservado verbatim). */
export interface PendingConfirmation {
  id: string;
  tool: string;
  hint: string;
  status: "pending" | "approved" | "rejected";
  /** Plan editable (D-89): presente cuando tool_confirmation trae payload.plan. */
  plan?: Record<string, unknown> | null;
}

export interface AgentStreamState {
  // ── Estado ────────────────────────────────────────────────────────────────────
  connected: boolean;
  /** Timeline del cockpit (shape existente de OperationsStream — sin reformar). */
  entries: StreamEntry[];
  /** Burbujas del drawer (shape existente de AgentView — sin reformar). */
  messages: ChatMessage[];
  agentStates: AgentStates;
  activeRuns: Record<string, ActiveRun>;
  /** "default" hasta que el plan 07 lo cambie por sesiones reales (D-122/D-123). */
  sessionId: string;
  pendingConfirmation: PendingConfirmation | null;
  activeTool: string | null;
  activeAgent: string | null;
  /** Veredictos por run_id — gating de recommend_candidate (D-79). */
  verdicts: Record<string, AgentVerdict>;
  sessionMode: "production" | "research";
  isStreaming: boolean;

  // ── Acciones ──────────────────────────────────────────────────────────────────
  connect: () => void;
  disconnect: () => void;
  sendMessage: (content: string, opts?: SendMessageOptions) => void;
  sendConfirmation: (id: string, approved: boolean, payload?: Record<string, unknown>) => void;
  setSessionId: (id: string) => void;
  clear: () => void;
}

const INITIAL = {
  connected: false,
  entries: [] as StreamEntry[],
  messages: [] as ChatMessage[],
  agentStates: {} as AgentStates,
  activeRuns: {} as Record<string, ActiveRun>,
  sessionId: "default",
  pendingConfirmation: null as PendingConfirmation | null,
  activeTool: null as string | null,
  activeAgent: null as string | null,
  verdicts: {} as Record<string, AgentVerdict>,
  sessionMode: "production" as const,
  isStreaming: false,
};

export const useAgentStream = create<AgentStreamState>((set, get) => ({
  ...INITIAL,

  // ── Conexión ÚNICA e idempotente ────────────────────────────────────────────
  // Dos sockets duplicarían cada evento (incluidos los run_progress del poller,
  // que el stream actualiza in place por run_id). El guard es la corrección AG-10:
  // el primer consumidor que monte abre el socket; los demás son no-ops.
  connect: () => {
    if (socket) return;
    socket = createAgentWebSocket(
      (event) => reduce(set, get, event),
      (connected) => set({ connected }),
    );
  },

  // Sólo para teardown explícito. Las vistas NO lo llaman en su cleanup: el stream
  // debe sobrevivir a la navegación (es el punto de D-128).
  disconnect: () => {
    socket?.close();
    socket = null;
    set({ connected: false });
  },

  sendMessage: (content, opts) => {
    const text = content.trim();
    if (!text) return;
    const { sessionId, messages } = get();
    const userMsg: ChatMessage = {
      id: nanoid(),
      role: "user",
      content: text,
      timestamp: Date.now(),
    };
    set((s) => ({
      // El turno del usuario aterriza en las DOS superficies del mismo stream.
      entries: [...s.entries, { kind: "text", id: nanoid(), agent: "usuario", content: text }],
      messages: [...s.messages, userMsg],
      isStreaming: true,
    }));
    socket?.send(text, messages, { session_id: sessionId, ...opts });
  },

  sendConfirmation: (id, approved, payload) => {
    // El session_id viaja SIEMPRE: sin él el resume reanuda la tool pausada en la
    // sesión equivocada (Pitfall 8).
    socket?.sendConfirmation(id, approved, payload, get().sessionId);
    set((s) => ({
      isStreaming: approved ? true : s.isStreaming, // aprobado → la tool reanuda
      entries: s.entries.map((e) => {
        if (e.kind === "plan_confirm" && e.confirmId === id) {
          return { ...e, status: approved ? ("confirmed" as const) : ("rejected" as const) };
        }
        if (e.kind === "hitl" && e.confirmId === id) {
          return { ...e, status: approved ? ("approved" as const) : ("rejected" as const) };
        }
        return e;
      }),
      pendingConfirmation:
        s.pendingConfirmation && s.pendingConfirmation.id === id
          ? { ...s.pendingConfirmation, status: approved ? ("approved" as const) : ("rejected" as const) }
          : s.pendingConfirmation,
    }));
  },

  // Cambiar de sesión NO reconecta el WS: mismo socket, distinto session_id.
  setSessionId: (id) => set({ sessionId: id }),

  clear: () =>
    set({
      entries: [],
      messages: [],
      agentStates: {},
      activeRuns: {},
      pendingConfirmation: null,
      activeTool: null,
      activeAgent: null,
      verdicts: {},
      isStreaming: false,
    }),
}));

// ── Reductor ÚNICO ──────────────────────────────────────────────────────────────
// Es la lógica que hasta 05.1 vivía DUPLICADA en AgentPage.handleEvent (timeline
// `entries`) y AgentView.handleEvent (burbujas `messages`), movida tal cual: mismo
// mapeo por event.type, misma atribución por event.agent (04-06), mismos shapes.
// Un solo socket ⇒ un solo consumidor de eventos ⇒ los efectos de borde (dot del
// navbar D-88, canvas) se emiten aquí, una vez.

type SetState = (
  partial:
    | Partial<AgentStreamState>
    | ((state: AgentStreamState) => Partial<AgentStreamState>),
) => void;

function reduce(set: SetState, get: () => AgentStreamState, event: AgentEvent): void {
  const agent = event.agent ?? AGENT_FALLBACK;

  switch (event.type) {
    case "text_chunk": {
      dispatchAgentEvent("activity", { kind: "streaming" }); // dot del navbar (D-88)
      set((s) => {
        // entries (cockpit): acumular SOLO si la última entrada es texto del mismo agente
        const lastEntry = s.entries[s.entries.length - 1];
        const entries: StreamEntry[] =
          lastEntry && lastEntry.kind === "text" && lastEntry.agent === agent
            ? [
                ...s.entries.slice(0, -1),
                { ...lastEntry, content: lastEntry.content + (event.content ?? "") },
              ]
            : [...s.entries, { kind: "text", id: nanoid(), agent, content: event.content ?? "" }];

        // messages (drawer): acumular sobre la burbuja en streaming
        const lastMsg = s.messages[s.messages.length - 1];
        const messages: ChatMessage[] =
          lastMsg?.role === "assistant" && lastMsg.id === "streaming"
            ? [
                ...s.messages.slice(0, -1),
                { ...lastMsg, content: lastMsg.content + (event.content ?? "") },
              ]
            : [
                ...s.messages,
                {
                  id: "streaming",
                  role: "assistant",
                  content: event.content ?? "",
                  toolCalls: [],
                  timestamp: Date.now(),
                },
              ];

        return { entries, messages, activeAgent: agent };
      });
      break;
    }

    case "tool_start": {
      dispatchAgentEvent("activity", { kind: "streaming" }); // dot del navbar (D-88)
      const tool = event.tool ?? "unknown";
      const newTc: ToolCallDisplay = {
        id: nanoid(),
        tool,
        input: event.input ?? {},
        output: "",
        status: "running",
      };
      set((s) => {
        const lastMsg = s.messages[s.messages.length - 1];
        const messages: ChatMessage[] =
          lastMsg?.role === "assistant"
            ? [
                ...s.messages.slice(0, -1),
                { ...lastMsg, toolCalls: [...(lastMsg.toolCalls ?? []), newTc] },
              ]
            : [
                ...s.messages,
                {
                  id: "streaming",
                  role: "assistant",
                  content: "",
                  toolCalls: [newTc],
                  timestamp: Date.now(),
                },
              ];
        return {
          agentStates: { ...s.agentStates, [agent]: "running" },
          entries: [
            ...s.entries,
            {
              kind: "tool",
              id: nanoid(),
              agent,
              tool,
              input: event.input ?? {},
              output: "",
              status: "running",
              ts: Date.now(),
            },
          ],
          messages,
          activeTool: tool,
          activeAgent: agent,
        };
      });
      break;
    }

    case "tool_end": {
      // Efecto de borde del canvas (Pipeline/Neural/Data). Antes vivía sólo en el
      // drawer; con un único consumidor de eventos se emite aquí una sola vez.
      dispatchCanvasEvent(event.tool ?? "", event.input ?? {}, event.output ?? "");
      set((s) => {
        // entries: cerrar la última tool-call running que coincida por nombre
        const entries = [...s.entries];
        for (let i = entries.length - 1; i >= 0; i--) {
          const e = entries[i];
          if (e.kind === "tool" && e.tool === event.tool && e.status === "running") {
            entries[i] = { ...e, output: event.output ?? "", status: "done" };
            break;
          }
        }

        const lastMsg = s.messages[s.messages.length - 1];
        const messages: ChatMessage[] =
          lastMsg?.role === "assistant"
            ? [
                ...s.messages.slice(0, -1),
                {
                  ...lastMsg,
                  toolCalls: (lastMsg.toolCalls ?? []).map((tc) =>
                    tc.tool === event.tool && tc.status === "running"
                      ? { ...tc, output: event.output ?? "", status: "done" as const }
                      : tc,
                  ),
                },
              ]
            : s.messages;

        return { entries, messages, activeTool: null };
      });
      break;
    }

    case "tool_confirmation": {
      dispatchAgentEvent("activity", { kind: "confirmation" }); // dot del navbar (D-88)
      if (!event.id && !event.tool) break;
      const confirmId = event.id ?? nanoid();
      const planPayload =
        event.payload && typeof event.payload.plan === "object" && event.payload.plan !== null
          ? (event.payload.plan as Record<string, unknown>)
          : null;
      const tool = event.tool ?? "acción";
      const hint = event.hint ?? "Esta acción requiere tu confirmación.";
      set((s) => ({
        // El agente emisor queda esperando decisión HITL.
        agentStates: { ...s.agentStates, [agent]: "awaiting" as AgentDisplayState },
        entries: [
          ...s.entries,
          planPayload
            ? {
                // tool_confirmation CON payload.plan → artefacto tipado editable (D-89).
                kind: "plan_confirm",
                id: nanoid(),
                confirmId,
                plan: planPayload,
                status: "pending",
                ts: Date.now(),
              }
            : {
                // sin payload.plan → HITL por clase de consecuencia (D-93).
                kind: "hitl",
                id: nanoid(),
                confirmId,
                tool,
                hint,
                status: "pending",
                ts: Date.now(),
              },
        ],
        pendingConfirmation: { id: confirmId, tool, hint, status: "pending", plan: planPayload },
        isStreaming: false,
      }));
      break;
    }

    case "agent_transfer": {
      set((s) => ({
        entries: [
          ...s.entries,
          {
            kind: "transfer",
            id: nanoid(),
            from: event.from ?? AGENT_FALLBACK,
            to: event.to ?? "design_copilot",
            ts: Date.now(),
          },
        ],
      }));
      break;
    }

    case "agent_state": {
      if (event.agent && event.state) {
        const mapped: AgentDisplayState = event.state === "blocked" ? "blocked" : event.state;
        set((s) => ({ agentStates: { ...s.agentStates, [event.agent as string]: mapped } }));
      }
      break;
    }

    case "verdict": {
      if (event.verdict) {
        const v = event.verdict;
        set((s) => ({
          // Registrar por run_id para el gating de recommend_candidate (D-79).
          verdicts: { ...s.verdicts, [v.run_id]: v },
          entries: [...s.entries, { kind: "verdict", id: nanoid(), verdict: v, ts: Date.now() }],
        }));
      }
      break;
    }

    case "session_mode": {
      if (event.mode) set({ sessionMode: event.mode });
      break;
    }

    case "run_progress": {
      // Estado de corridas en curso (el render del stream lo cablea el plan 13).
      // Se descarta del set activo al llegar a estado terminal: sin esto el poller
      // dejaría corridas muertas colgadas en el mini-panel.
      if (!event.run_id) break;
      const runId = event.run_id;
      const status = event.status ?? "running";
      const terminal = status === "done" || status === "failed" || status === "stopped";
      set((s) => {
        const activeRuns = { ...s.activeRuns };
        if (terminal) {
          delete activeRuns[runId];
        } else {
          activeRuns[runId] = { run_id: runId, status, progress: event.progress ?? {} };
        }
        return { activeRuns };
      });
      break;
    }

    case "done": {
      dispatchAgentEvent("activity", { kind: "idle" }); // apaga el dot del navbar (D-88)
      set((s) => {
        // Todos los agentes en running vuelven a idle al cerrar el turno.
        const agentStates: AgentStates = {};
        for (const [name, st] of Object.entries(s.agentStates)) {
          agentStates[name] = st === "running" ? "idle" : st;
        }
        // La burbuja en streaming del drawer se sella con un id definitivo.
        const lastMsg = s.messages[s.messages.length - 1];
        const messages =
          lastMsg?.id === "streaming"
            ? [...s.messages.slice(0, -1), { ...lastMsg, id: nanoid() }]
            : s.messages;
        return {
          agentStates,
          messages,
          isStreaming: false,
          activeTool: null,
          // Turno cerrado → se limpia la confirmación ya resuelta.
          pendingConfirmation:
            s.pendingConfirmation && s.pendingConfirmation.status !== "pending"
              ? null
              : s.pendingConfirmation,
        };
      });
      break;
    }

    case "error": {
      dispatchAgentEvent("activity", { kind: "idle" }); // apaga el dot del navbar (D-88)
      set((s) => ({
        entries: [
          ...s.entries,
          {
            kind: "error",
            id: nanoid(),
            tool: event.tool,
            message: event.content ?? "error desconocido",
            ts: Date.now(),
          },
        ],
        messages: [
          ...s.messages,
          {
            id: nanoid(),
            role: "assistant",
            content: `Error: ${event.content ?? "Unknown error"}`,
            timestamp: Date.now(),
          },
        ],
        isStreaming: false,
        activeTool: null,
      }));
      break;
    }

    default:
      // Tipo desconocido → no-op (extensión aditiva, Pitfall 9).
      break;
  }
}
