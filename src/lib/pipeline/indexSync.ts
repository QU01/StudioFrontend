import { DJANGO_API_BASE, getAccessToken } from "@/lib/auth";
import { createAuthedFetch, type AuthedFetch } from "./channels";
import type { DocEvent, IndexOutboxEntry, PipelineListItem } from "./contracts";

/**
 * Pushes the local backend's index outbox to Django (D-213, D-217). Only metadata travels: ids,
 * names, project, version, hashes and run status. Graph content never leaves the machine
 * (T-11.5-32-01), so every payload is rebuilt from a whitelist instead of forwarded.
 */
export interface IndexOutboxApi {
  getIndexOutbox(): Promise<IndexOutboxEntry[]>;
  ackIndexOutbox(acks: { entry_id: string; remote_id?: number }[]): Promise<{ pending: number }>;
  /** Optional: lets a legacy-imported document find its Django row through `legacy_remote_id`. */
  listDocuments?(): Promise<PipelineListItem[]>;
}
export interface IndexSyncOptions {
  djangoBase?: string;
  /** Test seam: replaces fetchWithAuth (the bearer is still attached). */
  fetchImpl?: typeof fetch;
}
export interface FlushResult { acked: number; failed: number; skipped: number }

/** Thrown internally when Django does not answer; the rest of the batch is left for the next event. */
class IndexUnavailable extends Error {}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? value as Record<string, unknown> : {});
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const text = (value: unknown, fallback = ""): string => (typeof value === "string" ? value : fallback);
const rows = (body: unknown): unknown[] => (Array.isArray(body) ? body : Array.isArray(record(body).results) ? record(body).results as unknown[] : []);

function pipelineBody(payload: Record<string, unknown>) {
  const project = record(payload.project);
  return {
    local_id: text(payload.local_id), name: text(payload.name), project: num(project.remote_id),
    current_version: num(payload.current_version) ?? 0, sha256: text(payload.sha256), last_origin: text(payload.last_origin),
  };
}
function runBody(payload: Record<string, unknown>, pipeline: number | null) {
  const status = text(payload.status);
  return {
    run_id: text(payload.run_id), pipeline, pipeline_version: num(payload.version), run_number: num(payload.run_number),
    status: status === "queued" ? "pending" : status, started_at: payload.started_at ?? null, finished_at: payload.finished_at ?? null,
    sha256: text(payload.sha256), graph_sha256: text(payload.graph_sha256), started_by: text(payload.started_by),
    con_nodos_demo: payload.con_nodos_demo === true,
  };
}

const inFlight = new WeakMap<object, Promise<FlushResult>>();

/** One sequential pass over the outbox; each entry gets a single attempt and failures stay pending. */
export async function flushIndexOutbox(api: IndexOutboxApi, opts: IndexSyncOptions = {}): Promise<FlushResult> {
  const running = inFlight.get(api);
  if (running) return running;
  const pass = runFlush(api, opts);
  inFlight.set(api, pass);
  try { return await pass; } finally { inFlight.delete(api); }
}

