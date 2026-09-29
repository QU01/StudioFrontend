// arnes-request-docs.mts (11-39; 11-UI-SPEC §S8, D-192, D-162; ARN-44 tarjeta) — harness DURADERO
// de los documentos que el researcher pide al usuario: capa de datos (`lib/documentRequests.ts`),
// subida enlazada (`uploadAttachment(sid, file, {requestId, itemIndex})`), entrada
// `documents_request` del stream con su reductor y su reconciliación con el backend, y la tarjeta
// `RequestDocsCard`. Render SSR (`react-dom/server.renderToStaticMarkup`, SIN DOM ni jsdom: no
// está en `node_modules`, como en el resto de `arnes-*.mts`) + `fetch` y `WebSocket` simulados.
//
// Qué fija:
//   1. `parseDocumentRequest`: la salida JSON de `request_documents_from_user` ⇒ solicitud; otra
//      tool, JSON inválido o `{"error"}` ⇒ `null`.
//   2. `sortDocItems`: alta → media → baja y, a igual prioridad, por `index`.
//   3. `uploadAttachment` con `link` envía `request_id`/`item_index` en el `FormData`; sin `link` el
//      `FormData` es el de siempre; un 422 vuelve como error legible (el `detail` del backend).
//   4. `applyDocumentsUpdate` es PURA: sustituye en sitio la solicitud con el mismo `request_id`,
//      no toca las demás entradas y, si no existía (solicitud de una tarea en segundo plano, cuyo
//      `tool_end` no pasa por el stream del chat), la añade al final.
//   5. Reductor: `tool_end` de `request_documents_from_user` inserta la entrada tras la tool (en vivo
//      y en replay); el de otra tool no inserta nada; `documents_update` deja la fila `recibido`.
//   6. Reconstrucción al reabrir: el historial trae todo `pendiente` y `GET …/document-requests`
//      dice `recibido` en la entrada 0 ⇒ manda el backend. `listDocumentRequests` nunca lanza.
//   7. `taskEnded` se deriva del estado de la tarea de origen (11-15).
//
// Se ejecuta desde `frontend/` con `npx --yes tsx@4.23.13 --tsconfig tsconfig.json
// scripts/harness/arnes-request-docs.mts` (lo lanza `scripts/check-harness-ui.sh`). Sin JSX.

// ── Stubs (ANTES de importar los módulos del proyecto) ──────────────────────────────────
const g = globalThis as unknown as Record<string, unknown>;
g.self = globalThis;
const store = new Map<string, string>();
g.localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  },
};

// `fetch` simulado: cada prueba fija su respuesta; se registran URL, método y cuerpo.
type FetchCall = { url: string; method: string; body: unknown };
type FetchImpl = (url: string, init?: RequestInit) => Promise<Response>;
const calls: FetchCall[] = [];
let fetchImpl: FetchImpl = async () => new Response(JSON.stringify({ detail: "no stub" }), { status: 404 });
g.fetch = async (input: unknown, init?: RequestInit) => {
  const url = typeof input === "string" ? input : String((input as { url?: string }).url ?? input);
  calls.push({ url, method: init?.method ?? "GET", body: init?.body });
  return fetchImpl(url, init);
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
const tick = () => new Promise((r) => setTimeout(r, 0));

// `WebSocket` simulado para el reductor del stream (sólo recoge `onmessage`).
class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readyState = 1;
  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
  }
  send(): void {}
  close(): void {}
}
g.WebSocket = FakeWebSocket;

// ── Aserciones acumuladas ────────────────────────────────────────────────────────────────
const failures: string[] = [];
function check(name: string, cond: boolean, detail?: string): void {
  if (cond) return;
  failures.push(detail ? `${name} — ${detail}` : name);
}

// ── Fixtures ─────────────────────────────────────────────────────────────────────────────
function item(index: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    index,
    doi: `10.1016/j.polymer.2019.0${index}`,
    titulo: `Artículo ${index}`,
    autores: "Pérez, A.; Gómez, B.",
    año: 2019,
    motivo: `Motivo ${index}`,
    prioridad: "media",
    status: "pendiente",
    attachment_id: null,
    filename: null,
    ...over,
  };
}
function request(over: Record<string, unknown> = {}, items?: Record<string, unknown>[]): Record<string, unknown> {
  return {
    request_id: "docreq_aaaaaaaaaaaa",
    task_id: null,
    agent: "researcher",
    created_at: "2026-09-29T10:00:00Z",
    status: "pending_user",
    items: items ?? [item(0, { prioridad: "baja" }), item(1, { prioridad: "alta", doi: null }), item(2)],
    ...over,
  };
}

