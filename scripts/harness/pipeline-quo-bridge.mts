import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider } from "../../src/lib/i18n/index";
import { HitlCard } from "../../src/components/agent/cockpit/HitlCard";
import { PipelineSaveConflictNotice, PipelineSaveHitlContent, readPipelineSavePayload } from "../../src/components/agent/cockpit/PipelineSaveHitlContent";
import { clearTokens, getAccessToken, getAuthGeneration, setTokens, subscribeAuthGeneration } from "../../src/lib/auth";
import { mockOpenDocument } from "../../src/lib/pipeline/mocks";
import { toolOutcome, useAgentStream } from "../../src/stores/agentStream";
import { openPipelineDocument } from "../../src/lib/agent-events";
import { PipelineArtifact, createArtifactOpener, parsePipelineArtifact } from "../../src/components/agent/PipelineArtifact";
import { usePipelineStore } from "../../src/stores/pipeline";
import type { SendMessageOptions } from "../../src/lib/agent-api";

// ── Entorno simulado: almacenamiento, ventana, socket, relojes y red ─────────────────────────
const storage = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, String(v)),
    removeItem: (k: string) => void storage.delete(k),
  },
});
const win = new EventTarget() as EventTarget & { location: { pathname: string } };
win.location = { pathname: "/" };
Object.defineProperty(globalThis, "window", { configurable: true, value: win });

class FakeWS {
  static OPEN = 1;
  static instances: FakeWS[] = [];
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) { FakeWS.instances.push(this); }
  send(data: string) { this.sent.push(data); }
  close() { this.readyState = 3; this.onclose?.({ code: 1000 }); }
  open() { this.readyState = 1; this.onopen?.(); }
  drop(code = 1006) { this.readyState = 3; this.onclose?.({ code }); }
  emit(event: Record<string, unknown>) { this.onmessage?.({ data: JSON.stringify(event) }); }
  payloads(): Record<string, unknown>[] { return this.sent.map(s => JSON.parse(s) as Record<string, unknown>); }
}
Object.defineProperty(globalThis, "WebSocket", { configurable: true, value: FakeWS });

const realSetTimeout = globalThis.setTimeout;
const longTimers: { ms: number; run: () => void }[] = [];
// El tope de 5 s del envío en espera no es una reconexión: se descarta del recuento.
const reconnects = () => longTimers.filter(t => t.ms !== 5000);
globalThis.setTimeout = ((fn: (...a: unknown[]) => void, ms = 0, ...args: unknown[]) => {
  if (ms >= 500) { longTimers.push({ ms, run: () => fn(...args) }); return 0 as unknown as ReturnType<typeof setTimeout>; }
  return realSetTimeout(fn, ms, ...args);
}) as typeof setTimeout;
const tick = (ms = 8) => new Promise<void>(resolve => realSetTimeout(resolve, ms));

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const sessionCreations: { resolve: (id: string) => void }[] = [];
const histories: Record<string, unknown[]> = {};
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  const method = init?.method ?? "GET";
  if (url.endsWith("/api/agent/sessions") && method === "POST") {
    return new Promise<Response>(resolve => sessionCreations.push({ resolve: id => resolve(jsonResponse({ id })) }));
  }
  const history = url.match(/\/api\/agent\/sessions\/([^/?]+)$/);
  if (history && method === "GET" && histories[history[1]]) return jsonResponse({ id: history[1], entries: histories[history[1]] });
  return new Response("{}", { status: 404 });
}) as typeof fetch;

const agent = () => useAgentStream.getState();
const openDoc = (doc_id: string, revision: number) =>
  usePipelineStore.setState({ doc: { ...mockOpenDocument, doc_id, revision }, revision });
const latest = () => FakeWS.instances[FakeWS.instances.length - 1];
function reset(token = "tok-1") {
  agent().disconnect();
  setTokens(token, "ref-" + token);
  FakeWS.instances.length = 0;
  sessionCreations.length = 0;
  longTimers.length = 0;
  useAgentStream.setState(useAgentStream.getInitialState(), true);
}
function connected(sessionId: string | null = "S") {
  useAgentStream.setState({ sessionId });
  agent().connect();
  const ws = latest();
  ws.open();
  return ws;
}
const errors = () => agent().entries.filter(e => e.kind === "error").map(e => (e as { message: string }).message);

