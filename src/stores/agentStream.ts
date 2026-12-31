import { create } from "zustand";
import {
  createAgentSession,
  createAgentWebSocket,
  getAgentSession,
  hasActiveChatService,
  type AgentEvent,
  type SessionHistory,
  type AgentVerdict,
  type AgentWebSocket,
  type AttachmentRef,
  type ChatMessage,
  type SendMessageOptions,
  type ToolCallDisplay,
} from "@/lib/agent-api";
import {
  applyTaskUpdate,
  isTaskSnapshot,
  listSessionTasks,
  notifyAutoModeSetting,
  putSessionSettings,
  seedTasks,
  TERMINAL_TASK_STATUSES,
  type TaskSnapshot,
} from "@/lib/agentTasks";
import {
  applyConfirmationUpdate,
  formatRemaining,
  isConfirmationStatus,
  listSessionConfirmations,
  reconcileConfirmations,
  type ConfirmationState,
} from "@/lib/pendingConfirmations";
import {
  applyDocumentsUpdate,
  insertDocumentsRequest,
  listDocumentRequests,
  parseDocumentRequest,
  reconcileDocumentRequests,
  syncDocsTaskEnded,
  type DocumentRequest,
} from "@/lib/documentRequests";
import {
  REMINDER_BEFORE_MS,
  attentionOrigin,
  clearAttention,
  goToCardWhenReady,
  notifyAttention,
  onAttentionClick,
  scheduleAttentionReminder,
} from "@/lib/attention";
import { readStoredLocale, translate } from "@/lib/i18n";
import { getAccessToken, getAuthGeneration, subscribeAuthGeneration } from "@/lib/auth";
import type { PipelineTurnTarget } from "@/lib/pipeline/contracts";
import { getAgentTarget } from "@/stores/pipeline";
import { useAgentSessions } from "@/stores/agentSessions";
import { agentSwitchView, dispatchAgentEvent } from "@/lib/agent-events";
import { dispatchCanvasEvent } from "@/lib/agent-canvas-bridge";
import { applySubagentEvent } from "@/lib/subagentEvents";
import { descartarYaVistos, esAvisoInterno, esperaReconexion, fusionarEntradas, type Lectura } from "@/lib/chatResync";
import { getDesignRun } from "@/lib/designers";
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

/**
 * Creación de sesión EN VUELO (D-163). Dos disparos casi simultáneos (adjuntar y enviar,
 * o las dos superficies) comparten la misma promesa: sin esto se crearían dos chats y el
 * adjunto quedaría en el workspace de uno mientras el turno sale por el otro.
 */
let creandoSesion: Promise<string | null> | null = null;

/**
 * Contador de selecciones de chat: sube cada vez que el usuario cambia o reinicia el chat activo
 * (`setSessionId`, `switchSession`, `clear`) y NO cuando `ensureSession` adopta el chat recién
 * creado. Un envío que esperaba su sesión compara el valor capturado al escribir: si cambió, el
 * usuario eligió otro chat y el mensaje no debe aterrizar en él.
 */
let seleccionChat = 0;

/**
 * Volver a un chat con un turno en curso. Los eventos en vivo de ese chat que llegan mientras
 * `switchSession` lee su historial se guardan aquí (pintarlos antes del historial los dejaría
 * encima y luego duplicados); al terminar se aplican los que no venían ya en `live_turn`.
 */
let eventosDuranteCarga: AgentEvent[] = [];

/**
 * `turn_seq` desde el que un evento en vivo del turno reabierto es nuevo: los anteriores ya se
 * pintaron desde `live_turn` (o desde el historial, con ADK). Vale sólo para ese turno: se
 * olvida con su `done`, al enviar otro mensaje y al cambiar de chat.
 */
let umbralTurno: { sessionId: string; seq: number } | null = null;

/**
 * Chat que se está releyendo tras un corte (`releerChat`); sus eventos en vivo esperan en
 * `eventosDuranteCarga` igual que al abrirlo. `clear()` abandona la relectura.
 */
let releyendo: string | null = null;
/** Llegó otro aviso de hueco durante la relectura: hay que repetirla. */
let releerOtraVez = false;
/** Lecturas fallidas seguidas desde la última reconexión, y cuántas se reintentan. */
let lecturasFallidas = 0;
const MAX_LECTURAS_FALLIDAS = 6;

/** Chats con un turno salido por el socket vigente, y los que lo tenían cuando se cayó. */
const turnosPropios = new Set<string>();
/**
 * El backend corta con la conexión los turnos que nacieron de ella: su `done` ya no llegará, así
 * que no pueden volver a bloquear el compositor aunque aún figuren activos al reconectar.
 */
const turnosCortados = new Set<string>();

/** Generación de login con la que se abrió el socket vigente (null = sin socket). */
let generacionSocket: string | null = null;

/** El oyente de cambio de cuenta se instala una vez con el primer `connect()`. */
let oyenteCuentaInstalado = false;

/**
 * Oyente del clic en la notificación del SO (11-25 · D-187). Se instala UNA vez con el primer
 * `connect()` y sobrevive a `disconnect()`: el puente de Electron es de la ventana, no del socket.
 */
let clicAtencionInstalado = false;

function nanoid(): string {
  return Math.random().toString(36).slice(2, 10);
}

/** Resultado de DOMINIO de una tool (D-219): lo que pasó, no si el transporte terminó. */
export type ToolOutcomeKind = "success" | "failed" | "rejected" | "unknown";

/**
 * Objeto JSON de la salida de una tool: la salida entera o, si trae texto antes, su última línea
 * (las tools de diseño terminan con `{ok, doc_id, run_id, node_ids}`). `null` si no es JSON.
 */
export function parseToolResult(output: string): Record<string, unknown> | null {
  const text = output.trim();
  if (!text) return null;
  const objeto = (raw: string): Record<string, unknown> | null => {
    try {
      const value: unknown = JSON.parse(raw);
      return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };
  if (text.startsWith("{")) {
    const entero = objeto(text);
    if (entero) return entero;
  }
  const ultima = text.split(/\r?\n/).pop()?.trim() ?? "";
  return ultima.startsWith("{") ? objeto(ultima) : null;
}

/** Cabeceras de error de las tools heredadas, que devuelven prosa en vez de JSON. */
const TEXTO_DE_ERROR =
  /^\s*(error\b|traceback\b|training (failed|error)\b|validation error\b|visualization error\b|neural network is invalid\b)/i;

/**
 * Resultado de dominio de una tool a partir de su salida estructurada. `wasRejected`: el humano
 * denegó su tarjeta HITL. Sólo `"success"` puede producir efectos en la UI; `"unknown"` (salida
 * vacía o aprobación pendiente) tampoco los produce.
 */
export function toolOutcome(tool: string, output: string, wasRejected: boolean): ToolOutcomeKind {
  void tool;
  if (wasRejected) return "rejected";
  if (!output.trim()) return "unknown";
  const data = parseToolResult(output);
  if (data) {
    const outcome = typeof data.outcome === "string" ? data.outcome : "";
    if (outcome === "rejected") return "rejected";
    if (outcome === "pending_approval") return "unknown";
    if (data.ok === false || outcome === "failed" || outcome === "conflict") return "failed";
    if (data.ok !== true && ((typeof data.error === "string" && data.error) || data.status === "error")) return "failed";
    return "success";
  }
  return TEXTO_DE_ERROR.test(output) ? "failed" : "success";
}

/** El humano denegó la tarjeta HITL de la tool que acaba de terminar (entradas posteriores a su inicio). */
function tarjetaRechazada(entries: readonly StreamEntry[], tool: string | undefined): boolean {
  if (!tool) return false;
  let inicio = -1;
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e.kind === "tool" && e.tool === tool && e.status === "running") {
      inicio = i;
      break;
    }
  }
  if (inicio < 0) return false;
  return entries.slice(inicio + 1).some((e) => e.kind === "hitl" && e.tool === tool && e.status === "rejected");
}

/**
 * Sella con id definitivo las burbujas que se quedaron en `"streaming"`. Sólo `done` y la
 * cancelación las sellaban; un turno cerrado por `error` o por desconexión dejaba la suya
 * colgada y la siguiente nacía con la MISMA key (React: «two children with the same key»).
 */
