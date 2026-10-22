import assert from "node:assert/strict";

// ---- fakes: localStorage, fetch, WebSocket and a manual timer wheel --------------------------
const storage = new Map<string, string>([["quasar_access_token", "tok"]]);
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v), removeItem: (k: string) => void storage.delete(k) },
});

const { createHttpPipelineApi } = await import("../../src/lib/pipeline/http");
const { openDocumentsChannel, openRunChannel } = await import("../../src/lib/pipeline/channels");
type FetchCall = { method: string; url: string; body: unknown; headers: Headers };
type Reply = Response | "reject";

const LOCAL = "http://local.test";
const DJANGO = "http://django.test/api";
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function makeFetch(route: (call: FetchCall) => Reply | Promise<Reply>) {
  const calls: FetchCall[] = [];
  const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers ?? {});
    let body: unknown = init?.body;
    if (typeof body === "string") { try { body = JSON.parse(body); } catch { /* keep raw */ } }
    const call: FetchCall = { method: init?.method ?? "GET", url: String(input), body, headers };
    calls.push(call);
    const reply = await route(call);
    if (reply === "reject") throw new TypeError("fetch failed");
    return reply;
  }) as typeof fetch;
  return { impl, calls };
}

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(public url: string) { FakeWebSocket.instances.push(this); }
  close() { this.closed = true; }
  open() { this.onopen?.(); }
  send(obj: unknown) { this.onmessage?.({ data: JSON.stringify(obj) }); }
  drop(code = 1006) { this.onclose?.({ code }); }
}
const tick = () => new Promise<void>(resolve => setImmediate(resolve));

function makeTimers() {
  const pending: { fn: () => void; ms: number; id: number; live: boolean }[] = [];
  const delays: number[] = [];
  let next = 1;
  return {
    delays,
    pending: () => pending.filter(t => t.live),
    setTimer: (fn: () => void, ms: number) => { delays.push(ms); const t = { fn, ms, id: next++, live: true }; pending.push(t); return t.id; },
    clearTimer: (id: unknown) => { const t = pending.find(p => p.id === id); if (t) t.live = false; },
    async fire() { const t = pending.find(p => p.live); assert.ok(t, "a reconnect timer must be pending"); t.live = false; t.fn(); await tick(); await tick(); },
  };
}

function newChannelDeps(route: (call: FetchCall) => Reply | Promise<Reply>) {
  FakeWebSocket.instances = [];
  const f = makeFetch(route);
  const timers = makeTimers();
  return { f, timers, deps: { apiBase: LOCAL, authedFetch: (url: string, init?: RequestInit) => f.impl(url, init), WebSocketImpl: FakeWebSocket as never, setTimer: timers.setTimer, clearTimer: timers.clearTimer } };
}

// ---- 1. saveVersion mapping ---------------------------------------------------------------------
{
  const conflict = { conflict: "version", base_version: 1, current_version: 3, origin: "quo", diff_sections: [{ id: "nodes", status: "changed", diff: "x" }] };
  const entry = { version: 2, sha256: "a", graph_sha256: "b", origin: "usuario", parent: 1, created_at: "t", name: "p" };
  let mode: "saved" | "same" | "conflict" = "saved";
  const f = makeFetch(() => mode === "saved" ? json(201, entry) : mode === "same" ? json(200, { no_changes: true, version: 3 }) : json(409, conflict));
  const api = createHttpPipelineApi({ apiBase: LOCAL, djangoBase: DJANGO, fetchImpl: f.impl });
  assert.deepEqual(await api.saveVersion("pl_1", 1), { kind: "saved", entry });
  assert.equal(f.calls[0].method, "POST");
  assert.equal(f.calls[0].url, `${LOCAL}/api/pipeline/documents/pl_1/versions`);
  assert.deepEqual(f.calls[0].body, { base_version: 1 });
  assert.equal(f.calls[0].headers.get("Authorization"), "Bearer tok");
  mode = "same";
  assert.deepEqual(await api.saveVersion("pl_1", 3), { kind: "no_changes", version: 3 });
  mode = "conflict";
  assert.deepEqual(await api.saveVersion("pl_1", 1), { kind: "conflict", payload: conflict });
  assert.deepEqual(await api.restoreVersion("pl_1", 1, 1), { kind: "conflict", payload: conflict });
  assert.equal(f.calls.at(-1)!.url, `${LOCAL}/api/pipeline/documents/pl_1/versions/1/restore`);
}