// ── Tarea 1: destino conservado en envío inmediato, cola, reconexión y cambio de cuenta ─────
{
  // Generación de autenticación: login/logout la rotan, la renovación de la misma cuenta no.
  setTokens("tok-0", "ref-0");
  const g0 = getAuthGeneration();
  assert.ok(typeof g0 === "string" && g0.length >= 8);
  const seen: string[] = [];
  const stop = subscribeAuthGeneration(g => seen.push(g));
  storage.set("quasar_access_token", "tok-0-renovado");
  assert.equal(getAuthGeneration(), g0, "la renovación del access token no cambia la generación");
  setTokens("tok-0b", "ref-0b");
  const g1 = getAuthGeneration();
  assert.notEqual(g1, g0);
  clearTokens();
  const g2 = getAuthGeneration();
  assert.notEqual(g2, g1);
  assert.deepEqual(seen, [g1, g2]);
  storage.set("quasar_auth_generation", "otra-ventana-0001");
  win.dispatchEvent(Object.assign(new Event("storage"), { key: "quasar_auth_generation" }));
  assert.equal(seen[seen.length - 1], "otra-ventana-0001", "el evento storage de otra ventana también avisa");
  stop();
  setTokens("tok-0c", "ref-0c");
  assert.equal(seen.length, 3, "tras darse de baja no se notifica");
  assert.equal(getAccessToken(), "tok-0c");
}

{
  // Envío inmediato: A/7/S/M salen en el JSON real del socket autenticado.
  reset("tok-1");
  openDoc("A", 7);
  const ws = connected("S");
  assert.ok(ws.url.includes("token=tok-1"), "el handshake lleva el JWT por query");
  const target = { doc_id: "A", revision: 7 };
  const opts: SendMessageOptions = { pipeline_target: target };
  assert.equal(await agent().sendMessage("hola", opts), "sent");
  target.revision = 99;
  const [p] = ws.payloads();
  assert.deepEqual(p.pipeline_target, { doc_id: "A", revision: 7 }, "copia síncrona, no la referencia");
  assert.equal(p.session_id, "S");
  assert.ok(typeof p.client_message_id === "string" && (p.client_message_id as string).length >= 8);
  assert.ok(!("owner" in p) && !("origin" in p), "owner/origin no viajan nunca");
  // Sin opciones: sendMessage completa el destino una sola vez con getAgentTarget().
  reset("tok-1");
  openDoc("A", 7);
  const ws2 = connected("S");
  await agent().sendMessage("sin opciones");
  assert.deepEqual(ws2.payloads()[0].pipeline_target, { doc_id: "A", revision: 7 });
  // Un campo que no está en la lista permitida no se serializa.
  reset("tok-1");
  openDoc("A", 7);
  const ws3 = connected("S");
  await agent().sendMessage("intruso", { owner: "otro", origin: "mcp:x" } as unknown as SendMessageOptions);
  const q = ws3.payloads()[0];
  assert.ok(!("owner" in q) && !("origin" in q));
}

{
  // Cola: el mensaje escrito con A/7 sale con A/7/S/M aunque B/2 esté activo al drenar.
  reset("tok-1");
  openDoc("A", 7);
  const ws = connected("S");
  await agent().sendMessage("primero");
  assert.equal(agent().isStreaming, true);
  assert.equal(await agent().sendMessage("segundo"), "queued");
  openDoc("B", 2);
  const [queued] = agent().queuedMessages;
  assert.deepEqual(queued.options.pipeline_target, { doc_id: "A", revision: 7 });
  assert.equal(queued.sessionId, "S");
  assert.ok(Object.isFrozen(queued.options), "las opciones encoladas son inmutables");
  ws.emit({ type: "done" });
  await tick();
  assert.equal(ws.sent.length, 2, "el segundo mensaje salió por el flushQueue real");
  const second = ws.payloads()[1];
  assert.equal(second.content, "segundo");
  assert.deepEqual(second.pipeline_target, { doc_id: "A", revision: 7 });
  assert.equal(second.session_id, "S");
  assert.equal(second.client_message_id, queued.options.client_message_id);
  assert.notEqual(second.client_message_id, ws.payloads()[0].client_message_id);
}

