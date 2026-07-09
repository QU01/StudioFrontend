import { fetchWithAuth } from "./auth";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
const WS_BASE = API_BASE.replace(/^http/, "ws");

// ── Provider / model / key wiring (D-24, RQ-X-1) ────────────────────────────────

export type ProviderId = "gemini" | "ollama" | "openai_compatible" | "openrouter";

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
    | "session_mode"; // {mode} ← production/research provenance tint (D-92)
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

export interface AgentWebSocket {
  send: (message: string, history: ChatMessage[]) => void;
  // HITL: reply to a tool_confirmation prompt. The router re-injects the decision
  // into the ADK runner ({"type":"confirmation","id":...,"approved":bool[,"payload"]}).
  // `payload` (additive — accepted by the backend from 04-04) carries the edited
  // typed plan back for plan-confirm actions (D-89); omitted for plain approve/reject.
  sendConfirmation: (id: string, approved: boolean, payload?: Record<string, unknown>) => void;
  close: () => void;
}

export function createAgentWebSocket(onEvent: (event: AgentEvent) => void): AgentWebSocket {
  let ws: WebSocket | null = null;
  let closed = false;

  function connect() {
    if (closed) return;
    ws = new WebSocket(`${WS_BASE}/api/agent/ws`);

    ws.onmessage = (e) => {
      try {
        const event = JSON.parse(e.data) as AgentEvent;
        onEvent(event);
      } catch {
        // ignore parse errors
      }
    };

    ws.onclose = () => {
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
    send(message: string, history: ChatMessage[]) {
      const serializedHistory = history.map((m) => ({
        role: m.role,
        content: m.content,
      }));
      const payload = JSON.stringify({
        type: "message",
        content: message,
        history: serializedHistory,
      });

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
    sendConfirmation(id: string, approved: boolean, payload?: Record<string, unknown>) {
      // `payload` viaja en el JSON del WS SÓLO cuando se pasa (extensión aditiva D-89).
      const message: Record<string, unknown> = { type: "confirmation", id, approved };
      if (payload !== undefined) message.payload = payload;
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
