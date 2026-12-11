import assert from "node:assert/strict";
import type { DocEvent, GraphOp, NodeError, RunEvent } from "../../src/lib/pipeline/contracts";
import { createMockPipelineApi, type PipelineApi } from "../../src/lib/pipeline/api";
import { mockCatalog, mockManifests, mockOpenDocument, mockRunScenario } from "../../src/lib/pipeline/mocks";
import { createPipelineStore, pipelineStore, setPipelineApi, usePipelineStore } from "../../src/stores/pipeline";
import { UNDO_LIMIT, emptyStacks, mergeQuoTurn, newOpId, popRedo, popUndo, pushEntry, replayRequest, type UndoEntry } from "../../src/lib/pipeline/undo";
import { initialRunState, queuedRunState, reduceRunEvent, runCounters, runElapsed, progressPercent } from "../../src/lib/pipeline/runReducer";
import { applyOpsToGraph, connectionToOp, flowChangesToOps, toFlowEdges, toFlowNodes, toGraph, type FlowNode } from "../../src/lib/pipeline/graphAdapter";

// ---------------------------------------------------------------- undo (pura)
const setParams = (n: number, nodeId: string, field: string): UndoEntry => ({
  id: `e${n}`, label: "Parámetro", origin: "user", field, nodeId, at: n, expectRevs: { [nodeId]: n },
  forward: [{ op: "set_params", op_id: `f${n}`, node_id: nodeId, params: { [field]: n } }],
  inverse: [{ op: "set_params", op_id: `i${n}`, node_id: nodeId, params: { [field]: n - 1 }, replace: true, expect_revs: { [nodeId]: n } }],
});
{
  // 1. tres cambios al mismo campo en 400 ms = 1 entrada; el siguiente, 600 ms después del último, abre otra
  let s = emptyStacks();
  for (const t of [0, 200, 400]) s = pushEntry(s, setParams(t, "n1", "epochs"), t);
  assert.equal(s.undo.length, 1);
  assert.deepEqual(s.undo[0].forward.map(o => o.op_id), ["f0", "f200", "f400"]);
  // la inversa más reciente va primero y las antiguas esperan la última revisión del nodo
  assert.deepEqual(s.undo[0].inverse.map(o => o.op_id), ["i400", "i200", "i0"]);
  assert.ok(s.undo[0].inverse.every(o => o.expect_revs?.n1 === 400));
  s = pushEntry(s, setParams(1000, "n1", "epochs"), 1000);
  assert.equal(s.undo.length, 2);
  // la ventana se mide desde la última edición: otra a 400 ms de la anterior sigue en el mismo grupo
  s = pushEntry(s, setParams(1400, "n1", "epochs"), 1400);
  assert.equal(s.undo.length, 2);
  // otro campo, otro nodo o una acción sin campo no se agrupan
  s = pushEntry(s, setParams(1450, "n1", "lr"), 1450);
  s = pushEntry(s, setParams(1460, "n2", "lr"), 1460);
  assert.equal(s.undo.length, 4);
  const plain: UndoEntry = { ...setParams(1470, "n2", "lr"), field: undefined, nodeId: undefined };
  s = pushEntry(pushEntry(s, plain, 1470), { ...plain, id: "p2" }, 1480);
  assert.equal(s.undo.length, 6);
  // una entrada de QUO nunca se agrupa con las del usuario
  const quo: UndoEntry = { ...setParams(1500, "n2", "lr"), origin: "quo", turnId: "t1" };
  assert.equal(pushEntry(s, quo, 1500).undo.length, 7);
  // deshacer una agrupación envía una petición de usuario sin guardas ni op_id reutilizados
  const grouped = pushEntry(pushEntry(emptyStacks(), setParams(0, "n1", "epochs"), 0), setParams(100, "n1", "epochs"), 100).undo[0];
  const request = replayRequest(grouped, "undo");
  assert.equal(request.mode, "atomic");
  assert.ok(request.ops.every(o => o.expect_revs === undefined));
  assert.ok(request.ops.every(o => !["i0", "i100"].includes(o.op_id)));
  assert.equal(new Set(request.ops.map(o => o.op_id)).size, 2);
}
{
  // 2. tope: 105 acciones = 100 entradas, se descartan las más antiguas; una acción nueva vacía «rehacer»
  let s = emptyStacks();
  for (let i = 0; i < 105; i++) s = pushEntry(s, { ...setParams(i, `n${i}`, "x"), field: undefined, nodeId: undefined }, i * 1000);
  assert.equal(UNDO_LIMIT, 100);
  assert.equal(s.undo.length, 100);
  assert.equal(s.undo[0].id, "e5");
  assert.equal(s.undo.at(-1)?.id, "e104");
  const popped = popUndo(s);
  assert.equal(popped.entry?.id, "e104");
  assert.equal(popped.stacks.redo.length, 1);
  assert.equal(popRedo(popped.stacks).entry?.id, "e104");
  assert.equal(pushEntry(popped.stacks, setParams(999, "z", "y"), 999000).redo.length, 0);
  assert.equal(popUndo(emptyStacks()).entry, null);
}
{
  // 3. un turno de QUO = una entrada que agrupa N ops, aunque llegue en varios eventos
  const op = (id: string, nodeId: string, v: number): GraphOp => ({ op: "set_params", op_id: id, node_id: nodeId, params: { v } });
  const inv = (id: string, nodeId: string, rev: number): GraphOp => ({ op: "set_params", op_id: id, node_id: nodeId, params: { v: 0 }, replace: true, expect_revs: { [nodeId]: rev } });
  const first: UndoEntry = { id: "q1", label: "QUO", labelKey: "pipeline.quo.undoEntry", origin: "quo", turnId: "turn-1", at: 1, expectRevs: { a: 9, b: 9 }, forward: [op("fa", "a", 1), op("fb", "b", 1)], inverse: [inv("ib", "b", 9), inv("ia", "a", 9)] };
  const second: UndoEntry = { id: "q2", label: "QUO", labelKey: "pipeline.quo.undoEntry", origin: "quo", turnId: "turn-1", at: 2, expectRevs: { a: 10 }, forward: [op("fa2", "a", 2)], inverse: [inv("ia2", "a", 10)] };
  let s = mergeQuoTurn(emptyStacks(), first);
  s = mergeQuoTurn(s, second);
  assert.equal(s.undo.length, 1);
  assert.deepEqual(s.undo[0].forward.map(o => o.op_id), ["fa", "fb", "fa2"]);
  assert.deepEqual(s.undo[0].inverse.map(o => o.op_id), ["ia2", "ib", "ia"]);
  // el paso nuevo tocó `a` en la revisión 10: la inversa antigua de `a` espera esa, la de `b` conserva la suya
  const byId = Object.fromEntries(s.undo[0].inverse.map(o => [o.op_id, o.expect_revs]));
  assert.deepEqual(byId, { ia2: { a: 10 }, ib: { b: 9 }, ia: { a: 10 } });
  const request = replayRequest(s.undo[0], "undo");
  assert.equal(request.mode, "undo");
  assert.deepEqual(request.ops.map(o => (o as { node_id: string }).node_id), ["a", "b", "a"]);
  assert.ok(request.ops.every(o => o.expect_revs && Object.keys(o.expect_revs).length > 0));
  assert.ok(request.ops.every(o => !["ia2", "ib", "ia"].includes(o.op_id)));
  assert.equal(replayRequest(s.undo[0], "redo").mode, "atomic");
  // otro turno = otra entrada
  s = mergeQuoTurn(s, { ...second, id: "q3", turnId: "turn-2" });
  assert.equal(s.undo.length, 2);
  // el turno puede completarse con un evento tardío aunque el usuario ya haya editado encima
  s = pushEntry(s, setParams(50, "n1", "x"), 50);
  s = mergeQuoTurn(s, { ...second, id: "q4", turnId: "turn-1", forward: [op("fa3", "a", 3)] });
  assert.equal(s.undo.length, 3);
  assert.equal(s.undo[0].forward.length, 4);
}

