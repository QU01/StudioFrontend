import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRequire } from "node:module";
import { LocaleProvider } from "../../src/lib/i18n/index";
import type { Locale } from "../../src/lib/i18n/index";
import type { Graph, GraphOp, GraphNode, NodeSpec, PortType } from "../../src/lib/pipeline/contracts";
import { mockCatalog, mockOpenDocument } from "../../src/lib/pipeline/mocks";
import { createMockPipelineApi } from "../../src/lib/pipeline/api";
import { suggestedAfter } from "../../src/lib/pipeline/compat";
import { toFlowEdges, toFlowNodes, toGraph } from "../../src/lib/pipeline/graphAdapter";
import { COLUMN_GAP, NODE_CARD_WIDTH, arrangeByStage } from "../../src/lib/pipeline/layout";
import type { NodeRunState } from "../../src/lib/pipeline/runReducer";
import { createPipelineStore } from "../../src/stores/pipeline";
import { IO_PORT_COLORS } from "../../src/components/pipeline/nodeTypes";
import { STAGE_COLORS } from "../../src/components/pipeline/stages";
import { StageStrip, StageStripView, stageNodeIds, summarizeStages } from "../../src/components/pipeline/canvas/StageStrip";
import { ZoomControls, ZoomControlsView, performArrange, type ArrangeHost } from "../../src/components/pipeline/canvas/ZoomControls";
import { TypeLegend, TypeLegendView, presentPortTypes } from "../../src/components/pipeline/canvas/TypeLegend";
import type { AddHost } from "../../src/components/pipeline/library/NodeLibrary";
import { GhostSuggestion, GhostSuggestionView, acceptGhost, hideSuggestion, planGhost, type GhostPlan } from "../../src/components/pipeline/canvas/GhostSuggestion";
import { CanvasEmptyState,CanvasEmptyStateView, showTemplates } from "../../src/components/pipeline/canvas/CanvasEmptyState";

// The components under test are loaded as CommonJS by tsx, so React Flow's context must come from the same
// (CommonJS) copy; the ESM entry would be a second, unrelated context.
const { ReactFlowProvider } = createRequire(import.meta.url)("@xyflow/react") as typeof import("@xyflow/react");
const h = React.createElement;
const noop = () => {};
const render = (child: React.ReactNode, locale: Locale = "es") =>
  renderToStaticMarkup(h(ReactFlowProvider, null, h(LocaleProvider, { defaultLocale: locale, children: child })));
const spec = (kind: string): NodeSpec => mockCatalog.nodes.find(n => n.kind === kind) as NodeSpec;
const count = (haystack: string, needle: RegExp) => (haystack.match(needle) ?? []).length;
const node = (id: string, kind: string, x = 0, y = 0): GraphNode => ({ id, kind, params: {}, position: { x, y } });

