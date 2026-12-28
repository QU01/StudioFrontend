import { fetchWithAuth, getAccessToken, renewAccessToken } from "./auth";
import { perfEvent } from "./perf"; // temporal (QUASAR_PERF)
import { esperaReconexion, tokenCaducado } from "./chatResync";
import type { PipelineTurnTarget } from "./pipeline/contracts";
// Sólo tipos (se borra en compilación): el cliente de tareas importa `API_BASE`/`_detail` de
// aquí, así que un import de valor en sentido contrario sería un ciclo en runtime.
import type { TaskSnapshot } from "./agentTasks";
// Ídem (11-25): `attention.ts` importa `getQuasarBridge` de aquí.
import type { AttentionBridge } from "./attention";
import type { SubagentInnerEvent } from "./subagentEvents";

// Exportado para los clientes REST hermanos (`agentTasks.ts`, 11-15): una sola base de API.
export const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
export interface ProviderCatalogGroup {
  provider: ProviderId; label: string; status: "ok" | "unavailable" | "error";
  error?: string; fetched_at?: string; models: {id: string; label: string; vision: boolean | null}[];
}
export async function fetchProvidersCatalog(): Promise<ProviderCatalogGroup[]> {
  const response = await fetchWithAuth(`${API_BASE}/api/system/providers/catalog`);
  if (!response.ok) throw new Error("No se pudo obtener el catálogo de proveedores");
  return response.json();
}
const WS_BASE = API_BASE.replace(/^http/, "ws");

// ── Provider / model / key wiring (D-24, RQ-X-1) ────────────────────────────────

export type ProviderId =
  | "gemini"
  | "ollama"
  | "openai_compatible"
  | "openrouter"
  | "opencode_go" // ADR 0005 (D-168): suscripción OpenCode Go, gateway OpenAI-compatible
  | "codex"
  | "claude_code" // ADR 0007: suscripción Claude del usuario, vía el binario oficial de Claude Code
  | "devin" // Devin CLI local vía ACP sobre stdio
  | "agy" // Antigravity CLI (Google) local vía ACP sobre stdio
  | "anthropic"; // ADR 0007 (F5): API de Anthropic con API key propia

/**
 * Proveedores que NO llevan API key. `codex` usa la suscripción ChatGPT del propio
 * usuario a través del CLI de Codex (`~/.codex/auth.json`, creado por `codex login`):
 * pedirle una clave sería pedirle algo que en ese proveedor no existe.
 */
export const PROVIDERS_SIN_CLAVE: readonly ProviderId[] = ["codex", "claude_code", "devin", "agy"];

export interface ProviderConfig {
  provider: ProviderId;
  model_id: string;
  api_base?: string | null;
  api_key?: string | null;
}

/**
 * The Electron preload bridge (window.__quasar__). Present only in the packaged /
 * Electron shell — undefined in a plain browser dev session (degrade to env override).
 */
export interface QuasarBridge {
  platform: string;
  version: string;
  keys: {
    set: (provider: string, apiKey: string) => Promise<{ ok: boolean; reason?: string }>;
    get: (provider: string) => Promise<string | null>;
    available: () => Promise<boolean>;
  };
  provider: {
    set: (config: { provider: string; model_id: string; api_base?: string | null }) => Promise<{ ok: boolean; reason?: string }>;
    get: () => Promise<{ provider: string; model_id: string; api_base?: string | null } | null>;
  };
  /**
   * Notificación del SO + parpadeo de ventana para confirmaciones pendientes (11-25 · D-187).
   * Opcional: una build de Electron anterior no lo expone y el renderer degrada a no avisar.
   */
  attention?: AttentionBridge;
}

export function getQuasarBridge(): QuasarBridge | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { __quasar__?: QuasarBridge }).__quasar__;
}

/**
 * POST the provider/model/key to the backend so the ADK agent uses them (RQ-X-1).
 * The key travels only in memory over loopback; the backend never persists it.
 */
export async function setProvider(config: ProviderConfig): Promise<void> {
  const res = await fetchWithAuth(`${API_BASE}/api/system/provider`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(config),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "setProvider failed" }));
    throw new Error(err.detail ?? "setProvider failed");
  }
}

/**
 * Selección de proveedor viva en el backend. `configured` dice si HAY una key
 * aplicada — la key MISMA no viaja nunca al navegador (D-124/T-05.1-17).
 */
export interface ProviderStatus {
  provider: string | null;
  model_id: string | null;
  api_base: string | null;
  configured: boolean;
  /** Nivel de esfuerzo de razonamiento de la sesión; `null` = el del modelo. */
  reasoning_effort?: ReasoningEffort | null;
  /** Niveles que acepta el backend, en orden creciente. */
  reasoning_efforts?: ReasoningEffort[];
}

/** Niveles de esfuerzo de razonamiento (mismo vocabulario en todos los runtimes). */
export type ReasoningEffort = "low" | "medium" | "high" | "xhigh" | "max";
export const REASONING_EFFORTS: ReasoningEffort[] = ["low", "medium", "high", "xhigh", "max"];

/**
 * POST /api/system/provider/effort — fija el nivel de esfuerzo de razonamiento de la sesión
 * (`null` = el del modelo). Vale para QUO y para los subagentes a los que QUO no pida otro.
 */
export async function setReasoningEffort(level: ReasoningEffort | null): Promise<ReasoningEffort | null> {
  const res = await fetchWithAuth(`${API_BASE}/api/system/provider/effort`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reasoning_effort: level }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "setReasoningEffort failed" }));
    throw new Error(err.detail ?? "setReasoningEffort failed");
  }
  const data = (await res.json()) as { reasoning_effort?: ReasoningEffort | null };
  return data.reasoning_effort ?? null;
}

/**
 * GET /api/system/provider — qué proveedor/modelo está activo, SIN la key. Tolerante
 * por diseño (patrón `fetchAgentTopology`): cualquier fallo → `null` y el indicador
 * del cockpit se pinta "sin configurar" en vez de romper la vista.
 */