function sellarStreaming(messages: ChatMessage[]): ChatMessage[] {
  return messages.some((m) => m.id === "streaming")
    ? messages.map((m) => (m.id === "streaming" ? { ...m, id: nanoid() } : m))
    : messages;
}

const AGENT_FALLBACK = "quo";

const SIN_CHAT = "No se pudo crear el chat. Revisa la conexión con el backend.";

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

/**
 * Confirmación HITL EN PRIMER PLANO (shape del drawer, conservado). Desde 11-22 (D-187, C-16) es
 * SÓLO la `foreground` más reciente —la que tiene la tool del turno esperando—: es la única que
 * bloquea la cola de mensajes. Las de modo `pending` viven en el mapa `confirmations` y en sus
 * entradas del stream, y no bloquean nada. `expired`: el registro la venció sin respuesta.
 */
/** Último estado del objetivo del modo auto experimental (`auto_mode_state`). */
export interface AutoModeLive {
  sessionId: string;
  state: "running" | "finished";
  reason: string | null;
  hours: number | null;
  remainingS: number | null;
  turns: number | null;
  /** epoch ms en que llegó (para descontar el tiempo restante en la UI). */
  at: number;
}

export interface PendingConfirmation {
  id: string;
  tool: string;
  hint: string;
  status: "pending" | "approved" | "rejected" | "expired";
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

/**
 * Mensaje escrito MIENTRAS el agente ejecuta un turno (D-170). El backend sirve un turno
 * por chat, así que el texto espera aquí y sale solo en cuanto el turno actual cierra
 * (`done`/`cancelled`/`error`). Se lleva los adjuntos que estaban listos al encolarlo:
 * los del turno siguiente son otros.
 */
export interface QueuedMessage {
  id: string;
  content: string;
  refs: AttachmentRef[];
  /**
   * Opciones del envío congeladas al escribir el mensaje (`client_message_id`, `pipeline_target`):
   * la cola las reenvía tal cual, sin recapturar el documento abierto al drenar.
   */
  options: Readonly<SendMessageOptions>;
  /** Chat en el que se escribió. Al drenar el activo debe seguir siendo éste. */
  sessionId: string;
  /** Generación de login (cuenta) con la que se escribió. */
  generation: string;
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
  /**
   * Tareas asíncronas del chat activo por `task_id` (ADR 0008, 11-15 · D-184). La entrada
   * `task` del stream sólo apunta aquí: cada `task_update` reemplaza el snapshot y la
   * tarjeta se repinta en sitio. Al reabrir un chat se siembra desde el REST del registro.
   */
  tasks: Record<string, TaskSnapshot>;
  /**
   * Confirmaciones HITL del chat activo por id (11-22 · D-187): origen, modo, creación,
   * caducidad y estado. Admite VARIAS abiertas a la vez; las entradas `hitl`/`plan_confirm` del
   * stream llevan el estado que se pinta y esto lleva los metadatos del marco
   * (`PendingConfirmCard`). Al reabrir un chat se reconcilia con el REST del registro.
   */
  confirmations: Record<string, ConfirmationState>;
  /**
   * Chat activo (D-122/D-123). Lo conmuta `switchSession` desde el SessionPicker.
   * `null` = todavía ninguno (D-163): el primer envío o adjunto lo crea vía
   * `ensureSession`. Antes arrancaba en el literal `"default"`, y ese chat único
   * acumulaba en `agent_workspaces/default/` los adjuntos de TODAS las conversaciones.
   */
  sessionId: string | null;
  /** El historial del chat activo se está cargando (skeleton del transcript). */
  loadingSession: boolean;
  /** Adjuntos del turno en curso (D-118) — los ids listos viajan en el envío. */
  pendingAttachments: PendingAttachment[];
  /** Mensajes en espera mientras hay un turno en curso (D-170). */
  queuedMessages: QueuedMessage[];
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
  /** Modo auto experimental: último `auto_mode_state` recibido (con su chat). */
  autoMode: AutoModeLive | null;
  /**
   * Interruptor «Auto» del compositor en un chat que aún no existe: se guarda como ajuste del
   * chat al crearlo, ANTES de enviar el primer mensaje (`crearChatDelEnvio`).
   */
  autoModeDraft: boolean;
  isStreaming: boolean;

  // ── Acciones ──────────────────────────────────────────────────────────────────
  connect: () => void;
  disconnect: () => void;
  /**
   * Envía el mensaje o, si hay un turno en curso, lo ENCOLA (D-170): sale solo al cerrar
   * el turno. Devuelve `"sent"` o `"queued"`.
   */
  sendMessage: (content: string, opts?: SendMessageOptions) => Promise<"sent" | "queued">;
  removeQueuedMessage: (id: string) => void;
  sendConfirmation: (id: string, approved: boolean, payload?: Record<string, unknown>) => void;
  /** D-167: corta el turno en curso del chat activo. */
  cancelTurn: () => void;
  setSessionId: (id: string | null) => void;
  /** Interruptor «Auto» de un chat nuevo (ver `autoModeDraft`). */
  setAutoModeDraft: (on: boolean) => void;
  /**
   * Garantiza un chat REAL (D-163): devuelve el activo o crea uno en el backend (uuid de
   * ADK — el cliente nunca inventa ids, T-05.1-13). `null` si el backend no responde.
   */
  ensureSession: () => Promise<string | null>;
  /** Alterna de chat y re-proyecta su historial. NO reconecta el WS (AG-10). */
  switchSession: (id: string) => Promise<void>;
  /**
   * Aplica un snapshot de tarea que devolvió una acción REST (cancelar/reanudar) sin esperar
   * al `task_update` del WS. Se ignora si es de otro chat.
   */
  upsertTask: (snapshot: TaskSnapshot) => void;
  /**
   * Solicitud de documentos actualizada que devolvió el backend al subir un PDF enlazado (11-39 ·
   * D-192), sin esperar al `documents_update` del WS. Mismo reductor que el evento.
   */
  applyDocumentRequest: (request: DocumentRequest) => void;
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
  tasks: {} as Record<string, TaskSnapshot>,
  confirmations: {} as Record<string, ConfirmationState>,
  sessionId: null as string | null,
  loadingSession: false,
  pendingAttachments: [] as PendingAttachment[],
  queuedMessages: [] as QueuedMessage[],
  activeProvider: null as string | null,
  activeModelId: null as string | null,
  activeVision: null as boolean | null,
  pendingConfirmation: null as PendingConfirmation | null,
  activeTool: null as string | null,
  activeAgent: null as string | null,
  verdicts: {} as Record<string, AgentVerdict>,
  sessionMode: "production" as const,
  autoMode: null as AutoModeLive | null,
  autoModeDraft: false,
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
    if (!clicAtencionInstalado) {
      clicAtencionInstalado = true;
      onAttentionClick((id) => abrirConfirmacion(get, id));
    }
    if (!oyenteCuentaInstalado) {
      oyenteCuentaInstalado = true;
      subscribeAuthGeneration(() => alCambiarCuenta(set, get));
    }
    generacionSocket = getAuthGeneration();
    let cayo = false;
    socket = createAgentWebSocket(
      (event) => {
        // El título generado puede llegar a mitad de turno: la barra lateral lo pinta ya.
        if (event.type === "session_title") {
          void useAgentSessions.getState().refresh();
          return;
        }
        reduce(set, get, event);
        // El servidor descartó eventos de este chat (cola llena): se relee lo que falte.
        if (event.resync && event.session_id && event.session_id === get().sessionId && !get().loadingSession) {
          void releerChat(set, get, event.session_id);
        }
      },
      // Socket caído → el turno DEJA de estar en curso para esta vista. No es un matiz:
      // `isStreaming` bloquea el compositor, así que un turno que se cortó (el backend se
      // reinició, la red parpadeó) dejaba el chat mudo para siempre esperando un `done`
      // que ya no puede llegar. Lo que se sabe es que no hay canal; se dice y se devuelve
      // el control. Las tool calls en curso se marcan "conexión perdida" en el stream.
      (connected) => {
        set(connected ? { connected } : { connected, isStreaming: false });
        if (!connected) {
          cayo = true;
          for (const id of turnosPropios) turnosCortados.add(id);
          turnosPropios.clear();
          return;
        }
        // Reconexión: lo publicado con el socket caído no llegó ni llegará. Se relee el chat y,
        // con lo que falte ya en pantalla, sale lo que se escribió sin conexión.
        const id = get().sessionId;
        lecturasFallidas = 0;
        if (cayo && id && !get().loadingSession) void releerChat(set, get, id);
        else flushQueue(set, get);
        cayo = false;
      },
    );
  },