async function runFlush(api: IndexOutboxApi, opts: IndexSyncOptions): Promise<FlushResult> {
  const result: FlushResult = { acked: 0, failed: 0, skipped: 0 };
  if (typeof localStorage === "undefined" || !getAccessToken()) return result;
  const base = (opts.djangoBase ?? DJANGO_API_BASE).replace(/\/+$/, "");
  const authed: AuthedFetch = createAuthedFetch(opts.fetchImpl);
  let entries: IndexOutboxEntry[];
  try { entries = await api.getIndexOutbox(); } catch (error) {
    console.warn("Pipeline index: the local outbox is not available", error);
    return result;
  }
  if (!entries.length) return result;

  const remoteIds = new Map<string, number>();      // doc_id -> Django pipeline pk
  let known: Map<string, number> | null = null;      // lazily loaded: Django local_id -> pk
  let legacy: Map<string, number> | null = null;     // lazily loaded: doc_id -> legacy Django pk
  const unsynced = new Set<string>();                // docs whose pipeline entry failed or is still ahead

  async function call(method: string, path: string, body?: unknown): Promise<Response> {
    try { return await authed(`${base}${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); } catch (cause) {
      throw new IndexUnavailable("El índice remoto no responde.", { cause });
    }
  }
  async function resolve(localId: string, hint: unknown): Promise<number | null> {
    const direct = num(hint) ?? remoteIds.get(localId);
    if (direct !== undefined && direct !== null) return direct;
    if (!known) {
      known = new Map();
      const response = await call("GET", "/pipelines/");
      if (response.ok) for (const raw of rows(await response.json().catch(() => null))) {
        const row = record(raw), id = num(row.id), local = text(row.local_id);
        if (id !== null && local) known.set(local, id);
      }
    }
    const found = known.get(localId);
    if (found !== undefined) return found;
    if (!legacy) {
      legacy = new Map();
      try {
        for (const item of await (api.listDocuments?.() ?? Promise.resolve([]))) {
          if (typeof item.legacy_remote_id === "number") legacy.set(item.doc_id, item.legacy_remote_id);
        }
      } catch { /* the local list is only a fallback */ }
    }
    return legacy.get(localId) ?? null;
  }
  async function ack(entry: IndexOutboxEntry, remoteId: number | null) {
    try {
      await api.ackIndexOutbox([{ entry_id: entry.entry_id, ...(remoteId === null ? {} : { remote_id: remoteId }) }]);
      result.acked += 1;
    } catch (error) {
      console.warn("Pipeline index: could not acknowledge an entry; it will be retried", error);
      result.failed += 1;
    }
  }
  const pendingPipelines = new Set(entries.filter(e => e.kind === "pipeline").map(e => e.local_id));

  try {
    for (const entry of entries) {
      const payload = record(entry.payload);
      if (entry.kind === "pipeline") {
        const remote = await resolve(entry.local_id, payload.remote_id);
        const response = remote === null
          ? await call("POST", "/pipelines/", pipelineBody(payload))
          : await call("PATCH", `/pipelines/${remote}/`, pipelineBody(payload));
        if (!response.ok) {
          console.warn(`Pipeline index: Django answered ${response.status} for ${entry.local_id}; it stays pending`);
          unsynced.add(entry.local_id); result.failed += 1;
          continue;
        }
        const id = num(record(await response.json().catch(() => null)).id) ?? remote;
        if (id !== null) remoteIds.set(entry.local_id, id);
        pendingPipelines.delete(entry.local_id);
        await ack(entry, id);
      } else {
        const docId = text(payload.doc_id);
        const pipeline = docId ? await resolve(docId, undefined) : null;
        // A run waits for the row of its pipeline when that row is about to exist; otherwise it is linked to none.
        if (pipeline === null && (unsynced.has(docId) || pendingPipelines.has(docId))) { result.skipped += 1; continue; }
        const response = await call("POST", "/runs/", runBody(payload, pipeline));
        if (!response.ok) {
          console.warn(`Pipeline index: Django answered ${response.status} for run ${entry.local_id}; it stays pending`);
          result.failed += 1;
          continue;
        }
        await ack(entry, num(record(await response.json().catch(() => null)).id));
      }
    }
  } catch (error) {
    if (!(error instanceof IndexUnavailable)) throw error;
    console.warn("Pipeline index: Django is unreachable; the outbox stays pending", error);
    result.failed += 1;
  }
  return result;
}

interface EventTargetLike {
  addEventListener(name: string, listener: () => void): void;
  removeEventListener(name: string, listener: () => void): void;
}
export interface StartIndexSyncOptions extends IndexSyncOptions {
  /** Where `online` and `focus` come from (default `window`). */
  target?: EventTargetLike;
  /** Also flush once when sync starts, to drain entries left by a previous session (default true). */
  initial?: boolean;
}

/**
 * Event driven: one flush per `index.pending`, `online` or `focus`; events that arrive during a
 * flush coalesce into one more pass. There is no timer or polling loop (T-11.5-32-03).
 */
export function startIndexSync(api: IndexOutboxApi & { subscribeDocuments(onEvent: (event: DocEvent) => void): () => void }, opts: StartIndexSyncOptions = {}): () => void {
  const target = opts.target ?? (typeof window !== "undefined" ? window : undefined);
  let running = false, again = false, disposed = false;
  const request = () => {
    if (disposed) return;
    if (running) { again = true; return; }
    running = true;
    void (async () => {
      try {
        do {
          again = false;
          await flushIndexOutbox(api, opts);
        } while (again && !disposed);
      } catch (error) {
        console.warn("Pipeline index: synchronisation failed", error);
      } finally { running = false; }
    })();
  };
  const unsubscribe = api.subscribeDocuments(event => { if (event.type === "index.pending") request(); });
  target?.addEventListener("online", request);
  target?.addEventListener("focus", request);
  if (opts.initial !== false) request();
  return () => {
    disposed = true;
    unsubscribe();
    target?.removeEventListener("online", request);
    target?.removeEventListener("focus", request);
  };
}
