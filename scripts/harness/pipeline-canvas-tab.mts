import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRequire } from "node:module";
import { LocaleProvider } from "../../src/lib/i18n/index";
import type { Locale } from "../../src/lib/i18n/index";
import type { CatalogResponse, Graph, GraphNode, GraphOp, NodeSpec } from "../../src/lib/pipeline/contracts";
import { mockCatalog } from "../../src/lib/pipeline/mocks";
import { createMockPipelineApi } from "../../src/lib/pipeline/api";
import { toFlowNodes } from "../../src/lib/pipeline/graphAdapter";
import { initialRunState } from "../../src/lib/pipeline/runReducer";
import { createPipelineStore, type PipelineState } from "../../src/stores/pipeline";
import { PipelineNodeView } from "../../src/components/pipeline/nodes/PipelineNode";
import { planGhost } from "../../src/components/pipeline/canvas/GhostSuggestion";
import type { AddHost } from "../../src/components/pipeline/library/NodeLibrary";
import {
  CanvasTab, createSelectionReporter, deleteTargets, duplicateNodeOps, handleLibraryDrop, removeNodeOps,
  resolveCanvasShortcut,
} from "../../src/components/pipeline/canvas/CanvasTab";
import {
  MINI_MAP_MIN_NODES, PipelineFlow, handleConnect, handleConnectEnd, handleNodesChange,
  isValidPipelineConnection, keepSameIds, sameIds, showMiniMap,
  type FlowInteractionHost, type IncompatibleDropInfo, type AddStepRequest,
} from "../../src/components/pipeline/canvas/PipelineFlow";

// The components under test are loaded as CommonJS by tsx, so React Flow's context must come from the same
// (CommonJS) copy; the ESM entry would be a second, unrelated context.
const { ReactFlowProvider } = createRequire(import.meta.url)("@xyflow/react") as typeof import("@xyflow/react");
// Components are loaded as CommonJS by tsx: the harness must set the SAME store instance they read.
const { usePipelineStore } = createRequire(import.meta.url)("../../src/stores/pipeline") as typeof import("../../src/stores/pipeline");
const h = React.createElement;
const noop = () => {};
const render = (child: React.ReactNode, locale: Locale = "es") =>
  renderToStaticMarkup(h(ReactFlowProvider, null, h(LocaleProvider, { defaultLocale: locale, children: child })));
const spec = (kind: string): NodeSpec => mockCatalog.nodes.find(n => n.kind === kind) as NodeSpec;
const node = (id: string, kind: string, x = 0, y = 0): GraphNode => ({ id, kind, params: {}, position: { x, y } });
const count = (haystack: string, needle: RegExp) => (haystack.match(needle) ?? []).length;

// A catalogue node that only produces a Tensor, so the incompatible drop is explained by type.
const tensorSpec: NodeSpec = {
  ...spec("dataSource"), kind: "tensorSource", label: { es: "X", en: "X" },
  outputs: [{ name: "arr", type: "NumpyArray", required: true, description: { es: "Puerto arr", en: "arr port" } }],
  suggestedNext: [],
};
const tensorCatalog: CatalogResponse = { ...mockCatalog, nodes: [...mockCatalog.nodes, tensorSpec] };

interface Calls { ops: GraphOp[]; label: string }

function makeHost(over: Partial<FlowInteractionHost> = {}) {
  const calls: Calls[] = [];
  const drops: IncompatibleDropInfo[] = [];
  const adds: AddStepRequest[] = [];
  const selects: string[][] = [];
  let cycles = 0;
  let replaces = 0;
  const host: FlowInteractionHost = {
    graph: { nodes: [], edges: [] },
    catalog: mockCatalog,
    mode: "edit",
    label: "Mover",
    selection: [],
    applyUserOps: async (ops, label) => { calls.push({ ops, label }); return { applied: true, revision: 1, persisted: true }; },
    select: ids => { selects.push([...ids]); },
    onIncompatible: info => { drops.push(info); },
    onCycle: () => { cycles += 1; },
    onReplaceRequest: () => { replaces += 1; },
    onRequestAddStep: request => { adds.push(request); },
    ...over,
  };
  return { host, calls, drops, adds, selects, cycles: () => cycles, replaces: () => replaces };
}