export async function fetchProviderStatus(): Promise<ProviderStatus | null> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/system/provider`);
    if (!res.ok) return null;
    const data = (await res.json()) as ProviderStatus;
    if (!data || typeof data.configured !== "boolean") return null;
    return data;
  } catch {
    return null;
  }
}

export interface CodexStatus {
  /** true → hay sesión de ChatGPT lista para usarse como motor. */
  available: boolean;
  /** Tipo de credencial activa (`"chatgpt"` cuando es la suscripción). */
  account?: string | null;
  /** Plan de la suscripción (`"plus"`, `"pro"`…). */
  plan?: string | null;
  /** Qué falta, cuando `available` es false. */
  error?: string | null;
}

/**
 * GET /api/system/provider/codex-status — ¿está lista la suscripción ChatGPT?
 *
 * Tolerante como `fetchProviderStatus`: cualquier fallo → un estado "no disponible"
 * con el motivo, nunca una excepción que tumbe el panel de ajustes.
 */
export async function fetchCodexStatus(): Promise<CodexStatus> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/system/provider/codex-status`);
    if (!res.ok) return { available: false, error: `HTTP ${res.status}` };
    const data = (await res.json()) as CodexStatus;
    if (!data || typeof data.available !== "boolean") {
      return { available: false, error: "Respuesta inesperada del backend" };
    }
    return data;
  } catch {
    return { available: false, error: "Sin conexión con el backend" };
  }
}

export interface ClaudeCodeStatus {
  /** true → Claude Code instalado, versión suficiente y con sesión iniciada. */
  available: boolean;
  /** false → no se encontró el binario `claude`. */
  installed?: boolean;
  version?: string | null;
  /** Método de autenticación que reporta `claude auth status` ("claude.ai", …). */
  account?: string | null;
  /** Tipo de suscripción ("pro", "max", …) cuando lo reporta. */
  plan?: string | null;
  error?: string | null;
}

/**
 * GET /api/system/provider/claude-code-status — ¿está listo Claude Code? (ADR 0007).
 * El backend sólo CONSULTA `claude auth status`; ninguna credencial pasa por aquí.
 */
export async function fetchClaudeCodeStatus(): Promise<ClaudeCodeStatus> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/system/provider/claude-code-status`);
    if (!res.ok) return { available: false, error: `HTTP ${res.status}` };
    const data = (await res.json()) as ClaudeCodeStatus;
    if (!data || typeof data.available !== "boolean") {
      return { available: false, error: "Respuesta inesperada del backend" };
    }
    return data;
  } catch {
    return { available: false, error: "Sin conexión con el backend" };
  }
}

export interface DevinStatus {
  available: boolean;
  installed?: boolean;
  version?: string | null;
  account?: string | null;
  plan?: string | null;
  error?: string | null;
}

export interface AgyStatus {
  available: boolean;
  installed?: boolean;
  version?: string | null;
  account?: string | null;
  /** `account` = sesión iniciada en agy; `api_key` = clave de Gemini. */
  auth_mode?: AgyAuthMode;
  /** `true` si `QUASAR_AGY_AUTH` fija el modo y Ajustes no puede cambiarlo. */
  auth_mode_locked?: boolean;
  /** Hay una clave de Gemini disponible (nunca viaja la clave). */
  has_api_key?: boolean;
  error?: string | null;
}

export type AgyAuthMode = "account" | "api_key";

/** Cambia el modo de autenticación de Antigravity CLI; devuelve el estado nuevo. */
export async function setAgyAuthMode(mode: AgyAuthMode): Promise<AgyStatus> {
  const res = await fetchWithAuth(`${API_BASE}/api/system/provider/agy-auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
    throw new Error(err.detail ?? `HTTP ${res.status}`);
  }
  return (await res.json()) as AgyStatus;
}

export async function fetchAgyStatus(): Promise<AgyStatus> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/system/provider/agy-status`);
    if (!res.ok) return { available: false, error: `HTTP ${res.status}` };
    const data = (await res.json()) as AgyStatus;
    if (!data || typeof data.available !== "boolean") {
      return { available: false, error: "Respuesta inesperada del backend" };
    }
    return data;
  } catch {
    return { available: false, error: "Sin conexión con el backend" };
  }
}

export async function fetchDevinStatus(): Promise<DevinStatus> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/system/provider/devin-status`);
    if (!res.ok) return { available: false, error: `HTTP ${res.status}` };
    const data = (await res.json()) as DevinStatus;
    if (!data || typeof data.available !== "boolean") {
      return { available: false, error: "Respuesta inesperada del backend" };
    }
    return data;
  } catch {
    return { available: false, error: "Sin conexión con el backend" };
  }
}

/**
 * On startup (Electron only): re-apply the saved provider + decrypted key to the
 * backend so QUO works after a restart WITHOUT the user re-pasting the key (D-24).
 * The backend keeps the key only in memory, so it must be re-sent each launch.
 */
