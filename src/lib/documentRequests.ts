// Documentos pedidos al usuario (11-30 backend, 11-39 UI; 11-UI-SPEC §S8, D-192; ARN-44).
//
// Cuando el researcher no consigue un artículo en acceso abierto llama a
// `request_documents_from_user`, que guarda la solicitud en `.quasar/document_requests.json` de la
// sesión, publica `documents_update` y devuelve `{request_id, items, status: "pending_user"}`.
// El usuario sube el PDF por el camino normal de adjuntos con `request_id`/`item_index` y el
// backend marca la entrada `recibido` (y avisa a la tarea en `<task_updates>`).
//
// Aquí viven los tipos de la solicitud, su lectura defensiva, el cliente REST de
// `GET …/document-requests` y los reductores PUROS de la entrada `documents_request` del stream.
// D-192: el estado de cada fila lo manda el backend (evento o reconstrucción al reabrir); el
// estado local de la tarjeta sólo dice «subiendo…» o el error de la última subida.
//
// UNA entrada por solicitud (`id` estable `docs-{request_id}`, que evita que React remonte la
// tarjeta). La solicitud de una tarea en segundo plano no tiene `tool_end` en el stream del chat
// (el sub-agente emite `task_event`) y sólo llega por `documents_update` o por el REST: por eso
// `applyDocumentsUpdate` AÑADE la entrada si no existía.

import { fetchWithAuth } from "./auth";
import { API_BASE, uploadAttachment, type AttachmentRef } from "./agent-api";
import { TERMINAL_TASK_STATUSES, type TaskSnapshot, type TaskStatus } from "./agentTasks";
import type { StreamEntry } from "@/components/agent/AgentPage";

// ── Tipos (espejo de `document_requests._snapshot()` del backend) ───────────────────────

export type DocPriority = "alta" | "media" | "baja";
export type DocItemStatus = "pendiente" | "recibido";

export interface DocItem {
  index: number;
  doi: string | null;
  titulo: string;
  autores: string | null;
  año: number | null;
  motivo: string;
  prioridad: DocPriority;
  status: DocItemStatus;
  attachment_id: string | null;
  filename: string | null;
}

export interface DocumentRequest {
  request_id: string;
  /** Tarea de origen; `null` si la pidió el agente del turno (o el contexto no la expone). */
  task_id: string | null;
  agent: string;
  created_at: string;
  /** Agregado del backend: `pending_user` · `partial` · `complete`. */
  status?: string;
  items: DocItem[];
}

export type DocumentsRequestEntry = Extract<StreamEntry, { kind: "documents_request" }>;

/** Evento WS `documents_update` (11-30): `session_id` y `ts` los añade el hub `session_events`. */
export interface DocumentsUpdateEvent {
  type?: string;
  session_id?: string;
  request?: unknown;
}

/** Nombre de la tool (11-31). Con proveedores MCP puede llegar con prefijo `mcp__<server>__`. */
export const REQUEST_DOCS_TOOL = "request_documents_from_user";

const PRIORITY_RANK: Record<DocPriority, number> = { alta: 0, media: 1, baja: 2 };

// ── Lectura defensiva ────────────────────────────────────────────────────────────────────

const strOrNull = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

function toItem(raw: unknown, pos: number): DocItem | null {
  if (typeof raw !== "object" || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.titulo !== "string" || o.titulo.trim() === "") return null;
  const prioridad: DocPriority =
    o.prioridad === "alta" || o.prioridad === "baja" ? o.prioridad : "media";
  const anio = o["año"] ?? o.anio ?? o.year;
  return {
    index: typeof o.index === "number" && Number.isInteger(o.index) ? o.index : pos,
    doi: strOrNull(o.doi),
    titulo: o.titulo,
    autores: strOrNull(o.autores),
    año: typeof anio === "number" && Number.isFinite(anio) ? anio : null,
    motivo: typeof o.motivo === "string" ? o.motivo : "",
    prioridad,
    status: o.status === "recibido" ? "recibido" : "pendiente",
    attachment_id: strOrNull(o.attachment_id),
    filename: strOrNull(o.filename),
  };
}