// zustand answers `getServerSnapshot` with `getInitialState`, so SSR only sees the state the store was born
// with. Seeding that object (and the live one) is how these harnesses put a graph under the connected views.
const readyStore = (patch: Partial<PipelineState>) => {
  const next = {
    catalog: { status: "ready" as const, data: mockCatalog },
    run: initialRunState(),
    doc: null,
    selection: [] as string[],
    quoTurn: null,
    ...patch,
  };
  Object.assign(usePipelineStore.getInitialState(), next);
  usePipelineStore.setState(next);
};

// ---------------------------------------------------------------- 1. a drag-stop is ONE move_nodes; a selection is not an edit
const pair: Graph = { nodes: [node("vocab", "buildVocab"), node("pad", "padSequences")], edges: [] };
{
  const moved = makeHost({ graph: pair, selection: [] });
  const ops = await handleNodesChange([{ type: "position", id: "vocab", position: { x: 10, y: 20 }, dragging: false }], moved.host);
  assert.equal(moved.calls.length, 1, "ONE applyUserOps call for the drag");
  assert.equal(moved.calls[0]?.ops.length, 1, "one operation");
  assert.equal(moved.calls[0]?.ops[0]?.op, "move_nodes");
  assert.deepEqual((moved.calls[0]?.ops[0] as Extract<GraphOp, { op: "move_nodes" }>).positions, { vocab: { x: 10, y: 20 } });
  assert.deepEqual(ops.map(op => op.op), ["move_nodes"]);

  // movements in flight and dimensions never reach the graph
  const noisy = makeHost({ graph: pair });
  await handleNodesChange([
    { type: "position", id: "vocab", position: { x: 50, y: 50 }, dragging: true },
    { type: "dimensions", id: "vocab", dimensions: { width: 220, height: 120 } },
  ], noisy.host);
  assert.equal(noisy.calls.length, 0, "nothing is sent while dragging or measuring");

  // selection goes to the store, never to the graph
  const selected = makeHost({ graph: pair, selection: [] });
  assert.deepEqual(await handleNodesChange([{ type: "select", id: "vocab", selected: true }], selected.host), []);
  assert.deepEqual(selected.selects, [["vocab"]]);
  assert.equal(selected.calls.length, 0, "selecting is not an edit");
  const deselected = makeHost({ graph: pair, selection: ["vocab", "pad"] });
  await handleNodesChange([{ type: "select", id: "vocab", selected: false }], deselected.host);
  assert.deepEqual(deselected.selects, [["pad"]], "the rest of the selection survives");
}