// ---------------------------------------------------------------- 1. StageStrip: present stages, fixed order, state by icon AND text
const stageGraph: Graph = {
  nodes: [
    node("d1", "dataSource"), node("d2", "dataSource"), node("d3", "filterRows"),
    node("p1", "tokenize"), node("p2", "padSequences"),
    node("m1", "trainNeuralNetwork"),
  ],
  edges: [],
};
{
  const run: Record<string, NodeRunState> = {
    d1: { status: "success" }, d2: { status: "cached" }, d3: { status: "success" },
    m1: { status: "error" },
  };
  const summaries = summarizeStages(stageGraph, mockCatalog, run);
  assert.deepEqual(summaries.map(s => s.stage), ["data", "prepare", "model"], "only the present stages, in the fixed order");
  assert.deepEqual(summaries.map(s => s.state), ["allOk", "notRun", "withErrors"]);
  assert.deepEqual(summaries.map(s => s.count), [3, 2, 1]);
  assert.deepEqual(stageNodeIds(stageGraph, mockCatalog, "prepare"), ["p1", "p2"]);
  assert.deepEqual(stageNodeIds(stageGraph, mockCatalog, "physics"), []);

  const html = render(h(StageStripView, { summaries, selectedStage: "prepare", onFitStage: noop }));
  assert.match(html, /<ol[^>]*aria-label="Etapas del pipeline"/);
  assert.equal(count(html, /<li[ >]/g), 3, "one li per stage present");
  assert.ok(html.indexOf("Datos") < html.indexOf("Preparar") && html.indexOf("Preparar") < html.indexOf("Modelo"), "fixed order");
  assert.ok(!html.includes("Física") && !html.includes("Resultados") && !html.includes("Avanzado"), "absent stages are not listed");
  assert.ok(html.includes("3 correctos") && html.includes("2 sin ejecutar") && html.includes("1 con error"));
  assert.match(html, /data-icon="CircleCheck"/);
  assert.equal(count(html, /<button[ >]/g), 3, "each stage is a button");
  assert.ok(html.includes("Encuadrar la etapa Datos") && html.includes("Encuadrar la etapa Modelo"), "buttons say what they do");
  assert.equal(count(html, /data-icon="ChevronRight"[^>]*aria-hidden="true"|aria-hidden="true"[^>]*data-icon="ChevronRight"/g), 2, "separators are decorative");
  assert.ok(html.includes(STAGE_COLORS.data) && html.includes(STAGE_COLORS.model), "stage dots use the stage colours");
  // the stage of the selected node has the surface-2 background; the others do not
  assert.equal(count(html, /data-selected="true"/g), 1);
  assert.match(html, /data-stage="prepare"[^>]*data-selected="true"|data-selected="true"[^>]*data-stage="prepare"/);

  // en curso with the spinner (queued and waiting also count as in progress)
  const live = summarizeStages(stageGraph, mockCatalog, { ...run, m1: { status: "running" }, p1: { status: "waiting" } });
  assert.deepEqual(live.map(s => s.state), ["allOk", "running", "running"]);
  const liveHtml = render(h(StageStripView, { summaries: live, onFitStage: noop }));
  assert.ok(liveHtml.includes("en curso"));
  assert.match(liveHtml, /data-icon="LoaderCircle"/);
  assert.equal(count(liveHtml, /data-stage-state="running"/g), 2);

  // skipped and stopped nodes did not run
  assert.equal(summarizeStages(stageGraph, mockCatalog, { m1: { status: "skipped" } }).at(-1)?.state, "notRun");

  // unknown kinds belong to no stage; an empty graph has no strip
  assert.deepEqual(summarizeStages({ nodes: [node("x", "nope")], edges: [] }, mockCatalog, {}), []);
  assert.equal(render(h(StageStripView, { summaries: [], onFitStage: noop })), "");
  assert.ok(render(h(StageStripView, { summaries, onFitStage: noop }), "en").includes("Pipeline stages"));
  assert.ok(render(h(StageStrip, { onFitStage: noop })) === "", "connected strip over the empty initial store renders nothing");
}

// ---------------------------------------------------------------- 2. ZoomControls: group, labels, level, Ordenar
{
  const props = { zoomPercent: 100, locked: false, onZoomOut: noop, onZoomIn: noop, onFit: noop, onArrange: noop };
  const html = render(h(ZoomControlsView, props));
  assert.match(html, /role="group"[^>]*aria-label="Zoom"|aria-label="Zoom"[^>]*role="group"/);
  for (const name of ["Alejar", "Acercar", "Encajar todo en pantalla", "Ordenar"]) assert.ok(html.includes(`aria-label="${name}"`), name);
  assert.ok(html.includes(">100 %<"), "level shows 100 %");
  assert.match(html, /font-mono|--quasar-font-mono/, "level in mono");
  assert.match(html, /title="Ordena los pasos por etapa \(Ctrl\+Z lo deshace\)"/);
  assert.match(html, /data-icon="LayoutGrid"/);
  assert.match(html, /data-icon="Maximize"/);
  assert.ok(!/aria-disabled="true"/.test(html), "nothing disabled while idle");
  assert.equal(count(html, /h-9 w-9|width:36px/g) >= 3, true, "36x36 icon buttons");

  const locked = render(h(ZoomControlsView, { ...props, locked: true, zoomPercent: 65 }));
  assert.ok(locked.includes(">65 %<"));
  assert.equal(count(locked, /aria-disabled="true"/g), 1, "only Ordenar is disabled while running");
  assert.match(locked, /aria-label="Ordenar"[^>]*aria-disabled="true"|aria-disabled="true"[^>]*aria-label="Ordenar"/);
  assert.ok(locked.includes('title="No disponible mientras se ejecuta"'));
  assert.ok(locked.includes('aria-label="Acercar"') && !/aria-label="Acercar"[^>]*aria-disabled/.test(locked), "zoom stays available");

  const english = render(h(ZoomControlsView, props), "en");
  assert.ok(english.includes('aria-label="Zoom out"') || english.includes('aria-label="Zoom in"'), "English labels");

  const connected = render(h(ZoomControls, {}));
  assert.ok(connected.includes('aria-label="Zoom"') && connected.includes("100 %"), "connected version reads the viewport");
}