  // Sólo para teardown explícito. Las vistas NO lo llaman en su cleanup: el stream
  // debe sobrevivir a la navegación (es el punto de D-128).
  disconnect: () => {
    socket?.close();
    socket = null;
    generacionSocket = null;
    set({ connected: false });
  },

  ensureSession: async () => {
    const actual = get().sessionId;
    if (actual) return actual;
    if (!creandoSesion) {
      const generacion = getAuthGeneration();
      creandoSesion = createAgentSession()
        .then((creada) => {
          // El chat creado para otra cuenta no se adopta: pertenece a la identidad anterior.
          if (getAuthGeneration() !== generacion) return null;
          // Si mientras tanto alguien fijó un chat (SessionPicker), gana ése.
          if (get().sessionId) return get().sessionId;
          if (!creada) return null;
          set({ sessionId: creada.id });
          return creada.id;
        })
        .finally(() => {
          creandoSesion = null;
        });
    }
    return creandoSesion;
  },

  sendMessage: async (content, opts) => {
    const text = content.trim();
    if (!text) return "sent";
    // Sólo viajan los adjuntos que el backend YA registró: un `ref` es la prueba de
    // que el fichero está en el workspace y tiene id citable. Las dos superficies
    // impiden enviar mientras haya alguno subiendo, así que aquí no se pierde nada
    // en silencio (los `error` sí se descartan: el usuario los vio en rojo y envió).
    const listos = get().pendingAttachments.filter((a) => a.status === "ready" && a.ref);
    const refs = listos.map((a) => a.ref as AttachmentRef);
    // Todo lo que identifica el mensaje (destino de pipeline, chat, cuenta, id) se captura AQUÍ,
    // de forma síncrona y antes de cualquier await: lo que cambie después (otro documento, otro
    // chat, otra cuenta) no redirige un mensaje ya escrito.
    const captura = capturarEnvio(get, opts);
    // Chat REAL antes de hablar (D-163). Si no se pudo crear, el turno no sale.
    const chat = captura.chat ?? (await crearChatDelEnvio(set, get, captura.generation));
    if (getAuthGeneration() !== captura.generation) {
      avisarEnvioCancelado(set, "cuenta");
      return "sent";
    }
    if (!chat) return "sent";
    if (get().sessionId !== chat || seleccionChat !== captura.seleccion) {
      avisarEnvioCancelado(set, "chat");
      return "sent";
    }
    const envio: Envio = {
      text,
      refs,
      options: congelar({ ...captura.options, session_id: chat }),
      sessionId: chat,
      generation: captura.generation,
    };
    // Turno en curso → a la cola (D-170). El backend rechaza dos turnos solapados en
    // el mismo chat; en vez de bloquear el compositor, el mensaje espera y sale solo.
    // Los adjuntos listos se van CON él: la barra queda libre para el siguiente.
    // Sin conexión también espera: el socket descartaba el mensaje a los 5 s sin decirlo. Y mientras
    // se lee el chat: lo que llegue entretanto se compara con esa lectura.
    if (get().isStreaming || !get().connected || get().loadingSession || releyendo === chat) {
      set((s) => ({
        queuedMessages: [
          ...s.queuedMessages,
          { id: nanoid(), content: text, refs, options: envio.options, sessionId: chat, generation: envio.generation },
        ],
        pendingAttachments: [],
      }));
      return "queued";
    }
    dispatchMessage(set, get, envio);
    return "sent";
  },

  removeQueuedMessage: (id) =>
    set((s) => ({ queuedMessages: s.queuedMessages.filter((m) => m.id !== id) })),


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

  cancelTurn: () => {
    const { sessionId, isStreaming } = get();
    if (!sessionId || !isStreaming) return;
    socket?.sendCancel(sessionId);
  },