// ---------------------------------------------------------------- 2. onConnect: compatible, incompatible, cycle, occupied
{
  const ok = makeHost({ graph: pair });
  assert.equal(await handleConnect({ source: "vocab", sourceHandle: "vocab", target: "pad", targetHandle: "vocab" }, ok.host), "applied");
  assert.equal(ok.calls.length, 1, "ONE applyUserOps call");
  const connect = ok.calls[0]?.ops[0] as Extract<GraphOp, { op: "connect" }>;
  assert.equal(connect.op, "connect");
  assert.equal(connect.edge.source, "vocab");
  assert.equal(connect.edge.sourceHandle, "vocab");
  assert.equal(connect.edge.target, "pad");
  assert.equal(connect.edge.targetHandle, "vocab");

  // Tensor into a DataFrame port: explained, never created
  const incompatible = makeHost({
    graph: { nodes: [node("tensor", "tensorSource"), node("filter", "filterRows")], edges: [] },
    catalog: tensorCatalog,
  });
  assert.equal(await handleConnect({ source: "tensor", sourceHandle: "arr", target: "filter", targetHandle: "df" }, incompatible.host), "incompatible");
  assert.equal(incompatible.calls.length, 0, "the incompatible connection is never sent");
  assert.deepEqual(incompatible.drops, [{
    source: { nodeId: "tensor", port: "arr" },
    target: { nodeId: "filter", port: "df" },
  }]);

  // a cycle is warned, not created
  const cyclic: Graph = {
    nodes: [node("f1", "filterRows"), node("f2", "filterRows")],
    edges: [{ id: "f1-f2", source: "f1", sourceHandle: "df", target: "f2", targetHandle: "df" }],
  };
  const cycle = makeHost({ graph: cyclic });
  assert.equal(await handleConnect({ source: "f2", sourceHandle: "df", target: "f1", targetHandle: "df" }, cycle.host), "cycle");
  assert.equal(cycle.cycles(), 1);
  assert.equal(cycle.calls.length, 0, "nothing is sent for a cycle");

  // an occupied input asks first (S5 replace popover), then the surface sends the connect with replace_edge_id
  const occupiedGraph: Graph = {
    nodes: [node("vocab", "buildVocab"), node("pad", "padSequences")],
    edges: [{ id: "old", source: "vocab", sourceHandle: "vocab", target: "pad", targetHandle: "vocab" }],
  };
  const occupied = makeHost({ graph: occupiedGraph });
  assert.equal(await handleConnect({ source: "vocab", sourceHandle: "vocab", target: "pad", targetHandle: "vocab" }, occupied.host), "duplicate");
  assert.equal(occupied.calls.length, 0, "an identical edge is not duplicated");
  const busy = makeHost({
    graph: { ...occupiedGraph, nodes: [...occupiedGraph.nodes, node("vocab2", "buildVocab")] },
  });
  assert.equal(await handleConnect({ source: "vocab2", sourceHandle: "vocab", target: "pad", targetHandle: "vocab" }, busy.host), "occupied");
  assert.equal(busy.replaces(), 1);
  assert.equal(busy.calls.length, 0, "the replacement waits for the confirmation");
}

// ---------------------------------------------------------------- 3. dropping on empty space opens the add-step picker with the source port
{
  const drop = makeHost({ graph: pair });
  assert.equal(await handleConnectEnd({ fromNodeId: "vocab", fromHandle: "vocab" }, drop.host), "addStep");
  assert.deepEqual(drop.adds, [{ nodeId: "vocab", port: "vocab", type: "Vocab" }]);
  assert.equal(drop.calls.length, 0);

  // a drop on an incompatible handle never becomes a connection
  const wrong = makeHost({
    graph: { nodes: [node("tensor", "tensorSource"), node("filter", "filterRows")], edges: [] },
    catalog: tensorCatalog,
  });
  assert.equal(await handleConnectEnd({ fromNodeId: "tensor", fromHandle: "arr", toNodeId: "filter", toHandle: "df", isValid: false }, wrong.host), "incompatible");
  assert.equal(wrong.adds.length, 0, "there is a target, so no picker");
  assert.deepEqual(wrong.drops, [{
    source: { nodeId: "tensor", port: "arr" },
    target: { nodeId: "filter", port: "df" },
  }]);
}

// ---------------------------------------------------------------- 4. isValidConnection rules
{
  assert.equal(isValidPipelineConnection({ source: "tensor", sourceHandle: "arr", target: "filter", targetHandle: "df" }, { nodes: [node("tensor", "tensorSource"), node("filter", "filterRows")], edges: [] }, tensorCatalog), false);
  assert.equal(isValidPipelineConnection({ source: "vocab", sourceHandle: "vocab", target: "pad", targetHandle: "vocab" }, pair, mockCatalog), true, "same type fits");
  const anyCatalog: CatalogResponse = {
    ...mockCatalog,
    nodes: mockCatalog.nodes.map(n => n.kind === "customPython" ? { ...n, inputs: n.inputs.map(p => ({ ...p, type: "Any" as const })) } : n),
  };
  assert.equal(isValidPipelineConnection({ source: "vocab", sourceHandle: "vocab", target: "py", targetHandle: "in" }, { nodes: [node("vocab", "buildVocab"), node("py", "customPython")], edges: [] }, anyCatalog), true, "Any accepts anything");
  assert.equal(isValidPipelineConnection({ source: "vocab", sourceHandle: "vocab", target: "vocab", targetHandle: "df" }, pair, mockCatalog), false, "a node cannot connect to itself");
}