// ---------------------------------------------------------------- runReducer
{
  const graph = { nodes: ["A", "W", "X", "Y", "Z"].map((id, i) => ({ id, kind: "dataSource", params: {}, position: { x: i, y: 0 } })), edges: [] };
  const ev = (seq: number, e: Record<string, unknown>) => ({ run_id: "run_x", seq, t_ms: seq * 100, ...e }) as RunEvent;
  const err: NodeError = { code: "E", message_es: "m", message_en: "m", fix_steps_es: ["a"], fix_steps_en: ["a"], detail: "d" };
  let st = queuedRunState("run_x", graph, 1_000);
  assert.deepEqual(Object.values(st.nodes).map(n => n.status), ["queued", "queued", "queued", "queued", "queued"]);
  st = reduceRunEvent(st, ev(0, { type: "run", status: "running" }));
  st = reduceRunEvent(st, ev(1, { type: "node", node_id: "X", status: "running", progress: { current: 64, total: 100, unit: { es: "filas", en: "rows" }, phase: { es: "Analizando columnas", en: "Analyzing columns" } } }));
  assert.equal(st.nodes.X.status, "running");
  assert.equal(progressPercent(st.nodes.X.progress), 64);
  assert.equal(st.nodes.X.progress?.phase?.es, "Analizando columnas");
  st = reduceRunEvent(st, ev(2, { type: "node", node_id: "Z", status: "running" }));
  st = reduceRunEvent(st, ev(3, { type: "node", node_id: "X", status: "success", duration_ms: 90, summary: { es: "12 400 filas", en: "12,400 rows" }, refs: { table: { path: "p", sha256: "a".repeat(64), size: 1, kind: "dataframe", port: "table" } }, output_preview: { columns: ["c"], rows: [[1]] }, log_line: { t_ms: 300, text: { es: "listo", en: "done" } } }));
  assert.equal(st.nodes.X.status, "success");
  assert.equal(progressPercent(st.nodes.X.progress), null);
  assert.equal(st.logs.length, 1);
  assert.equal(st.logs[0].node_id, "X");
  assert.deepEqual(runCounters(st), { done: 1, total: 5, errors: 0, branchesContinue: false });
  // un dependiente en espera pasa a omitido, con la causa, cuando su dependencia falla; otra rama sigue
  st = reduceRunEvent(st, ev(4, { type: "node", node_id: "W", status: "waiting", waiting_on: "A" }));
  assert.equal(st.nodes.W.waitingOn, "A");
  st = reduceRunEvent(st, ev(5, { type: "node", node_id: "A", status: "error", error: err }));
  assert.equal(st.nodes.A.status, "error");
  assert.equal(st.nodes.A.error?.code, "E");
  assert.equal(st.nodes.W.status, "skipped");
  assert.equal(st.nodes.W.skippedBecause, "A");
  assert.equal(st.nodes.W.waitingOn, undefined);
  assert.equal(st.nodes.Z.status, "running");
  // «i de n» = nodos terminales / total; las ramas continúan mientras queden no terminales tras un error
  assert.deepEqual(runCounters(st), { done: 3, total: 5, errors: 1, branchesContinue: true });
  // eventos repetidos o atrasados no reescriben el estado
  const again = reduceRunEvent(st, ev(5, { type: "node", node_id: "A", status: "running" }));
  assert.equal(again, st);
  const late = reduceRunEvent(st, ev(6, { type: "node", node_id: "X", status: "running" }));
  assert.equal(late.nodes.X.status, "success");
  assert.equal(reduceRunEvent(st, { ...ev(9, { type: "run", status: "success" }), run_id: "run_other" } as RunEvent), st);
  st = reduceRunEvent(st, ev(7, { type: "node", node_id: "Z", status: "success" }));
  st = reduceRunEvent(st, ev(8, { type: "node", node_id: "Y", status: "success" }));
  assert.deepEqual(runCounters(st), { done: 5, total: 5, errors: 1, branchesContinue: false });
  // cronómetro: reloj de pared mientras corre, fijo al terminar
  assert.equal(runElapsed(st, 1_000 + 2_500), 2_500);
  st = reduceRunEvent(st, ev(9, { type: "run", status: "error" }));
  assert.equal(st.status, "error");
  assert.equal(runElapsed(st, 1_000 + 9_999), 900);
  // success/cached conservan referencias y vista previa al finalizar la corrida
  assert.equal(st.nodes.X.refs?.table.port, "table");
  assert.deepEqual(st.nodes.X.outputPreview, { columns: ["c"], rows: [[1]] });
  assert.equal(st.nodes.X.summary?.es, "12 400 filas");
  // detener deja los nodos pendientes como detenidos y baja `stopping`
  let stopped = queuedRunState("run_x", graph, 0);
  stopped = reduceRunEvent(stopped, ev(0, { type: "node", node_id: "X", status: "success" }));
  stopped = reduceRunEvent(stopped, ev(1, { type: "node", node_id: "Z", status: "running" }));
  stopped = reduceRunEvent({ ...stopped, stopping: true }, ev(2, { type: "run", status: "stopped" }));
  assert.deepEqual(Object.values(stopped.nodes).map(n => n.status), ["stopped", "stopped", "success", "stopped", "stopped"]);
  assert.equal(stopped.stopping, false);
}
{
  // el escenario canónico del backend: waiting -> error -> skipped y una rama independiente que termina bien
  const graph = { nodes: ["source", "cached_source", "train", "embeddings", "independent"].map((id, i) => ({ id, kind: "dataSource", params: {}, position: { x: i, y: 0 } })), edges: [] };
  let st = queuedRunState(mockRunScenario[0].run_id, graph, 0);
  for (const event of mockRunScenario) st = reduceRunEvent(st, event);
  assert.deepEqual(Object.fromEntries(Object.entries(st.nodes).map(([id, n]) => [id, n.status])), { source: "success", cached_source: "cached", train: "skipped", embeddings: "error", independent: "success" });
  assert.equal(st.nodes.train.skippedBecause, "embeddings");
  assert.equal(st.nodes.cached_source.cachedFrom?.node_id, "source");
  assert.ok(st.nodes.source.refs && st.nodes.source.outputPreview);
  assert.equal(st.status, "error");
  // un snapshot del servidor siembra el estado y el primer evento de una corrida en cola no se pierde
  const seeded = reduceRunEvent(initialRunState(), { type: "snapshot", manifest: mockManifests.ok, last_seq: 12 });
  assert.equal(seeded.runId, mockManifests.ok.run_id);
  assert.equal(seeded.status, "success");
  assert.ok(Object.keys(seeded.nodes).length === mockManifests.ok.nodes.length);
  const queued = reduceRunEvent(initialRunState(), { type: "snapshot", manifest: { ...mockManifests.ok, status: "queued" }, last_seq: 0 });
  assert.equal(reduceRunEvent(queued, { ...mockRunScenario[0], run_id: mockManifests.ok.run_id }).status, "running");
}