  sendConfirmation: (id, approved, payload) => {
    // Un socket de otra cuenta no responde confirmaciones de la identidad anterior.
    if (generacionSocket !== null && generacionSocket !== getAuthGeneration()) return;
    // Aprobada en primer plano, el resto del turno sale por este socket. Una `pending` no tiene turno.
    const chat = get().sessionId;
    if (chat && approved && get().confirmations[id]?.mode !== "pending") turnosPropios.add(chat);
    // El session_id viaja SIEMPRE: sin él el resume reanuda la tool pausada en la
    // sesión equivocada (Pitfall 8). Si hubo un turno, hay chat (D-163).
    socket?.sendConfirmation(id, approved, payload, get().sessionId ?? undefined);
    // Decidida: fuera su notificación del SO y su recordatorio (D-187).
    clearAttention(id);
    set((s) => ({
      // Aprobado → la tool en primer plano reanuda el turno. Una de modo `pending` (D-187) no
      // tiene turno que reanudar: su resultado llega a QUO en el próximo, y marcar `isStreaming`
      // dejaría el compositor esperando un `done` que no va a llegar.
      isStreaming: approved && s.confirmations[id]?.mode !== "pending" ? true : s.isStreaming,
      confirmations: s.confirmations[id]
        ? { ...s.confirmations, [id]: { ...s.confirmations[id], status: approved ? "approved" : "denied" } }
        : s.confirmations,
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

  setAutoModeDraft: (on) => set({ autoModeDraft: on }),

  // Cambiar de sesión NO reconecta el WS: mismo socket, distinto session_id.
  setSessionId: (id) => {
    seleccionChat++;
    set({ sessionId: id });
  },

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
    // Lo que esperaba en la cola del chat anterior no se envía al nuevo: se descarta con aviso.
    const descartados = get().queuedMessages.length;
    get().clear();
    set({ sessionId: id, loadingSession: true });

    const pedido = Date.now();
    const history = await getAgentSession(id);

    // El usuario pudo alternar otra vez mientras el fetch volaba: sin este guard el
    // historial viejo aterrizaría encima del chat nuevo (la última respuesta en llegar
    // gana, no la última pedida).
    if (get().sessionId !== id) return;

    // getAgentSession degrada a null por contrato (404, red, JSON inválido): un chat
    // sin historial legible se abre VACÍO, no rompe el cockpit.
    const { turnoVivo, vivos } = proyectarHistorial(set, get, id, history);
    if (descartados > 0) avisarEnvioCancelado(set, "chat");

    // El historial no tiene por qué cerrar con `done` (`_adapt_event` no lo emite: lo
    // añade `stream_events` al cerrar el turno). Sin sellar aquí, el input quedaría
    // bloqueado en "enviando" por un turno que terminó hace días. Con un turno vivo, al revés:
    // el compositor se bloquea y el botón de parar aparece hasta su `done`.
    set({ loadingSession: false, isStreaming: turnoVivo, activeTool: null });
    // Desde aquí el backend reenvía a esta conexión los eventos del chat que no nacen de ella.
    socket?.sendWatch(id);
    aplicarEsperados(set, get, id, history ? { vivos, turnoVivo, pedido } : null);

    // Tarjetas de tarea (D-184): se reconstruyen desde el REGISTRO de tareas del backend, no
    // desde el replay del WS — el historial de ADK no las contiene y una tarea sigue viva
    // aunque su turno terminara.
    sincronizarTareas(set, get, id);

    sincronizarDocumentos(set, get, id);
    sincronizarConfirmaciones(set, get, id);
    flushQueue(set, get);
  },

  upsertTask: (snapshot) => {
    if (!isTaskSnapshot(snapshot) || snapshot.session_id !== get().sessionId) return;
    set((s) => withTaskUpdate(s, snapshot));
  },

  applyDocumentRequest: (request) =>
    set((s) => ({ entries: syncDocsTaskEnded(applyDocumentsUpdate(s.entries, request), s.tasks) })),

  setActiveModel: (provider, modelId, vision) =>
    set({ activeProvider: provider, activeModelId: modelId, activeVision: vision }),

  clear: () => {
    seleccionChat++;
    eventosDuranteCarga = [];
    releyendo = null;
    umbralTurno = null;
    set({
      entries: [],
      messages: [],
      agentStates: {},
      activeRuns: {},
      // Las tareas son del chat: al alternar, las del nuevo se siembran desde el REST.
      tasks: {},
      // Igual que las confirmaciones: las del chat nuevo se reconcilian con su registro.
      confirmations: {},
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
      queuedMessages: [],
    });
  },
}));

type SetState = (
  partial:
    | Partial<AgentStreamState>
    | ((state: AgentStreamState) => Partial<AgentStreamState>),
) => void;

/**
 * `task_update` aplicado (11-15) + `taskEnded` de las tarjetas de documentos que pidió esa tarea
 * (11-39): cuando la tarea de origen termina, su `RequestDocsCard` lo dice sin esperar a nada más.
 */
function withTaskUpdate(
  s: AgentStreamState,
  snapshot: TaskSnapshot,
): Pick<AgentStreamState, "entries" | "tasks"> {
  const r = applyTaskUpdate(s.entries, s.tasks, snapshot);
  return { tasks: r.tasks, entries: syncDocsTaskEnded(r.entries as StreamEntry[], r.tasks) };
}

/**
 * Relee las tareas del chat del REGISTRO del backend y las aplica: al abrir el chat y al
 * reconectar el socket. Por promesa, con guard de chat (el usuario pudo cambiar mientras volaba).
 */
function sincronizarTareas(set: SetState, get: () => AgentStreamState, id: string): void {
  void listSessionTasks(id).then((lista) => {
    if (get().sessionId !== id || lista.length === 0) return;
    set((s) => {
      // Un `task_update` en vivo pudo llegar mientras volaba el fetch: gana el más nuevo.
      const frescas = lista.filter((t) => {
        const actual = s.tasks[t.task_id];
        return !actual || actual.updated_at <= t.updated_at;
      });
      const r = seedTasks(s.entries, s.tasks, frescas, id);
      return { ...r, entries: syncDocsTaskEnded(r.entries as StreamEntry[], r.tasks) };
    });
  });
}

/**
 * Documentos pedidos (11-39 · D-192): el replay dejó cada tarjeta con la salida de la tool (todo
 * `pendiente`); el backend dice qué llegó de verdad, y además conoce las solicitudes de tareas en
 * segundo plano, cuyo `tool_end` no está en el historial del chat. Mismo guard.
 */
function sincronizarDocumentos(set: SetState, get: () => AgentStreamState, id: string): void {
  void listDocumentRequests(id).then((requests) => {
    if (get().sessionId !== id || requests.length === 0) return;
    set((s) => ({
      entries: syncDocsTaskEnded(reconcileDocumentRequests(s.entries, requests), s.tasks),
    }));
  });
}

/**
 * Confirmaciones (D-187, S7.3): el replay dejó cada tarjeta del historial en `legacy` (sin
 * botones). El REGISTRO de la sesión dice cuáles siguen vivas: sólo esas recuperan los botones; las
 * decididas o caducadas se colapsan con su estado real, y las ausentes siguen `legacy` — nunca un
 * botón que no puede funcionar (T-11-22-01). Mismo guard de chat.
 */
function sincronizarConfirmaciones(set: SetState, get: () => AgentStreamState, id: string): void {
  void listSessionConfirmations(id).then((registro) => {
    if (get().sessionId !== id || registro.length === 0) return;
    set((s) => {
      const r = reconcileConfirmations(
        s.entries,
        registro.filter((c) => c.session_id === id),
        s.confirmations,
      );
      // La que estaba en primer plano pudo decidirse o caducar con el socket caído.
      const pc = s.pendingConfirmation;
      const estado = pc?.status === "pending" ? r.confirmations[pc.id]?.status : undefined;
      const vigente =
        pc && (estado === "approved" || estado === "denied" || estado === "expired")
          ? { ...pc, status: estado === "denied" ? ("rejected" as const) : estado }
          : pc;
      // Una `foreground` que sigue `pending` en el registro tiene una tool esperando en el
      // backend: es la confirmación en primer plano del chat (bloquea la cola, C-16).
      return {
        entries: r.entries,
        confirmations: r.confirmations,
        pendingConfirmation: vigente ?? foregroundPending(r.entries, r.confirmations),
      };
    });
  });
}

/**
 * Corridas que en pantalla seguían en marcha. Si el backend se reinició ya no hay poller que cuente
 * su final: se pregunta por él. Las que siguen vivas las vuelve a contar el servidor (`watch`).
 */
function sincronizarCorridas(set: SetState, get: () => AgentStreamState): void {
  for (const runId of Object.keys(get().activeRuns)) {
    void getDesignRun(runId).then((run) => {
      if (!run || !get().activeRuns[runId]) return;
      const estado: string = run.status;
      const status = estado === "interrupted" ? "stopped" : estado; // el backend murió con ella
      if (!TERMINAL_RUN_STATUSES.has(status)) return;
      reduce(set, get, {
        type: "run_progress",
        run_id: runId,
        status,
        progress: (run.progress ?? {}) as Record<string, unknown>,
      });
    });
  }
}

/**
 * Pinta el historial y, si hay un turno en curso, lo que lleva emitido. Claude Code, Codex y Devin
 * sólo escriben el turno en el historial al cerrarlo, así que lo emitido hasta ahora (y el mensaje
 * del usuario) viene en `live_turn`. Sin esto, volver a un chat a mitad de turno lo mostraba vacío,
 * con el compositor libre y sin botón de parar, y el backend rechazaba el siguiente mensaje.
 */
function proyectarHistorial(
  set: SetState,
  get: () => AgentStreamState,
  id: string,
  history: SessionHistory | null,
): { turnoVivo: boolean; vivos: AgentEvent[] | null } {
  for (const raw of history?.entries ?? []) {
    if (isAgentEvent(raw)) reduce(set, get, raw, true);
  }
  const vivo = history?.turn_active ? history.live_turn : null;
  let turnoVivo = Boolean(history?.turn_active);
  if (!vivo) return { turnoVivo, vivos: null };
  if (vivo.user_message) {
    reduce(set, get, { type: "text_chunk", agent: USER_AUTHOR, content: vivo.user_message }, true);
  }
  const vivos = vivo.events.filter(isAgentEvent);
  for (const raw of vivos) {
    reduce(set, get, raw, true);
    if (raw.type === "done") turnoVivo = false; // terminó mientras volaba el fetch
  }
  umbralTurno = turnoVivo ? { sessionId: id, seq: vivo.next_seq } : null;
  return { turnoVivo, vivos };
}

/** Aplica los eventos que esperaban a la lectura del chat, sin los que ya venían en ella. */
function aplicarEsperados(
  set: SetState,
  get: () => AgentStreamState,
  id: string,
  lectura: Lectura | null,
): void {
  const esperados = eventosDuranteCarga.filter((e) => e.session_id === id);
  eventosDuranteCarga = [];
  const nuevos = lectura ? descartarYaVistos(esperados, lectura) : esperados;
  for (const ev of nuevos) reduce(set, get, ev);
}

/**
 * Pone al día el chat abierto tras un hueco: reconexión del socket o eventos que el servidor
 * descartó. Relee el historial en un estado aparte y añade sólo lo que falta en pantalla, así que no
 * parpadea, no pierde la cola ni los adjuntos y, si no faltaba nada, no repinta. Con la lectura
 * fallida se queda lo que había: nunca se vacía un chat por un fallo de red.
 */
async function releerChat(set: SetState, get: () => AgentStreamState, id: string): Promise<void> {
  if (releyendo === id) {
    releerOtraVez = true;
    return;
  }
  releyendo = id;
  eventosDuranteCarga = [];
  let lectura: Lectura | null = null;
  let activo = false;
  do {
    releerOtraVez = false;
    const pedido = Date.now();
    const history = await getAgentSession(id);
    if (releyendo !== id || get().sessionId !== id) {
      if (releyendo === id) releyendo = null;
      return;
    }
    if (!history) continue;
    let aparte: AgentStreamState = { ...get(), entries: [], messages: [], confirmations: {}, verdicts: {}, agentStates: {} };
    const { turnoVivo, vivos } = proyectarHistorial(
      (p) => {
        aparte = { ...aparte, ...(typeof p === "function" ? p(aparte) : p) };
      },
      () => aparte,
      id,
      history,
    );
    lectura = { vivos, turnoVivo, pedido };
    activo = turnoVivo && !turnosCortados.has(id);
    if (!activo) umbralTurno = null;
    const guardadas = aparte.entries.filter((e) => !(e.kind === "text" && e.agent === USER_AGENT && esAvisoInterno(e.content)));
    const burbujas = aparte.messages.filter((m) => !(m.role === "user" && esAvisoInterno(m.content)));
    set((s) => {
      const entries = fusionarEntradas(s.entries, guardadas);
      return {
        entries,
        messages: entries === s.entries ? s.messages : burbujas,
        confirmations: { ...aparte.confirmations, ...s.confirmations },
        verdicts: { ...aparte.verdicts, ...s.verdicts },
      };
    });
  } while (releerOtraVez);
  releyendo = null;
  turnosCortados.delete(id);

  if (activo) set({ isStreaming: true });
  else if (lectura) {
    // Sin turno en el backend nada sigue corriendo: se cierra como lo habría cerrado su `done`.
    reduce(set, get, { type: "done", session_id: id }, true);
    if (!Object.values(get().confirmations).some((c) => c.status === "pending")) {
      set((s) => ({
        entries: s.entries.map((e) =>
          e.kind === "tool" && e.status === "running" && !e.taskId
            ? { ...e, status: "error" as const, output: "interrumpida: se perdió la conexión con el backend" }
            : e,
        ),
      }));
    }
  }
  aplicarEsperados(set, get, id, lectura);
  sincronizarTareas(set, get, id);
  sincronizarDocumentos(set, get, id);
  sincronizarConfirmaciones(set, get, id);
  sincronizarCorridas(set, get);
  flushQueue(set, get);
  // La lectura falló con el socket ya vivo (el backend aún arrancando, un fallo puntual): se repite,
  // porque lo que falta en pantalla no va a llegar por otro lado.
  if (lectura) lecturasFallidas = 0;
  else if (++lecturasFallidas < MAX_LECTURAS_FALLIDAS) {
    setTimeout(() => {
      if (get().connected && get().sessionId === id && !get().loadingSession && releyendo === null) {
        void releerChat(set, get, id);
      }
    }, esperaReconexion(lecturasFallidas));
  }
}

/**
 * ¿Puede salir ahora lo que el usuario acaba de escribir? Lo preguntan los dos compositores antes de
 * vaciarse. Sin conexión no hay a quién preguntar por el proveedor: con un chat abierto el mensaje
 * espera en su cola; sin él no hay dónde dejarlo, así que se dice y el texto se queda escrito.
 */
export async function comprobarEnvio(): Promise<"listo" | "sin-proveedor" | "sin-conexion"> {
  const { connected, sessionId } = useAgentStream.getState();
  if (connected) return (await hasActiveChatService()) ? "listo" : "sin-proveedor";
  if (sessionId) return "listo";
  reduce(useAgentStream.setState, useAgentStream.getState, { type: "error", content: SIN_CHAT }, true);
  return "sin-conexion";
}

// ── Envío real de un mensaje (compartido por sendMessage y por la cola, D-170) ──

/** Mensaje listo para salir: todo lo que lo identifica ya está capturado (inmutable). */
interface Envio {
  text: string;
  refs: AttachmentRef[];
  options: Readonly<SendMessageOptions>;
  sessionId: string;
  generation: string;
}

interface Captura {
  options: SendMessageOptions;
  chat: string | null;
  generation: string;
  seleccion: number;
}

function nuevoMensajeId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `m-${Date.now().toString(36)}-${nanoid()}${nanoid()}`;
}

