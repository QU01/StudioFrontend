import { create } from "zustand";
import {
  createAgentWebSocket,
  getAgentSession,
  type AgentEvent,
  type AgentVerdict,
  type AgentWebSocket,
  type AttachmentRef,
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

/**
 * Autor con el que ADK marca los eventos del USUARIO en la sesión persistida
 * (verificado en `adk_agent._first_user_text`: `event.author != "user"` → se salta).
 * El historial de D-123 los incluye; el WS en vivo no los reemite.
 */
const USER_AUTHOR = "user";
/** Clave del usuario en las DOS proyecciones (la que ya usan AgentLabel y sendMessage). */
const USER_AGENT = "usuario";

/**
 * Estados que CIERRAN una corrida. Espejo exacto de `_TERMINAL_STATUSES` del poller
 * (`backend/app/services/run_progress.py`): tras uno de ellos el backend emite una
 * última vez y OLVIDA el run — no llegará otro `run_progress` para ese id.
 *
 * Se exporta para que el render del stream y el mini-panel lean la MISMA lista que
 * el reductor. Con la condición copiada a mano en cada consumidor, un estado nuevo
 * en el backend dejaría la entrada "en curso" para siempre en una superficie y
 * terminada en otra — la misma corrida contando dos historias distintas.
 */
export const TERMINAL_RUN_STATUSES: ReadonlySet<string> = new Set([
  "done",
  "failed",
  "stopped",
]);

/** Snapshot de una corrida en curso — alimentado por `run_progress` (bloque C). */
export interface ActiveRun {
  run_id: string;
  status: string;
  progress: Record<string, unknown>;
}

/**
 * Adjunto del turno EN CURSO (D-118), desde que el usuario lo suelta hasta que el
 * turno se envía.
 *
 * Vive en el STORE y no en el componente a propósito: `AttachmentBar` se monta en
 * las DOS superficies del agente (cockpit y drawer) y las dos leen este mismo
 * estado. Con estado local, adjuntar en el cockpit y enviar desde el drawer
 * mandaría el turno SIN los ficheros — el calco exacto del bug de AG-10 que 05.1-07
 * cerró para las sesiones.
 */
export interface PendingAttachment {
  /** Clave estable de React ANTES de que el backend asigne el id real. */
  localId: string;
  /** Nombre ORIGINAL que el usuario ve (dato NO confiable — se renderiza escapado). */
  filename: string;
  size: number;
  /** MIME efectivo resuelto por extensión, igual que el backend (05.1-06). */
  mime: string;
  status: "uploading" | "ready" | "error";
  /** Presente sólo con `status === "ready"`: es lo que hace citable al adjunto. */
  ref: AttachmentRef | null;
  /** Motivo del fallo, con el copy del UI-SPEC. Presente sólo con `status === "error"`. */
  error: string | null;
  /** El fichero original — lo necesita "Reintentar" sin volver a pedirlo al usuario. */
  file: File;
}

/** Confirmación HITL pendiente (shape del drawer, conservado verbatim). */
export interface PendingConfirmation {
  id: string;
  tool: string;
  hint: string;
  status: "pending" | "approved" | "rejected";
  /** Plan editable (D-89): presente cuando tool_confirmation trae payload.plan. */
  plan?: Record<string, unknown> | null;
  /**
   * Payload crudo del tool_confirmation, tal cual llega del backend. `plan` es su
   * caso especial (D-89); `run_workspace_command` (05.1-09) usa el resto de claves
   * —`command`/`cwd`/`files`/`diff_since_last_approval`/`first_execution`— para
   * pintar el ÚNICO control del camino de comandos (D-115/D-117). El store lo pasa
   * ENTERO en vez de extraer campos: quedarse sólo con lo que hoy se entiende es lo
   * que dejaba el fichero a ejecutar fuera de la card.
   */
  payload?: Record<string, unknown>;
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
  /** Chat activo (D-122/D-123). Lo conmuta `switchSession` desde el SessionPicker. */
  sessionId: string;
  /** El historial del chat activo se está cargando (skeleton del transcript). */
  loadingSession: boolean;
  /** Adjuntos del turno en curso (D-118) — los ids listos viajan en el envío. */
  pendingAttachments: PendingAttachment[];
  // ── Proveedor/modelo activos (D-119/D-125) ──────────────────────────────────
  // Los publica el ProviderIndicator desde la MISMA respuesta de `fetchModelCatalog`
  // que llena su selector: una sola fuente, un solo fetch. El plan 11 (adjuntos) lee
  // la capacidad de AQUÍ en vez de sondear el catálogo por su cuenta.
  activeProvider: string | null;
  activeModelId: string | null;
  /**
   * Capacidad de visión del modelo activo, TRI-ESTADO (D-119, y el backend lo blindó
   * con tests en 05.1-05):
   *   `true`  → adjuntar imágenes
   *   `false` → bloquear
   *   `null`  → DESCONOCIDA (proveedor sin metadata) → permitir CON AVISO
   * Colapsar `null` a `false` reintroduce el claim deshonesto que RQ-G-3 prohíbe:
   * "no soporta imágenes" y "no sé si las soporta" no son la misma frase.
   */
  activeVision: boolean | null;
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
  /** Alterna de chat y re-proyecta su historial. NO reconecta el WS (AG-10). */
  switchSession: (id: string) => Promise<void>;
  // ── Adjuntos del turno (D-118) — los maneja AttachmentBar desde las 2 superficies ──
  addPendingAttachment: (attachment: PendingAttachment) => void;
  updatePendingAttachment: (localId: string, patch: Partial<PendingAttachment>) => void;
  removePendingAttachment: (localId: string) => void;
  /** Publica proveedor/modelo/visión activos desde el catálogo real (D-119). */
  setActiveModel: (
    provider: string | null,
    modelId: string | null,
    vision: boolean | null,
  ) => void;
  clear: () => void;
}

const INITIAL = {
  connected: false,
  entries: [] as StreamEntry[],
  messages: [] as ChatMessage[],
  agentStates: {} as AgentStates,
  activeRuns: {} as Record<string, ActiveRun>,
  sessionId: "default",
  loadingSession: false,
  pendingAttachments: [] as PendingAttachment[],
  activeProvider: null as string | null,
  activeModelId: null as string | null,
  activeVision: null as boolean | null,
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
    const { sessionId, messages, pendingAttachments } = get();
    // Sólo viajan los adjuntos que el backend YA registró: un `ref` es la prueba de
    // que el fichero está en el workspace y tiene id citable. Las dos superficies
    // impiden enviar mientras haya alguno subiendo, así que aquí no se pierde nada
    // en silencio (los `error` sí se descartan: el usuario los vio en rojo y envió).
    const listos = pendingAttachments.filter((a) => a.status === "ready" && a.ref);
    const refs = listos.map((a) => a.ref as AttachmentRef);
    const userMsg: ChatMessage = {
      id: nanoid(),
      role: "user",
      content: text,
      timestamp: Date.now(),
    };
    const opciones: SendMessageOptions = { session_id: sessionId, ...opts };
    // `attachment_ids` sólo viaja si hay adjuntos (extensión aditiva, Pitfall 9):
    // sin ellos el JSON del WS es bit-idéntico al de antes de esta fase.
    if (refs.length > 0) opciones.attachment_ids = refs.map((r) => r.id);
    set((s) => ({
      // El turno del usuario aterriza en las DOS superficies del mismo stream, y se
      // lleva sus adjuntos: en el timeline son artefactos citables, no ficheros
      // anónimos (D-118).
      entries: [
        ...s.entries,
        {
          kind: "text",
          id: nanoid(),
          agent: "usuario",
          content: text,
          ...(refs.length > 0 ? { attachments: refs } : {}),
        },
      ],
      messages: [...s.messages, userMsg],
      isStreaming: true,
      // Turno enviado → la barra se vacía (los ficheros ya viven en el workspace).
      pendingAttachments: [],
    }));
    socket?.send(text, messages, opciones);
  },

  // ── Adjuntos del turno (D-118) ──────────────────────────────────────────────
  addPendingAttachment: (attachment) =>
    set((s) => ({ pendingAttachments: [...s.pendingAttachments, attachment] })),

  updatePendingAttachment: (localId, patch) =>
    set((s) => ({
      pendingAttachments: s.pendingAttachments.map((a) =>
        a.localId === localId ? { ...a, ...patch } : a,
      ),
    })),

  removePendingAttachment: (localId) =>
    set((s) => ({ pendingAttachments: s.pendingAttachments.filter((a) => a.localId !== localId) })),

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

  // ── Alternar de chat (D-122/D-123) ──────────────────────────────────────────
  // Ni una línea de esta acción toca `socket`: el WS es el MISMO, sólo cambia el
  // session_id que viaja en cada send (AG-10 sigue siendo un hecho, no una promesa).
  //
  // El historial se re-proyecta con el reductor de abajo en modo REPLAY. Es el mismo
  // razonamiento que llevó al backend a `_adapt_event(track_calls=False)` (05.1-04):
  // reproyectar un chat viejo JAMÁS debe mutar estado vivo. Aquí los efectos de borde
  // son otros —el dot del navbar (D-88) y el puente de canvas— pero el peligro es
  // idéntico: sin el guard, abrir un chat de la semana pasada dispararía sus tool_end
  // y le cambiaría la vista al ingeniero a Neural sin que él pidiera nada.
  switchSession: async (id) => {
    if (!id || get().sessionId === id) return;
    get().clear();
    set({ sessionId: id, loadingSession: true });

    const history = await getAgentSession(id);

    // El usuario pudo alternar otra vez mientras el fetch volaba: sin este guard el
    // historial viejo aterrizaría encima del chat nuevo (la última respuesta en llegar
    // gana, no la última pedida).
    if (get().sessionId !== id) return;

    // getAgentSession degrada a null por contrato (404, red, JSON inválido): un chat
    // sin historial legible se abre VACÍO, no rompe el cockpit.
    if (history) {
      for (const raw of history.entries) {
        if (isAgentEvent(raw)) reduce(set, get, raw, true);
      }
    }
    // El historial no tiene por qué cerrar con `done` (`_adapt_event` no lo emite: lo
    // añade `stream_events` al cerrar el turno). Sin sellar aquí, el input quedaría
    // bloqueado en "enviando" por un turno que terminó hace días.
    set({ loadingSession: false, isStreaming: false, activeTool: null });
  },

  setActiveModel: (provider, modelId, vision) =>
    set({ activeProvider: provider, activeModelId: modelId, activeVision: vision }),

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
      // Los adjuntos pendientes MUEREN con el chat que los subió. `clear()` lo llama
      // `switchSession`, y un adjunto vive en el workspace de SU sesión: arrastrarlo
      // al chat siguiente mandaría ids que el backend aísla por sesión (T-05.1-21) y
      // descarta — el agente no vería los ficheros y el usuario no sabría por qué.
      pendingAttachments: [],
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

/** Un elemento del historial es un evento si trae `type` string (contrato D-123). */
function isAgentEvent(x: unknown): x is AgentEvent {
  return typeof x === "object" && x !== null && typeof (x as { type?: unknown }).type === "string";
}

/**
 * `replay = true` → MODO LECTURA: se re-proyecta el historial de un chat, no llega
 * nada en vivo. Misma proyección, sin efectos de borde ni estado vivo resucitado
 * (el análogo exacto de `_adapt_event(track_calls=False)` del backend, 05.1-04).
 */
function reduce(
  set: SetState,
  get: () => AgentStreamState,
  event: AgentEvent,
  replay = false,
): void {
  const agent = event.agent ?? AGENT_FALLBACK;

  switch (event.type) {
    case "text_chunk": {
      // Los turnos del USUARIO viven en la sesión persistida y `_adapt_event` los
      // proyecta igual que los del agente, con `agent: "user"` (ADK). Sin este ramal
      // aterrizarían como burbuja del ASISTENTE y con la etiqueta electric de un
      // agente: al reabrir un chat, el ingeniero leería sus propias palabras como si
      // las hubiera dicho QUO. En vivo no ocurre (el WS no reemite el turno del
      // usuario), sólo al releer historial.
      if (agent === USER_AUTHOR) {
        const texto = event.content ?? "";
        set((s) => ({
          entries: [...s.entries, { kind: "text", id: nanoid(), agent: USER_AGENT, content: texto }],
          messages: [...s.messages, { id: nanoid(), role: "user", content: texto, timestamp: Date.now() }],
        }));
        break;
      }
      if (!replay) dispatchAgentEvent("activity", { kind: "streaming" }); // dot del navbar (D-88)
      set((s) => {
        // entries (cockpit): acumular SOLO si la última entrada es texto del mismo agente
        const lastEntry = s.entries[s.entries.length - 1];
        const entries: StreamEntry[] =
          lastEntry && lastEntry.kind === "text" && lastEntry.agent === agent
            ? [
                ...s.entries.slice(0, -1),
                {
                  ...lastEntry,
                  content: lastEntry.content + (event.content ?? ""),
                  // El modelo del bloque lo fija el PRIMER chunk y no se reescribe: el
                  // backend lo resuelve una vez por turno (05.1-10) justamente para que
                  // un cambio a mitad de respuesta no reatribuya media respuesta. Si un
                  // chunk llegara sin él, tampoco se borra el que ya se sabía.
                  modelId: lastEntry.modelId ?? event.model_id,
                },
              ]
            : [
                ...s.entries,
                {
                  kind: "text",
                  id: nanoid(),
                  agent,
                  content: event.content ?? "",
                  // D-125: cada turno declara con qué se generó. Opcional a propósito —
                  // el historial NO lo trae (05.1-10), y sin dato no se pinta badge.
                  modelId: event.model_id,
                },
              ];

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

    case "thinking": {
      // Razonamiento del modelo (thought parts de ADK). Entrada SEPARADA del texto (04-10
      // probó que mezclarlo rompe el markdown): se acumula por agente en UNA entrada plegable
      // y NO va al drawer (messages) ni se concatena a la respuesta. Los chunks consecutivos
      // del mismo agente se funden, igual que el text_chunk.
      if (!replay) dispatchAgentEvent("activity", { kind: "streaming" });
      set((s) => {
        const lastEntry = s.entries[s.entries.length - 1];
        const entries: StreamEntry[] =
          lastEntry && lastEntry.kind === "thinking" && lastEntry.agent === agent
            ? [
                ...s.entries.slice(0, -1),
                { ...lastEntry, content: lastEntry.content + (event.content ?? "") },
              ]
            : [
                ...s.entries,
                {
                  kind: "thinking",
                  id: nanoid(),
                  agent,
                  content: event.content ?? "",
                  ts: Date.now(),
                },
              ];
        return { entries, activeAgent: agent };
      });
      break;
    }

    case "tool_start": {
      if (!replay) dispatchAgentEvent("activity", { kind: "streaming" }); // dot del navbar (D-88)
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
      // En REPLAY se suprime: releer un chat no puede repintar los canvases del
      // ingeniero con el resultado de una tool que corrió hace días.
      if (!replay) dispatchCanvasEvent(event.tool ?? "", event.input ?? {}, event.output ?? "");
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
      // En REPLAY se descarta ENTERO, y es deliberado: el backend proyecta el historial
      // con `track_calls=False`, así que esas confirmaciones NO están registradas como
      // pendientes en `_pending_confirmations` — no son reanudables. Pintar su card con
      // los botones vivos ofrecería al ingeniero un "Aprobar" que no puede funcionar.
      // La union StreamEntry no tiene hoy un estado "histórico/caducado" con el que
      // renderizarla honestamente: registrado en deferred-items para el plan 13, dueño
      // del render del stream.
      if (replay) break;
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
                // El payload viaja ÍNTEGRO hasta la card. `run_workspace_command`
                // (05.1-09) manda aquí el fichero completo que se va a ejecutar y el
                // diff desde la última aprobación: si el store se los come, la HitlCard
                // sólo puede enseñar el hint —una línea de texto— y el humano aprueba
                // sin ver el material. Tras D-117 no hay nada detrás de ese diálogo.
                payload: event.payload,
                ts: Date.now(),
              },
        ],
        pendingConfirmation: {
          id: confirmId,
          tool,
          hint,
          status: "pending",
          plan: planPayload,
          payload: event.payload,
        },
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
      // Estado de corridas en curso + SU ENTRADA en el timeline (SC-3, plan 13).
      // Se descarta del set activo al llegar a estado terminal: sin esto el poller
      // dejaría corridas muertas colgadas en el mini-panel.
      // En REPLAY se descarta: `activeRuns` es estado VIVO cuya verdad es el
      // RunRegistry, no el historial. Un `run_progress: running` de la semana pasada
      // resucitaría como corrida activa en el mini-panel una corrida ya muerta; el
      // poller reemite en vivo las que de verdad siguen corriendo.
      if (replay) break;
      if (!event.run_id) break;
      const runId = event.run_id;
      const status = event.status ?? "running";
      const terminal = TERMINAL_RUN_STATUSES.has(status);
      // El poller construye el evento con `snap.get("progress")`, que puede ser
      // `None` → `undefined` aquí. `{}` es el vacío honesto: el render decide qué
      // se puede decir con él, y NO inventa un contador (RQ-G-3).
      const progress = event.progress ?? {};
      set((s) => {
        const activeRuns = { ...s.activeRuns };
        if (terminal) {
          delete activeRuns[runId];
        } else {
          activeRuns[runId] = { run_id: runId, status, progress };
        }

        // ── UPDATE IN PLACE por run_id — el corazón del bloque C ────────────────
        // El poller emite cada ~2 s durante corridas de ~30 min (NFR-4): un `push`
        // incondicional metería ~900 filas por corrida y ahogaría el timeline
        // (T-05.1-39). Se busca la entrada de ESTE run_id y se actualiza; sólo si
        // no existe se añade UNA. Búsqueda desde el final (la corrida viva es lo
        // más reciente), igual que hace `tool_end` en este mismo reductor.
        const entries = [...s.entries];
        let encontrada = false;
        for (let i = entries.length - 1; i >= 0; i--) {
          const e = entries[i];
          if (e.kind === "run_progress" && e.runId === runId) {
            entries[i] = { ...e, status, progress, ts: Date.now() };
            encontrada = true;
            break;
          }
        }
        if (!encontrada) {
          entries.push({
            kind: "run_progress",
            id: nanoid(),
            runId,
            status,
            progress,
            ts: Date.now(),
          });
        }

        return { activeRuns, entries };
      });
      break;
    }

    case "done": {
      if (!replay) dispatchAgentEvent("activity", { kind: "idle" }); // apaga el dot del navbar (D-88)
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
      if (!replay) dispatchAgentEvent("activity", { kind: "idle" }); // apaga el dot del navbar (D-88)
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