// ---- 2. startRun mapping ------------------------------------------------------------------------
{
  const issues = [{ node_id: "n1", code: "REQUIRED_PARAM", message_es: "x", message_en: "y" }];
  let mode: "ok" | "invalid" | "busy" = "ok";
  const f = makeFetch(() => mode === "ok" ? json(202, { run_id: "run_1", run_number: 4 }) : mode === "invalid" ? json(422, { detail: { issues } }) : json(409, { detail: { running_run_id: "run_0" } }));
  const api = createHttpPipelineApi({ apiBase: LOCAL, djangoBase: DJANGO, fetchImpl: f.impl });
  assert.deepEqual(await api.startRun({ doc_id: "pl_1" }), { kind: "started", run_id: "run_1", run_number: 4 });
  assert.equal(f.calls[0].url, `${LOCAL}/api/pipeline/runs`);
  mode = "invalid";
  assert.deepEqual(await api.startRun({ doc_id: "pl_1" }), { kind: "invalid", issues });
  mode = "busy";
  assert.deepEqual(await api.startRun({ doc_id: "pl_1" }), { kind: "busy", run_id: "run_0" });
}

// ---- 2b. persisted node result: extras of one node of one run -----------------------------------
{
  const chart = { chart_type: "scatter", traces: [], layout: {} };
  const f = makeFetch(call => call.url.endsWith("/runs/run_1/nodes/viz%2F1/result") ? json(200, { status: "success", chart }) : json(404, { detail: "Run not found" }));
  const api = createHttpPipelineApi({ apiBase: LOCAL, djangoBase: DJANGO, fetchImpl: f.impl });
  assert.deepEqual(await api.getNodeResult("run_1", "viz/1"), { status: "success", chart });
  assert.equal(f.calls[0].method, "GET");
  await assert.rejects(() => api.getNodeResult("run_other", "viz"), (e: { code?: string; status?: number }) => e.code === "not_found" && e.status === 404);
}

// ---- 3. applyOps body, error codes, misc endpoints ---------------------------------------------
{
  const f = makeFetch(call => {
    if (call.url.endsWith("/documents/active")) return new Response(null, { status: 204 });
    if (call.url.endsWith("/api/data/session")) return json(200, { has_df: true, filename: "d.csv", rows: 7, columns: 2 });
    if (call.url.endsWith("/documents/pl_x/ops")) return json(200, { applied: true, revision: 2, ops: [], inverse: [] });
    if (call.url.includes("/documents/pl_gone")) return json(404, { detail: "Pipeline document not found" });
    if (call.url.endsWith("/documents/pl_exp")) return json(401, { detail: "Token expired" });
    if (call.url === `${DJANGO}/projects/`) return json(200, [{ id: 5, name: "Proyecto" }]);
    return json(200, { items: [], total: 0 });
  });
  const api = createHttpPipelineApi({ apiBase: LOCAL, djangoBase: DJANGO, fetchImpl: f.impl });
  const result = await api.applyOps("pl_x", { base_revision: 1, mode: "atomic", turn_id: "t1", ops: [{ op: "rename_node", op_id: "o1", node_id: "n1", label: "L" }], ...({ origin: "quo" } as object) } as never);
  assert.equal(result.applied, true);
  const sent = f.calls[0].body as Record<string, unknown>;
  assert.deepEqual(Object.keys(sent).sort(), ["base_revision", "mode", "ops", "turn_id"]);
  assert.equal(sent.base_revision, 1);
  assert.ok(!JSON.stringify(sent).includes("origin"), "the server fixes the origin");
  assert.equal(await api.getActiveDocument(), null);
  assert.deepEqual(await api.getActiveDataset(), { filename: "d.csv", rows: 7 });
  assert.equal(await api.previewNode("dataSource", {}), null);
  assert.deepEqual(await api.listProjects(), [{ remote_id: 5, name: "Proyecto" }]);
  await assert.rejects(() => api.openDocument("pl_gone"), (e: { code?: string; status?: number }) => e.code === "not_found" && e.status === 404);
  await assert.rejects(() => api.updateMeta("pl_exp", { name: "n" }), (e: { code?: string }) => e.code === "session_expired");
  const down = createHttpPipelineApi({ apiBase: LOCAL, djangoBase: DJANGO, fetchImpl: makeFetch(() => "reject").impl });
  await assert.rejects(() => down.getCatalog(), (e: { code?: string }) => e.code === "backend_down");
  assert.deepEqual(await down.listProjects(), [], "the remote project list never blocks local work");
}