export async function restoreProviderFromBridge(): Promise<boolean> {
  const bridge = getQuasarBridge();
  if (!bridge) return false;
  try {
    const cfg = await bridge.provider.get();
    if (!cfg || !cfg.provider) return false;
    const apiKey = await bridge.keys.get(cfg.provider);
    await setProvider({
      provider: cfg.provider as ProviderId,
      model_id: cfg.model_id,
      api_base: cfg.api_base ?? undefined,
      api_key: apiKey ?? undefined,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks whether at least one chat AI service (Codex, Claude Code, or ADK provider)
 * is currently activated and ready to handle turns.
 */
export async function hasActiveChatService(): Promise<boolean> {
  let status = await fetchProviderStatus();
  if (!status?.provider && getQuasarBridge()) {
    await restoreProviderFromBridge();
    status = await fetchProviderStatus();
  }
  if (!status || !status.provider) return false;
  const provider = status.provider;
  if (provider === "codex") {
    const codex = await fetchCodexStatus();
    return codex.available === true;
  }
  if (provider === "claude_code") {
    const claude = await fetchClaudeCodeStatus();
    return claude.available === true;
  }
  if (provider === "devin") {
    const devin = await fetchDevinStatus();
    return devin.available === true;
  }
  if (provider === "agy") {
    const agy = await fetchAgyStatus();
    return agy.available === true;
  }
  if (provider === "ollama") {
    return Boolean(status.model_id);
  }
  if (provider === "openai_compatible") {
    return Boolean(status.configured || (status.api_base && status.model_id));
  }
  return status.configured === true;
}

/**
 * Structured verdict emitted by the independent verification_agent (D-79/D-87).
 * It is *typed data* — the UI and the trust-spine gate read the fields; the LLM
 * only narrates them. Exported for reuse by the Agente cockpit (04-06/04-09).
 */
export interface AgentVerdict {
  run_id: string;
  approved: boolean;
  reasons: Array<Record<string, unknown>>;
}

/**
 * Referencia a un adjunto ya subido al workspace de una sesión (D-118).
 * El adjunto ES un artefacto: `id` es citable en el stream como `attachment:{id}`.
 */
export interface AttachmentRef {
  id: string;
  filename: string;
  mime: string;
  size: number;
  sha256: string;
}

export interface AgentEvent {
  // ── Existing members (Fase 0) — DO NOT rename/reshape (Pitfall 9) ────────────
  type:
    | "text_chunk"
    | "tool_start"
    | "tool_end"
    | "tool_confirmation"
    | "done"
    | "error"
    // ── Multi-agent topology (Fase 4, additive — RESEARCH Pattern 6) ───────────
    | "agent_transfer" // {from, to} ← event.actions.transfer_to_agent
    | "agent_state" // {agent, state} derived server-side
    | "verdict" // {verdict} ← request_verification (typed data)
    | "session_mode" // {mode} ← production/research provenance tint (D-92)
    // ── Progreso de corrida (Fase 05.1, additive — poller server-side) ─────────
    | "run_progress" // {run_id, status, progress} ← RunRegistry.get() snapshot
    // ── Razonamiento del modelo (Fase 05.1, additive — thought parts de ADK) ────
    | "thinking" // {content} ← Part(thought=True): reasoning_content/thinking_blocks
    // ── ADR 0005 (aditivos) ────────────────────────────────────────────────────
    | "session_created" // {id} ← el servidor materializó el chat al primer mensaje (D-163)
    | "session_title" // {session_id, title} ← Claude Code tituló el chat (refrescar la lista)
    | "cancelled" // el turno se cortó a petición del usuario (D-167)
    // ── ADR 0008 · tareas asíncronas (11-07/11-15, aditivos) ───────────────────
    | "task_update" // {session_id, task} ← cambio de una tarea (snapshot completo)
    | "task_notice" // {session_id, task_id, agent, status, auto_resume} ← fin de tarea/ciclo
    // ── ADR 0008 · confirmaciones persistentes (11-13/11-22, aditivo) ──────────
    | "confirmation_update" // {session_id, id, status} ← transición en el registro de confirmaciones
    // ── Documentos pedidos al usuario (11-30/11-39, aditivo) ───────────────────
    | "documents_update" // {session_id, request} ← solicitud completa de request_documents_from_user
    // ── Eventos de un sub-agente en segundo plano (ADR 0008, aditivo) ──────────
    | "task_event" // {session_id, task_id, agent, event} ← texto/tools del sub-agente desacoplado
    // ── Modo auto EXPERIMENTAL (2026-12-11, aditivos) ──────────────────────────
    | "tool_auto_approved" // {tool, id, hint, agent, task_id} ← confirmación aprobada sola por el modo auto
    | "auto_mode_state"; // {session_id, state, reason?, hours?, remaining_s?, turns?} ← objetivo del modo auto
  content?: string;
  tool?: string;
  input?: Record<string, unknown>;
  output?: string;
  // HITL (tool_confirmation): the backend pauses a destructive/costly tool and asks
  // the user to approve/reject. `id` is the function-call id echoed back in the
  // {type:"confirmation", id, approved} reply; `hint` is a human-readable description.
  hint?: string;
  id?: string;
  // ── Additive multi-agent fields (all optional — unknown consumers ignore) ────
  agent?: string; // emisor, de event.author — presente en text_chunk/tool_start/tool_end
  from?: string; // agent_transfer: agente que cede la conversación
  to?: string; // agent_transfer: agente receptor
  state?: "idle" | "running" | "blocked" | "finished"; // agent_state · auto_mode_state (running|finished)
  // auto_mode_state: por qué terminó el objetivo (done|deadline|idle|cancelled|disabled) y su horizonte.
  reason?: string;
  hours?: number;
  remaining_s?: number;
  turns?: number;
  // session_mode: modo de sesión (D-92) · tool_confirmation (11-13): `foreground` bloquea el
  // turno, `pending` no (D-187). El reductor lo estrecha según `type`.
  mode?: "production" | "research" | "foreground" | "pending";
  verdict?: AgentVerdict; // verdict: dato tipado del verification_agent
  payload?: Record<string, unknown>; // tool_confirmation con plan parseado (D-89)
  // ── Additive Fase 05.1 (todos opcionales — consumidores viejos los ignoran) ──
  run_id?: string; // run_progress: id de la corrida del RunRegistry
  status?: string; // run_progress: running | done | failed | stopped
  progress?: Record<string, unknown>; // run_progress: {phase, evals_done, n_evals, …}
  model_id?: string; // text_chunk: modelo que generó el turno (D-125)
  attachments?: { id: string; filename: string; mime: string }[]; // adjuntos del turno (D-118)
  // ── Additive ADR 0008 (11-15; opcionales — consumidores viejos los ignoran) ──
  session_id?: string; // task_update/task_notice: chat al que pertenece la tarea
  task?: TaskSnapshot; // task_update: snapshot completo (se valida antes de reducir)
  task_id?: string | null; // task_notice · tool_confirmation (11-13): tarea de origen, si la hay
  auto_resume?: boolean; // task_notice: `auto_resume_on_task_done` del chat (D-210)
  turn_seq?: number; // posición del evento en su turno (descarta lo ya visto en `live_turn`)
  ts?: number; // epoch (s) en que se publicó, en los eventos del hub de la sesión
  resync?: boolean; // el servidor descartó eventos anteriores: hay que releer el chat
  // ── Additive 11-13/11-22 (tool_confirmation; opcionales — consumidores viejos los ignoran) ──
  created_at?: string; // ISO-8601 UTC: cuándo se pidió la confirmación
  expires_at?: string; // ISO-8601 UTC: cuándo caduca sin respuesta (D-187)
  // ── Additive 11-09 (tool_end; opcionales — consumidores viejos los ignoran) ──
  // El `output` del stream llega ÍNTEGRO; estas marcas dicen que el MODELO sólo vio el preview
  // y puede leer el resto con `read_result(result_handle)` (D-203). `result_handle` puede ser
  // `null` si el almacén de resultados no pudo escribirse.
  truncated?: boolean;
  result_handle?: string | null;
  // ── Additive 11-30/11-39 (documents_update; se valida antes de reducir) ──
  request?: unknown;
  // ── Additive task_event: el evento interior del sub-agente (text_chunk, tool_start…) ──
  event?: SubagentInnerEvent;
}

export interface ToolCallDisplay {
  id: string;
  tool: string;
  input: Record<string, unknown>;
  output: string;
  status: "running" | "done" | "error";
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls?: ToolCallDisplay[];
  timestamp: number;
}

/** Opciones aditivas del envío de mensaje (Fase 05.1 — sesiones + adjuntos). */
export interface SendMessageOptions {
  session_id?: string; // D-122/D-123: el turno pertenece a una sesión persistente
  attachment_ids?: string[]; // D-118: adjuntos ya subidos que acompañan al turno
  /**
   * ADR 0005: `"text"` → el backend inyecta los PDF como TEXTO extraído (el modelo
   * activo no tiene visión, D-119) en vez de como bytes. Sin él: multimodal ("inline").
   */
  attachments_mode?: "inline" | "text";
  /**
   * Identificador del mensaje, generado UNA vez al escribirlo: los reintentos y la cola lo
   * conservan para que el servidor deduplique. Nunca es una prueba de autoridad.
   */
  client_message_id?: string;
  /**
   * Documento de pipeline al que se refería el mensaje al escribirlo ({doc_id, revision}); `null`
   * explícito = no había ninguno. Es una REFERENCIA: el owner y el origen los deriva el backend
   * del JWT del handshake, no de este campo ni de ningún otro del cliente.
   */
  pipeline_target?: PipelineTurnTarget | null;
  /**
   * CV-6: selección y vista del editor CAD (`lib/cadQuo.cadContext`). Es un DATO del cliente: el
   * backend lo valida contra el borrador antes de añadirlo al turno; nunca lleva índices.
   */
  cad_context?: Record<string, unknown> | null;
  /** Notebook abierto (ADR 0023). Sólo dice cuál y qué celda: el código y las salidas los lee el backend. */
  notebook_context?: { notebook_id: string; active_cell_id: string | null } | null;
}

export interface AgentWebSocket {
  // `opts` es ADITIVO: sin él el JSON emitido es bit-idéntico al de la Fase 0.
  send: (message: string, history: ChatMessage[], opts?: SendMessageOptions) => void;
  // HITL: reply to a tool_confirmation prompt. The router re-injects the decision
  // into the ADK runner ({"type":"confirmation","id":...,"approved":bool[,"payload"]}).
  // `payload` (additive — accepted by the backend from 04-04) carries the edited
  // typed plan back for plan-confirm actions (D-89); omitted for plain approve/reject.
  // `sessionId` (additive, Fase 05.1) — sin él el resume pierde la sesión (Pitfall 8).
  sendConfirmation: (
    id: string,
    approved: boolean,
    payload?: Record<string, unknown>,
    sessionId?: string
  ) => void;
  /** D-167: pide al backend cortar el turno en curso del chat. */
  sendCancel: (sessionId: string) => void;
  /** Avisa de que el chat está abierto: el backend le reenvía sus eventos de tareas y turnos. */
  sendWatch: (sessionId: string) => void;
  close: () => void;
}

/**
 * `onStatus` (opcional, aditivo — Fase 05.1): notifica apertura/cierre del socket
 * para que el store exponga `connected` (el dot de conexión del UI-SPEC §8 nunca
 * comunica el estado sólo por color). Omitirlo deja el comportamiento intacto.
 */
export function createAgentWebSocket(
  onEvent: (event: AgentEvent) => void,
  onStatus?: (connected: boolean) => void
): AgentWebSocket {
  let ws: WebSocket | null = null;
  let closed = false;
  let intentos = 0;
  // Chats que esta conexión ha tocado. El backend reenvía sólo los eventos de los chats vistos POR
  // CONEXIÓN: al reconectar hay que volver a anunciarlos todos (los de otro chat también avisan de
  // sus confirmaciones), o sus tareas y turnos automáticos dejan de llegar hasta reabrirlos.
  const vistos = new Set<string>();

  function reconectar(espera = esperaReconexion(intentos++)) {
    setTimeout(connect, espera);
  }

  function connect() {
    if (closed) return;
    // Con el token caducado (p. ej. tras suspender el equipo) el servidor corta antes de aceptar y
    // el navegador sólo ve un 1006: se renueva ANTES de abrir.
    const actual = getAccessToken();
    if (actual && tokenCaducado(actual)) {
      void renewAccessToken().then((renovado) => (renovado ? abrir() : reconectar(30_000)));
      return;
    }
    abrir();
  }

  function abrir() {
    if (closed) return;
    // Handshake autenticado: el owner del chat sale SIEMPRE del JWT (authenticate_websocket), nunca
    // de un campo del mensaje. El token se lee en cada (re)conexión para usar el renovado.
    const token = getAccessToken();
    ws = new WebSocket(
      `${WS_BASE}/api/agent/ws${token ? `?token=${encodeURIComponent(token)}` : ""}`,
    );

    ws.onopen = () => {
      intentos = 0;
      for (const id of vistos) ws?.send(JSON.stringify({ type: "watch", session_id: id }));
      onStatus?.(true);
    };

    ws.onmessage = (e) => {
      // Un socket cerrado por el cliente (cambio de cuenta) ya no entrega eventos a nadie.
      if (closed) return;
      try {
        const event = JSON.parse(e.data) as AgentEvent;
        perfEvent("agent", event);
        if (event.type === "session_created" && event.id) vistos.add(event.id);
        onEvent(event);
      } catch {
        // ignore parse errors
      }
    };

    ws.onclose = (e) => {
      if (closed) return;
      onStatus?.(false);
      if (e?.code === 4401) {
        // Token caducado: se intenta renovar el de la MISMA cuenta; si no se puede, se espera más
        // en vez de martillear el handshake cada segundo con un token que el servidor rechaza.
        void renewAccessToken().then((renewed) => reconectar(renewed ? 1000 : 30_000));
        return;
      }
      reconectar();
    };

    ws.onerror = () => {
      // onclose will fire after onerror, handles reconnect
    };
  }

  connect();

  return {
    send(message: string, history: ChatMessage[], opts?: SendMessageOptions) {
      const serializedHistory = history.map((m) => ({
        role: m.role,
        content: m.content,
      }));
      // Los campos existentes (type/content/history) se mantienen bit-idénticos;
      // session_id/attachment_ids SÓLO viajan cuando se pasan (extensión aditiva).
      const message_: Record<string, unknown> = {
        type: "message",
        content: message,
        history: serializedHistory,
      };
      if (opts?.session_id !== undefined) {
        message_.session_id = opts.session_id;
        vistos.add(opts.session_id);
      }
      if (opts?.attachment_ids !== undefined && opts.attachment_ids.length > 0) {
        message_.attachment_ids = opts.attachment_ids;
      }
      if (opts?.attachments_mode === "text") message_.attachments_mode = "text";
      if (opts?.cad_context && typeof opts.cad_context === "object") message_.cad_context = opts.cad_context;
      if (opts?.notebook_context) message_.notebook_context = opts.notebook_context;
      // Lista permitida: sólo estos dos campos del binding viajan, y nunca owner ni origen.
      if (typeof opts?.client_message_id === "string") message_.client_message_id = opts.client_message_id;
      if (opts?.pipeline_target !== undefined) {
        message_.pipeline_target = opts.pipeline_target
          ? { doc_id: opts.pipeline_target.doc_id, revision: opts.pipeline_target.revision }
          : null;
      }
      const payload = JSON.stringify(message_);

      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      } else {
        // Queue send after connection opens
        const interval = setInterval(() => {
          if (closed) {
            clearInterval(interval);
          } else if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(payload);
            clearInterval(interval);
          }
        }, 100);
        // Give up after 5s
        setTimeout(() => clearInterval(interval), 5000);
      }
    },
    sendConfirmation(
      id: string,
      approved: boolean,
      payload?: Record<string, unknown>,
      sessionId?: string
    ) {
      // `payload` viaja en el JSON del WS SÓLO cuando se pasa (extensión aditiva D-89).
      // `session_id` ídem (Fase 05.1): sin él el resume reanuda en la sesión equivocada.
      const message: Record<string, unknown> = { type: "confirmation", id, approved };
      if (payload !== undefined) message.payload = payload;
      if (sessionId !== undefined) {
        message.session_id = sessionId;
        vistos.add(sessionId);
      }
      const body = JSON.stringify(message);
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(body);
      } else {
        const interval = setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(body);
            clearInterval(interval);
          }
        }, 100);
        setTimeout(() => clearInterval(interval), 5000);
      }
    },
    sendCancel(sessionId: string) {
      // Sólo tiene sentido con el socket abierto: si no hay canal no hay turno que cortar.
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "cancel", session_id: sessionId }));
      }
    },
    sendWatch(sessionId: string) {
      // Sin socket abierto queda apuntado y se anuncia al abrir.
      vistos.add(sessionId);
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "watch", session_id: sessionId }));
      }
    },
    close() {
      closed = true;
      ws?.close();
    },
  };
}