/**
 * Valida una solicitud que llega de la red (salida de la tool, evento o REST). Sin `request_id`
 * o sin ninguna entrada legible no hay tarjeta posible: `null`.
 */
export function normalizeDocumentRequest(raw: unknown): DocumentRequest | null {
  if (typeof raw !== "object" || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.request_id !== "string" || o.request_id === "") return null;
  if (!Array.isArray(o.items)) return null;
  const items = o.items.map(toItem).filter((i): i is DocItem => i !== null);
  if (items.length === 0) return null;
  return {
    request_id: o.request_id,
    task_id: strOrNull(o.task_id),
    agent: typeof o.agent === "string" && o.agent !== "" ? o.agent : "researcher",
    created_at: typeof o.created_at === "string" ? o.created_at : "",
    ...(typeof o.status === "string" ? { status: o.status } : {}),
    items,
  };
}

function isRequestTool(tool: string | undefined): boolean {
  if (!tool) return false;
  return tool === REQUEST_DOCS_TOOL || tool.endsWith(`__${REQUEST_DOCS_TOOL}`);
}

/** Salida (`output` del `tool_end`) de `request_documents_from_user` ⇒ solicitud; otra cosa ⇒ `null`. */
export function parseDocumentRequest(
  tool: string | undefined,
  output: string | null | undefined,
): DocumentRequest | null {
  if (!isRequestTool(tool) || !output) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(output.trim());
  } catch {
    return null;
  }
  return normalizeDocumentRequest(parsed);
}

/** Filas en el orden del UI-SPEC: prioridad (alta, media, baja) y luego orden de llegada. */
export function sortDocItems(items: readonly DocItem[]): DocItem[] {
  return items
    .slice()
    .sort((a, b) => PRIORITY_RANK[a.prioridad] - PRIORITY_RANK[b.prioridad] || a.index - b.index);
}

export function receivedCount(request: DocumentRequest): number {
  return request.items.filter((i) => i.status === "recibido").length;
}

// ── Reductores PUROS de la entrada del stream ────────────────────────────────────────────

function entryOf(request: DocumentRequest, ts: number): DocumentsRequestEntry {
  return { kind: "documents_request", id: `docs-${request.request_id}`, request, ts };
}

function findEntry(entries: readonly StreamEntry[], requestId: string): number {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e.kind === "documents_request" && e.request.request_id === requestId) return i;
  }
  return -1;
}

/**
 * `tool_end` de la tool: inserta la entrada JUSTO DESPUÉS de la tool (`afterIndex`). Si ya existía
 * (el `documents_update` de la creación llega antes que el `tool_end`), se deja como está: su
 * estado viene del backend y es igual o más nuevo que la salida de la tool.
 */
export function insertDocumentsRequest(
  entries: readonly StreamEntry[],
  afterIndex: number,
  request: DocumentRequest,
  ts: number,
): StreamEntry[] {
  if (findEntry(entries, request.request_id) >= 0) return entries as StreamEntry[];
  const at = afterIndex >= 0 && afterIndex < entries.length ? afterIndex + 1 : entries.length;
  return [...entries.slice(0, at), entryOf(request, ts), ...entries.slice(at)];
}

/**
 * Evento `documents_update` (`{type, session_id, request}`) o solicitud suelta: sustituye EN SITIO
 * la entrada con el mismo `request_id` (conserva su `id`, `ts` y `taskEnded`) y no toca las demás.
 * Si no existía, la añade al final. Un evento sin solicitud legible devuelve `entries` tal cual.
 * No muta sus argumentos.
 */
export function applyDocumentsUpdate(
  entries: readonly StreamEntry[],
  event: DocumentsUpdateEvent | DocumentRequest,
  ts: number = Date.now(),
): StreamEntry[] {
  const raw = "request_id" in event ? event : event.request;
  const request = normalizeDocumentRequest(raw);
  if (!request) return entries as StreamEntry[];
  const i = findEntry(entries, request.request_id);
  if (i < 0) return [...entries, entryOf(request, ts)];
  const next = [...entries];
  next[i] = { ...(entries[i] as DocumentsRequestEntry), request };
  return next;
}