function copiarTarget(target: PipelineTurnTarget | null): PipelineTurnTarget | null {
  return target ? Object.freeze({ doc_id: target.doc_id, revision: target.revision }) : null;
}

function congelar(options: SendMessageOptions): Readonly<SendMessageOptions> {
  return Object.freeze({
    ...options,
    ...(options.attachment_ids ? { attachment_ids: Object.freeze([...options.attachment_ids]) as string[] } : {}),
  });
}

/**
 * Captura síncrona del envío. Propiedad `pipeline_target` AUSENTE → se completa una sola vez con el
 * documento abierto ahora (`getAgentTarget`); `null` EXPLÍCITO → «sin documento al escribir» y así
 * se queda aunque luego se active uno.
 */
function capturarEnvio(get: () => AgentStreamState, opts?: SendMessageOptions): Captura {
  const { session_id: _chatAjeno, ...resto } = opts ?? {};
  void _chatAjeno;
  const target = copiarTarget(opts?.pipeline_target !== undefined ? opts.pipeline_target : getAgentTarget());
  return {
    options: { ...resto, pipeline_target: target, client_message_id: opts?.client_message_id ?? nuevoMensajeId() },
    chat: get().sessionId,
    generation: getAuthGeneration(),
    seleccion: seleccionChat,
  };
}

async function crearChatDelEnvio(
  set: SetState,
  get: () => AgentStreamState,
  generation: string,
): Promise<string | null> {
  const sessionId = await get().ensureSession();
  // Modo auto experimental pedido antes de que el chat existiera: se guarda ya, antes del envío,
  // para que el primer mensaje abra el objetivo. Un fallo se avisa y el mensaje sale igual.
  if (sessionId && get().autoModeDraft) {
    set({ autoModeDraft: false });
    const r = await putSessionSettings(sessionId, { auto_mode: true });
    if ("error" in r) {
      set((s) => ({
        entries: [
          ...s.entries,
          { kind: "error", id: nanoid(), message: `Modo auto: ${r.error}`, ts: Date.now() },
        ],
      }));
    } else {
      notifyAutoModeSetting(sessionId, true);
    }
  }
  // Con la cuenta cambiada no es un fallo del backend: lo explica el aviso de cancelación.
  if (!sessionId && getAuthGeneration() === generation) {
    set((s) => ({
      entries: [
        ...s.entries,
        {
          kind: "error",
          id: nanoid(),
          message: SIN_CHAT,
          ts: Date.now(),
        },
      ],
    }));
  }
  return sessionId;
}

/** Un envío que ya no corresponde al chat o a la cuenta actuales se cancela a la vista. */
function avisarEnvioCancelado(set: SetState, motivo: "chat" | "cuenta"): void {
  set((s) => ({
    entries: [
      ...s.entries,
      {
        kind: "error",
        id: nanoid(),
        message:
          motivo === "cuenta"
            ? "El mensaje no se envió porque cambiaste de cuenta antes de que saliera."
            : "El mensaje no se envió porque cambiaste de chat antes de que saliera.",
        ts: Date.now(),
      },
    ],
  }));
}

/**
 * Identidad nueva (login/logout propio o de otra ventana): se cierra el socket de la anterior, se
 * descartan su cola, confirmaciones y chat, y se reabre el transporte con el JWT nuevo si había uno.
 */
function alCambiarCuenta(set: SetState, get: () => AgentStreamState): void {
  const habiaSocket = socket !== null;
  socket?.close();
  socket = null;
  generacionSocket = null;
  creandoSesion = null;
  turnosPropios.clear();
  turnosCortados.clear();
  for (const id of Object.keys(get().confirmations)) clearAttention(id);
  get().clear();
  set({ connected: false, sessionId: null, loadingSession: false });
  if (habiaSocket && getAccessToken()) get().connect();
}

/**
 * Sale el mensaje ya capturado. Revalida cuenta y chat justo antes de enviar —también en el tick
 * diferido de la cola—, sin recapturar documento ni revisión. `false` = cancelado con aviso.
 */