// ---------------------------------------------------------------- 5. run mode: move yes, everything else no
{
  const running = makeHost({ graph: { ...pair, edges: [] }, mode: "run" });
  await handleNodesChange([
    { type: "position", id: "vocab", position: { x: 5, y: 6 }, dragging: false },
    { type: "remove", id: "pad" },
  ], running.host);
  assert.equal(running.calls.length, 1, "only the move is sent");
  assert.deepEqual(running.calls[0]?.ops.map(op => op.op), ["move_nodes"]);

  const deleting = makeHost({ graph: pair, mode: "run" });
  await handleNodesChange([{ type: "remove", id: "pad" }], deleting.host);
  assert.equal(deleting.calls.length, 0, "deleting sends nothing while running");

  const connecting = makeHost({ graph: pair, mode: "run" });
  assert.equal(await handleConnect({ source: "vocab", sourceHandle: "vocab", target: "pad", targetHandle: "vocab" }, connecting.host), "locked");
  assert.equal(connecting.calls.length, 0, "connecting sends nothing while running");

  const readonly = makeHost({ graph: pair, mode: "readonly" });
  assert.equal(await handleConnectEnd({ fromNodeId: "vocab", fromHandle: "vocab" }, readonly.host), "locked");
  assert.equal(readonly.adds.length, 0, "read-only views open no picker");

  readyStore({ graph: pair });
  const html = render(h(PipelineFlow, { mode: "run" }));
  assert.ok(html.includes("Edición bloqueada mientras se ejecuta"), "the chip is part of the canvas markup");
  assert.ok(html.includes('data-mode="run"'));
  assert.ok(!render(h(PipelineFlow, { mode: "edit" })).includes("Edición bloqueada mientras se ejecuta"));
}

// ---------------------------------------------------------------- 6. MiniMap only with ≥ 10 nodes
{
  assert.equal(MINI_MAP_MIN_NODES, 10);
  assert.equal(showMiniMap(9), false);
  assert.equal(showMiniMap(10), true);
  assert.equal(showMiniMap(0), false);

  // React Flow does not paint children on the server, so the binding is checked on the source: the canvas
  // mounts the MiniMap only when `showMiniMap(nodes.length)` says so.
  const source = readFileSync(new URL("../../src/components/pipeline/canvas/PipelineFlow.tsx", import.meta.url), "utf8");
  assert.match(source, /showMiniMap\(nodes\.length\)/, "the canvas asks the threshold before mounting the MiniMap");
}

// ---------------------------------------------------------------- 7. the canvas is a view of the shared graph
{
  readyStore({ graph: pair, selection: ["pad"] });
  const html = render(h(PipelineFlow, {}));
  assert.ok(html.includes("react-flow"), "React Flow renders");
  assert.ok(html.includes("Etapas del pipeline"), "stage strip overlay");
  assert.ok(html.includes('aria-label="Zoom"'), "zoom overlay");
  assert.ok(!html.includes('aria-label="Tipos de puerto"'), "the legend lives with the composer, not inside the canvas");
  assert.equal(count(html, /useNodesState|useEdgesState/g), 0, "never a local copy of nodes or edges");
}