// ── Topología de agentes (04-04 · GET /api/agent/topology) ──────────────────────
// Contrato documentado (RESEARCH Patrón 6 / 04-04 Task 2): el backend expone la
// allow-list D-83 por agente para que el cockpit muestre qué puede hacer cada uno.
// Dependencia BLANDA (wave 2): el endpoint lo entrega 04-04 en paralelo — este
// cliente degrada con gracia (404/red/parse → null) y jamás lanza.

export type AgentKind = "coordinator" | "sub_agent" | "service";

export interface AgentTopologyEntry {
  name: string;
  kind: AgentKind;
  tools: string[];
  classes?: Record<string, string>; // tool → clase de acción (D-83)
  /** ADR 0005: `false` cuando el agente existe en la topología pero está apagado por
   *  configuración (el researcher sin `QUASAR_RESEARCH_ENABLED`). Ausente = activo. */
  enabled?: boolean;
  /** ADR 0005 (D-165): tools MCP registradas para este agente (`mcp_<servidor>_*`). */
  dynamic_tools?: string[];
}

export interface AgentTopology {
  agents: AgentTopologyEntry[];
}

/**
 * GET /api/agent/topology — allow-list D-83 por agente. Tolerante por diseño:
 * cualquier fallo (endpoint aún no desplegado, red, JSON inválido) resuelve a
 * `null` y el cockpit renderiza las cards sin lista de tools, sin crash.
 */
