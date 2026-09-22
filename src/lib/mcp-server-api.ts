import { fetchWithAuth, getAccessToken } from "./auth";

// ── Studio como servidor MCP local para agentes externos (ADR 0006) ─────────────
//
// REST de gestión (`/api/mcp-server/*`, JWT de Studio) + canal de eventos global
// (`/api/events/ws?token=<JWT>`). Por el canal llegan las aprobaciones HITL que piden
// los agentes externos y los `tool_start`/`tool_end` de sus llamadas, para que los
// lienzos se actualicen igual que cuando actúa QUO.

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
const WS_BASE = API_BASE.replace(/^http/, "ws");

export interface ExternalSessionView {
  session_id: string;
  client: string;
  client_version: string;
  created: number;
  last_seen: number;
  calls: number;
}

export interface McpServerStatus {
  enabled: boolean;
  env_locked: boolean;
  url: string;
  sessions: ExternalSessionView[];
  pending_approvals: number;
  ui_subscribers: number;
  sdk_version: string;
}

export interface McpSnippet {
  client: string;
  label: string;
  language: string;
  content: string;
}

export interface ExternalApproval {
  id: string;
  session_id: string;
  client: string;
  tool: string;
  hint: string;
  payload: unknown;
  created: number;
  expires_at: number;
}

/** Evento del canal global (`tool_start`, `tool_end`, `external_approval`, …). */
export interface StudioEvent {
  type: string;
  ts?: number;
  resync?: boolean;
  [key: string]: unknown;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body?.detail) detail = body.detail;
    } catch {
      // cuerpo no JSON
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

export async function fetchMcpServerStatus(): Promise<McpServerStatus | null> {
  try {
    return await json<McpServerStatus>(await fetchWithAuth(`${API_BASE}/api/mcp-server/status`));
  } catch {
    return null;
  }
}

export async function setMcpServerEnabled(enabled: boolean): Promise<boolean> {
  const res = await fetchWithAuth(`${API_BASE}/api/mcp-server/enabled`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
  return (await json<{ enabled: boolean }>(res)).enabled;
}

export async function revealMcpToken(): Promise<string> {
  return (await json<{ token: string }>(await fetchWithAuth(`${API_BASE}/api/mcp-server/token`))).token;
}

export async function rotateMcpToken(): Promise<string> {
  const res = await fetchWithAuth(`${API_BASE}/api/mcp-server/token/rotate`, { method: "POST" });
  return (await json<{ token: string }>(res)).token;
}

export async function fetchMcpSnippets(): Promise<McpSnippet[]> {
  const res = await fetchWithAuth(`${API_BASE}/api/mcp-server/snippets`);
  return (await json<{ snippets: McpSnippet[] }>(res)).snippets;
}

export async function forgetExternalSession(sid: string): Promise<boolean> {
  const res = await fetchWithAuth(`${API_BASE}/api/mcp-server/sessions/${encodeURIComponent(sid)}`, {
    method: "DELETE",
  });
  return res.ok;
}

export async function respondExternalApproval(id: string, approved: boolean): Promise<boolean> {
  const res = await fetchWithAuth(`${API_BASE}/api/mcp-server/approvals/${encodeURIComponent(id)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ approved }),
  });
  return res.ok;
}

// ── Canal de eventos (singleton con reconexión) ────────────────────────────────

type Handler = (event: StudioEvent) => void;

const handlers = new Set<Handler>();
let socket: WebSocket | null = null;
let retry = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

function scheduleReconnect() {
  if (timer || handlers.size === 0) return;
  // Backoff exponencial acotado: 1 s, 2 s, 4 s… hasta 30 s.
  const delay = Math.min(30_000, 1000 * 2 ** Math.min(retry, 5));
  retry += 1;
  timer = setTimeout(() => {
    timer = null;
    connect();
  }, delay);
}

function connect() {
  if (typeof window === "undefined" || socket || handlers.size === 0) return;
  const token = getAccessToken();
  if (!token) {
    scheduleReconnect(); // sin sesión todavía: se reintenta al iniciarla
    return;
  }
  const ws = new WebSocket(`${WS_BASE}/api/events/ws?token=${encodeURIComponent(token)}`);
  socket = ws;
  ws.onopen = () => {
    retry = 0;
  };
  ws.onmessage = (e) => {
    let event: StudioEvent;
    try {
      event = JSON.parse(e.data) as StudioEvent;
    } catch {
      return;
    }
    if (event.type === "ping") return;
    handlers.forEach((h) => h(event));
  };
  ws.onclose = () => {
    if (socket === ws) socket = null;
    scheduleReconnect(); // 4401 incluido: el token puede haberse refrescado
  };
}

/** Suscribe al canal global; abre la conexión con el primer suscriptor. */
export function subscribeStudioEvents(handler: Handler): () => void {
  handlers.add(handler);
  connect();
  return () => {
    handlers.delete(handler);
    if (handlers.size === 0) {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      socket?.close();
      socket = null;
    }
  };
}