// ---- 4. run channel: snapshot, ordered events, resume with after_seq, error mapping -------------
const ev = (seq: number, extra: Record<string, unknown> = {}) => ({ type: "log", run_id: "run_a", seq, t_ms: seq * 10, log_line: { t_ms: seq, text: { es: "x", en: "x" } }, ...extra });
{
  const { deps, timers, f } = newChannelDeps(() => json(200, { run_id: "run_a" }));
  const events: { type: string; seq?: number }[] = [];
  const statuses: string[] = [];
  const close = openRunChannel("run_a", e => events.push(e as never), s => statuses.push(s), deps);
  await tick(); await tick();
  assert.equal(FakeWebSocket.instances.length, 1);
  const ws1 = FakeWebSocket.instances[0];
  assert.ok(ws1.url.includes("/api/pipeline/runs/run_a/ws?"), ws1.url);
  assert.ok(ws1.url.includes("token=tok"));
  assert.ok(!ws1.url.includes("after_seq"), "first connection has nothing to resume");
  ws1.open();
  ws1.send({ type: "snapshot", manifest: { run_id: "run_a" }, last_seq: 0 });
  ws1.send({ type: "ping" });
  ws1.send(ev(1)); ws1.send(ev(2));
  ws1.drop(1006);
  assert.ok(statuses.includes("reconnecting"));
  assert.equal(timers.pending().length, 1);
  assert.equal(timers.delays[0], 1000);
  await timers.fire();
  assert.equal(FakeWebSocket.instances.length, 2);
  const ws2 = FakeWebSocket.instances[1];
  assert.ok(ws2.url.includes("after_seq=2"), ws2.url);
  ws2.open();
  ws2.send({ type: "snapshot", manifest: { run_id: "run_a" }, last_seq: 2 });
  ws2.send(ev(2)); ws2.send(ev(3));
  assert.deepEqual(events.filter(e => e.type === "log").map(e => e.seq), [1, 2, 3], "no duplicated events, in order");
  assert.equal(events.filter(e => e.type === "snapshot").length, 2);
  assert.ok(f.calls.length >= 2, "each attempt checks the backend first");
  // terminal event closes the channel for good
  ws2.send({ type: "run", run_id: "run_a", seq: 4, t_ms: 40, status: "success" });
  assert.equal(ws2.closed, true);
  assert.equal(timers.pending().length, 0);
  close();
}
{
  const { deps, timers } = newChannelDeps(() => json(200, {}));
  const statuses: string[] = [];
  openRunChannel("run_a", () => {}, s => statuses.push(s), deps);
  await tick(); await tick();
  FakeWebSocket.instances[0].drop(4401);
  assert.equal(statuses.at(-1), "session_expired");
  assert.equal(timers.pending().length, 0, "an expired session is not retried");
  assert.equal(FakeWebSocket.instances.length, 1);
}
{
  const { deps, timers } = newChannelDeps(() => json(200, {}));
  const statuses: string[] = [];
  openRunChannel("run_a", () => {}, s => statuses.push(s), deps);
  await tick(); await tick();
  FakeWebSocket.instances[0].drop(1006);
  await timers.fire(); FakeWebSocket.instances[1].drop(1006);
  await timers.fire(); FakeWebSocket.instances[2].drop(1006);
  assert.equal(statuses.at(-1), "connection_lost");
  assert.deepEqual(timers.delays.slice(0, 3), [1000, 2000, 4000], "exponential backoff, one timer per retry");
  for (let i = 0; i < 8; i++) { await timers.fire(); FakeWebSocket.instances.at(-1)!.drop(1006); }
  assert.equal(Math.max(...timers.delays), 30000, "backoff is capped at 30 s");
}
{
  const { deps, timers } = newChannelDeps(() => "reject");
  const statuses: string[] = [];
  const close = openRunChannel("run_a", () => {}, s => statuses.push(s), deps);
  await tick(); await tick();
  assert.equal(statuses.at(-1), "backend_down");
  assert.equal(FakeWebSocket.instances.length, 0, "no socket is opened while the backend is unreachable");
  assert.equal(timers.pending().length, 1);
  close();
  assert.equal(timers.pending().length, 0, "closing cancels the pending retry");
}