// ── Módulos del proyecto (tras los stubs) ────────────────────────────────────────────────
const docs = await import("@/lib/documentRequests");
const { parseDocumentRequest, sortDocItems, listDocumentRequests, applyDocumentsUpdate, docsTaskEnded } = docs;
const { uploadAttachment } = await import("@/lib/agent-api");
type StreamEntry = import("@/components/agent/AgentPage").StreamEntry;
type DocsEntry = Extract<StreamEntry, { kind: "documents_request" }>;

const TOOL = "request_documents_from_user";

// ── 1 · parseDocumentRequest ─────────────────────────────────────────────────────────────
{
  const parsed = parseDocumentRequest(TOOL, JSON.stringify(request()));
  check("1 salida de la tool ⇒ solicitud", parsed?.request_id === "docreq_aaaaaaaaaaaa", JSON.stringify(parsed));
  check("1 tres entradas", parsed?.items.length === 3);
  check("1 doi null se conserva", parsed?.items[1]?.doi === null);
  check("1 año numérico", parsed?.items[0]?.año === 2019);
  check("1 otra tool ⇒ null", parseDocumentRequest("search_papers", JSON.stringify(request())) === null);
  check("1 JSON inválido ⇒ null", parseDocumentRequest(TOOL, "{no es json") === null);
  check("1 error de la tool ⇒ null", parseDocumentRequest(TOOL, JSON.stringify({ error: "titulo obligatorio" })) === null);
  check("1 sin salida ⇒ null", parseDocumentRequest(TOOL, "") === null);
  check(
    "1 prefijo MCP admitido",
    parseDocumentRequest(`mcp__studio__${TOOL}`, JSON.stringify(request()))?.request_id === "docreq_aaaaaaaaaaaa",
  );
}

// ── 2 · sortDocItems ─────────────────────────────────────────────────────────────────────
{
  const parsed = parseDocumentRequest(
    TOOL,
    JSON.stringify(
      request({}, [
        item(0, { prioridad: "baja" }),
        item(1, { prioridad: "media" }),
        item(2, { prioridad: "alta" }),
        item(3, { prioridad: "media" }),
        item(4, { prioridad: "alta" }),
      ]),
    ),
  )!;
  const order = sortDocItems(parsed.items).map((i) => i.index).join(",");
  check("2 alta → media → baja y por index", order === "2,4,1,3,0", order);
  check("2 no muta la entrada", parsed.items.map((i) => i.index).join(",") === "0,1,2,3,4");
}

// ── 3 · uploadAttachment enlazado ────────────────────────────────────────────────────────
{
  const file = new File([new Uint8Array([37, 80, 68, 70])], "paper.pdf", { type: "application/pdf" });
  calls.length = 0;
  fetchImpl = async () =>
    json({ id: "att_1", filename: "paper.pdf", mime: "application/pdf", size: 4, sha256: "x" });
  const ok = await uploadAttachment("sess_up", file, { requestId: "docreq_aaaaaaaaaaaa", itemIndex: 2 });
  const body = calls[0]?.body as FormData | undefined;
  check("3 POST a attachments", !!calls[0] && calls[0].method === "POST" && calls[0].url.endsWith("/api/agent/sessions/sess_up/attachments"));
  check("3 request_id en el FormData", body instanceof FormData && body.get("request_id") === "docreq_aaaaaaaaaaaa");
  check("3 item_index en el FormData", body instanceof FormData && body.get("item_index") === "2");
  check("3 respuesta ok", "id" in ok && ok.id === "att_1");

  calls.length = 0;
  await uploadAttachment("sess_up", file);
  const plain = calls[0]?.body as FormData | undefined;
  const keys = plain instanceof FormData ? Array.from(plain.keys()).join(",") : "sin FormData";
  check("3 sin link el FormData es el de siempre", keys === "file", keys);

  fetchImpl = async () => json({ detail: "item_index 7 fuera de rango (3 entradas)" }, 422);
  const bad = await uploadAttachment("sess_up", file, { requestId: "docreq_aaaaaaaaaaaa", itemIndex: 7 });
  check("3 422 ⇒ error legible", "error" in bad && bad.error === "item_index 7 fuera de rango (3 entradas)", JSON.stringify(bad));
}