{
  // Opciones explícitas, null explícito y propiedad ausente frente a ensureSession diferido.
  reset("tok-1");
  openDoc("B", 2);
  const ws = connected("S");
  await agent().sendMessage("explícito", { pipeline_target: { doc_id: "A", revision: 7 } });
  assert.deepEqual(ws.payloads()[0].pipeline_target, { doc_id: "A", revision: 7 });

  reset("tok-1");
  openDoc("A", 7);
  const wsNull = connected(null);
  const pendienteNull = agent().sendMessage("sin documento", { pipeline_target: null });
  assert.equal(sessionCreations.length, 1);
  openDoc("B", 2);
  sessionCreations[0].resolve("S9");
  await pendienteNull;
  assert.equal(wsNull.payloads()[0].pipeline_target, null, "null explícito sigue null");
  assert.equal(wsNull.payloads()[0].session_id, "S9");

  reset("tok-1");
  openDoc("A", 7);
  const wsAusente = connected(null);
  const pendienteAusente = agent().sendMessage("capturado");
  openDoc("B", 2);
  sessionCreations[0].resolve("S9");
  await pendienteAusente;
  assert.deepEqual(wsAusente.payloads()[0].pipeline_target, { doc_id: "A", revision: 7 }, "propiedad ausente: se captura al entrar");
}

{
  // Cambiar de chat mientras se crea la sesión: no se usa el chat recién seleccionado.
  reset("tok-1");
  openDoc("A", 7);
  const ws = connected(null);
  const pendiente = agent().sendMessage("para el chat nuevo");
  agent().setSessionId("T");
  sessionCreations[0].resolve("S10");
  await pendiente;
  assert.equal(ws.sent.length, 0);
  assert.ok(errors().some(m => m.includes("cambiaste de chat")), "aviso visible");

  // Cambiar de chat en el tick entre sacar de la cola y despachar: no se drena en T.
  reset("tok-1");
  openDoc("A", 7);
  const ws2 = connected("S");
  await agent().sendMessage("uno");
  await agent().sendMessage("dos");
  ws2.emit({ type: "done" });
  useAgentStream.setState({ sessionId: "T" });
  await tick();
  assert.equal(ws2.sent.length, 1, "el mensaje de S no sale al chat T");
  assert.ok(errors().some(m => m.includes("cambiaste de chat")));
}

{
  // Cambio de cuenta: invalida cola, socket y confirmaciones de la identidad anterior.
  reset("tok-1");
  openDoc("A", 7);
  const ws = connected("S");
  await agent().sendMessage("uno");
  await agent().sendMessage("dos");
  useAgentStream.setState({
    confirmations: { c1: { id: "c1", tool: "pipeline_save_version", agent: "quo", taskId: null, mode: "foreground", createdAt: null, expiresAt: null, status: "pending" } },
    pendingConfirmation: { id: "c1", tool: "pipeline_save_version", hint: "", status: "pending" },
  });
  const sockets = FakeWS.instances.length;
  setTokens("tok-2", "ref-2");
  assert.equal(agent().queuedMessages.length, 0);
  assert.equal(agent().pendingConfirmation, null);
  assert.deepEqual(agent().confirmations, {});
  assert.equal(agent().sessionId, null);
  assert.equal(ws.readyState, 3, "el socket de la cuenta anterior se cierra");
  assert.equal(FakeWS.instances.length, sockets + 1, "se recrea con la identidad nueva");
  assert.ok(latest().url.includes("token=tok-2"));
  latest().open();
  ws.emit({ type: "done" });
  await tick();
  assert.equal(latest().sent.length, 0, "nada de la cuenta anterior se envía a la nueva");
  assert.equal(ws.sent.length, 1);

  // Cuenta cambiada durante el tick del flush.
  reset("tok-1");
  openDoc("A", 7);
  const wsTick = connected("S");
  await agent().sendMessage("uno");
  await agent().sendMessage("dos");
  wsTick.emit({ type: "done" });
  setTokens("tok-3", "ref-3");
  latest().open();
  await tick();
  assert.equal(wsTick.sent.length, 1);
  assert.equal(latest().sent.length, 0);

  // Cuenta cambiada mientras se espera ensureSession.
  reset("tok-1");
  openDoc("A", 7);
  connected(null);
  const pendiente = agent().sendMessage("pendiente");
  setTokens("tok-4", "ref-4");
  latest().open();
  sessionCreations[0].resolve("SX");
  await pendiente;
  assert.equal(latest().sent.length, 0);
  assert.ok(errors().some(m => m.includes("cambiaste de cuenta")), "aviso visible");
}