// ---------------------------------------------------------------- 8. the Canvas tab, empty: library · canvas · sheet + QUO composer
const canvasSource = readFileSync(new URL("../../src/components/pipeline/canvas/CanvasTab.tsx", import.meta.url), "utf8");
{
  readyStore({ graph: { nodes: [], edges: [] }, selection: [], sheet: null, quoTurn: null });
  const html = render(h(CanvasTab, { onRunUpToHere: noop, onViewAllData: noop }));
  assert.ok(html.includes('aria-label="Añadir pasos"'), "the library is the left column");
  assert.match(html, /<main[^>]*aria-label="Lienzo"/);
  assert.ok(html.includes("El lienzo está vacío"), "the empty state");
  assert.ok(html.includes("Ningún nodo seleccionado"), "the sheet's empty state");
  assert.ok(html.includes("Mensaje para QUO"), "the QUO composer stays visible");
  assert.match(html, /<textarea/);
  assert.ok(html.includes("QUO edita este mismo lienzo"), "the composer note");

  // the tab is assembled from the pieces the plan names
  assert.ok(canvasSource.includes("NodeLibrary"));
  assert.ok(canvasSource.includes("PipelineQuoComposer"));
  assert.ok(canvasSource.includes("reportSelection"));
  assert.ok(canvasSource.includes("resolveShortcut"));
}

// ---------------------------------------------------------------- 9. with a node selected: «Encaja después de», ghost and «Cómo funciona»
{
  readyStore({ graph: pair, selection: ["vocab"], sheet: { mode: "node", tab: "how" }, quoTurn: null });
  const html = render(h(CanvasTab, { onRunUpToHere: noop, onViewAllData: noop }));
  assert.ok(html.includes("Encaja después de") && html.includes("Construir vocabulario"), "the library suggests what fits after the selection");
  assert.ok(html.includes("Nodo seleccionado"), "the sheet is open");
  assert.ok(html.includes("Cómo funciona"), "on its How it works tab");
  assert.ok(html.includes("Qué hace"), "with the catalogue explanation");

  const dock = html.slice(html.indexOf("absolute inset-x-0 bottom-0"));
  assert.ok(dock.includes('aria-label="Tipos de puerto"'), "the type legend sits in the bottom dock");
  assert.ok(dock.indexOf('aria-label="Tipos de puerto"') < dock.indexOf("Mensaje para QUO"), "the legend stacks above the composer in the same flow");
  const flowSource = readFileSync(new URL("../../src/components/pipeline/canvas/PipelineFlow.tsx", import.meta.url), "utf8");
  assert.ok(!flowSource.includes("TypeLegend"), "the canvas no longer pins the legend at a fixed offset");

  const ghost = planGhost({ graph: pair, catalog: mockCatalog, selection: ["vocab"], hidden: new Set(), locked: false });
  assert.equal(ghost?.step.spec.kind, "padSequences", "the ghost follows the selected node");
}