/** Reconstrucción al reabrir (D-192): cada solicitud del backend manda sobre la del replay. */
export function reconcileDocumentRequests(
  entries: readonly StreamEntry[],
  requests: readonly DocumentRequest[],
): StreamEntry[] {
  let acc = entries as StreamEntry[];
  for (const r of requests) {
    const ts = Date.parse(r.created_at);
    acc = applyDocumentsUpdate(acc, r, Number.isFinite(ts) ? ts : 0);
  }
  return acc;
}

/** La tarea que pidió los documentos ya no avanza (11-15: estados terminales del registro). */
export function docsTaskEnded(
  request: DocumentRequest,
  tasks: Readonly<Record<string, Pick<TaskSnapshot, "status"> | undefined>>,
): boolean {
  if (!request.task_id) return false;
  const status = tasks[request.task_id]?.status;
  return !!status && TERMINAL_TASK_STATUSES.has(status as TaskStatus);
}

/**
 * Recalcula `taskEnded` de las entradas `documents_request` con el mapa de tareas del store.
 * Devuelve el MISMO array si nada cambia (evita repintar el stream por cada `task_update`).
 */
export function syncDocsTaskEnded(
  entries: readonly StreamEntry[],
  tasks: Readonly<Record<string, Pick<TaskSnapshot, "status"> | undefined>>,
): StreamEntry[] {
  let next: StreamEntry[] | null = null;
  entries.forEach((e, i) => {
    if (e.kind !== "documents_request") return;
    const ended = docsTaskEnded(e.request, tasks);
    if (Boolean(e.taskEnded) === ended) return;
    next ??= [...entries];
    next[i] = { ...e, taskEnded: ended };
  });
  return next ?? (entries as StreamEntry[]);
}

// ── Cliente REST ─────────────────────────────────────────────────────────────────────────

/** GET …/document-requests — solicitudes del chat con su estado real. Nunca lanza: degrada a []. */
export async function listDocumentRequests(sessionId: string): Promise<DocumentRequest[]> {
  try {
    const res = await fetchWithAuth(
      `${API_BASE}/api/agent/sessions/${encodeURIComponent(sessionId)}/document-requests`,
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { requests?: unknown[] };
    if (!Array.isArray(data?.requests)) return [];
    return data.requests.map(normalizeDocumentRequest).filter((r): r is DocumentRequest => r !== null);
  } catch {
    return [];
  }
}

// ── Subida enlazada a una entrada ────────────────────────────────────────────────────────

/** PDF por MIME o, si el sistema no lo declara, por extensión (el backend valida igual, 415). */
export function isPdfFile(file: Pick<File, "name" | "type">): boolean {
  if (file.type === "application/pdf") return true;
  return file.type === "" && /\.pdf$/i.test(file.name);
}

export type RequestedUploadResult =
  | { ok: true; attachment: AttachmentRef; request: DocumentRequest | null }
  | { ok: false; notPdf: true }
  | { ok: false; notPdf: false; error: string };

/**
 * Sube `file` enlazado a la entrada `itemIndex` de `request`. Un no-PDF se rechaza SIN llamar al
 * backend. Con éxito devuelve la solicitud actualizada del backend (`document_request` de la
 * respuesta o, si no vino, la que dice `GET …/document-requests`): la fila pasa a `recibido` con
 * el estado real, no con uno inventado aquí.
 */
export async function uploadRequestedDocument(
  sessionId: string,
  request: DocumentRequest,
  itemIndex: number,
  file: File,
): Promise<RequestedUploadResult> {
  if (!isPdfFile(file)) return { ok: false, notPdf: true };
  const r = await uploadAttachment(sessionId, file, { requestId: request.request_id, itemIndex });
  if ("error" in r) return { ok: false, notPdf: false, error: r.error };
  let updated = normalizeDocumentRequest((r as AttachmentRef & { document_request?: unknown }).document_request);
  if (!updated) {
    const lista = await listDocumentRequests(sessionId);
    updated = lista.find((x) => x.request_id === request.request_id) ?? null;
  }
  return { ok: true, attachment: r, request: updated };
}