// ---------------------------------------------------------------- 3. «Ordenar» is ONE applyUserOps with ONE move_nodes
{
  const messy: Graph = {
    nodes: [node("m1", "trainNeuralNetwork", 40, 300), node("d1", "dataSource", 900, 10), node("p1", "padSequences", 20, 700)],
    edges: [],
  };
  const calls: { ops: GraphOp[]; label: string }[] = [];
  const host = (over: Partial<ArrangeHost> = {}): ArrangeHost => ({
    graph: messy,
    catalog: { status: "ready", data: mockCatalog },
    run: { runId: undefined, readOnlyRunId: undefined, status: undefined },
    doc: null,
    applyUserOps: async (ops, label) => { calls.push({ ops, label }); return { applied: true, revision: 1, persisted: true }; },
    ...over,
  });
  assert.equal(await performArrange(host(), "Ordenar"), true);
  assert.equal(calls.length, 1, "ONE applyUserOps call");
  assert.equal(calls[0].label, "Ordenar");
  assert.equal(calls[0].ops.length, 1, "a single operation");
  const op = calls[0].ops[0] as Extract<GraphOp, { op: "move_nodes" }>;
  assert.equal(op.op, "move_nodes");
  assert.deepEqual(op.positions, arrangeByStage(messy, mockCatalog).positions, "positions are the ones arrangeByStage computes");

  // nothing to move: no empty undo entry
  const arranged: Graph = { ...messy, nodes: messy.nodes.map(n => ({ ...n, position: op.positions[n.id] })) };
  assert.equal(await performArrange(host({ graph: arranged }), "Ordenar"), false);
  assert.equal(calls.length, 1);
  // empty graph, no catalogue, running, read-only run: nothing is sent
  assert.equal(await performArrange(host({ graph: { nodes: [], edges: [] } }), "Ordenar"), false);
  assert.equal(await performArrange(host({ catalog: { status: "loading" } }), "Ordenar"), false);
  assert.equal(await performArrange(host({ run: { runId: "r1", readOnlyRunId: undefined, status: "running" } }), "Ordenar"), false);
  assert.equal(await performArrange(host({ run: { runId: "r1", readOnlyRunId: "r1", status: "success" } }), "Ordenar"), false);
  assert.equal(calls.length, 1, "refused arranges send nothing");

  // end to end on a real store: one undo entry, and Ctrl+Z restores the old layout
  const store = createPipelineStore(createMockPipelineApi());
  await store.getState().loadCatalog();
  await store.getState().createDocument({ graph: messy });
  const before = store.getState().graph.nodes.map(n => ({ ...n.position }));
  const undoBefore = store.getState().undo.length;
  assert.equal(await performArrange(store.getState(), "Ordenar"), true);
  assert.equal(store.getState().undo.length, undoBefore + 1, "one undo entry");
  assert.deepEqual(Object.fromEntries(store.getState().graph.nodes.map(n => [n.id, n.position])), arrangeByStage(messy, mockCatalog).positions);
  assert.equal(await store.getState().performUndo(), true);
  assert.deepEqual(store.getState().graph.nodes.map(n => n.position), before, "undo restores the layout");
}