// ---- 5. documents channel: resync on reconnect --------------------------------------------------
{
  const active = { doc_id: "pl_1", revision: 9, name: "p" };
  const { deps, timers, f } = newChannelDeps(() => json(200, active));
  const events: { type: string; doc_id?: string; revision?: number }[] = [];
  openDocumentsChannel(e => events.push(e), undefined, deps);
  await tick(); await tick();
  const ws1 = FakeWebSocket.instances[0];
  assert.ok(ws1.url.includes("/api/pipeline/documents/ws"));
  ws1.open();
  ws1.send({ type: "hello", active });
  ws1.send({ type: "doc.patched", doc_id: "pl_1", revision: 10 });
  ws1.send({ type: "ping" });
  assert.deepEqual(events.map(e => e.type), ["doc.patched"], "hello and ping are not document events");
  const before = f.calls.filter(c => c.url.endsWith("/documents/active")).length;
  ws1.drop(1006);
  await timers.fire();
  const ws2 = FakeWebSocket.instances[1];
  ws2.open();
  ws2.send({ type: "hello", active });
  await tick(); await tick();
  assert.ok(f.calls.filter(c => c.url.endsWith("/documents/active")).length > before + 1, "the active document is requested again after reconnecting");
  const replaced = events.find(e => e.type === "doc.replaced");
  assert.ok(replaced && replaced.doc_id === "pl_1" && replaced.revision === 9, "snapshot delivered as doc.replaced");
}

// ---- 6. subscriptions of the http api use the channels -----------------------------------------
{
  FakeWebSocket.instances = [];
  const f = makeFetch(() => json(200, {}));
  const timers = makeTimers();
  const api = createHttpPipelineApi({ apiBase: LOCAL, djangoBase: DJANGO, fetchImpl: f.impl, channelDeps: { WebSocketImpl: FakeWebSocket as never, setTimer: timers.setTimer, clearTimer: timers.clearTimer } });
  const seen: string[] = [];
  const off = api.subscribeRun("run_z", e => seen.push(e.type));
  const statuses: string[] = [];
  api.onChannelStatus(s => statuses.push(`${s.channel}:${s.status}`));
  await tick(); await tick();
  assert.ok(FakeWebSocket.instances[0].url.includes("/runs/run_z/ws"));
  off();
  assert.equal(FakeWebSocket.instances[0].closed, true);
}

// ---- 7. outbox -> Django index -------------------------------------------------------------------
const { flushIndexOutbox, startIndexSync } = await import("../../src/lib/pipeline/indexSync");
const { listLegacyPipelines, importLegacy } = await import("../../src/lib/pipeline/legacy");

