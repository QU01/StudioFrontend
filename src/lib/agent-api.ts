import { fetchWithAuth } from "./auth";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
const WS_BASE = API_BASE.replace(/^http/, "ws");

// ── Provider / model / key wiring (D-24, RQ-X-1) ────────────────────────────────

export type ProviderId =
  | "gemini"
  | "ollama"
  | "openai_compatible"
  | "openrouter"
  | "codex";

/**
 * Proveedores que NO llevan API key. `codex` usa la suscripción ChatGPT del propio
 * usuario a través del CLI de Codex (`~/.codex/auth.json`, creado por `codex login`):
 * pedirle una clave sería pedirle algo que en ese proveedor no existe.
 */
export const PROVIDERS_SIN_CLAVE: readonly ProviderId[] = ["codex"];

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
    | "thinking"; // {content} ← Part(thought=True): reasoning_content/thinking_blocks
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
  state?: "idle" | "running" | "blocked"; // agent_state: estado derivado del agente
  mode?: "production" | "research"; // session_mode: modo de sesión (D-92)
  verdict?: AgentVerdict; // verdict: dato tipado del verification_agent
  payload?: Record<string, unknown>; // tool_confirmation con plan parseado (D-89)
  // ── Additive Fase 05.1 (todos opcionales — consumidores viejos los ignoran) ──
  run_id?: string; // run_progress: id de la corrida del RunRegistry
  status?: string; // run_progress: running | done | failed | stopped
  progress?: Record<string, unknown>; // run_progress: {phase, evals_done, n_evals, …}
  model_id?: string; // text_chunk: modelo que generó el turno (D-125)
  attachments?: { id: string; filename: string; mime: string }[]; // adjuntos del turno (D-118)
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

  function connect() {
    if (closed) return;
    ws = new WebSocket(`${WS_BASE}/api/agent/ws`);

    ws.onopen = () => {
      onStatus?.(true);
    };

    ws.onmessage = (e) => {
      try {
        const event = JSON.parse(e.data) as AgentEvent;
        onEvent(event);
      } catch {
        // ignore parse errors
      }
    };

    ws.onclose = () => {
      onStatus?.(false);
      if (!closed) {
        // Single reconnect attempt after 1s
        setTimeout(connect, 1000);
      }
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
      if (opts?.session_id !== undefined) message_.session_id = opts.session_id;
      if (opts?.attachment_ids !== undefined && opts.attachment_ids.length > 0) {
        message_.attachment_ids = opts.attachment_ids;
      }
      const payload = JSON.stringify(message_);

      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      } else {
        // Queue send after connection opens
        const interval = setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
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
      if (sessionId !== undefined) message.session_id = sessionId;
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

/** POST /api/agent/sessions — crea un chat nuevo. Degrada a null. */
export async function createAgentSession(): Promise<AgentSession | null> {
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/agent/sessions`, { method: "POST" });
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
  file: File
): Promise<AttachmentRef | { error: string }> {
  try {
    const body = new FormData();
    body.append("file", file);
    const res = await fetchWithAuth(
      `${API_BASE}/api/agent/sessions/${encodeURIComponent(sessionId)}/attachments`,
      { method: "POST", body }
    );

    if (!res.ok) {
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