{
  // Reconexión: la renovación de la misma cuenta no cambia el destino; el mensaje espera al socket.
  reset("tok-1");
  openDoc("A", 7);
  const ws = connected("S");
  storage.set("quasar_access_token", "tok-1-renovado");
  ws.drop(1006);
  openDoc("B", 2);
  const envio = agent().sendMessage("durante la caída", { pipeline_target: { doc_id: "A", revision: 7 } });
  await envio;
  assert.equal(ws.sent.length, 0);
  assert.equal(reconnects().length, 1, "un único reintento programado");
  reconnects()[0].run();
  const nuevo = latest();
  assert.notEqual(nuevo, ws);
  assert.ok(nuevo.url.includes("token=tok-1-renovado"), "reconecta con el token renovado");
  nuevo.open();
  await tick(150);
  const [p] = nuevo.payloads();
  assert.deepEqual(p.pipeline_target, { doc_id: "A", revision: 7 });
  assert.equal(p.session_id, "S");
  assert.equal(nuevo.payloads().length, 1);

  // Token rechazado (4401): se intenta renovar y no se reintenta en bucle de 1 s.
  longTimers.length = 0;
  nuevo.drop(4401);
  await tick(30);
  assert.equal(reconnects().length, 1);
  assert.ok(reconnects()[0].ms >= 5000, "backoff largo cuando no se pudo renovar");
}

{
  // Replay de un historial con tools de pipeline: ningún envío ni documento nuevo.
  reset("tok-1");
  openDoc("A", 7);
  const ws = connected("S");
  histories.T = [
    { type: "tool_start", tool: "pipeline_add_node", input: { kind: "csvSource" } },
    { type: "tool_end", tool: "pipeline_add_node", input: { kind: "csvSource" }, output: JSON.stringify({ ok: true, outcome: "applied", doc_id: "A", message_es: "ok" }) },
  ];
  const sentMessage = agent().sendMessage;
  let called = 0;
  useAgentStream.setState({ sendMessage: async (...a) => { called++; return sentMessage(...a); } });
  await agent().switchSession("T");
  await tick();
  assert.equal(called, 0);
  assert.equal(ws.sent.length, 0);
  assert.equal(usePipelineStore.getState().doc?.doc_id, "A");
}

// ── Tarea 2: resultado de dominio antes de efectos y artefacto desde el resultado ──────────
const dispatched: string[] = [];
const dispatchOriginal = win.dispatchEvent.bind(win);
win.dispatchEvent = (event: Event) => { dispatched.push(event.type); return dispatchOriginal(event); };
const canvasEvents = () => dispatched.filter(t => t.startsWith("agent:") && t !== "agent:activity");
const json = (value: unknown) => JSON.stringify(value);
function toolRun(ws: FakeWS, tool: string, input: Record<string, unknown>, output: string) {
  ws.emit({ type: "tool_start", tool, input });
  ws.emit({ type: "tool_end", tool, input, output });
}
const toolEntries = () => agent().entries.filter(e => e.kind === "tool") as (Extract<(typeof agent extends () => infer S ? S : never)["entries"][number], { kind: "tool" }>)[];