const pipelineEntry = (id: string, local: string, extra: Record<string, unknown> = {}) => ({
  entry_id: id, kind: "pipeline", local_id: local, created_at: "t", attempts: 0,
  payload: { local_id: local, name: "A", project: { remote_id: 5, name: "P" }, current_version: 2, sha256: "s", last_origin: "usuario", ...extra },
});
const runEntry = (id: string, runId: string, docId: string, extra: Record<string, unknown> = {}) => ({
  entry_id: id, kind: "run", local_id: runId, created_at: "t", attempts: 0,
  payload: { doc_id: docId, run_id: runId, status: "success", sha256: "rs", con_nodos_demo: true, run_number: 3, version: 2, draft: false, graph_sha256: "g", started_at: "2026-10-20T10:00:00Z", finished_at: "2026-10-20T10:00:05Z", duration_ms: 5000, started_by: "usuario", ...extra },
});
function syncWorld(entries: unknown[], opts: { djangoPipelines?: unknown[]; djangoDown?: boolean; pipelinePostStatus?: number; runPostStatus?: number; documents?: unknown[] } = {}) {
  const f = makeFetch(call => {
    if (call.url.startsWith(DJANGO) && opts.djangoDown) return "reject";
    if (call.url === `${LOCAL}/api/pipeline/index/outbox` && call.method === "GET") return json(200, entries);
    if (call.url === `${LOCAL}/api/pipeline/index/outbox/ack`) return json(200, { pending: 0 });
    if (call.url === `${LOCAL}/api/pipeline/documents`) return json(200, opts.documents ?? []);
    if (call.url === `${DJANGO}/pipelines/` && call.method === "GET") return json(200, opts.djangoPipelines ?? []);
    if (call.url === `${DJANGO}/pipelines/` && call.method === "POST") return json(opts.pipelinePostStatus ?? 201, { id: 77 });
    if (/\/pipelines\/\d+\/$/.test(call.url) && call.method === "PATCH") return json(200, { id: Number(call.url.match(/(\d+)\/$/)![1]) });
    if (call.url === `${DJANGO}/runs/`) return json(opts.runPostStatus ?? 201, { id: 900 });
    return json(404, {});
  });
  const api = createHttpPipelineApi({ apiBase: LOCAL, djangoBase: DJANGO, fetchImpl: f.impl });
  return { f, api, opts: { djangoBase: DJANGO, fetchImpl: f.impl } };
}
const acksOf = (calls: FetchCall[]) => calls.filter(c => c.url.endsWith("/index/outbox/ack")).flatMap(c => (c.body as { acks: { entry_id: string; remote_id?: number }[] }).acks);
{
  // new pipeline -> POST with metadata only; the run that follows links to the returned pk
  const w = syncWorld([
    pipelineEntry("e1", "pl_1", { nodes: [{ id: "secret" }], edges: [], graph: { nodes: [] } }),
    runEntry("e2", "run_1", "pl_1", { output_preview: { rows: [[1]] } }),
  ]);
  await flushIndexOutbox(w.api, w.opts);
  const post = w.f.calls.find(c => c.url === `${DJANGO}/pipelines/` && c.method === "POST")!;
  assert.deepEqual(post.body, { local_id: "pl_1", name: "A", project: 5, current_version: 2, sha256: "s", last_origin: "usuario" });
  const run = w.f.calls.find(c => c.url === `${DJANGO}/runs/`)!;
  assert.deepEqual(run.body, { run_id: "run_1", pipeline: 77, pipeline_version: 2, run_number: 3, status: "success", started_at: "2026-10-20T10:00:00Z", finished_at: "2026-10-20T10:00:05Z", sha256: "rs", graph_sha256: "g", started_by: "usuario", con_nodos_demo: true });
  assert.ok(!JSON.stringify(w.f.calls.filter(c => c.url.startsWith(DJANGO)).map(c => c.body)).includes("secret"), "graph content never reaches Django");
  assert.deepEqual(acksOf(w.f.calls), [{ entry_id: "e1", remote_id: 77 }, { entry_id: "e2", remote_id: 900 }]);
}
{
  // known remote pipeline (found by local_id) -> PATCH; an existing run (200) is acknowledged too
  const w = syncWorld([pipelineEntry("e1", "pl_2"), runEntry("e2", "run_2", "pl_2")], { djangoPipelines: [{ id: 88, local_id: "pl_2", nodes: [], edges: [] }], runPostStatus: 200 });
  await flushIndexOutbox(w.api, w.opts);
  assert.ok(w.f.calls.some(c => c.method === "PATCH" && c.url === `${DJANGO}/pipelines/88/`));
  assert.ok(!w.f.calls.some(c => c.method === "POST" && c.url === `${DJANGO}/pipelines/`), "no duplicate row");
  assert.equal((w.f.calls.find(c => c.url === `${DJANGO}/runs/`)!.body as { pipeline: number }).pipeline, 88);
  assert.deepEqual(acksOf(w.f.calls).map(a => a.entry_id), ["e1", "e2"]);
}
{
  // a run of a document never indexed (draft only) is sent without pipeline; a run behind a failed pipeline waits
  const w = syncWorld([runEntry("e1", "run_3", "pl_draft")]);
  await flushIndexOutbox(w.api, w.opts);
  assert.equal((w.f.calls.find(c => c.url === `${DJANGO}/runs/`)!.body as { pipeline: unknown }).pipeline, null);
  const failing = syncWorld([pipelineEntry("e1", "pl_4"), runEntry("e2", "run_4", "pl_4")], { pipelinePostStatus: 500 });
  await flushIndexOutbox(failing.api, failing.opts);
  assert.deepEqual(acksOf(failing.f.calls), [], "nothing acknowledged");
  assert.ok(!failing.f.calls.some(c => c.url === `${DJANGO}/runs/`), "the run waits for its pipeline row");
}
{
  // Django unreachable: no ack, no error towards the UI, one attempt only
  const w = syncWorld([pipelineEntry("e1", "pl_5"), pipelineEntry("e5", "pl_6")], { djangoDown: true });
  const warn = console.warn;
  const warnings: unknown[] = [];
  console.warn = (...args: unknown[]) => void warnings.push(args);
  try { await flushIndexOutbox(w.api, w.opts); } finally { console.warn = warn; }
  assert.deepEqual(acksOf(w.f.calls), []);
  assert.ok(warnings.length >= 1);
  assert.ok(w.f.calls.filter(c => c.url.startsWith(DJANGO)).length <= 2, "a dead index is not hammered entry by entry");
}
{
  // a legacy-imported document whose Django row lacks local_id is found through legacy_remote_id
  const w = syncWorld([pipelineEntry("e1", "pl_7")], { documents: [{ doc_id: "pl_7", legacy_remote_id: 41 }] });
  await flushIndexOutbox(w.api, w.opts);
  assert.ok(w.f.calls.some(c => c.method === "PATCH" && c.url === `${DJANGO}/pipelines/41/`));
}