// ---------------------------------------------------------------- graphAdapter
{
  const graph = structuredClone(mockOpenDocument.graph);
  const snapshot = JSON.stringify(graph);
  const flow = toFlowNodes(graph, { catalog: mockCatalog, touched: ["vocab"], selection: ["source"] });
  assert.deepEqual(flow.map(n => n.id), ["source", "vocab"]);
  assert.deepEqual(flow.map(n => n.position), graph.nodes.map(n => n.position));
  assert.equal(flow[0].data.kind, "dataSource");
  assert.deepEqual(flow[1].data.params, { column: "texto", min_freq: 2 });
  assert.equal(flow[0].data.status, "idle");
  assert.equal(flow[0].selected, true);
  assert.equal(flow[1].data.touchedByQuo, true);
  assert.equal(flow[0].data.touchedByQuo, false);
  assert.equal(flow[0].data.stage, "data");
  assert.equal(flow[0].data.label, "Datos");
  const running = { nodes: { vocab: { status: "running" as const, progress: { current: 64, total: 100, unit: { es: "filas", en: "rows" } } }, source: { status: "skipped" as const } } };
  const withRun = toFlowNodes(graph, { catalog: mockCatalog, run: running });
  assert.equal(withRun[1].data.status, "running");
  assert.equal(withRun[1].data.progressPct, 64);
  assert.equal(toFlowEdges(graph, { run: running })[0].data?.dashed, false);
  assert.equal(toFlowEdges(graph, { run: { nodes: { vocab: { status: "skipped" } } } })[0].data?.dashed, true);

  // borrar, soltar un arrastre y conectar se convierten en operaciones del contrato
  const removed = flowChangesToOps([{ type: "remove", id: "vocab" }, { type: "remove", id: "source-vocab" }], graph);
  assert.deepEqual(removed.map(o => o.op), ["remove_node"]);
  assert.equal((removed[0] as { node_id: string }).node_id, "vocab");
  const edgeOnly = flowChangesToOps([{ type: "remove", id: "source-vocab" }], graph);
  assert.deepEqual(edgeOnly.map(o => o.op), ["disconnect"]);
  assert.deepEqual(flowChangesToOps([{ type: "position", id: "vocab", position: { x: 300, y: 10 }, dragging: true }], graph), []);
  const drop = flowChangesToOps([{ type: "position", id: "vocab", position: { x: 300, y: 10 }, dragging: false }, { type: "position", id: "source", position: { x: 0, y: 0 }, dragging: false }, { type: "select", id: "vocab", selected: true }], graph);
  assert.equal(drop.length, 1);
  assert.deepEqual(drop[0], { op: "move_nodes", op_id: drop[0].op_id, positions: { vocab: { x: 300, y: 10 } } });
  const link = connectionToOp({ source: "vocab", sourceHandle: "vocab", target: "source", targetHandle: "df" });
  assert.ok(link && link.op === "connect");
  assert.equal(link.edge.id, "e-vocab-vocab-source-df");
  const again = connectionToOp({ source: "vocab", sourceHandle: "vocab", target: "source", targetHandle: "df" });
  assert.ok(again && again.op === "connect" && again.edge.id === link.edge.id);
  // la misma conexión ya presente (aunque con un id antiguo) no se vuelve a crear
  assert.equal(connectionToOp({ source: "source", sourceHandle: "df", target: "vocab", targetHandle: "df" }, graph), null);
  assert.equal(connectionToOp({ source: "vocab", sourceHandle: "vocab", target: "source", targetHandle: "df" }, { ...graph, edges: [{ id: "e-vocab-vocab-source-df", source: "vocab", sourceHandle: "vocab", target: "source", targetHandle: "df" }] }), null);
  // una entrada ocupada se sustituye
  const replacing = connectionToOp({ source: "source", sourceHandle: "alt", target: "vocab", targetHandle: "df" }, graph);
  assert.ok(replacing && replacing.op === "connect" && replacing.replace_edge_id === "source-vocab");

  // la sugerencia fantasma nunca entra en el grafo
  const ghost: FlowNode = { id: "ghost-1", type: "pipeline", position: { x: 9, y: 9 }, data: { kind: "tokenize", params: {}, status: "idle", progressPct: null, touchedByQuo: false, ghost: true } };
  const ghostEdge = { id: "ghost-edge", source: "vocab", target: "ghost-1", sourceHandle: "vocab", targetHandle: "tokens", data: { dashed: true, ghost: true } };
  assert.deepEqual(toGraph([...flow, ghost], [...toFlowEdges(graph), ghostEdge]), graph);
  assert.equal(JSON.stringify(graph), snapshot);

  // aplicar operaciones no muta el grafo de entrada
  const added = applyOpsToGraph(graph, [
    { op: "add_node", op_id: "1", node: { id: "tok", kind: "tokenize", params: { a: 1 }, position: { x: 1, y: 1 } } },
    { op: "set_params", op_id: "2", node_id: "tok", params: { b: 2 } },
    { op: "rename_node", op_id: "3", node_id: "tok", label: "Tokens" },
    { op: "move_nodes", op_id: "4", positions: { tok: { x: 5, y: 6 } } },
    { op: "connect", op_id: "5", edge: { id: "e2", source: "vocab", sourceHandle: "v", target: "tok", targetHandle: "t" } },
  ]);
  assert.deepEqual(added.nodes.find(n => n.id === "tok"), { id: "tok", kind: "tokenize", params: { a: 1, b: 2 }, position: { x: 5, y: 6 }, label: "Tokens" });
  assert.equal(added.edges.length, 2);
  assert.equal(JSON.stringify(graph), snapshot);
  const replaced = applyOpsToGraph(added, [{ op: "set_params", op_id: "6", node_id: "tok", params: { only: 1 }, replace: true }, { op: "connect", op_id: "7", edge: { id: "e3", source: "source", sourceHandle: "df", target: "tok", targetHandle: "t" }, replace_edge_id: "e2" }]);
  assert.deepEqual(replaced.nodes.find(n => n.id === "tok")?.params, { only: 1 });
  assert.deepEqual(replaced.edges.map(e => e.id), ["source-vocab", "e3"]);
  const gone = applyOpsToGraph(replaced, [{ op: "remove_node", op_id: "8", node_id: "tok" }]);
  assert.deepEqual(gone, graph);
  assert.deepEqual(applyOpsToGraph(gone, [{ op: "disconnect", op_id: "9", edge_id: "source-vocab" }]).edges, []);
  assert.deepEqual(applyOpsToGraph(gone, [{ op: "replace_graph", op_id: "10", graph: { nodes: [], edges: [] }, reason: "clear" }]), { nodes: [], edges: [] });
  // una operación que ya no encaja se ignora
  assert.deepEqual(applyOpsToGraph(gone, [{ op: "set_params", op_id: "11", node_id: "nope", params: {} }, { op: "add_node", op_id: "12", node: graph.nodes[0] }]), graph);
}