{
  assert.equal(toolOutcome("pipeline_add_node", json({ ok: true, outcome: "applied", doc_id: "A" }), false), "success");
  assert.equal(toolOutcome("pipeline_run", json({ ok: true, outcome: "started", run_id: "r" }), false), "success");
  assert.equal(toolOutcome("pipeline_add_node", json({ ok: false, outcome: "rejected", message_es: "no" }), false), "rejected");
  assert.equal(toolOutcome("pipeline_add_node", json({ ok: true, outcome: "applied" }), true), "rejected", "la denegación del humano manda");
  assert.equal(toolOutcome("pipeline_save_version", json({ ok: false, outcome: "conflict" }), false), "failed");
  assert.equal(toolOutcome("pipeline_save_version", json({ ok: true, outcome: "pending_approval" }), false), "unknown");
  assert.equal(toolOutcome("train_ml_model", "Entrenando...\n" + json({ ok: false, error: "x" }), false), "failed", "última línea JSON");
  assert.equal(toolOutcome("design_candidate", "log\n" + json({ ok: true, doc_id: "A", run_id: "r", node_ids: ["n1"] }), false), "success");
  assert.equal(toolOutcome("load_dataset", "Dataset loaded: 'a.csv' Rows: 3, Columns: 2", false), "success");
  assert.equal(toolOutcome("load_dataset", "Error: file not found at 'x'", false), "failed");
  assert.equal(toolOutcome("train_neural_network", "Training failed: boom", false), "failed");
  assert.equal(toolOutcome("anything", "", false), "unknown");
}

{
  reset("tok-1");
  openDoc("A", 7);
  const ws = connected("S");
  dispatched.length = 0;
  // 1. Tool fallida: la entrada queda "failed" y nada llega al lienzo.
  toolRun(ws, "train_ml_model", { algorithm: "svm", target: "y", features: "a,b" }, "Entrenando\n" + json({ ok: false, error: "sin datos" }));
  assert.equal(toolEntries().at(-1)!.outcome, "failed");
  assert.deepEqual(canvasEvents(), []);
  // 2. apply_transformation con éxito ya no pinta nodos: llegan por el canal de documentos.
  toolRun(ws, "apply_transformation", { kind: "dropna", params: "{}" }, json({ ok: true, node_id: "n1" }));
  assert.equal(toolEntries().at(-1)!.outcome, "success");
  assert.ok(!canvasEvents().includes("agent:pipeline:addNode"));
  toolRun(ws, "train_ml_model", { algorithm: "svm", target: "y", features: "a" }, json({ ok: true, model: "m" }));
  assert.ok(!canvasEvents().includes("agent:pipeline:addNode"));
  // Otras tools con éxito siguen despachando; con fallo no.
  toolRun(ws, "load_dataset", { file_path: "a.csv" }, "Dataset loaded: 'a.csv' Rows: 3, Columns: 2");
  assert.deepEqual(canvasEvents(), ["agent:dataLoaded"]);
  toolRun(ws, "load_dataset", { file_path: "b.csv" }, "Error: file not found at 'b.csv'");
  assert.equal(canvasEvents().length, 1);
  assert.equal(toolEntries().at(-1)!.outcome, "failed");
  dispatched.length = 0;
  toolRun(ws, "design_neural_network", { layers_json: json([{ kind: "dense", params: { units: 4 } }]) }, "Neural network designed and ready");
  assert.deepEqual(canvasEvents(), ["agent:nn:design", "agent:switchView"]);
  // 3. Rechazo: salida estructurada o denegación humana en la tarjeta.
  toolRun(ws, "pipeline_add_node", { kind: "csvSource" }, json({ ok: false, outcome: "rejected", message_es: "no" }));
  assert.equal(toolEntries().at(-1)!.outcome, "rejected");
  ws.emit({ type: "tool_start", tool: "pipeline_run", input: {} });
  ws.emit({ type: "tool_confirmation", id: "c9", tool: "pipeline_run", hint: "¿Ejecutar?", payload: {} });
  agent().sendConfirmation("c9", false);
  ws.emit({ type: "tool_end", tool: "pipeline_run", input: {}, output: json({ ok: true, outcome: "started" }) });
  assert.equal(toolEntries().at(-1)!.outcome, "rejected", "la tarjeta rechazada manda sobre una salida ambigua");
}

