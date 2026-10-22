import { DJANGO_API_BASE } from "@/lib/auth";
import type { PipelineApi, SaveResult, StartRunResult } from "./api";
import { createAuthedFetch, DEFAULT_API_BASE, openDocumentsChannel, openRunChannel, type AuthedFetch, type ChannelDeps, type ChannelStatus } from "./channels";
import type {
  CatalogResponse, ConflictPayload, DiffSection, IndexOutboxEntry, OpenDocument, OpResult, PipelineListItem,
  ProjectRef, RunManifest, SchemaResponse, TemplateSpec, ValidationIssue, ValidationResponse, VersionEntry,
} from "./contracts";

export type PipelineErrorCode = "backend_down" | "session_expired" | "not_found" | "invalid" | "http_error";

/** Every failure of the HTTP client carries a `code` the UI can translate. */
export class PipelineHttpError extends Error {
  constructor(readonly code: PipelineErrorCode, message: string, readonly status?: number, readonly detail?: unknown) {
    super(message);
    this.name = "PipelineHttpError";
  }
}

export interface HttpPipelineOptions {
  /** Local backend origin (default NEXT_PUBLIC_API_URL or http://127.0.0.1:8000). */
  apiBase?: string;
  /** Remote Django API (default DJANGO_API_BASE); only the metadata index and the project list use it. */
  djangoBase?: string;
  /** Test seam: replaces fetchWithAuth (the bearer is still attached). */
  fetchImpl?: typeof fetch;
  /** Test seam for the WebSocket channels (socket class, timers). */
  channelDeps?: Partial<ChannelDeps>;
}

export interface ChannelStatusEvent { channel: "documents" | "run"; run_id?: string; status: ChannelStatus }
export type IndexOutboxAck = { entry_id: string; remote_id?: number };

export interface HttpPipelineApi extends PipelineApi {
  /** Connection state of every open channel, for the "session expired / connection lost" banners. */
  onChannelStatus(listener: (event: ChannelStatusEvent) => void): () => void;
  getIndexOutbox(): Promise<IndexOutboxEntry[]>;
  ackIndexOutbox(acks: IndexOutboxAck[]): Promise<{ pending: number }>;
}

const API_PREFIX = "/api/pipeline";
const enc = encodeURIComponent;
const RUN_LIST_LIMIT = 50;

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text().catch(() => "");
  if (!text) return null;
  try { return JSON.parse(text); } catch { return text; }
}
function toError(response: Response, body: unknown): PipelineHttpError {
  const detail = body && typeof body === "object" && "detail" in body ? (body as { detail: unknown }).detail : body;
  const text = typeof detail === "string" ? detail : `El backend respondió ${response.status}.`;
  if (response.status === 401) return new PipelineHttpError("session_expired", "La sesión ha caducado.", 401, detail);
  if (response.status === 404) return new PipelineHttpError("not_found", text, 404, detail);
  if (response.status === 422) return new PipelineHttpError("invalid", text, 422, detail);
  return new PipelineHttpError("http_error", text, response.status, detail);
}