// ---------------------------------------------------------------- usePipelineStore sobre la PipelineApi mock
const DOC = mockOpenDocument.doc_id;
const addNode = (id: string, kind = "tokenize"): GraphOp => ({ op: "add_node", op_id: newOpId("t"), node: { id, kind, params: {}, position: { x: 400, y: 0 } } });
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const fresh = async () => {
  const api = createMockPipelineApi();
  const store = createPipelineStore(api);
  await store.getState().openDocument(DOC);
  return { api, store, s: () => store.getState() };
};
/** Envuelve la API para controlar cuándo llegan los ecos del canal de documentos. */
function controllable(inner: ReturnType<typeof createMockPipelineApi>) {
  const control = { mode: "pass" as "pass" | "delay" | "drop", failSave: false };
  const listeners = new Set<(e: DocEvent) => void>();
  inner.subscribeDocuments(event => {
    if (control.mode === "drop") return;
    if (control.mode === "delay") setTimeout(() => listeners.forEach(l => l(event)), 0);
    else listeners.forEach(l => l(event));
  });
  const api: PipelineApi = {
    ...inner,
    subscribeDocuments(onEvent) { listeners.add(onEvent); return () => { listeners.delete(onEvent); }; },
    async saveVersion(docId, base) { if (control.failSave) throw new Error("sin red"); return inner.saveVersion(docId, base); },
  };
  return { api, control, inner };
}