// ── 4 · applyDocumentsUpdate (pura) ──────────────────────────────────────────────────────
{
  const a = parseDocumentRequest(TOOL, JSON.stringify(request()))!;
  const b = parseDocumentRequest(TOOL, JSON.stringify(request({ request_id: "docreq_bbbbbbbbbbbb" })))!;
  const text: StreamEntry = { kind: "text", id: "t1", agent: "quo", content: "hola" };
  const ea: DocsEntry = { kind: "documents_request", id: "docs-a", request: a, ts: 1 };
  const eb: DocsEntry = { kind: "documents_request", id: "docs-b", request: b, ts: 2 };
  const entries: StreamEntry[] = [text, ea, eb];
  const snapshot = JSON.stringify(entries);
  const updated = request({ status: "partial" }, [
    item(0, { prioridad: "baja", status: "recibido", attachment_id: "att_9", filename: "p0.pdf" }),
    item(1, { prioridad: "alta", doi: null }),
    item(2),
  ]);
  const out = applyDocumentsUpdate(entries, { type: "documents_update", session_id: "s", request: updated });
  check("4 no muta la entrada", JSON.stringify(entries) === snapshot);
  check("4 misma longitud", out.length === 3);
  check("4 las demás entradas intactas", out[0] === text && out[2] === eb);
  const got = out[1] as DocsEntry;
  check("4 sustituida en sitio", got.kind === "documents_request" && got.id === "docs-a");
  check("4 estado del backend", got.request.items[0].status === "recibido" && got.request.items[0].attachment_id === "att_9");

  const nuevo = applyDocumentsUpdate(entries, {
    type: "documents_update",
    request: request({ request_id: "docreq_cccccccccccc" }),
  });
  check("4 solicitud nueva ⇒ se añade al final", nuevo.length === 4 && nuevo[3].kind === "documents_request");
  check("4 evento sin solicitud válida ⇒ mismas entradas", applyDocumentsUpdate(entries, { type: "documents_update", request: { x: 1 } }) === entries);
}

// ── 5 · reductor en vivo ─────────────────────────────────────────────────────────────────
{
  const { useAgentStream } = await import("@/stores/agentStream");
  useAgentStream.getState().connect();
  const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
  check("5 socket simulado", !!ws);
  ws.onopen?.();
  useAgentStream.setState({ sessionId: "sess_live" });
  const emit = (ev: Record<string, unknown>) => ws.onmessage?.({ data: JSON.stringify(ev) });
  const kinds = () => useAgentStream.getState().entries.map((e) => e.kind).join(",");
  const docsEntries = () =>
    useAgentStream.getState().entries.filter((e): e is DocsEntry => e.kind === "documents_request");

  emit({ type: "tool_start", tool: TOOL, input: { items: "[]" }, agent: "researcher" });
  emit({ type: "tool_start", tool: "search_papers", input: {}, agent: "researcher" });
  emit({ type: "tool_end", tool: TOOL, output: JSON.stringify(request({ task_id: "task_origin01" })), agent: "researcher" });
  emit({ type: "tool_end", tool: "search_papers", output: "{\"papers\": []}", agent: "researcher" });
  check("5 entrada tras la tool", kinds() === "tool,documents_request,tool", kinds());
  check("5 una sola entrada de documentos", docsEntries().length === 1);

  emit({
    type: "documents_update",
    session_id: "sess_live",
    request: request({ task_id: "task_origin01", status: "partial" }, [
      item(0, { prioridad: "baja" }),
      item(1, { prioridad: "alta", doi: null, status: "recibido", attachment_id: "att_x1", filename: "x.pdf" }),
      item(2),
    ]),
  });
  const live = docsEntries()[0];
  check("5 documents_update ⇒ recibido", live?.request.items[1].status === "recibido" && live.request.items[1].attachment_id === "att_x1");
  check("5 sin duplicar", docsEntries().length === 1 && kinds() === "tool,documents_request,tool", kinds());

  emit({ type: "documents_update", session_id: "otro_chat", request: request({ request_id: "docreq_otro00000000" }) });
  check("5 otro chat ⇒ ignorado", docsEntries().length === 1);

  // Una solicitud de tarea en segundo plano: sólo llega su `documents_update`.
  emit({ type: "documents_update", session_id: "sess_live", request: request({ request_id: "docreq_tarea0000000", task_id: "task_origin01" }) });
  check("5 solicitud de tarea ⇒ tarjeta nueva", docsEntries().length === 2);

  // 7 · `taskEnded` desde el estado de la tarea de origen.
  const snap = (status: string) => ({
    task_id: "task_origin01",
    session_id: "sess_live",
    agent: "researcher",
    kind: "delegation",
    status,
    brief: "b",
    created_at: "2026-09-29T09:59:00Z",
    updated_at: "2026-09-29T10:05:00Z",
  });
  emit({ type: "task_update", session_id: "sess_live", task: snap("running") });
  check("7 tarea viva ⇒ taskEnded falso", docsEntries().every((e) => !e.taskEnded));
  emit({ type: "task_update", session_id: "sess_live", task: snap("completed") });
  check("7 tarea terminada ⇒ taskEnded", docsEntries().every((e) => e.taskEnded === true), JSON.stringify(docsEntries().map((e) => e.taskEnded)));
  const req0 = docsEntries()[0].request;
  check("7 docsTaskEnded sin task_id ⇒ falso", docsTaskEnded({ ...req0, task_id: null }, {}) === false);
  check(
    "7 docsTaskEnded con tarea en curso ⇒ falso",
    docsTaskEnded(req0, { task_origin01: { status: "running" } }) === false,
  );
}

