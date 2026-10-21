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

console.log("pipeline-http: OK");
