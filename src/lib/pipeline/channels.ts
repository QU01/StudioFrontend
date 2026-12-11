import { fetchWithAuth, getAccessToken } from "@/lib/auth";
import type { DocEvent, OpenDocument, RunEvent, RunManifest } from "./contracts";
import { pipelineWsUrl } from "./ws";

/** Same default as the rest of the app (lib/api.ts); resolved here to keep this module light. */
export const DEFAULT_API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

export type AuthedFetch = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Authenticated fetch. Without an override it is the shared `fetchWithAuth` (token refresh and
 * login redirect included); a custom `fetchImpl` only adds the bearer so tests can inject a fake.
 */
export function createAuthedFetch(fetchImpl?: typeof fetch): AuthedFetch {
  if (!fetchImpl) return fetchWithAuth;
  return (url, init = {}) => {
    const headers = new Headers(init.headers ?? {});
    const token = getAccessToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (!(init.body instanceof FormData) && !headers.has("Content-Type") && init.method && init.method !== "GET") headers.set("Content-Type", "application/json");
    return fetchImpl(url, { ...init, headers });
  };
}

/**
 * - `connecting` / `open`: normal life cycle.
 * - `reconnecting`: the socket dropped; a retry is scheduled.
 * - `connection_lost`: three consecutive attempts failed although the backend answers (network).
 * - `backend_down`: the backend does not answer at all.
 * - `session_expired`: close code 4401 or HTTP 401; nothing is retried.
 * - `closed`: finished on purpose (run reached a terminal state).
 */
export type ChannelStatus = "connecting" | "open" | "reconnecting" | "connection_lost" | "backend_down" | "session_expired" | "closed";
export type RunChannelEvent = RunEvent | { type: "snapshot"; manifest: RunManifest; last_seq: number };

interface SocketLike {
  onopen: ((event?: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  onerror: ((event?: unknown) => void) | null;
  close(code?: number): void;
}
export interface ChannelDeps {
  apiBase?: string;
  authedFetch?: AuthedFetch;
  WebSocketImpl?: new (url: string) => SocketLike;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
  wsUrl?: (path: string) => string;
  getActiveDocument?: () => Promise<OpenDocument | null>;
}

const INITIAL_DELAY_MS = 1000;
const MAX_DELAY_MS = 30_000;
const LOST_AFTER_FAILURES = 3;
const TERMINAL_RUN = new Set(["success", "error", "stopped", "interrupted"]);
const SESSION_EXPIRED_CLOSE = 4401;

interface Control { reconnected: boolean; finish(): void }
interface ChannelConfig {
  wsPath(reconnect: boolean): string;
  probe(): Promise<Response>;
  onMessage(message: Record<string, unknown>, control: Control): void;
  onStatus?: (status: ChannelStatus) => void;
}

/**
 * One socket with exponential backoff. Every attempt first checks the backend over HTTP (which
 * also refreshes the token), so a dead backend, an expired session and a flaky network are told
 * apart. Retries use a single timer each; there is no polling loop.
 */
function openChannel(config: ChannelConfig, deps: ChannelDeps): () => void {
  const WS = deps.WebSocketImpl ?? (globalThis.WebSocket as unknown as new (url: string) => SocketLike);
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>));
  const wsUrl = deps.wsUrl ?? pipelineWsUrl;
  let stopped = false, socket: SocketLike | null = null, timer: unknown = null;
  let delay = INITIAL_DELAY_MS, failures = 0, opens = 0;
  let status: ChannelStatus | null = null;