// ── 6 · reconstrucción al reabrir: manda el backend ──────────────────────────────────────
{
  const { useAgentStream } = await import("@/stores/agentStream");
  const backendReq = request({ status: "partial" }, [
    item(0, { prioridad: "baja", status: "recibido", attachment_id: "att_r0", filename: "r0.pdf" }),
    item(1, { prioridad: "alta", doi: null }),
    item(2),
  ]);
  fetchImpl = async (url) => {
    if (url.includes("/document-requests")) return json({ requests: [backendReq] });
    if (url.includes("/tasks")) return json({ tasks: [] });
    if (url.includes("/confirmations")) return json({ confirmations: [] });
    if (url.endsWith("/api/agent/sessions/sess_docs"))
      return json({
        id: "sess_docs",
        entries: [
          { type: "tool_start", tool: TOOL, input: {}, agent: "researcher" },
          { type: "tool_end", tool: TOOL, output: JSON.stringify(request()), agent: "researcher" },
        ],
      });
    return json({ detail: "no stub" }, 404);
  };
  await useAgentStream.getState().switchSession("sess_docs");
  const afterReplay = useAgentStream.getState().entries.map((e) => e.kind).join(",");
  await tick();
  await tick();
  const docsEntries = useAgentStream.getState().entries.filter((e): e is DocsEntry => e.kind === "documents_request");
  check("6 replay inserta la entrada", afterReplay === "tool,documents_request", afterReplay);
  check("6 una sola tarjeta tras reconciliar", docsEntries.length === 1, String(docsEntries.length));
  check(
    "6 estado del backend (no el local)",
    docsEntries[0]?.request.items[0].status === "recibido" && docsEntries[0]?.request.items[0].attachment_id === "att_r0",
    JSON.stringify(docsEntries[0]?.request.items[0]),
  );

  // Una solicitud que sólo conoce el backend (tarea) también se reconstruye.
  fetchImpl = async (url) => {
    if (url.includes("/document-requests"))
      return json({ requests: [request({ request_id: "docreq_solo00000000" })] });
    if (url.includes("/tasks")) return json({ tasks: [] });
    if (url.includes("/confirmations")) return json({ confirmations: [] });
    if (url.endsWith("/api/agent/sessions/sess_docs2")) return json({ id: "sess_docs2", entries: [] });
    return json({ detail: "no stub" }, 404);
  };
  await useAgentStream.getState().switchSession("sess_docs2");
  await tick();
  await tick();
  const solo = useAgentStream.getState().entries.filter((e): e is DocsEntry => e.kind === "documents_request");
  check("6 solicitud sólo del backend ⇒ tarjeta", solo.length === 1 && solo[0].request.request_id === "docreq_solo00000000");

  fetchImpl = async () => json({ detail: "boom" }, 500);
  const l500 = await listDocumentRequests("sess_x");
  check("6 listDocumentRequests 500 ⇒ []", Array.isArray(l500) && l500.length === 0);
  fetchImpl = async () => {
    throw new Error("down");
  };
  const lDown = await listDocumentRequests("sess_x");
  check("6 listDocumentRequests sin red ⇒ []", Array.isArray(lDown) && lDown.length === 0);
  fetchImpl = async () => json({ requests: [request(), { basura: true }] });
  const lMixed = await listDocumentRequests("sess_x");
  check("6 descarta solicitudes ilegibles", lMixed.length === 1);
  check("6 URL del REST", calls.some((c) => c.url.endsWith("/api/agent/sessions/sess_x/document-requests")));
}

// ── Resultado ───────────────────────────────────────────────────────────────────────────
if (failures.length > 0) {
  console.error("arnes-request-docs: FAIL");
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log("arnes-request-docs: OK");
process.exit(0);