export async function fetchAgentTopology(): Promise<AgentTopology | null> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/agent/topology`);
    if (!res.ok) return null;
    const data = (await res.json()) as AgentTopology;
    if (!data || !Array.isArray(data.agents)) return null;
    return data;
  } catch {
    return null;
  }
}

export async function sendAgentMessage(
  message: string,
  history: ChatMessage[]
): Promise<{ response: string; tool_calls: ToolCallDisplay[] }> {
  const serializedHistory = history.map((m) => ({ role: m.role, content: m.content }));
  const res = await fetch(`${API_BASE}/api/agent/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, history: serializedHistory }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Agent request failed" }));
    throw new Error(err.detail ?? "Agent request failed");
  }
  return res.json();
}

// ── Sesiones persistentes (05.1 · D-122/D-123) ──────────────────────────────────
// Contrato interface-first: los planes 07/11/12/13 implementan contra estos tipos.
// El backend los entrega en paralelo (dependencia BLANDA): todos los clientes de
// abajo siguen el patrón tolerante de `fetchAgentTopology` — cualquier fallo
// (endpoint aún no desplegado, red, JSON inválido) degrada a null/[]/false y
// JAMÁS lanza. El UI no guarda copia de la lista de sesiones (D-123).

export interface AgentSession {
  id: string;
  title: string;
  last_update_time: number;
  /** Proyecto del chat (ADR 0018); `null`/ausente = chat suelto. */
  project_id?: string | null;
}