{
  // 4. Replay: sin efectos, pero con el resultado de dominio de cada entrada.
  reset("tok-1");
  openDoc("A", 7);
  const ws = connected("S");
  histories.R = [
    { type: "tool_start", tool: "load_dataset", input: { file_path: "a.csv" } },
    { type: "tool_end", tool: "load_dataset", input: { file_path: "a.csv" }, output: "Dataset loaded: 'a.csv' Rows: 3, Columns: 2" },
    { type: "tool_start", tool: "train_ml_model", input: {} },
    { type: "tool_end", tool: "train_ml_model", input: {}, output: json({ ok: false }) },
  ];
  dispatched.length = 0;
  await agent().switchSession("R");
  await tick();
  assert.deepEqual(canvasEvents(), []);
  assert.deepEqual(toolEntries().map(e => e.outcome), ["success", "failed"]);
  assert.equal(ws.sent.length, 0);
}

{
  // 5. Artefacto desde el RESULTADO con éxito, nunca de los argumentos ni del estado "done".
  const grafo = json({ nodes: [{ id: "n1", kind: "csvSource", params: {} }], edges: [] });
  const ok = json({ ok: true, outcome: "applied", doc_id: "doc-7", revision: 1, message_es: "creado", data: { document: { doc_id: "doc-7", name: "Reseñas", graph: { nodes: [], edges: [] } } } });
  const creado = parsePipelineArtifact("pipeline_create", { graph_json: grafo }, ok, "success");
  assert.equal(creado?.docId, "doc-7");
  assert.equal(creado?.name, "Reseñas");
  const fallo = json({ ok: false, outcome: "failed", message_es: "no", doc_id: "doc-7" });
  assert.equal(parsePipelineArtifact("pipeline_create", { graph_json: grafo }, fallo, "failed"), null);
  assert.equal(parsePipelineArtifact("pipeline_create", { graph_json: grafo }, ok, "unknown"), null, "sólo un éxito de dominio produce artefacto");
  assert.equal(parsePipelineArtifact("pipeline_add_node", {}, ok, "success"), null, "las tools de edición no crean artefacto");
  assert.equal(parsePipelineArtifact("run_pipeline_graph", { graph_json: grafo }, "Pipeline executed successfully!", "failed"), null);
  const antiguo = parsePipelineArtifact("run_pipeline_graph", { graph_json: grafo }, "Pipeline executed successfully!", "success");
  assert.equal(antiguo?.docId, undefined);
  assert.equal(antiguo?.graph?.nodes.length, 1);
}

{
  // El puente abre el documento compartido con el store de pipeline.
  openPipelineDocument("doc-9");
  assert.deepEqual(usePipelineStore.getState().pendingOpen, { tab: "canvas", docId: "doc-9" });
  const source = (await import("node:fs")).readFileSync(new URL("../../src/lib/agent-canvas-bridge.ts", import.meta.url), "utf8");
  assert.ok(!source.includes("agentAddPipelineNode"));
}

// ── Tarea 3: HITL del guardado de QUO y «Abrir en canvas» sobre el grafo compartido ───────
const h = React.createElement;
const renderEs = (child: React.ReactNode, locale: "es" | "en" = "es") =>
  renderToStaticMarkup(h(LocaleProvider, { defaultLocale: locale, children: child }));
type Element = React.ReactElement<Record<string, unknown>>;
function elementsOf(component: (props: never) => React.ReactNode, props: unknown): Element[] {
  let tree: React.ReactNode;
  function Capture() { tree = (component as (p: unknown) => React.ReactNode)(props); return tree; }
  renderEs(h(Capture));
  const found: Element[] = [];
  function visit(node: React.ReactNode) {
    React.Children.forEach(node, child => {
      if (!React.isValidElement(child)) return;
      const el = child as Element;
      found.push(el); visit(el.props.children as React.ReactNode);
    });
  }
  visit(tree); return found;
}

const diffNodes = { id: "nodes", status: "changed", diff: "@@ -1,2 +1,3 @@\n a\n+csvSource\n b\n", added: 1, removed: 0, fullContent: "[\"a\", \"csvSource\", \"b\"]", fullContentKind: "json" };
const diffEdges = { id: "edges", status: "unchanged", diff: "" };
const diffParams = { id: "params", status: "changed", diff: "@@ -1 +1 @@\n-x\n+y\n", added: 1, removed: 1, fullContent: "{\"x\": \"y\"}", fullContentKind: "json" };
const savePayload = { doc_id: "doc-5", name: "Reseñas", base_version: 4, next_version: 5, graph_sha256: "abc123", diff_sections: [diffNodes, diffEdges, diffParams] };