  const set = (next: ChannelStatus) => {
    if (next === status) return;
    status = next;
    config.onStatus?.(next);
  };
  const halt = (final: ChannelStatus) => {
    stopped = true;
    if (timer !== null) { clearTimer(timer); timer = null; }
    const current = socket;
    socket = null;
    current?.close();
    set(final);
  };
  const schedule = () => {
    if (stopped || timer !== null) return;
    timer = setTimer(() => { timer = null; void attempt(); }, delay);
    delay = Math.min(MAX_DELAY_MS, delay * 2);
  };
  async function attempt(): Promise<void> {
    if (stopped) return;
    if (status === null) set("connecting");
    let probe: Response;
    try { probe = await config.probe(); } catch {
      if (stopped) return;
      set("backend_down");
      schedule();
      return;
    }
    if (stopped) return;
    if (probe.status === 401) { halt("session_expired"); return; }
    let url: string;
    try { url = wsUrl(config.wsPath(opens > 0)); } catch { halt("session_expired"); return; }
    const ws = new WS(url);
    socket = ws;
    ws.onopen = () => {
      if (socket !== ws || stopped) return;
      const reconnected = opens > 0;
      opens += 1; failures = 0; delay = INITIAL_DELAY_MS;
      set("open");
      control.reconnected = reconnected;
    };
    ws.onmessage = (event) => {
      if (socket !== ws || stopped) return;
      let message: unknown;
      try { message = JSON.parse(String(event.data)); } catch { return; }
      if (!message || typeof message !== "object") return;
      config.onMessage(message as Record<string, unknown>, control);
    };
    ws.onclose = (event) => {
      if (socket !== ws) return;
      socket = null;
      if (stopped) return;
      if (event.code === SESSION_EXPIRED_CLOSE) { halt("session_expired"); return; }
      failures += 1;
      set(failures >= LOST_AFTER_FAILURES ? "connection_lost" : "reconnecting");
      schedule();
    };
  }
  const control: Control = { reconnected: false, finish: () => halt("closed") };
  void attempt();
  return () => {
    stopped = true;
    if (timer !== null) { clearTimer(timer); timer = null; }
    const current = socket;
    socket = null;
    current?.close();
  };
}

/** Document events for the signed-in user. After a reconnect the active document is requested again. */
export function openDocumentsChannel(onEvent: (event: DocEvent) => void, onStatus?: (status: ChannelStatus) => void, deps: ChannelDeps = {}): () => void {
  const base = deps.apiBase ?? DEFAULT_API_BASE;
  const authed = deps.authedFetch ?? createAuthedFetch();
  const activeUrl = `${base}/api/pipeline/documents/active`;
  const getActive = deps.getActiveDocument ?? (async () => {
    const response = await authed(activeUrl);
    return response.ok && response.status !== 204 ? await response.json() as OpenDocument : null;
  });
  const resync = async () => {
    try {
      const active = await getActive();
      if (active) onEvent({ type: "doc.replaced", doc_id: active.doc_id, revision: active.revision });
    } catch { /* the next event or reconnect resyncs again */ }
  };
  return openChannel({
    wsPath: () => "/api/pipeline/documents/ws",
    probe: () => authed(activeUrl),
    onStatus,
    onMessage: (message, control) => {
      if (message.type === "ping") return;
      // The server subscribes before it sends hello, so asking for the document now cannot miss a patch.
      if (message.type === "hello") { if (control.reconnected) void resync(); return; }
      if (typeof message.type === "string") onEvent(message as unknown as DocEvent);
    },
  }, deps);
}

/** Snapshot plus ordered events of one run; resumes from the last delivered seq after a drop. */
export function openRunChannel(runId: string, onEvent: (event: RunChannelEvent) => void, onStatus?: (status: ChannelStatus) => void, deps: ChannelDeps = {}): () => void {
  const base = deps.apiBase ?? DEFAULT_API_BASE;
  const authed = deps.authedFetch ?? createAuthedFetch();
  const id = encodeURIComponent(runId);
  let lastSeq = 0;
  return openChannel({
    wsPath: (reconnect) => `/api/pipeline/runs/${id}/ws${reconnect || lastSeq > 0 ? `?after_seq=${lastSeq}` : ""}`,
    probe: () => authed(`${base}/api/pipeline/runs/${id}`),
    onStatus,
    onMessage: (message, control) => {
      if (message.type === "ping") return;
      if (message.type === "snapshot") {
        const last = message.last_seq;
        if (typeof last === "number" && last > lastSeq) lastSeq = last;
        onEvent(message as unknown as RunChannelEvent);
        const manifest = message.manifest as { status?: string } | undefined;
        if (manifest?.status && TERMINAL_RUN.has(manifest.status)) control.finish();
        return;
      }
      const seq = message.seq;
      if (typeof seq !== "number" || seq <= lastSeq) return;
      lastSeq = seq;
      onEvent(message as unknown as RunEvent);
      if (message.type === "run" && typeof message.status === "string" && TERMINAL_RUN.has(message.status)) control.finish();
    },
  }, deps);
}