function dispatchMessage(set: SetState, get: () => AgentStreamState, envio: Envio): boolean {
  // Un turno nuevo vuelve a numerar desde 0: el umbral del turno reabierto ya no vale.
  if (umbralTurno?.sessionId === envio.sessionId) umbralTurno = null;
  if (getAuthGeneration() !== envio.generation || (generacionSocket !== null && generacionSocket !== envio.generation)) {
    avisarEnvioCancelado(set, "cuenta");
    return false;
  }
  if (get().sessionId !== envio.sessionId) {
    avisarEnvioCancelado(set, "chat");
    return false;
  }
  const { messages, activeVision } = get();
  const { refs, text } = envio;
  const userMsg: ChatMessage = {
    id: nanoid(),
    role: "user",
    content: text,
    timestamp: Date.now(),
  };
  const opciones: SendMessageOptions = { ...envio.options, session_id: envio.sessionId };
  // `attachment_ids` sólo viaja si hay adjuntos (extensión aditiva, Pitfall 9):
  // sin ellos el JSON del WS es bit-idéntico al de antes de esta fase.
  if (refs.length > 0) {
    opciones.attachment_ids = refs.map((r) => r.id);
    // Sin visión (según el catálogo REAL, D-119) el PDF viaja como texto extraído
    // (ADR 0005): antes se bloqueaba el adjunto; ahora QUO lo lee igual.
    if (activeVision === false) opciones.attachments_mode = "text";
  }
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
  turnosPropios.add(envio.sessionId);
  socket?.send(text, messages, opciones);
  return true;
}

/**
 * La confirmación `foreground` más reciente que el registro tiene `pending` (11-22), con el
 * material de su entrada. Al reabrir un chat es la que tiene una tool esperando en el backend.
 */
function foregroundPending(
  entries: readonly StreamEntry[],
  confirmations: Readonly<Record<string, ConfirmationState>>,
): PendingConfirmation | null {
  let best: ConfirmationState | null = null;
  for (const c of Object.values(confirmations)) {
    if (c.mode !== "foreground" || c.status !== "pending") continue;
    if (!best || (c.createdAt ?? "") > (best.createdAt ?? "")) best = c;
  }
  if (!best) return null;
  const id = best.id;
  const e = entries.find(
    (x): x is Extract<StreamEntry, { kind: "hitl" | "plan_confirm" }> =>
      (x.kind === "hitl" || x.kind === "plan_confirm") && x.confirmId === id,
  );
  if (!e || e.status !== "pending") return null;
  if (e.kind === "plan_confirm") {
    return { id, tool: best.tool, hint: "", status: "pending", plan: e.plan, payload: { plan: e.plan } };
  }
  return { id, tool: e.tool, hint: e.hint, status: "pending", plan: null, payload: e.payload };
}

/** Un mensaje de la cola ya tiene su envío programado (ver `flushQueue`). */
let saliendoDeLaCola = false;

/**
 * Al cerrar un turno, despacha el siguiente mensaje en cola (D-170). Sólo si no hay una
 * confirmación HITL EN PRIMER PLANO pendiente: mientras el humano decide, un mensaje nuevo
 * abriría otro turno por encima de la tool pausada. Las de modo `pending` (D-187) no bloquean:
 * `pendingConfirmation` sólo guarda la `foreground` (C-16). Se difiere un tick para salir del
 * `set` del reductor.
 */
function flushQueue(set: SetState, get: () => AgentStreamState): void {
  const { queuedMessages, pendingConfirmation, isStreaming, connected, loadingSession } = get();
  if (isStreaming || !connected || loadingSession || releyendo !== null || queuedMessages.length === 0) return;
  if (pendingConfirmation?.status === "pending") return;
  // Uno en camino basta: `isStreaming` no sube hasta que sale, y dos avisos en el mismo tick (el
  // `done` que esperaba a una relectura y el fin de ésta) abrirían dos turnos a la vez.
  if (saliendoDeLaCola) return;
  saliendoDeLaCola = true;
  const [siguiente, ...resto] = queuedMessages;
  set({ queuedMessages: resto });
  setTimeout(() => {
    saliendoDeLaCola = false;
    const enviado = dispatchMessage(set, get, {
      text: siguiente.content,
      refs: siguiente.refs,
      options: siguiente.options,
      sessionId: siguiente.sessionId,
      generation: siguiente.generation,
    });
    // Un mensaje cancelado no bloquea a los siguientes de la cola: cada uno se revalida solo.
    if (!enviado) flushQueue(set, get);
  }, 0);
}

// ── Reductor ÚNICO ──────────────────────────────────────────────────────────────
// Es la lógica que hasta 05.1 vivía DUPLICADA en AgentPage.handleEvent (timeline
// `entries`) y AgentView.handleEvent (burbujas `messages`), movida tal cual: mismo
// mapeo por event.type, misma atribución por event.agent (04-06), mismos shapes.
// Un solo socket ⇒ un solo consumidor de eventos ⇒ los efectos de borde (dot del
// navbar D-88, canvas) se emiten aquí, una vez.


// ── Avisos fuera de la app (11-25 · 11-UI-SPEC §S7.4, D-187, C-13, D-162) ───────────────────

/**
 * Notificación del SO + parpadeo de una confirmación nueva, y su recordatorio ÚNICO cuando quede
 * una hora. Los textos se localizan AQUÍ, en el renderer, con el locale guardado (el proceso main
 * no tiene copy), y sólo llevan el nombre de la tool y el tiempo: nunca argumentos, rutas ni
 * código (T-11-25-01). Sin Electron `notifyAttention` no hace nada (C-14: el título del documento
 * ya lleva el prefijo «({n}) »).
 */
function avisarConfirmacion(
  get: () => AgentStreamState,
  meta: ConfirmationState,
  sessionId: string | null,
): void {
  const expira = meta.expiresAt ? Date.parse(meta.expiresAt) : Number.NaN;
  const cuerpo = (ahora: number) => {
    const locale = readStoredLocale();
    return Number.isFinite(expira)
      ? translate(locale, "agent.pending.notifyBody", { tool: meta.tool, time: formatRemaining(expira - ahora) })
      : meta.tool;
  };
  notifyAttention({
    title: translate(readStoredLocale(), "agent.pending.notifyTitle"),
    body: cuerpo(Date.now()),
    confirmationId: meta.id,
    sessionId,
  });
  if (!Number.isFinite(expira)) return;
  scheduleAttentionReminder(meta.id, expira - REMINDER_BEFORE_MS, () => {
    // Sólo si sigue pendiente en el chat abierto: de una decidida o de un chat que ya no está a la
    // vista no se sabe si sigue esperando, y un recordatorio falso es peor que ninguno.
    if (get().confirmations[meta.id]?.status !== "pending") return;
    notifyAttention({
      title: translate(readStoredLocale(), "agent.pending.notifyReminder"),
      body: cuerpo(Date.now()),
      confirmationId: meta.id,
      sessionId,
    });
  });
}

/** Clic en la notificación: vista Agente, chat de origen y `Ir a la tarjeta` (S7.4). */
function abrirConfirmacion(get: () => AgentStreamState, id: string): void {
  const origen = attentionOrigin(id);
  agentSwitchView("agente");
  if (origen && origen !== get().sessionId) void get().switchSession(origen);
  goToCardWhenReady({ confirmId: id });
}

/** Un elemento del historial es un evento si trae `type` string (contrato D-123). */
function isAgentEvent(x: unknown): x is AgentEvent {
  return typeof x === "object" && x !== null && typeof (x as { type?: unknown }).type === "string";
}

/**
 * Eventos del turno en curso. El socket es uno para todos los chats y el turno sigue vivo si el
 * usuario cambia de chat: sin este filtro su respuesta se pintaba en el chat abierto, que en el
 * backend sigue vacío. El resto de eventos ya comprueba su chat en su propio `case`.
 */