// ---------------------------------------------------------------- 10. canvas keyboard: /, Supr, Ctrl+D and Esc
{
  const key = (over: Partial<{ key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }>) =>
    ({ key: "", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...over });
  assert.equal(resolveCanvasShortcut(key({ key: "/" }), { inComposer: false, inText: false }), "addStep");
  assert.equal(resolveCanvasShortcut(key({ key: "Delete" }), { inComposer: false, inText: false }), "delete");
  assert.equal(resolveCanvasShortcut(key({ key: "Backspace" }), { inComposer: false, inText: false }), "delete");
  assert.equal(resolveCanvasShortcut(key({ key: "d", ctrlKey: true }), { inComposer: false, inText: false }), "duplicate");
  assert.equal(resolveCanvasShortcut(key({ key: "Escape" }), { inComposer: false, inText: false }), "escape");
  assert.equal(resolveCanvasShortcut(key({ key: "/" }), { inComposer: true, inText: false }), null, "the composer keeps /");
  assert.equal(resolveCanvasShortcut(key({ key: "/" }), { inComposer: false, inText: true }), null, "a text field keeps /");
  assert.equal(resolveCanvasShortcut(key({ key: "d", ctrlKey: true }), { inComposer: false, inText: true }), null);

  // Supr: one confirmation, then ONE applyUserOps with the remove_node of each selected node
  const targets = deleteTargets(pair, mockCatalog, ["vocab", "pad"], "es");
  assert.deepEqual(targets.names, ["Construir vocabulario", "Ajustar longitud de secuencias"]);
  assert.equal(targets.edgeCount, 0);
  const removed = removeNodeOps(pair, ["vocab", "pad"]);
  assert.deepEqual(removed.map(op => op.op), ["remove_node", "remove_node"]);
  assert.deepEqual(removeNodeOps(pair, ["nope"]), [], "unknown ids send nothing");

  // Ctrl+D: add_node 24 px down-right, same params, no connections
  const duplicated = duplicateNodeOps(pair, "vocab");
  assert.equal(duplicated.length, 1, "only the add, never the wires");
  const add = duplicated[0] as Extract<GraphOp, { op: "add_node" }>;
  assert.equal(add.op, "add_node");
  assert.equal(add.node.kind, "buildVocab");
  assert.deepEqual(add.node.params, pair.nodes[0]?.params);
  assert.deepEqual(add.node.position, { x: 24, y: 24 });
  assert.notEqual(add.node.id, "vocab");
  assert.deepEqual(duplicateNodeOps(pair, "nope"), []);
}

// ---------------------------------------------------------------- 11. dropping a kind from the library lands where it was dropped
{
  const calls: GraphOp[][] = [];
  const host = (): AddHost => ({
    catalog: { status: "ready", data: mockCatalog },
    graph: { nodes: [], edges: [] },
    applyUserOps: async ops => { calls.push(ops); return { applied: true, revision: 1, persisted: true }; },
    select: noop,
    openSheet: noop,
  });
  const result = await handleLibraryDrop(host(), "buildVocab", { x: 321, y: 123 }, "Añadir paso");
  assert.ok(result?.outcome.applied);
  assert.equal(calls.length, 1, "ONE applyUserOps call");
  assert.equal(calls[0]?.[0]?.op, "add_node");
  assert.deepEqual((calls[0]?.[0] as Extract<GraphOp, { op: "add_node" }>).node.position, { x: 321, y: 123 });

  const before = calls.length;
  assert.equal(await handleLibraryDrop(host(), "not-a-kind", { x: 1, y: 1 }, "x"), null, "a foreign payload is ignored");
  assert.equal(calls.length, before, "and sends nothing");
}

// ---------------------------------------------------------------- 12. reporting the selection is debounced
{
  const reported: string[][] = [];
  const reporter = createSelectionReporter(ids => reported.push(ids), 60);
  reporter.schedule(["vocab"]);
  await new Promise(resolve => setTimeout(resolve, 20));
  reporter.schedule(["vocab", "pad"]);
  await new Promise(resolve => setTimeout(resolve, 120));
  assert.deepEqual(reported, [["vocab", "pad"]], "two changes in 20 ms reach the backend once, with the last one");

  reporter.schedule(["pad"]);
  reporter.cancel();
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(reported.length, 1, "cancelling sends nothing");
}

// ---------------------------------------------------------------- 13. a QUO turn: touched nodes and the banner
{
  const store = createPipelineStore(createMockPipelineApi());
  await store.getState().loadCatalog();
  await store.getState().createDocument({ graph: { nodes: [node("source", "dataSource"), node("vocab", "buildVocab", 240, 0), node("pad", "padSequences", 480, 0)], edges: [] } });
  store.setState({ quoTurn: { turnId: "turn-1", nodeIds: ["source", "vocab", "pad"], edgeIds: [], changes: 3, editing: false, summaryVisible: true } });
  const turn = store.getState().quoTurn;
  assert.ok(turn);
  const flow = toFlowNodes(store.getState().graph, { catalog: mockCatalog, touched: turn.nodeIds });
  assert.deepEqual(flow.filter(n => n.data.touchedByQuo).map(n => n.id).sort(), ["pad", "source", "vocab"], "every node of the turn is marked");

  const vocabNode = flow.find(n => n.id === "vocab");
  assert.ok(vocabNode);
  const html = render(h(PipelineNodeView, { id: "vocab", data: vocabNode.data as never, selected: false, catalog: mockCatalog, graph: store.getState().graph }));
  assert.ok(html.includes("quo-touched"), "the card carries the class the glow is built on");

  readyStore({ graph: pair, selection: [], sheet: null, quoTurn: turn });
  const banner = render(h(CanvasTab, { onRunUpToHere: noop, onViewAllData: noop }));
  assert.ok(banner.includes("QUO hizo 3 cambios en el pipeline."), "the turn band is visible over the canvas");
}