export interface SessionHistory {
  id: string;
  title: string;
  /**
   * Historial proyectado con el MISMO adaptador que el WS (D-123): cada elemento es
   * un `AgentEvent`. Se tipa `unknown[]` a propósito — viene de la red y el store lo
   * valida elemento a elemento antes de reducirlo.
   */
  entries: unknown[];
  /** El chat tiene un turno en curso ahora mismo (aditivo; ausente = no). */
  turn_active?: boolean;
  /**
   * Lo que el turno en curso lleva emitido y aún no está en `entries`: los runtimes externos
   * (Claude Code, Codex, Devin) sólo persisten el turno al cerrarlo. `next_seq` es el
   * `turn_seq` del primer evento en vivo que falta por ver.
   */
  live_turn?: SessionLiveTurn | null;
}

export interface SessionLiveTurn {
  user_message: string | null;
  events: unknown[];
  next_seq: number;
}

/** GET /api/agent/sessions — lista de chats. Degrada a [] (empty state del UI-SPEC). */
export async function listAgentSessions(): Promise<AgentSession[]> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/agent/sessions`);
    if (!res.ok) return [];
    const data = (await res.json()) as { sessions?: AgentSession[] } | AgentSession[];
    const list = Array.isArray(data) ? data : data?.sessions;
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/**
 * GET /api/agent/sessions/{id} — historial de un chat. Degrada a null.
 *
 * El backend (05.1-04) emite HOY `entries` y `events` con la MISMA lista: un alias de
 * clave, no dos formatos — el test RED de Wave 0 exigía `events` y este cliente, ya
 * desplegado, exigía `entries`. Su SUMMARY deja escrito que debe converger a una sola
 * clave. Leemos las dos con `entries` primero: así el cliente sobrevive a CUALQUIERA
 * de los dos desenlaces de esa convergencia sin un segundo despliegue.
 */
export async function getAgentSession(id: string): Promise<SessionHistory | null> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/agent/sessions/${encodeURIComponent(id)}`);
    if (!res.ok) return null;
    const data = (await res.json()) as SessionHistory & { events?: unknown[] };
    if (!data || typeof data.id !== "string") return null;
    const lista = Array.isArray(data.entries)
      ? data.entries
      : Array.isArray(data.events)
        ? data.events
        : [];
    return { ...data, entries: lista };
  } catch {
    return null;
  }
}

/**
 * POST /api/agent/sessions — crea un chat nuevo. Degrada a null.
 *
 * Con `projectId` (ADR 0018) el chat nace dentro de ese proyecto y comparte su workspace.
 */
export async function createAgentSession(projectId?: string): Promise<AgentSession | null> {
  try {
    const res = await fetchWithAuth(
      `${API_BASE}/api/agent/sessions`,
      projectId
        ? { method: "POST", body: JSON.stringify({ project_id: projectId }) }
        : { method: "POST" },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as AgentSession;
    if (!data || typeof data.id !== "string") return null;
    return data;
  } catch {
    return null;
  }
}

/** PATCH /api/agent/sessions/{id} — renombra. Degrada a false (el UI revierte). */
export async function renameAgentSession(id: string, title: string): Promise<boolean> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/agent/sessions/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** DELETE /api/agent/sessions/{id} — borra chat + workspace (D-120). Degrada a false. */
export async function deleteAgentSession(id: string): Promise<boolean> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/agent/sessions/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    return res.ok;
  } catch {
    return false;
  }
}

// ── Proyectos del agente (ADR 0018) ─────────────────────────────────────────────
// Un proyecto agrupa chats que comparten workspace. Mismo patrón tolerante que las
// sesiones: nunca lanza, degrada a null/[]/false.

export interface AgentProject {
  id: string;
  name: string;
  description: string;
  created: string | null;
  /** Chats vinculados (ids). */
  sessions: string[];
}

function esProyecto(x: unknown): x is AgentProject {
  return !!x && typeof (x as AgentProject).id === "string" && typeof (x as AgentProject).name === "string";
}

/** GET /api/agent/projects — degrada a []. */
export async function listAgentProjects(): Promise<AgentProject[]> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/agent/projects`);
    if (!res.ok) return [];
    const data = (await res.json()) as { projects?: unknown[] };
    return Array.isArray(data?.projects) ? data.projects.filter(esProyecto) : [];
  } catch {
    return [];
  }
}

/** POST /api/agent/projects — proyecto vacío. Degrada a null. */
export async function createAgentProject(name: string): Promise<AgentProject | null> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/agent/projects`, {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;
    return esProyecto(data) ? data : null;
  } catch {
    return null;
  }
}

/**
 * POST /api/agent/projects con `from_session` — convierte un chat en proyecto moviendo su
 * material (ADR 0018 §6). Devuelve el proyecto o un error legible (409: el chat ya tiene
 * proyecto o tareas en curso).
 */