// ---------------------------------------------------------------- 4. TypeLegend: only the types present, localised
{
  const html = render(h(TypeLegendView, { types: ["DataFrame", "NumpyArray"] as PortType[] }));
  assert.match(html, /aria-label="Tipos de puerto"/);
  assert.ok(html.includes("Tipos") && html.includes("Tabla") && html.includes("Tensor"));
  const visible = html.replace(/<[^>]*>/g, " ");
  assert.ok(!visible.includes("NumpyArray") && !visible.includes("DataFrame"), "the internal names never reach the user");
  for (const other of ["Vocabulario", "Modelo", "Diccionario", "Escalar", "Cualquier tipo", "Magnitudes"]) assert.ok(!html.includes(other), `no ${other}`);
  assert.equal(count(html, /data-port-type="/g), 2);
  assert.ok(html.includes(IO_PORT_COLORS.DataFrame) && html.includes(IO_PORT_COLORS.NumpyArray), "swatches use the R-7 tones");
  assert.equal(render(h(TypeLegendView, { types: [] })), "", "no ports, no legend");
  assert.ok(render(h(TypeLegendView, { types: ["NumpyArray"] }), "en").includes("Tensor"));

  const ds = spec("dataSource");
  const wanted = [...new Set([...ds.inputs, ...ds.outputs].map(p => p.type))];
  assert.deepEqual(presentPortTypes({ nodes: [node("d1", "dataSource")], edges: [] }, mockCatalog), wanted);
  assert.deepEqual(presentPortTypes({ nodes: [], edges: [] }, mockCatalog), []);
  assert.deepEqual(presentPortTypes({ nodes: [node("x", "nope")], edges: [] }, mockCatalog), [], "unknown kinds add no types");
  const mixed = presentPortTypes(stageGraph, mockCatalog);
  assert.ok(mixed.includes("DataFrame"));
  const order = ["DataFrame", "NumpyArray", "TorchModel", "Dict", "Scalar", "Vocab", "Any", "DomainModel", "Theta", "QoIs"];
  assert.deepEqual(mixed, order.filter(t => mixed.includes(t as PortType)), "fixed order");
  assert.equal(render(h(TypeLegend, {})), "", "connected legend over the empty store renders nothing");
}

// ---------------------------------------------------------------- 5. CanvasEmptyState
{
  const html = render(h(CanvasEmptyStateView, { onAddFirst: noop, onSeeTemplates: noop }));
  assert.ok(html.includes("El lienzo está vacío"));
  assert.ok(html.includes("Añade un paso desde la biblioteca, pulsa /, empieza desde una plantilla o pídeselo a QUO abajo."));
  assert.ok(html.includes("Añadir el primer paso") && html.includes("Ver plantillas"));
  assert.equal(count(html, /<button[ >]/g), 2);
  assert.match(html, /data-icon="LayoutGrid"/);
  assert.ok(render(h(CanvasEmptyStateView, { onAddFirst: noop, onSeeTemplates: noop }), "en").includes("Add the first step"));
  assert.ok(render(h(CanvasEmptyState, { onAddFirst: noop })).includes("Ver plantillas"));
  const store = createPipelineStore(createMockPipelineApi());
  assert.equal(store.getState().tab, "canvas");
  showTemplates(store.getState());
  assert.equal(store.getState().tab, "templates", "«Ver plantillas» opens the Plantillas tab");
}

// ---------------------------------------------------------------- 6. GhostSuggestion: what is proposed, where, and when it does not appear
const DOC = mockOpenDocument.doc_id;
const vocabSpec = spec("buildVocab");
const padLabel = spec("padSequences").label.es;
const loadStore = async () => {
  const store = createPipelineStore(createMockPipelineApi());
  await store.getState().loadCatalog();
  await store.getState().openDocument(DOC);
  return store;
};
{
  const store = await loadStore();
  const { graph } = store.getState();
  const plan = (over: Partial<Parameters<typeof planGhost>[0]> = {}) =>
    planGhost({ graph, catalog: mockCatalog, selection: ["vocab"], hidden: new Set(), locked: false, ...over });

  const first = plan();
  assert.ok(first, "buildVocab selected suggests its next step");
  assert.equal(first.anchor.id, "vocab");
  assert.equal(first.step.spec.kind, suggestedAfter(vocabSpec, mockCatalog, graph, "vocab")[0].spec.kind);
  assert.equal(first.step.spec.kind, "padSequences");
  const vocabNode = graph.nodes.find(n => n.id === "vocab") as GraphNode;
  assert.deepEqual(first.position, { x: vocabNode.position.x + NODE_CARD_WIDTH + COLUMN_GAP, y: vocabNode.position.y }, "48 px to the right of the anchor");

  const html = render(h(GhostSuggestionView, { nodeName: padLabel, why: first.step.why.es, position: first.position, onAccept: noop, onHide: noop }));
  assert.ok(html.includes(`aria-label="Sugerencia: añadir «${padLabel}»"`), "announced as a suggestion");
  assert.ok(html.includes("Siguiente paso sugerido") && html.includes(`+ ${padLabel}`) && html.includes(first.step.why.es));
  assert.ok(html.includes('aria-label="Ocultar sugerencia"'));
  assert.equal(count(html, /<button[ >]/g), 2, "accept button and the X, never nested");
  assert.match(html, /dashed/);
  assert.match(html, /color-mix\(in srgb, var\(--cyan\) 50%/);
  assert.match(html, /translate\(\d+(\.\d+)?px, ?\d+(\.\d+)?px\)/, "placed in flow coordinates");
  assert.ok(html.includes(`width:${NODE_CARD_WIDTH}px`) || html.includes(`width: ${NODE_CARD_WIDTH}px`), "as wide as a card");
  const english = render(h(GhostSuggestionView, { nodeName: "Pad sequences", why: "Continue with Pad sequences.", onAccept: noop, onHide: noop }), "en");
  assert.ok(english.includes("Suggested next step") && english.includes('aria-label="Suggestion: add «Pad sequences»"') && english.includes("Hide suggestion"));

  // no selection: the end of the main chain (here the only node nothing leaves from)
  assert.equal(plan({ selection: [] })?.anchor.id, "vocab");
  assert.equal(plan({ selection: ["source"] })?.step.spec.kind, "tokenize", "selecting another node follows that node");
  assert.equal(plan({ selection: [], anchorNodeId: "source" })?.anchor.id, "source", "anchorNodeId wins");
  assert.equal(plan({ selection: ["vocab", "source"] }), null, "several selected: no single anchor");
  assert.equal(plan({ selection: ["nope"] }), null);
  assert.equal(planGhost({ graph: { nodes: [], edges: [] }, catalog: mockCatalog, selection: [], hidden: new Set(), locked: false }), null, "empty canvas: no ghost");

  // already downstream: the next one in the list; none left: nothing
  const withPad: Graph = {
    nodes: [...graph.nodes, { id: "pad", kind: "padSequences", params: {}, position: { x: 600, y: 0 } }],
    edges: [...graph.edges, { id: "e-pad", source: "vocab", sourceHandle: "vocab", target: "pad", targetHandle: "vocab" }],
  };
  assert.equal(plan({ graph: withPad, selection: ["vocab"] }), null, "the only suggestion is already there");
  const twoNext = { ...mockCatalog, nodes: mockCatalog.nodes.map(n => n.kind !== "buildVocab" ? n : {
    ...n, suggestedNext: [...n.suggestedNext, { kind: "loadEmbeddings", viaOutput: "vocab", why: { es: "Calcula los vectores.", en: "Compute the vectors." } }],
  }) };
  assert.equal(planGhost({ graph, catalog: twoNext, selection: ["vocab"], hidden: new Set(), locked: false })?.step.spec.kind, "padSequences");
  assert.equal(planGhost({ graph: withPad, catalog: twoNext, selection: ["vocab"], hidden: new Set(), locked: false })?.step.spec.kind, "loadEmbeddings", "skips what is already downstream");
  // a kind the catalogue does not know proposes nothing
  assert.equal(planGhost({ graph: { nodes: [node("x", "nope")], edges: [] }, catalog: mockCatalog, selection: ["x"], hidden: new Set(), locked: false }), null);

  // hidden per type, locked (run in progress) and read-only views
  assert.equal(plan({ hidden: new Set(["buildVocab"]) }), null, "hidden for that type");
  assert.ok(plan({ hidden: new Set(["tokenize"]) }), "other types are unaffected");
  assert.equal(plan({ locked: true }), null, "hidden while running or read-only");

  // the connected component over the initial store (no catalogue, no document) renders nothing
  assert.equal(render(h(GhostSuggestion, {})), "");
}

// ---------------------------------------------------------------- 7. accepting is ONE applyUserOps; the ghost never enters the graph
{
  const store = await loadStore();
  const calls: { ops: GraphOp[]; label: string }[] = [];
  const host = (): AddHost => ({
    ...store.getState(),
    applyUserOps: async (ops, label, opts) => { calls.push({ ops, label }); return store.getState().applyUserOps(ops, label, opts); },
  });
  const graphBefore = structuredClone(store.getState().graph);
  assert.ok(!JSON.stringify(graphBefore).includes("ghost"), "no node with data.ghost before accepting");

  const plan = planGhost({ graph: store.getState().graph, catalog: mockCatalog, selection: ["vocab"], hidden: new Set(), locked: false }) as GhostPlan;
  // a ghost drawn as a React Flow node would be dropped by toGraph (T-11.5-16-01)
  const realNodes = toFlowNodes(graphBefore, { catalog: mockCatalog });
  const realEdges = toFlowEdges(graphBefore);
  const flowNodes = [...realNodes, {
    id: "ghost", type: "pipeline", position: { x: plan.position.x, y: plan.position.y },
    data: { kind: plan.step.spec.kind, params: {}, status: "idle" as const, progressPct: null, touchedByQuo: false, ghost: true },
  }];
  const flowEdges = [...realEdges, { id: "ghost-edge", source: "vocab", target: "ghost", sourceHandle: "vocab", targetHandle: "vocab", data: { dashed: true, ghost: true } }];
  assert.deepEqual(toGraph(flowNodes, flowEdges), toGraph(realNodes, realEdges), "toGraph ignores the ghost node and edge");
  assert.equal(toGraph(flowNodes, flowEdges).nodes.length, graphBefore.nodes.length);
  // the ghost is not part of the stage strip either
  assert.deepEqual(summarizeStages(store.getState().graph, mockCatalog, {}).map(s => s.stage), ["data", "prepare"]);
  assert.deepEqual(store.getState().graph, graphBefore, "planning and rendering changed nothing");

  const undoBefore = store.getState().undo.length;
  const result = await acceptGhost(host(), plan, "Añadir paso: Ajustar");
  assert.ok(result && result.outcome.applied);
  assert.equal(calls.length, 1, "ONE applyUserOps call");
  const kinds = calls[0].ops.map(o => o.op);
  assert.equal(kinds[0], "add_node");
  assert.ok(kinds.length >= 2 && kinds.slice(1).every(k => k === "connect"), "then the connections");
  const added = calls[0].ops[0] as Extract<GraphOp, { op: "add_node" }>;
  assert.equal(added.node.kind, "padSequences");
  assert.deepEqual(added.node.position, plan.position, "lands where the ghost was");
  const wire = calls[0].ops[1] as Extract<GraphOp, { op: "connect" }>;
  assert.equal(wire.edge.source, "vocab");
  assert.equal(wire.edge.sourceHandle, "vocab");
  assert.equal(store.getState().undo.length, undoBefore + 1, "one undo entry for node and connections");
  assert.ok(!JSON.stringify(store.getState().graph).includes("ghost"));
  assert.deepEqual(store.getState().selection, [added.node.id], "the new node is selected, so the next suggestion follows it");
  assert.equal(await store.getState().performUndo(), true);
  assert.deepEqual(store.getState().graph, graphBefore, "one Ctrl+Z removes node and wires");

  // hiding is remembered per type for the session and sends nothing
  const again = planGhost({ graph: store.getState().graph, catalog: mockCatalog, selection: ["vocab"], hidden: store.getState().ghostHidden, locked: false });
  assert.ok(again);
  hideSuggestion(store.getState(), again.anchor.kind);
  assert.equal(store.getState().ghostHidden.has("buildVocab"), true);
  assert.equal(planGhost({ graph: store.getState().graph, catalog: mockCatalog, selection: ["vocab"], hidden: store.getState().ghostHidden, locked: false }), null);
  assert.equal(calls.length, 1, "hiding sends nothing");
  assert.ok(!JSON.stringify(store.getState().graph).includes("ghost"));
}

console.log("pipeline-canvas: OK");