// ---- 8. startIndexSync: one flush per event, never a polling loop ------------------------------
{
  const realSetInterval = globalThis.setInterval;
  (globalThis as { setInterval: unknown }).setInterval = () => { throw new Error("setInterval is forbidden in index sync"); };
  try {
    let flushes = 0;
    let handler: ((e: { type: string; doc_id: string }) => void) | null = null;
    let unsubscribed = false;
    const listeners = new Map<string, () => void>();
    const target = { addEventListener: (name: string, fn: () => void) => void listeners.set(name, fn), removeEventListener: (name: string) => void listeners.delete(name) };
    const api = {
      subscribeDocuments: (fn: typeof handler) => { handler = fn; return () => { unsubscribed = true; }; },
      getIndexOutbox: async () => { flushes += 1; return []; },
      ackIndexOutbox: async () => ({ pending: 0 }),
    };
    const stop = startIndexSync(api as never, { target, initial: false });
    assert.deepEqual([...listeners.keys()].sort(), ["focus", "online"]);
    await tick(); assert.equal(flushes, 0, "nothing runs without an event");
    handler!({ type: "doc.patched", doc_id: "x" });
    await tick(); assert.equal(flushes, 0, "other document events do not flush");
    handler!({ type: "index.pending", doc_id: "x" });
    await tick(); await tick(); assert.equal(flushes, 1);
    listeners.get("online")!(); await tick(); await tick(); assert.equal(flushes, 2);
    listeners.get("focus")!(); await tick(); await tick(); assert.equal(flushes, 3);
    stop();
    assert.equal(unsubscribed, true);
    assert.equal(listeners.size, 0);
  } finally { (globalThis as { setInterval: unknown }).setInterval = realSetInterval; }
}