{
  const responses: [boolean, Record<string, unknown> | undefined][] = [];
  const card = (payload: Record<string, unknown> | undefined) => ({
    confirmId: "c1", tool: "pipeline_save_version", hint: "Guardar «Reseñas» como versión 5; elimina el nodo antiguo", status: "pending" as const,
    verdicts: {}, payload, onRespond: (approved: boolean, answer?: Record<string, unknown>) => { responses.push([approved, answer]); },
  });
  const html = renderEs(h(HitlCard, card(savePayload)));
  for (const text of ["QUO quiere guardar la versión 5 de «Reseñas»", "versión 4", "Nodos", "Conexiones", "Parámetros", "Guardar versión 5", "Rechazar", "csvSource", "data-full-block"]) {
    assert.ok(html.includes(text), text);
  }
  assert.ok(!/autofocus/i.test(html) && !/accesskey/i.test(html), "sin foco inicial ni atajo");
  const buttons = elementsOf(HitlCard as never, card(savePayload)).filter(el => el.type === "button");
  const [approve, reject] = buttons;
  const style = (el: Element) => el.props.style as Record<string, string>;
  assert.equal(approve.props.disabled, false);
  assert.equal(style(approve).background, "var(--surface-3)", "aprobar neutro (D-117)");
  assert.equal(style(approve).boxShadow, "none");
  assert.equal(approve.props.autoFocus, undefined);
  assert.equal(style(reject).background, "transparent");
  assert.equal(style(reject).color, "var(--error)");
  (approve.props.onClick as () => void)();
  assert.deepEqual(responses[0], [true, savePayload], "devuelve el payload aprobado");
  (reject.props.onClick as () => void)();
  assert.deepEqual(responses[1], [false, undefined]);
  // Inglés: mismo contrato con el copy del diccionario.
  const en = renderEs(h(HitlCard, card(savePayload)), "en");
  assert.ok(en.includes("QUO wants to save version 5 of «Reseñas»") && en.includes("Save version 5"));

  // 2. Sección ilegible: aprobar deshabilitado desde el primer render.
  const broken = { ...savePayload, diff_sections: [diffNodes, { id: "edges" }, diffParams] };
  const [blocked] = elementsOf(HitlCard as never, card(broken)).filter(el => el.type === "button");
  assert.equal(blocked.props.disabled, true);
  assert.ok(renderEs(h(HitlCard, card(broken))).includes("disabled"));
  const [missing] = elementsOf(HitlCard as never, card(undefined)).filter(el => el.type === "button");
  assert.equal(missing.props.disabled, true, "sin payload tampoco se aprueba");
  const wrongTypes = { ...savePayload, next_version: "5" };
  assert.equal(readPipelineSavePayload(wrongTypes), null);

  // 3. El 409 posterior a la aprobación avisa sin haber guardado.
  const conflict = JSON.stringify({ ok: false, outcome: "conflict", doc_id: "doc-5", revision: 6, message_es: "x", data: { current_version: 6 } });
  const withConflict = renderEs(h(PipelineSaveHitlContent, { payload: savePayload, result: conflict }));
  assert.ok(withConflict.includes("Mientras tanto se guardó la versión 6. QUO tiene que repetir el guardado sobre ella."));
  assert.ok(withConflict.includes("245,158,11"), "aviso en tono warn");
  assert.equal(renderEs(h(PipelineSaveConflictNotice, { output: JSON.stringify({ ok: true, outcome: "applied", revision: 5 }) })), "");
  assert.equal(renderEs(h(PipelineSaveConflictNotice, { output: "texto libre" })), "");
}