export async function convertSessionToProject(
  sessionId: string,
  name?: string,
): Promise<{ project: AgentProject | null; error: string | null }> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/agent/projects`, {
      method: "POST",
      body: JSON.stringify(name ? { from_session: sessionId, name } : { from_session: sessionId }),
    });
    const data = (await res.json().catch(() => null)) as unknown;
    if (!res.ok) {
      const detalle = (data as { detail?: unknown } | null)?.detail;
      return { project: null, error: typeof detalle === "string" ? detalle : `HTTP ${res.status}` };
    }
    return { project: esProyecto(data) ? data : null, error: null };
  } catch (e) {
    return { project: null, error: e instanceof Error ? e.message : String(e) };
  }
}

/** PATCH /api/agent/projects/{id} — renombra. Degrada a false. */
export async function renameAgentProject(id: string, name: string): Promise<boolean> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/agent/projects/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** DELETE /api/agent/projects/{id} — sólo sin chats (409 si le queda alguno). Degrada a false. */
export async function deleteAgentProject(id: string): Promise<boolean> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/agent/projects/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    return res.ok;
  } catch {
    return false;
  }
}

// ── Abrir el workspace fuera de Quasar ──────────────────────────────────────────
// El backend lanza el programa en la máquina del ingeniero sobre la carpeta del workspace
// del chat (la del proyecto si tiene uno). Sólo funciona en la app de escritorio.

export type WorkspaceOpener = "explorer" | "vscode" | "devin" | "terminal";

export const WORKSPACE_OPENERS: readonly WorkspaceOpener[] = ["explorer", "vscode", "devin", "terminal"];

/** GET /api/agent/workspace-openers — qué destinos hay instalados. Degrada a todo `false`. */
export async function getWorkspaceOpeners(): Promise<Record<WorkspaceOpener, boolean>> {
  const ninguno = { explorer: false, vscode: false, devin: false, terminal: false };
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/agent/workspace-openers`);
    if (!res.ok) return ninguno;
    const data = (await res.json()) as { openers?: Partial<Record<WorkspaceOpener, unknown>> };
    const o = data?.openers ?? {};
    return {
      explorer: o.explorer === true,
      vscode: o.vscode === true,
      devin: o.devin === true,
      terminal: o.terminal === true,
    };
  } catch {
    return ninguno;
  }
}

/** POST /api/agent/sessions/{id}/workspace/open — `null` si se abrió, o el error legible. */
export async function openSessionWorkspace(sessionId: string, target: WorkspaceOpener): Promise<string | null> {
  try {
    const res = await fetchWithAuth(
      `${API_BASE}/api/agent/sessions/${encodeURIComponent(sessionId)}/workspace/open`,
      { method: "POST", body: JSON.stringify({ target }) },
    );
    if (res.ok) return null;
    const data = (await res.json().catch(() => null)) as { detail?: unknown } | null;
    return typeof data?.detail === "string" ? data.detail : `HTTP ${res.status}`;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

// ── Ficheros del workspace del chat (ADR 0005 · D-163) ──────────────────────────

export type SessionFileKind = "attachment" | "research" | "output" | "skill" | "other";

export interface SessionFile {
  /** Ruta relativa al workspace del chat (POSIX). */
  path: string;
  size: number;
  modified: number;
  kind: SessionFileKind;
}

/** GET /api/agent/sessions/{id}/files — lo mismo que ve la tool del agente. Degrada a []. */
export async function listSessionFiles(sessionId: string): Promise<SessionFile[]> {
  try {
    const res = await fetchWithAuth(
      `${API_BASE}/api/agent/sessions/${encodeURIComponent(sessionId)}/files`
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { files?: SessionFile[] };
    return Array.isArray(data?.files) ? data.files : [];
  } catch {
    return [];
  }
}

/**
 * GET /api/agent/sessions/{id}/files/{path} — descarga un fichero del workspace.
 *
 * Va por `fetchWithAuth` (el JWT viaja en header; un `<a href>` directo no lo lleva) y
 * se entrega como blob con `<a download>`. Cada segmento de la ruta se codifica por
 * separado para conservar las barras. Degrada a false.
 */
export async function downloadSessionFile(sessionId: string, path: string): Promise<boolean> {
  try {
    const ruta = path.split("/").map(encodeURIComponent).join("/");
    const res = await fetchWithAuth(
      `${API_BASE}/api/agent/sessions/${encodeURIComponent(sessionId)}/files/${ruta}`
    );
    if (!res.ok) return false;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = path.split("/").pop() || "fichero";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

/** Extensiones Markdown que se pueden exportar a PDF (`GET /sessions/{id}/pdf/{path}`). */
export function isMarkdownPath(path: string): boolean {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return ext === "md" || ext === "markdown";
}

/**
 * Exporta un Markdown del workspace del chat a PDF y lo descarga. El backend lo genera al
 * vuelo con el mismo motor que la tool `export_document` de QUO, sin escribirlo en
 * `outputs/`. El nombre se pone aquí (`<nombre>.pdf`), sin depender de la cabecera.
 */
export async function downloadSessionFileAsPdf(sessionId: string, path: string): Promise<boolean> {
  try {
    const ruta = path.split("/").map(encodeURIComponent).join("/");
    const res = await fetchWithAuth(
      `${API_BASE}/api/agent/sessions/${encodeURIComponent(sessionId)}/pdf/${ruta}`
    );
    if (!res.ok) return false;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const base = (path.split("/").pop() || "documento").replace(/\.(md|markdown)$/i, "");
    a.download = `${base}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

/** Cap del visor: un fichero de texto mayor se ofrece sólo como descarga. */
export const FILE_VIEWER_MAX_BYTES = 2 * 1024 * 1024;

/**
 * Lee un fichero de TEXTO del workspace para el visor (D-171). Mismo endpoint que la
 * descarga; el cap evita traer al DOM un log de cientos de MB. Nunca lanza.
 */
export async function readSessionFileText(
  sessionId: string,
  path: string
): Promise<{ text: string } | { error: string }> {
  try {
    const ruta = path.split("/").map(encodeURIComponent).join("/");
    const res = await fetchWithAuth(
      `${API_BASE}/api/agent/sessions/${encodeURIComponent(sessionId)}/files/${ruta}`
    );
    if (!res.ok) return { error: `No se pudo abrir «${path}» (HTTP ${res.status})` };
    const blob = await res.blob();
    if (blob.size > FILE_VIEWER_MAX_BYTES) {
      return { error: `«${path}» supera los ${FILE_VIEWER_MAX_BYTES / (1024 * 1024)} MB del visor: descárgalo.` };
    }
    return { text: await blob.text() };
  } catch {
    return { error: `No se pudo abrir «${path}»` };
  }
}

// ── Servidores MCP externos (ADR 0005 · D-165) ──────────────────────────────────

export type McpTransport = "stdio" | "http" | "sse";

export interface McpServerInput {
  name: string;
  transport: McpTransport;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  read_only?: boolean;
}

/** Vista pública de un servidor: SIN valores de secretos (sólo sus claves). */
export interface McpServerView {
  name: string;
  transport: McpTransport;
  command: string | null;
  args: string[];
  env_keys: string[];
  url: string | null;
  header_keys: string[];
  read_only: boolean;
  enabled: boolean;
  tools: { name: string; description: string }[];
  installed_at: string | null;
  prefix: string;
}

export async function _detail(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { detail?: unknown };
    return typeof data?.detail === "string" ? data.detail : fallback;
  } catch {
    return fallback;
  }
}

export async function listMcpServers(): Promise<{ enabled: boolean; servers: McpServerView[] }> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/agent/mcp/servers`);
    if (!res.ok) return { enabled: true, servers: [] };
    const data = (await res.json()) as { enabled?: boolean; servers?: McpServerView[] };
    return { enabled: data.enabled !== false, servers: Array.isArray(data.servers) ? data.servers : [] };
  } catch {
    return { enabled: true, servers: [] };
  }
}

export async function probeMcpServer(
  input: McpServerInput
): Promise<{ tools: { name: string; description: string }[] } | { error: string }> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/agent/mcp/servers/probe`, {
      method: "POST",
      body: JSON.stringify(input),
    });
    if (!res.ok) return { error: await _detail(res, "No se pudo conectar con el servidor MCP") };
    const data = (await res.json()) as { tools?: { name: string; description: string }[] };
    return { tools: Array.isArray(data.tools) ? data.tools : [] };
  } catch {
    return { error: "No se pudo conectar con el servidor MCP" };
  }
}

export async function installMcpServer(input: McpServerInput): Promise<McpServerView | { error: string }> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/agent/mcp/servers`, {
      method: "POST",
      body: JSON.stringify(input),
    });
    if (!res.ok) return { error: await _detail(res, "No se pudo instalar el servidor MCP") };
    return (await res.json()) as McpServerView;
  } catch {
    return { error: "No se pudo instalar el servidor MCP" };
  }
}

export async function patchMcpServer(
  name: string,
  patch: { enabled?: boolean; read_only?: boolean }
): Promise<boolean> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/agent/mcp/servers/${encodeURIComponent(name)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function removeMcpServer(name: string): Promise<boolean> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/agent/mcp/servers/${encodeURIComponent(name)}`, {
      method: "DELETE",
    });
    return res.ok;
  } catch {
    return false;
  }
}

// ── Catálogo de modelos del proveedor (05.1 · D-119/D-125) ──────────────────────

export interface ModelCatalogEntry {
  id: string;
  /** true → soporta imágenes · false → no · null → metadata desconocida (openai-compatible). */
  vision: boolean | null;
  label?: string;
}

export interface ModelCatalog {
  provider: string;
  models: ModelCatalogEntry[];
  fetched_at: string;
}

/**
 * GET /api/system/provider/models — catálogo real proxificado (la key jamás llega
 * al frontend, D-124). Espeja la degradación honesta de `/physics-capabilities`:
 * catálogo caído → null, y el UI ofrece input libre ("Catálogo no disponible —
 * escribe el id del modelo manualmente").
 */
export async function fetchModelCatalog(): Promise<ModelCatalog | null> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/system/provider/models`);
    if (!res.ok) return null;
    const data = (await res.json()) as ModelCatalog;
    if (!data || !Array.isArray(data.models)) return null;
    return data;
  } catch {
    return null;
  }
}