// ---- 9. legacy pipelines --------------------------------------------------------------------------
{
  const rows = [
    { id: 41, name: "Viejo", nodes: [{ id: "a" }], edges: [], local_id: "", project: 5, updated_at: "2026-01-01T00:00:00Z" },
    { id: 42, name: "Ya importado", nodes: [{ id: "a" }], edges: [], local_id: "pl_9", project: null },
    { id: 43, name: "Vacío", nodes: [], edges: [], local_id: "", project: null },
  ];
  const doc = { doc_id: "pl_9", name: "Viejo", head_version: 1, base_version: 1, revision: 0 };
  const f = makeFetch(call => {
    if (call.url === `${DJANGO}/pipelines/` && call.method === "GET") return json(200, rows);
    if (call.url === `${DJANGO}/projects/`) return json(200, [{ id: 5, name: "Proyecto" }]);
    if (call.url === `${LOCAL}/api/pipeline/documents/import-legacy`) return json(200, doc);
    if (call.url === `${LOCAL}/api/pipeline/documents/pl_9/versions?offset=0&limit=1`) return json(200, { items: [{ version: 1, sha256: "vh" }], total: 1 });
    if (call.url === `${DJANGO}/pipelines/41/` && call.method === "PATCH") return json(200, { id: 41 });
    return json(404, {});
  });
  const api = createHttpPipelineApi({ apiBase: LOCAL, djangoBase: DJANGO, fetchImpl: f.impl });
  const legacy = await listLegacyPipelines({ djangoBase: DJANGO, fetchImpl: f.impl });
  assert.deepEqual(legacy.map(r => r.id), [41], "only pipelines with nodes and no local_id are legacy");
  const opened = await importLegacy(api, legacy[0], { djangoBase: DJANGO, fetchImpl: f.impl });
  assert.equal(opened.doc_id, "pl_9");
  const imp = f.calls.find(c => c.url.endsWith("/documents/import-legacy"))!;
  assert.deepEqual(imp.body, { remote_id: 41, name: "Viejo", nodes: [{ id: "a" }], edges: [], project: { remote_id: 5, name: "Proyecto" } });
  const patch = f.calls.find(c => c.method === "PATCH")!;
  assert.deepEqual(patch.body, { local_id: "pl_9", current_version: 1, sha256: "vh", last_origin: "usuario" });
  assert.ok(!f.calls.some(c => c.method === "DELETE"), "nothing is deleted on the server");
  // Django offline after the import: the document still opens
  const offline = makeFetch(call => call.url.startsWith(DJANGO) ? "reject" : call.url.endsWith("/import-legacy") ? json(200, doc) : json(404, {}));
  const api2 = createHttpPipelineApi({ apiBase: LOCAL, djangoBase: DJANGO, fetchImpl: offline.impl });
  const warn = console.warn; console.warn = () => {};
  try { assert.equal((await importLegacy(api2, legacy[0], { djangoBase: DJANGO, fetchImpl: offline.impl })).doc_id, "pl_9"); } finally { console.warn = warn; }
  assert.deepEqual(await listLegacyPipelines({ djangoBase: DJANGO, fetchImpl: offline.impl }), [], "an offline index lists no legacy pipelines");
}

console.log("pipeline-http: OK");