// ---------------------------------------------------------------- 14. edge selection does not feed back into a render loop
{
  assert.equal(sameIds([], []), true);
  assert.equal(sameIds(["a", "b"], ["b", "a"]), true, "same set, different order");
  assert.equal(sameIds(["a"], ["a", "b"]), false);
  assert.equal(sameIds(["a", "b"], ["a", "c"]), false);

  const current = ["a", "b"];
  assert.equal(keepSameIds(current, ["b", "a"]), current, "unchanged content keeps the same array, so setState bails out");
  const changed = ["a"];
  assert.equal(keepSameIds(current, changed), changed);

  const flowSource = readFileSync(new URL("../../src/components/pipeline/canvas/PipelineFlow.tsx", import.meta.url), "utf8");
  assert.ok(flowSource.includes("onSelectionChange={onSelectionChange}"), "React Flow re-fires onSelectionChange when its prop changes: hand it a stable useCallback, never an inline arrow");
  assert.ok(!flowSource.includes("onSelectionChange={({"), "no inline arrow on onSelectionChange");
  assert.ok(!canvasSource.includes("onEdgeSelectionChange={setSelectedEdges}"), "the consumer compares by content before setting state");}

// ---------------------------------------------------------------- 15. Configurar offers the columns of the table that reaches the node
{
  const flow: Graph = {
    nodes: [node("source", "dataSource"), node("train", "trainModel", 240)],
    edges: [{ id: "e1", source: "source", sourceHandle: "df", target: "train", targetHandle: "df" }],
  };
  const names = ["sepal_length", "sepal_width", "species"];
  const sheet = { mode: "node" as const, tab: "config" as const };
  const target = `<option value="species">species</option>`;
  const open = () => render(h(CanvasTab, { onRunUpToHere: noop, onViewAllData: noop }));

  readyStore({ graph: flow, selection: ["train"], sheet, schema: { train: { status: "known", columns: names.map(name => ({ name, dtype: name === "species" ? "object" : "float64" })) } } } as Partial<PipelineState>);
  let html = open();
  assert.ok(html.includes(target), "before running, the inferred schema feeds «Columna objetivo»");
  assert.ok(!html.includes("Carga un dataset primero"), "and the features list");

  const ran = { ...initialRunState(), runId: "run_1", nodes: { source: { status: "success" as const, outputPreview: { columns: names, rows: [[5.1, 3.5, "setosa"]] } } } };
  readyStore({ graph: flow, selection: ["train"], sheet, run: ran, schema: { train: { status: "unknown", columns: [], unknown_until: "source" } } } as Partial<PipelineState>);
  html = open();
  assert.ok(html.includes(target), "with an unknown schema the columns come from the previous node's last run");
  assert.ok(!html.includes("Columnas desconocidas"), "so the selectors are not locked");

  readyStore({ graph: flow, selection: ["train"], sheet, schema: { train: { status: "unknown", columns: [], unknown_until: "source" } } } as Partial<PipelineState>);
  html = open();
  assert.ok(!html.includes(target) && html.includes("Columnas desconocidas"), "with neither, the sheet still says why");
}

console.log("pipeline-canvas-tab: OK");