// ── Adjuntos del workspace de la sesión (05.1 · D-118/D-121) ────────────────────

/** Límites por defecto — el copy de error interpola SIEMPRE el valor real (UI-SPEC). */
export const ATTACHMENT_MAX_MB = 10;
export const ATTACHMENT_MAX_PER_SESSION = 20;

/**
 * POST /api/agent/sessions/{id}/attachments — sube un fichero al workspace del chat.
 *
 * Nunca lanza: resuelve a `AttachmentRef` o a `{error}` con el copy exacto de la
 * tabla de Copywriting del UI-SPEC. El `Content-Type` NO se fija a mano — con un
 * `FormData` el browser debe poner él mismo el boundary del multipart (y
 * `fetchWithAuth` ya respeta ese caso).
 */
export async function uploadAttachment(
  sessionId: string,
  file: File,
  // Documentos pedidos (11-39 · D-192): con `link`, el adjunto se enlaza a la entrada
  // `itemIndex` de la solicitud `requestId` de `request_documents_from_user` (11-30). Sin él, el
  // `FormData` es exactamente el de siempre (firma retrocompatible).
  link?: { requestId: string; itemIndex: number }
): Promise<AttachmentRef | { error: string }> {
  try {
    const body = new FormData();
    body.append("file", file);
    if (link) {
      body.append("request_id", link.requestId);
      body.append("item_index", String(link.itemIndex));
    }
    const res = await fetchWithAuth(
      `${API_BASE}/api/agent/sessions/${encodeURIComponent(sessionId)}/attachments`,
      { method: "POST", body }
    );

    if (!res.ok) {
      // Enlace rechazado (11-30): 404 solicitud de otro chat, 422 entrada inexistente, 415 no-PDF.
      // El `detail` del backend es el error legible de la fila de la tarjeta.
      if (link && (res.status === 404 || res.status === 415 || res.status === 422)) {
        return { error: await _detail(res, `HTTP ${res.status}`) };
      }
      if (res.status === 413) {
        return { error: `«${file.name}» supera el límite de ${ATTACHMENT_MAX_MB} MB por archivo` };
      }
      if (res.status === 409) {
        return { error: `Límite de ${ATTACHMENT_MAX_PER_SESSION} adjuntos por chat alcanzado` };
      }
      if (res.status === 415) {
        // Degradación honesta por tipo: el motivo real, no un "error" genérico.
        if (file.type === "application/pdf") return { error: "El modelo activo no soporta PDF" };
        if (file.type.startsWith("image/")) {
          return {
            error:
              "El modelo activo no soporta imágenes — elige un modelo con visión para adjuntar",
          };
        }
      }
      return { error: `No se pudo subir «${file.name}». Reintentar` };
    }

    const data = (await res.json()) as AttachmentRef;
    if (!data || typeof data.id !== "string") {
      return { error: `No se pudo subir «${file.name}». Reintentar` };
    }
    return data;
  } catch {
    return { error: `No se pudo subir «${file.name}». Reintentar` };
  }
}