const EVENTOS_DEL_TURNO = new Set([
  "text_chunk",
  "thinking",
  "tool_start",
  "tool_end",
  "agent_transfer",
  "agent_state",
  "verdict",
  "session_mode",
  "cancelled",
  "done",
  "error",
]);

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
  if (!replay && event.type === "done" && event.session_id) turnosPropios.delete(event.session_id);

  if (
    !replay &&
    event.session_id &&
    event.session_id !== get().sessionId &&
    EVENTOS_DEL_TURNO.has(event.type)
  ) {
    // El dot del navbar lo encendió ese turno: si nada más corre, se apaga con su cierre.
    if (event.type === "done" && !get().isStreaming) {
      dispatchAgentEvent("activity", { kind: "idle" });
    }
    return;
  }

  // Turno de ESTE chat mientras `switchSession` o `releerChat` leen su historial: se aplica al terminar.
  if (
    !replay &&
    EVENTOS_DEL_TURNO.has(event.type) &&
    event.session_id &&
    (get().loadingSession || releyendo === event.session_id)
  ) {
    eventosDuranteCarga.push(event);
    return;
  }

  // Turno reabierto: lo anterior a `umbralTurno.seq` ya se pintó desde `live_turn`.
  if (
    !replay &&
    umbralTurno &&
    event.session_id === umbralTurno.sessionId &&
    EVENTOS_DEL_TURNO.has(event.type)
  ) {
    // El `done` nunca se descarta: es lo que libera el compositor.
    const yaVisto =
      event.type !== "done" && typeof event.turn_seq === "number" && event.turn_seq < umbralTurno.seq;
    if (event.type === "done" || event.type === "cancelled") umbralTurno = null;
    if (yaVisto) return;
  }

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
                ...sellarStreaming(s.messages),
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
                ...sellarStreaming(s.messages),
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
      // Sólo un ÉXITO de dominio produce efectos (D-219): una tool fallida o rechazada no pinta nada.
      const outcome = toolOutcome(event.tool ?? "", event.output ?? "", tarjetaRechazada(get().entries, event.tool));
      if (!replay && outcome === "success") dispatchCanvasEvent(event.tool ?? "", event.input ?? {}, event.output ?? "");
      set((s) => {
        // entries: cerrar la última tool-call running que coincida por nombre
        let entries = [...s.entries];
        // Salida recortada para el modelo (11-09 · D-203): las marcas se copian SÓLO si vienen;
        // sin ellas la entrada es la de siempre. Igual en vivo que en replay.
        const recorte =
          event.truncated === true
            ? {
                truncated: true,
                ...(typeof event.result_handle === "string" ? { resultHandle: event.result_handle } : {}),
              }
            : {};
        let closed = -1;
        for (let i = entries.length - 1; i >= 0; i--) {
          const e = entries[i];
          // `!e.taskId`: la tool en curso de un sub-agente en segundo plano la cierra SU
          // `task_event`, no el `tool_end` del turno aunque compartan nombre.
          if (e.kind === "tool" && !e.taskId && e.tool === event.tool && e.status === "running") {
            entries[i] = { ...e, output: event.output ?? "", status: "done", outcome, ...recorte };
            closed = i;
            break;
          }
        }
        // Documentos pedidos (11-39 · D-192): UNA entrada `documents_request` justo tras la tool,
        // también en replay (al reabrir, la reconciliación con el REST corrige su estado).
        const docsRequest = parseDocumentRequest(event.tool, event.output);
        if (docsRequest) {
          entries = syncDocsTaskEnded(
            insertDocumentsRequest(entries, closed, docsRequest, Date.now()),
            s.tasks,
          );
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
      // En REPLAY la tarjeta ya NO se descarta (11-22 · D-187): nace `legacy` —colapsada y SIN
      // botones— y la reconciliación con el registro (`switchSession`) la devuelve viva sólo si
      // el backend la tiene `pending`. La razón del descarte original sigue en pie: el historial
      // se proyecta con `track_calls=False` y nada garantiza que la tool siga esperando, así que
      // pintar botones sin preguntar al registro ofrecería un "Aprobar" que no puede funcionar.
      // 11-25 (riesgo de 11-18): el hub reenvía tal cual la `tool_confirmation` de una tarea
      // desacoplada, y puede ser de un chat que ya no es el activo. No entra en ESTE stream (sería
      // una tarjeta en el chat equivocado), pero sí avisa fuera de la app: el clic abre su chat.
      const otroChat = !replay && !!event.session_id && event.session_id !== get().sessionId;
      if (!replay && !otroChat) dispatchAgentEvent("activity", { kind: "confirmation" }); // dot del navbar (D-88)
      if (!event.id && !event.tool) break;
      const confirmId = event.id ?? nanoid();
      const planPayload =
        event.payload && typeof event.payload.plan === "object" && event.payload.plan !== null
          ? (event.payload.plan as Record<string, unknown>)
          : null;
      const tool = event.tool ?? "acción";
      const hint = event.hint ?? "Esta acción requiere tu confirmación.";
      // `pending` (D-187) no bloquea el turno: el agente sigue trabajando. Sin campo (backend o
      // runtime que aún no lo manda) es la confirmación de siempre, en primer plano.
      const mode = event.mode === "pending" ? "pending" : "foreground";
      const foreground = mode === "foreground";
      const status = replay ? ("legacy" as const) : ("pending" as const);
      const meta: ConfirmationState = {
        id: confirmId,
        tool,
        agent,
        taskId: event.task_id ?? null,
        mode,
        createdAt: event.created_at ?? null,
        expiresAt: event.expires_at ?? null,
        status,
      };
      if (otroChat) {
        if (event.id) avisarConfirmacion(get, meta, event.session_id ?? null);
        break;
      }
      // Sólo una confirmación NUEVA y en vivo avisa (D-187): ni el replay ni un reenvío del mismo id.
      const nueva =
        !replay &&
        !get().entries.some((e) => (e.kind === "hitl" || e.kind === "plan_confirm") && e.confirmId === confirmId);
      set((s) => {
        // Un mismo id dos veces (historial duplicado, reenvío) no pinta dos tarjetas.
        if (s.entries.some((e) => (e.kind === "hitl" || e.kind === "plan_confirm") && e.confirmId === confirmId)) {
          return { confirmations: { ...s.confirmations, [confirmId]: { ...s.confirmations[confirmId], ...meta } } };
        }
        const entry: StreamEntry = planPayload
          ? {
              // tool_confirmation CON payload.plan → artefacto tipado editable (D-89).
              kind: "plan_confirm",
              id: nanoid(),
              confirmId,
              plan: planPayload,
              status,
              ts: Date.now(),
            }
          : {
              // sin payload.plan → HITL por clase de consecuencia (D-93).
              kind: "hitl",
              id: nanoid(),
              confirmId,
              tool,
              hint,
              status,
              // El payload viaja ÍNTEGRO hasta la card. `run_workspace_command`
              // (05.1-09) manda aquí el fichero completo que se va a ejecutar y el
              // diff desde la última aprobación: si el store se los come, la HitlCard
              // sólo puede enseñar el hint —una línea de texto— y el humano aprueba
              // sin ver el material. Tras D-117 no hay nada detrás de ese diálogo.
              payload: event.payload,
              ts: Date.now(),
            };
        const base = {
          entries: [...s.entries, entry],
          confirmations: { ...s.confirmations, [confirmId]: meta },
        };
        // Replay o modo `pending`: ni el agente queda esperando ni el turno se detiene, y la
        // cola sigue libre (C-16). Sólo la de primer plano ocupa `pendingConfirmation`.
        if (replay || !foreground) return base;
        return {
          ...base,
          // El agente emisor queda esperando decisión HITL.
          agentStates: { ...s.agentStates, [agent]: "awaiting" as AgentDisplayState },
          pendingConfirmation: {
            id: confirmId,
            tool,
            hint,
            status: "pending" as const,
            plan: planPayload,
            payload: event.payload,
          },
          isStreaming: false,
        };
      });
      // Fuera de la app (S7.4): notificación del SO + parpadeo si la ventana no tiene el foco.
      if (nueva) avisarConfirmacion(get, meta, get().sessionId);
      break;
    }

    case "confirmation_update": {
      // 11-13 (D-187): transición en el registro — `approved`/`denied`/`expired` (o `pending`).
      // Igual en vivo que en replay; sólo cuenta la del chat activo. `expired` NO es un rechazo:
      // la tarjeta se colapsa con su propio estado (C-12).
      const sid = event.session_id;
      const id = event.id;
      const nuevo = event.status;
      if (!id || !isConfirmationStatus(nuevo)) break;
      // Estado terminal (de este chat o de otro): fuera su notificación y su recordatorio (D-187).
      if (nuevo !== "pending") clearAttention(id);
      if (sid && sid !== get().sessionId) break;
      set((s) => {
        const r = applyConfirmationUpdate(s.entries, s.confirmations, id, nuevo);
        const pc = s.pendingConfirmation;
        return {
          entries: r.entries,
          confirmations: r.confirmations,
          pendingConfirmation:
            pc && pc.id === id && nuevo !== "pending"
              ? { ...pc, status: nuevo === "denied" ? ("rejected" as const) : nuevo }
              : pc,
        };
      });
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
      // `finished` sólo lo usa `auto_mode_state`: aquí no es un estado de agente.
      if (event.agent && event.state && event.state !== "finished") {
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

    case "auto_mode_state": {
      // Modo auto experimental: estado del objetivo del chat (banner del chat). En replay no.
      if (replay || !event.session_id) break;
      if (event.state !== "running" && event.state !== "finished") break;
      set({
        autoMode: {
          sessionId: event.session_id,
          state: event.state,
          reason: event.reason ?? null,
          hours: typeof event.hours === "number" ? event.hours : null,
          remainingS: typeof event.remaining_s === "number" ? event.remaining_s : null,
          turns: typeof event.turns === "number" ? event.turns : null,
          at: Date.now(),
        },
      });
      break;
    }

    case "session_mode": {
      // `mode` también lo usa `tool_confirmation` (foreground/pending): aquí sólo valen los dos
      // modos de sesión.
      if (event.mode === "production" || event.mode === "research") set({ sessionMode: event.mode });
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

    case "session_created": {
      // D-163: el servidor creó el chat porque el turno salió sin uno (cliente viejo o
      // carrera). El store lo adopta para que los siguientes mensajes vayan al mismo.
      if (replay) break;
      if (typeof event.id === "string" && event.id && !get().sessionId) {
        set({ sessionId: event.id });
      }
      break;
    }

    case "cancelled": {
      // D-167: el usuario cortó el turno. Lo que estaba corriendo se marca como tal (no
      // como éxito ni como fallo del agente) y el compositor se libera con el `done`
      // que el backend manda a continuación.
      if (replay) break;
      set((s) => {
        const agentStates: AgentStates = {};
        for (const [name, st] of Object.entries(s.agentStates)) {
          agentStates[name] = st === "running" || st === "blocked" ? "idle" : st;
        }
        const entries: StreamEntry[] = s.entries.map((e) =>
          e.kind === "tool" && e.status === "running"
            ? { ...e, status: "error" as const, output: "cancelado por el usuario" }
            : e,
        );
        entries.push({
          kind: "placeholder",
          id: nanoid(),
          label: "Turno detenido por el usuario",
          ts: Date.now(),
        });
        const lastMsg = s.messages[s.messages.length - 1];
        const messages =
          lastMsg?.id === "streaming"
            ? [...s.messages.slice(0, -1), { ...lastMsg, id: nanoid() }]
            : s.messages;
        return {
          agentStates,
          entries,
          messages,
          isStreaming: false,
          activeTool: null,
          pendingConfirmation:
            s.pendingConfirmation?.status === "pending" ? null : s.pendingConfirmation,
        };
      });
      // Tras cancelar NO se despacha la cola: el usuario paró; la cola queda visible y
      // el siguiente envío (o borrar los chips) es decisión suya.
      break;
    }

    case "done": {
      if (!replay) dispatchAgentEvent("activity", { kind: "idle" }); // apaga el dot del navbar (D-88)
      set((s) => {
        // Los agentes en running vuelven a idle al cerrar el turno, salvo los sub-agentes con
        // una tarea viva en segundo plano: su trabajo no terminó con el turno de QUO (ADR 0008).
        const conTareaViva = new Set(
          Object.values(s.tasks)
            .filter((tk) => !TERMINAL_TASK_STATUSES.has(tk.status))
            .map((tk) => tk.agent),
        );
        const agentStates: AgentStates = {};
        for (const [name, st] of Object.entries(s.agentStates)) {
          agentStates[name] = st === "running" && !conTareaViva.has(name) ? "idle" : st;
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
      if (!replay) flushQueue(set, get);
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
          ...sellarStreaming(s.messages),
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
      if (!replay) flushQueue(set, get);
      break;
    }

    case "task_update": {
      // ADR 0008 (D-184): UNA tarjeta por tarea, actualizada EN SITIO por `task_id` — el
      // registro publica un `task_update` por cada tool call del sub-agente, y apilar una fila
      // por evento ahogaría el timeline (mismo motivo que `run_progress`). Igual en vivo que
      // en replay: el snapshot es la verdad completa de la tarea, no un delta. El WS reenvía
      // las sesiones vistas por la conexión; sólo cuenta la del chat activo.
      const snap = event.task;
      if (!isTaskSnapshot(snap)) break;
      const sid = event.session_id ?? snap.session_id;
      if (!sid || sid !== get().sessionId || snap.session_id !== sid) break;
      set((s) => {
        const next = withTaskUpdate(s, snap);
        // Tarea terminada: su sub-agente deja de «ejecutar» en las pestañas (el `done` del turno
        // no lo apaga si la tarea seguía viva en segundo plano).
        if (TERMINAL_TASK_STATUSES.has(snap.status) && s.agentStates[snap.agent] === "running") {
          return { ...next, agentStates: { ...s.agentStates, [snap.agent]: "idle" as AgentDisplayState } };
        }
        return next;
      });
      break;
    }

    case "task_event": {
      // ADR 0008: texto y tools de un sub-agente que corre DESACOPLADO del turno (delegación
      // asíncrona). Llegan por el hub `session_events` y sólo cuentan para el chat activo. Antes
      // se ignoraban y los mensajes de los sub-agentes no aparecían con codex ni claude_code.
      // En replay no llegan nunca: el historial de la tarea lo cuenta su diario (TaskCard).
      if (replay) break;
      const inner = event.event;
      const tid = event.task_id;
      if (!inner || !tid || !event.session_id || event.session_id !== get().sessionId) break;
      const quien = event.agent ?? inner.agent ?? AGENT_FALLBACK;
      set((s) => {
        const entries = applySubagentEvent(
          s.entries, inner, quien, tid, nanoid, Date.now(),
          (tool, output) => toolOutcome(tool, output, false),
        );
        if (entries === s.entries) return {};
        const estado = s.agentStates[quien];
        return estado === "running" || estado === "awaiting"
          ? { entries }
          : { entries, agentStates: { ...s.agentStates, [quien]: "running" as AgentDisplayState } };
      });
      break;
    }

    case "documents_update": {
      // 11-30/11-39 (D-192): la solicitud COMPLETA con el estado real de cada entrada. Sustituye
      // en sitio la tarjeta con el mismo `request_id` o la crea (una solicitud de una tarea en
      // segundo plano sólo llega por aquí). Igual en vivo que en replay; sólo el chat activo.
      if (!event.session_id || event.session_id !== get().sessionId) break;
      set((s) => ({
        entries: syncDocsTaskEnded(applyDocumentsUpdate(s.entries, event), s.tasks),
      }));
      break;
    }

    case "task_notice": {
      // S6.3 (D-184, D-210): UN aviso de sistema al cerrar una tarea o un ciclo. Nunca abre
      // un turno (eso lo decide el backend con `auto_resume_on_task_done`). En replay se
      // ignora: releer un chat no puede volver a anunciar tareas de hace días.
      if (replay) break;
      // Sin estado no hay aviso honesto que dar: no se inventa uno (RQ-G-3).
      if (!event.task_id || !event.status) break;
      if (!event.session_id || event.session_id !== get().sessionId) break;
      const notice: StreamEntry = {
        kind: "task_notice",
        id: nanoid(),
        taskId: event.task_id,
        taskAgent: event.agent ?? AGENT_FALLBACK,
        status: event.status,
        autoResume: event.auto_resume === true,
        ts: Date.now(),
      };
      set((s) => ({ entries: [...s.entries, notice] }));
      break;
    }

    default:
      // Tipo desconocido → no-op (extensión aditiva, Pitfall 9).
      break;
  }
}