{
  // 4. «Abrir en canvas» sobre el grafo compartido.
  const calls: unknown[][] = [];
  const created: unknown[] = [];
  let saves = 0;
  let saveOutcome: "saved" | "conflict" = "saved";
  const canvas = (dirty: boolean, docId = "A") => usePipelineStore.setState({
    doc: { ...mockOpenDocument, doc_id: docId, name: "Lienzo", dirty }, graph: { nodes: [], edges: [] },
    save: dirty ? { state: "dirty", version: 1 } : { state: "saved", version: 1 },
  });
  usePipelineStore.setState({
    requestOpen: (tab, id) => { calls.push(["open", tab, id]); },
    createDocument: async req => { created.push(req); return { ...mockOpenDocument, doc_id: "new-1" }; },
    saveVersion: async () => { saves++; usePipelineStore.setState({ save: { state: saveOutcome, version: 2 } }); },
  });
  const shared = () => createArtifactOpener({ docId: "doc-9", graph: null, getName: () => "x" });

  canvas(false);
  let opener = shared();
  await opener.open();
  assert.deepEqual(calls, [["open", "canvas", "doc-9"]], "lienzo sin cambios: abre directamente");
  assert.equal(opener.getSnapshot().confirming, false);

  calls.length = 0;
  canvas(true);
  opener = shared();
  await opener.open();
  assert.equal(opener.getSnapshot().confirming, true, "cambios sin guardar: diálogo replace");
  assert.deepEqual(calls, [], "no abre hasta decidir");
  opener.cancel();
  assert.equal(opener.getSnapshot().confirming, false);
  assert.deepEqual(calls, []);
  await opener.open();
  await opener.confirm(false);
  assert.deepEqual(calls, [["open", "canvas", "doc-9"]], "Continuar sin guardar");
  assert.equal(saves, 0);
  assert.equal(opener.getSnapshot().confirming, false);

  calls.length = 0;
  canvas(true);
  opener = shared();
  await opener.open();
  await opener.confirm(true);
  assert.equal(saves, 1, "Guardar versión y continuar");
  assert.deepEqual(calls, [["open", "canvas", "doc-9"]]);

  calls.length = 0;
  canvas(true);
  saveOutcome = "conflict";
  opener = shared();
  await opener.open();
  await opener.confirm(true);
  assert.deepEqual(calls, [], "un guardado fallido no abre ni cierra el diálogo");
  assert.equal(opener.getSnapshot().confirming, true);
  assert.equal(opener.getSnapshot().failed, true);
  saveOutcome = "saved";

  calls.length = 0;
  canvas(true, "doc-9");
  opener = shared();
  await opener.open();
  assert.deepEqual(calls, [["open", "canvas", "doc-9"]], "el mismo documento no pierde nada");

  // Artefacto antiguo con sólo un grafo: documento nuevo tras la misma confirmación.
  calls.length = 0;
  canvas(true);
  const graph = { nodes: [{ id: "n1", kind: "csvSource", params: { path: "a.csv" } }, { id: "n2", kind: "dropna" }], edges: [{ source: "n1", target: "n2" }] };
  opener = createArtifactOpener({ docId: undefined, graph, getName: () => "Antiguo" });
  await opener.open();
  assert.equal(opener.getSnapshot().confirming, true);
  assert.deepEqual(created, []);
  await opener.confirm(false);
  assert.equal(created.length, 1);
  const request = created[0] as { name: string; graph: { nodes: { id: string; position: unknown }[]; edges: { source: string; target: string }[] } };
  assert.equal(request.name, "Antiguo");
  assert.deepEqual(request.graph.nodes.map(n => n.id), ["n1", "n2"]);
  assert.ok(request.graph.nodes.every(n => typeof n.position === "object"));
  assert.deepEqual(request.graph.edges.map(e => [e.source, e.target]), [["n1", "n2"]]);
  assert.deepEqual(calls, [["open", "canvas", "new-1"]]);

  // El componente: documento compartido sin guardar-en-biblioteca; artefacto antiguo con ambos.
  const compartido = renderEs(h(PipelineArtifact, { docId: "doc-9", name: "Reseñas", graph: null }));
  assert.ok(compartido.includes("Abrir en el canvas") && compartido.includes("Reseñas"));
  assert.ok(!compartido.includes("Nombre del pipeline"));
  const antiguo = renderEs(h(PipelineArtifact, { graph }));
  assert.ok(antiguo.includes("Abrir en el canvas") && antiguo.includes("Nombre del pipeline"));
}

console.log("pipeline-quo-bridge: OK");
