import assert from "node:assert/strict";
import type { GraphOp, NodeError, RunEvent } from "../../src/lib/pipeline/contracts";
import { mockCatalog, mockManifests, mockOpenDocument, mockRunScenario } from "../../src/lib/pipeline/mocks";
import { UNDO_LIMIT, emptyStacks, mergeQuoTurn, popRedo, popUndo, pushEntry, replayRequest, type UndoEntry } from "../../src/lib/pipeline/undo";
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

console.log("pipeline-store: OK");