export function createHttpPipelineApi(opts: HttpPipelineOptions = {}): HttpPipelineApi {
  const apiBase = (opts.apiBase ?? DEFAULT_API_BASE).replace(/\/+$/, "");
  const djangoBase = (opts.djangoBase ?? DJANGO_API_BASE).replace(/\/+$/, "");
  const authed: AuthedFetch = createAuthedFetch(opts.fetchImpl);
  const statusListeners = new Set<(event: ChannelStatusEvent) => void>();
  const emitStatus = (event: ChannelStatusEvent) => statusListeners.forEach(listener => listener(event));

  async function send(url: string, method: string, body?: unknown): Promise<Response> {
    try {
      return await authed(url, { method, ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }) });
    } catch (cause) {
      throw new PipelineHttpError("backend_down", "No hay conexión con el backend.", undefined, cause);
    }
  }
  /** Request against the local backend; resolves with the parsed JSON body or throws a coded error. */
  async function local<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await send(`${apiBase}${API_PREFIX}${path}`, method, body);
    const parsed = await readBody(response);
    if (!response.ok) throw toError(response, parsed);
    return parsed as T;
  }
  async function saveResult(method: string, path: string, body: unknown): Promise<SaveResult> {
    const response = await send(`${apiBase}${API_PREFIX}${path}`, method, body);
    const parsed = await readBody(response);
    if (response.status === 409) return { kind: "conflict", payload: parsed as ConflictPayload };
    if (!response.ok) throw toError(response, parsed);
    if (parsed && typeof parsed === "object" && (parsed as { no_changes?: unknown }).no_changes === true) {
      return { kind: "no_changes", version: (parsed as { version: number }).version };
    }
    return { kind: "saved", entry: parsed as VersionEntry };
  }
  const query = (params: Record<string, string | number | undefined>) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value !== undefined) search.set(key, String(value));
    const text = search.toString();
    return text ? `?${text}` : "";
  };

  const api: HttpPipelineApi = {
    getCatalog: () => local<CatalogResponse>("GET", "/catalog"),
    async validate(graph) { return (await local<ValidationResponse>("POST", "/validate", { graph })).issues; },
    inferSchema: (docId) => local<SchemaResponse>("POST", "/schema", { doc_id: docId }),
    listDocuments: () => local<PipelineListItem[]>("GET", "/documents"),
    createDocument: (req) => local<OpenDocument>("POST", "/documents", req),
    async getActiveDocument() {
      const response = await send(`${apiBase}${API_PREFIX}/documents/active`, "GET");
      if (response.status === 204) return null;
      const parsed = await readBody(response);
      if (!response.ok) throw toError(response, parsed);
      return parsed as OpenDocument;
    },
    openDocument: (docId) => local<OpenDocument>("POST", `/documents/${enc(docId)}/activate`),
    applyOps(docId, req) {
      // The origin is decided by the server from the transport; never trust one sent by the client.
      const body: Record<string, unknown> = { base_revision: req.base_revision, ops: req.ops.map(op => stripOrigin(op)), mode: req.mode };
      if (req.turn_id !== undefined) body.turn_id = req.turn_id;
      return local<OpResult>("POST", `/documents/${enc(docId)}/ops`, body);
    },
    updateMeta: (docId, patch) => local<OpenDocument>("PATCH", `/documents/${enc(docId)}`, patch),
    async reportSelection(docId, nodeIds) { await local("PUT", `/documents/${enc(docId)}/selection`, { node_ids: nodeIds }); },
    saveVersion: (docId, baseVersion) => saveResult("POST", `/documents/${enc(docId)}/versions`, { base_version: baseVersion }),
    listVersions: (docId, offset, limit) => local("GET", `/documents/${enc(docId)}/versions${query({ offset, limit })}`),
    async getVersionDiff(docId, version, against) {
      return (await local<{ diff_sections: DiffSection[] }>("GET", `/documents/${enc(docId)}/versions/${version}/diff${query({ against })}`)).diff_sections;
    },
    restoreVersion: (docId, version, baseVersion) => saveResult("POST", `/documents/${enc(docId)}/versions/${version}/restore`, { base_version: baseVersion }),
    reloadVersion: (docId, version) => local<OpenDocument>("POST", `/documents/${enc(docId)}/reload`, { version }),
    copyDocument: (docId, name) => local<OpenDocument>("POST", `/documents/${enc(docId)}/copy`, { name }),
    importLegacy: (req) => local<OpenDocument>("POST", "/documents/import-legacy", req),
    listGallery: () => local<TemplateSpec[]>("GET", "/gallery"),
    instantiateTemplate: (templateId, useSample) => local<OpenDocument>("POST", `/gallery/${enc(templateId)}/instantiate`, { use_sample: useSample }),
    async startRun(req): Promise<StartRunResult> {
      const response = await send(`${apiBase}${API_PREFIX}/runs`, "POST", req);
      const parsed = await readBody(response) as { run_id?: string; run_number?: number; detail?: { issues?: ValidationIssue[]; running_run_id?: string } } | null;
      if (response.status === 202 && parsed && typeof parsed.run_id === "string") return { kind: "started", run_id: parsed.run_id, run_number: Number(parsed.run_number) };
      if (response.status === 422 && Array.isArray(parsed?.detail?.issues)) return { kind: "invalid", issues: parsed.detail.issues };
      if (response.status === 409 && typeof parsed?.detail?.running_run_id === "string") return { kind: "busy", run_id: parsed.detail.running_run_id };
      throw toError(response, parsed);
    },
    async stopRun(runId) { await local("POST", `/runs/${enc(runId)}/stop`); },
    getRun: (runId) => local<RunManifest>("GET", `/runs/${enc(runId)}`),
    async listRuns(docId) {
      const body = await local<RunManifest[] | { items?: RunManifest[]; runs?: RunManifest[] }>("GET", `/runs${query({ doc_id: docId, limit: RUN_LIST_LIMIT })}`);
      return Array.isArray(body) ? body : body.items ?? body.runs ?? [];
    },
    getNodeOutput: (runId, nodeId, port, offset, limit) =>
      local("GET", `/runs/${enc(runId)}/nodes/${enc(nodeId)}/output${query({ port, offset, limit })}`),
    getNodeResult: (runId, nodeId) => local("GET", `/runs/${enc(runId)}/nodes/${enc(nodeId)}/result`),
    subscribeDocuments(onEvent) {
      return openDocumentsChannel(onEvent, status => emitStatus({ channel: "documents", status }), {
        apiBase, authedFetch: authed, getActiveDocument: () => api.getActiveDocument(), ...opts.channelDeps,
      });
    },
    subscribeRun(runId, onEvent) {
      return openRunChannel(runId, onEvent, status => emitStatus({ channel: "run", run_id: runId, status }), {
        apiBase, authedFetch: authed, ...opts.channelDeps,
      });
    },
    uploadEmbeddings(file) {
      const form = new FormData();
      form.append("file", file);
      return local("POST", "/embeddings", form);
    },
    async listProjects() {
      // The project list lives in Django; being offline must never block local work.
      try {
        const response = await send(`${djangoBase}/projects/`, "GET");
        if (!response.ok) return [];
        const body = await readBody(response) as unknown;
        const rows = Array.isArray(body) ? body : (body as { results?: unknown[] } | null)?.results ?? [];
        return rows.flatMap((raw): ProjectRef[] => {
          const row = raw as { remote_id?: unknown; id?: unknown; name?: unknown };
          const id = row.remote_id ?? row.id;
          return typeof id === "number" && typeof row.name === "string" ? [{ remote_id: id, name: row.name }] : [];
        });
      } catch { return []; }
    },
    async getActiveDataset() {
      const response = await send(`${apiBase}/api/data/session`, "GET");
      if (!response.ok) return null;
      const body = await readBody(response) as { has_df?: boolean; filename?: string | null; rows?: number } | null;
      return body?.has_df && body.filename ? { filename: body.filename, rows: Number(body.rows ?? 0) } : null;
    },
    // The backend exposes no data preview in this phase; the UI labels the example as illustrative.
    async previewNode() { return null; },
    onChannelStatus(listener) { statusListeners.add(listener); return () => { statusListeners.delete(listener); }; },
    getIndexOutbox: () => local<IndexOutboxEntry[]>("GET", "/index/outbox"),
    ackIndexOutbox: (acks) => local<{ pending: number }>("POST", "/index/outbox/ack", { acks }),
  };
  return api;
}

function stripOrigin<T extends object>(op: T): T {
  if (!("origin" in op)) return op;
  const { origin: _origin, ...rest } = op as T & { origin?: unknown };
  return rest as T;
}