{
  // 1. abrir, editar con deshacer/rehacer, guardado real
  const { s, api } = await fresh();
  assert.equal(s().doc?.doc_id, DOC);
  assert.equal(s().revision, 8);
  assert.deepEqual(s().selection, ["vocab"]);
  assert.equal(s().graph.nodes.length, 2);
  assert.deepEqual(s().quoTurn?.nodeIds, ["vocab"]); // resaltado que trae el documento
  assert.equal(s().quoTurn?.summaryVisible, false);
  const versionsBefore = (await api.listVersions(DOC, 0, 50)).total;
  await s().saveVersion();
  assert.equal(s().save.state, "saved");
  assert.equal((await api.listVersions(DOC, 0, 50)).total, versionsBefore + 1); // la muestra difiere de su v4
  const out = await s().applyUserOps([addNode("tok1")], "Añadir paso");
  assert.equal(out.applied, true);
  assert.equal(s().graph.nodes.length, 3);
  assert.equal(s().revision, 9);
  assert.equal(s().save.state, "dirty");
  assert.equal(s().undo.length, 1);
  assert.equal(s().undo[0].label, "Añadir paso");
  assert.equal(s().quoTurn?.nodeIds.includes("tok1"), false);
  assert.equal(await s().performUndo(), true);
  assert.deepEqual(s().graph.nodes.map(n => n.id), ["source", "vocab"]);
  assert.equal(s().redo.length, 1);
  assert.equal(s().undo.length, 0);
  assert.equal(await s().performRedo(), true);
  assert.deepEqual(s().graph.nodes.map(n => n.id), ["source", "vocab", "tok1"]);
  // el servidor ve el mismo grafo que el store
  assert.deepEqual((await api.getActiveDocument())?.graph, s().graph);
  // una acción nueva vacía «rehacer»
  await s().performUndo();
  await s().applyUserOps([addNode("tok2")], "Otro");
  assert.equal(s().redo.length, 0);
}
{
  // 1b. el deshacer del usuario sobrevive a ediciones posteriores: borrar, mover, deshacer mover, deshacer borrar
  const { s } = await fresh();
  await s().applyUserOps([{ op: "remove_node", op_id: newOpId("t"), node_id: "vocab" }], "Borrar");
  assert.deepEqual(s().graph.nodes.map(n => n.id), ["source"]);
  assert.equal(s().graph.edges.length, 0);
  await s().applyUserOps([{ op: "move_nodes", op_id: newOpId("t"), positions: { source: { x: 50, y: 50 } } }], "Mover");
  await s().performUndo();
  await s().performUndo();
  assert.deepEqual(s().graph.nodes.map(n => n.id).sort(), ["source", "vocab"]);
  assert.equal(s().graph.edges.length, 1);
  assert.deepEqual(s().graph.nodes.find(n => n.id === "source")?.position, { x: 0, y: 0 });
  // parámetros agrupados por campo: tres cambios seguidos = una entrada y un solo Ctrl+Z
  const set = (v: number): GraphOp => ({ op: "set_params", op_id: newOpId("t"), node_id: "vocab", params: { min_freq: v } });
  const before = s().undo.length;
  for (const v of [3, 4, 5]) await s().applyUserOps([set(v)], "Parámetro", { field: "min_freq" });
  assert.equal(s().undo.length, before + 1);
  assert.equal(s().graph.nodes.find(n => n.id === "vocab")?.params.min_freq, 5);
  await s().performUndo();
  assert.equal(s().graph.nodes.find(n => n.id === "vocab")?.params.min_freq, 2);
  await s().performRedo();
  assert.equal(s().graph.nodes.find(n => n.id === "vocab")?.params.min_freq, 5);
}
{
  // 2. un turno de QUO de 3 ops llega como DocEvent: un solo cambio visible, una sola entrada de deshacer
  const { s, api } = await fresh();
  const ops: GraphOp[] = [
    { op: "set_params", op_id: newOpId("q"), node_id: "vocab", params: { min_freq: 9 } },
    { op: "rename_node", op_id: newOpId("q"), node_id: "source", label: "Fuente" },
    addNode("tok2"),
  ];
  const result = await api.simulateQuoOps(DOC, ops, "turn-A");
  assert.equal(result.applied, true);
  assert.equal(s().graph.nodes.length, 3);
  assert.equal(s().graph.nodes.find(n => n.id === "vocab")?.params.min_freq, 9);
  assert.equal(s().revision, 9);
  assert.equal(s().quoTurn?.turnId, "turn-A");
  assert.equal(s().quoTurn?.changes, 3);
  assert.equal(s().quoTurn?.editing, true);
  assert.deepEqual([...(s().quoTurn?.nodeIds ?? [])].sort(), ["source", "tok2", "vocab"]);
  assert.equal(s().undo.length, 1);
  assert.equal(s().undo[0].origin, "quo");
  assert.equal(s().undo[0].labelKey, "pipeline.quo.undoEntry");
  s().endQuoTurn("turn-A");
  assert.equal(s().quoTurn?.editing, false);
  assert.equal(s().quoTurn?.summaryVisible, true);
  // Ctrl+Z revierte el turno completo
  assert.equal(await s().performUndo(), true);
  assert.equal(s().graph.nodes.length, 2);
  assert.equal(s().graph.nodes.find(n => n.id === "vocab")?.params.min_freq, 2);
  assert.equal(s().graph.nodes.find(n => n.id === "source")?.label, "Datos");
  assert.equal(s().notice, null);
  assert.equal(s().undo.length, 0);
  assert.equal(s().redo.length, 1);
  assert.equal(s().quoTurn, null);
  assert.deepEqual((await api.getActiveDocument())?.graph, s().graph);
  // rehacer el turno lo vuelve a aplicar entero
  assert.equal(await s().performRedo(), true);
  assert.equal(s().graph.nodes.length, 3);
  // «Entendido» descarta el resaltado sin tocar la pila
  s().dismissQuoTurn();
  assert.equal(s().quoTurn, null);
  assert.equal(s().undo.length, 1);
  // un turno entregado en varios eventos sigue siendo UNA entrada
  const more = await api.simulateQuoOps(DOC, [{ op: "rename_node", op_id: newOpId("q"), node_id: "vocab", label: "Vocabulario" }], "turn-B");
  assert.equal(more.applied, true);
  await api.simulateQuoOps(DOC, [{ op: "rename_node", op_id: newOpId("q"), node_id: "tok2", label: "Tokens" }], "turn-B");
  assert.equal(s().undo.length, 2);
  assert.equal(s().quoTurn?.changes, 2);
}
{
  // 3. D-222: el usuario editó después una entidad del turno -> esa parte se omite, el resto se deshace y se avisa
  const { s, api } = await fresh();
  await api.simulateQuoOps(DOC, [
    { op: "set_params", op_id: newOpId("q"), node_id: "vocab", params: { min_freq: 9 } },
    { op: "rename_node", op_id: newOpId("q"), node_id: "source", label: "Fuente" },
    addNode("tok2"),
  ], "turn-A");
  await s().applyUserOps([{ op: "set_params", op_id: newOpId("u"), node_id: "vocab", params: { min_freq: 3 } }], "Parámetro", { field: "min_freq" });
  // gana el usuario: su nodo deja de resaltarse
  assert.equal(s().quoTurn?.nodeIds.includes("vocab"), false);
  assert.equal(s().quoTurn?.nodeIds.includes("tok2"), true);
  await s().undoQuoTurn();
  assert.equal(s().graph.nodes.find(n => n.id === "vocab")?.params.min_freq, 3);
  assert.equal(s().graph.nodes.find(n => n.id === "source")?.label, "Datos");
  assert.equal(s().graph.nodes.some(n => n.id === "tok2"), false);
  assert.equal(s().notice?.key, "pipeline.quo.undoPartial");
  assert.equal(s().undo.length, 1); // sólo queda la edición del usuario
  assert.equal(s().undo[0].origin, "user");
  assert.equal(s().redo.length, 0);
  assert.deepEqual((await api.getActiveDocument())?.graph, s().graph);
  s().clearNotice();
  assert.equal(s().notice, null);
}
{
  // 4. guardado: sin cambios, en curso, tras la respuesta, 409 con el payload íntegro y sus salidas
  const { s, api } = await fresh();
  // el documento de muestra difiere de su versión 4: el primer guardado crea la 5
  await s().saveVersion();
  assert.equal(s().save.state, "saved");
  assert.equal(s().save.version, 5);
  assert.deepEqual(s().notice, { key: "pipeline.save.savedToast", vars: { version: 5 } });
  const total = (await api.listVersions(DOC, 0, 50)).total;
  // sin cambios: sigue guardado, no crea versión y avisa
  s().clearNotice();
  await s().saveVersion();
  assert.equal(s().save.state, "saved");
  assert.equal(s().save.version, 5);
  assert.deepEqual(s().notice, { key: "pipeline.save.noChanges", vars: { version: 5 } });
  assert.equal((await api.listVersions(DOC, 0, 50)).total, total);
  s().clearNotice();
  await s().applyUserOps([addNode("tok1")], "Añadir");
  assert.equal(s().save.state, "dirty");
  const pending = s().saveVersion();
  assert.equal(s().save.state, "saving"); // todavía no hay respuesta del servidor
  await pending;
  assert.equal(s().save.state, "saved");
  assert.equal(s().save.version, 6);
  assert.equal(s().doc?.base_version, 6);
  assert.equal(typeof s().save.savedAt, "number");
  assert.equal((await api.listVersions(DOC, 0, 50)).total, total + 1);
  assert.deepEqual(s().notice, { key: "pipeline.save.savedToast", vars: { version: 6 } });
  // otro actor guarda mientras tanto
  await api.simulateExternalSave(DOC, "mcp:claude");
  assert.equal(s().save.state, "dirty"); // el parche ajeno llegó al lienzo, la versión base sigue siendo la 6
  await s().saveVersion();
  assert.equal(s().save.state, "conflict");
  const conflict = s().save.conflict;
  assert.ok(conflict);
  assert.equal(conflict.conflict, "version");
  assert.equal(conflict.base_version, 6);
  assert.equal(conflict.current_version, 7);
  assert.equal(conflict.origin, "mcp:claude");
  assert.deepEqual(conflict.diff_sections.map(d => d.id), ["nodes", "edges", "params"]);
  const direct = await api.saveVersion(DOC, 6);
  assert.equal(direct.kind, "conflict");
  assert.deepEqual(conflict, direct.kind === "conflict" ? direct.payload : null);
  // «Seguir editando» no cambia nada, y seguir editando no esconde el aviso
  await s().setConflictChoice("keep");
  assert.equal(s().save.state, "conflict");
  await s().applyUserOps([addNode("tok2")], "Añadir");
  assert.equal(s().save.state, "conflict");
  assert.deepEqual(s().save.conflict, conflict);
  // guardar la mía encima de la 7
  await s().setConflictChoice("saveOnTop");
  assert.equal(s().save.state, "saved");
  assert.equal(s().save.version, 8);
  assert.equal(s().save.conflict, undefined);
}
{
  // 4b. recargar la versión más nueva (con deshacer) y guardar como copia
  const { s, api } = await fresh();
  await s().applyUserOps([addNode("tok1")], "Añadir");
  await api.simulateExternalSave(DOC, "quo");
  await s().saveVersion();
  assert.equal(s().save.state, "conflict");
  const mine = s().graph.nodes.length;
  await s().setConflictChoice("reload", { label: "Recargar" });
  assert.equal(s().save.state, "saved");
  assert.equal(s().save.version, 5);
  assert.equal(s().save.conflict, undefined);
  assert.equal(s().undo.at(-1)?.label, "Recargar");
  assert.equal(s().graph.nodes.length, mine);

  const other = await fresh();
  await other.s().applyUserOps([addNode("tok9")], "Añadir");
  await other.api.simulateExternalSave(DOC, "quo");
  await other.s().saveVersion();
  const originalDoc = other.s().doc!.doc_id;
  await other.s().setConflictChoice("saveCopy", { copyName: "Clasificador de texto (copia)" });
  assert.notEqual(other.s().doc?.doc_id, originalDoc);
  assert.equal(other.s().doc?.name, "Clasificador de texto (copia)");
  assert.equal(other.s().save.state, "saved");
  assert.equal(other.s().save.version, 1);
  assert.equal(other.s().graph.nodes.some(n => n.id === "tok9"), true);
}
{
  // 4c. un fallo de red deja el estado en error y se puede reintentar
  const { api, control } = controllable(createMockPipelineApi());
  const store = createPipelineStore(api);
  await store.getState().openDocument(DOC);
  await store.getState().applyUserOps([addNode("tok1")], "Añadir");
  control.failSave = true;
  await store.getState().saveVersion();
  assert.equal(store.getState().save.state, "error");
  control.failSave = false;
  await store.getState().saveVersion();
  assert.equal(store.getState().save.state, "saved");
}
{
  // 5. cambiar de pestaña no toca el borrador (C-19); apertura pendiente de un solo uso (R-17)
  const { s } = await fresh();
  await s().applyUserOps([addNode("tok1")], "Añadir");
  const graph = s().graph, revision = s().revision;
  s().setTab("runs");
  assert.equal(s().tab, "runs");
  s().setTab("canvas");
  assert.equal(s().graph, graph);
  assert.equal(s().revision, revision);
  assert.equal(s().save.state, "dirty");
  assert.equal(s().undo.length, 1);
  assert.equal(s().pendingOpen, null);
  // volver a montar la vista y pedir «el activo» no recarga ni pierde la pila
  assert.equal((await s().openDocument())?.doc_id, DOC);
  assert.equal(s().undo.length, 1);
  assert.equal(s().graph, graph);
  s().requestOpen("canvas", "pl_abc");
  assert.deepEqual(s().pendingOpen, { tab: "canvas", docId: "pl_abc" });
  assert.deepEqual(s().consumePendingOpen(), { tab: "canvas", docId: "pl_abc" });
  assert.equal(s().consumePendingOpen(), null);
  s().requestOpen("templates");
  assert.deepEqual(s().consumePendingOpen(), { tab: "templates" });
  // selección y ficha
  s().select(["vocab", "source"]);
  assert.deepEqual(s().selection, ["vocab", "source"]);
  s().openSheet({ mode: "node", kind: "buildVocab", tab: "config", focusField: "column" });
  assert.equal(s().sheet?.focusField, "column");
  s().setIssues({ server: [{ node_id: "vocab", code: "X", message_es: "a", message_en: "a" }] });
  assert.equal(s().issues.server.length, 1);
  assert.equal(s().issues.client.length, 0);
  s().hideGhost("tokenize");
  assert.equal(s().ghostHidden.has("tokenize"), true);
  assert.equal(JSON.stringify(s().graph).includes("ghost"), false);
}
{
  // 6. con una corrida en curso sólo se acepta mover (C-11); al terminar se desbloquea
  const { s, api } = await fresh();
  const started = await s().startRun({});
  assert.equal(started.kind, "started");
  assert.equal(s().tab, "runs");
  assert.ok(s().run.runId);
  assert.equal(Object.keys(s().run.nodes).length >= 2, true);
  const rejected = await s().applyUserOps([addNode("tok1")], "Añadir");
  assert.deepEqual(rejected, { applied: false, reason: "locked" });
  assert.equal(s().graph.nodes.length, 2);
  assert.equal(await s().performUndo(), false);
  const moved = await s().applyUserOps([{ op: "move_nodes", op_id: newOpId("t"), positions: { source: { x: 12, y: 34 } } }], "Mover");
  assert.equal(moved.applied, true);
  assert.deepEqual(s().graph.nodes.find(n => n.id === "source")?.position, { x: 12, y: 34 });
  const runId = s().run.runId!;
  await api.flushRun(runId);
  await s().settle();
  assert.equal(s().run.status, "error");
  assert.equal(s().run.nodes.embeddings.status, "error");
  assert.equal(s().run.nodes.train.status, "skipped");
  assert.equal(s().run.nodes.train.skippedBecause, "embeddings");
  // refs y vista previa de los nodos correctos sobreviven al cierre de la corrida y a la descarga del manifiesto
  assert.ok(s().run.nodes.source.refs);
  assert.ok(s().run.nodes.source.outputPreview);
  assert.equal(s().run.manifest?.run_id, runId);
  assert.equal(s().doc?.running_run_id, undefined);
  const ok = await s().applyUserOps([addNode("tok1")], "Añadir");
  assert.equal(ok.applied, true);
}
{
  // 6b. detener
  const { s, store } = await fresh();
  await s().startRun({});
  const seen: boolean[] = [];
  const unsubscribe = store.subscribe(state => seen.push(state.run.stopping));
  await s().stopRun();
  unsubscribe();
  assert.equal(seen[0], true); // «Deteniendo…» se ve hasta que llega el evento de la corrida
  assert.equal(s().run.status, "stopped");
  assert.equal(s().run.stopping, false);
  assert.equal((await s().applyUserOps([addNode("tok1")], "Añadir")).applied, true);
  // el servidor rechaza una operación inválida: el lienzo vuelve al estado real y no queda entrada de deshacer
  const undoBefore = s().undo.length;
  const bad = await s().applyUserOps([{ op: "add_node", op_id: newOpId("t"), node: { id: "lost", kind: "no_such_kind", params: {}, position: { x: 0, y: 0 } } }], "Añadir");
  assert.equal(bad.applied, false);
  assert.equal(bad.applied === false && bad.reason, "conflict");
  assert.equal(s().graph.nodes.some(n => n.id === "lost"), false);
  assert.equal(s().undo.length, undoBefore);
  // un grafo con problemas no arranca y deja los problemas del servidor en el store
  await s().applyUserOps([addNode("untrained", "trainNeuralNetwork")], "Añadir");
  const invalid = await s().startRun({});
  assert.equal(invalid.kind, "invalid");
  assert.ok(s().issues.server.length > 0);
}
{
  // 6c. «Ejecutar hasta aquí» valida sólo el nodo y sus ancestros: un problema aguas abajo no lo bloquea
  const { s } = await fresh();
  await s().applyUserOps([addNode("untrained", "trainNeuralNetwork")], "Añadir");
  await s().applyUserOps([{ op: "connect", op_id: newOpId("t"), edge: { id: "to-untrained", source: "source", sourceHandle: "df", target: "untrained", targetHandle: "df" } }], "Conectar");
  assert.equal((await s().startRun({})).kind, "invalid", "la corrida completa sigue exigiendo todo el grafo");
  const downstream = s().issues.server;
  assert.ok(downstream.length > 0 && downstream.every(i => i.node_id === "untrained"));
  assert.equal((await s().startRun({ target_node_id: "untrained" })).kind, "invalid", "el propio nodo sí se valida");
  const upTo = await s().startRun({ target_node_id: "source" });
  assert.equal(upTo.kind, "started", "los problemas aguas abajo no impiden ejecutar hasta un nodo anterior");
  assert.deepEqual(s().issues.server, downstream, "los problemas de los nodos posteriores siguen visibles como aviso");
}
{
  // 6d. el esquema inferido por el servidor llega al store y se descarta al cambiar de documento
  const { s } = await fresh();
  assert.deepEqual(s().schema, {});
  await s().refreshSchema();
  assert.deepEqual(s().schema.source?.columns.map(c => c.name), ["texto", "clase"]);
  await s().createDocument({ name: "Otro" });
  assert.deepEqual(s().schema, {}, "el esquema de otro documento no se muestra");
}
{
  // 7. catálogo
  const { s } = await fresh();
  assert.equal(s().catalog.status, "idle");
  const loading = s().loadCatalog();
  assert.equal(s().catalog.status, "loading");
  await loading;
  assert.equal(s().catalog.status, "ready");
  assert.equal(s().catalog.data?.nodes.length, mockCatalog.nodes.length);
  const created = await s().createDocument({ name: "Nuevo" });
  assert.equal(s().doc?.doc_id, created.doc_id);
  assert.equal(s().save.state, "new");
  assert.equal(s().graph.nodes.length, 0);
  assert.equal(s().undo.length, 0);
  await s().applyUserOps([addNode("a1", "dataSource")], "Añadir");
  assert.equal(s().save.state, "new"); // sigue sin ninguna versión guardada
}
{
  // 8. dos pestañas (A y B) sobre el mismo documento, con el eco del canal antes y después de la respuesta HTTP
  for (const order of ["echo-first", "http-first"] as const) {
    const { api, control } = controllable(createMockPipelineApi());
    control.mode = order === "echo-first" ? "pass" : "delay";
    const A = createPipelineStore(api), B = createPipelineStore(api);
    await A.getState().openDocument(DOC);
    await B.getState().openDocument(DOC);
    await A.getState().applyUserOps([addNode("from-a")], "Añadir");
    await sleep(5);
    for (const store of [A, B]) {
      const st = store.getState();
      assert.equal(st.graph.nodes.filter(n => n.id === "from-a").length, 1, order);
      assert.equal(st.revision, 9, order);
    }
    assert.equal(A.getState().undo.length, 1, order);
    assert.equal(B.getState().undo.length, 0, order);
    assert.equal(B.getState().save.state, "dirty", order);
    // un solo Ctrl+Z en A quita el nodo en las dos pestañas
    await A.getState().performUndo();
    await sleep(5);
    assert.equal(A.getState().undo.length, 0, order);
    assert.equal(A.getState().redo.length, 1, order);
    for (const store of [A, B]) assert.equal(store.getState().graph.nodes.some(n => n.id === "from-a"), false, order);
    assert.equal(A.getState().revision, 10, order);
    assert.equal(B.getState().revision, 10, order);
    // y B edita: llega a A
    await B.getState().applyUserOps([addNode("from-b")], "Añadir");
    await sleep(5);
    assert.equal(A.getState().graph.nodes.some(n => n.id === "from-b"), true, order);
    assert.equal(A.getState().undo.length, 0, order);
    // un evento repetido no se aplica dos veces
    const revision = A.getState().revision, nodes = A.getState().graph.nodes;
    const replay: DocEvent = { type: "doc.patched", doc_id: DOC, revision, origin: "usuario", ops: [addNode("from-b")] };
    A.getState().applyDocEvent(replay);
    assert.equal(A.getState().revision, revision, order);
    assert.equal(A.getState().graph.nodes, nodes, order);
  }
}
{
  // 8b. hueco de revisión = se recarga el snapshot; eventos de otro documento no se aplican (T-11.5-10-01)
  const { api, control, inner } = controllable(createMockPipelineApi());
  const C = createPipelineStore(api);
  await C.getState().openDocument(DOC);
  control.mode = "drop";
  await inner.applyOps(DOC, { base_revision: 8, mode: "atomic", ops: [addNode("lost-1")] });
  await inner.applyOps(DOC, { base_revision: 9, mode: "atomic", ops: [addNode("lost-2")] });
  control.mode = "pass";
  await inner.applyOps(DOC, { base_revision: 10, mode: "atomic", ops: [addNode("seen-3")] });
  await C.getState().settle();
  assert.equal(C.getState().revision, 11);
  assert.deepEqual(C.getState().graph.nodes.map(n => n.id), ["source", "vocab", "lost-1", "lost-2", "seen-3"]);
  const graph = C.getState().graph;
  C.getState().applyDocEvent({ type: "doc.patched", doc_id: "pl_ffffffffffff", revision: 12, origin: "quo", turn_id: "x", ops: [addNode("intruder")] });
  assert.equal(C.getState().graph, graph);
  assert.equal(C.getState().undo.length, 0);
  // otro documento activado por un agente = apertura pendiente, nunca reemplazo silencioso del borrador (C-19)
  const other = await inner.createDocument({ name: "Creado por QUO", activate: true });
  assert.equal(C.getState().doc?.doc_id, DOC);
  assert.deepEqual(C.getState().pendingOpen, { tab: "canvas", docId: other.doc_id });
}
{
  // 9. getAgentTarget es síncrono y devuelve una copia del documento abierto en ese momento
  const { api } = controllable(createMockPipelineApi());
  const store = createPipelineStore(api);
  assert.equal(store.getState().getAgentTarget(), null);
  await store.getState().openDocument(DOC);
  const target = store.getState().getAgentTarget();
  assert.deepEqual(target, { doc_id: DOC, revision: 8 });
  const b = await api.createDocument({ name: "B", activate: true });
  await store.getState().openDocument(b.doc_id);
  assert.deepEqual(target, { doc_id: DOC, revision: 8 });
  assert.equal(store.getState().getAgentTarget()?.doc_id, b.doc_id);
  target!.revision = 99;
  assert.equal(store.getState().getAgentTarget()?.revision, 0);
  assert.equal(store.getState().doc?.doc_id, b.doc_id);
}
{
  // 10. singleton y atajos fuera de React
  assert.equal(pipelineStore(), usePipelineStore.getState());
  const api = createMockPipelineApi();
  setPipelineApi(api);
  assert.equal(pipelineStore().api, api);
  await pipelineStore().openDocument(DOC);
  assert.equal(pipelineStore().doc?.doc_id, DOC);
}

console.log("pipeline-store: OK");
