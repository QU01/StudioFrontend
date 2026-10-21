import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRequire } from "node:module";
import { LocaleProvider } from "../../src/lib/i18n/index";
import type { Locale } from "../../src/lib/i18n/index";
import type { Graph, GraphOp, GraphNode, NodeSpec, PortType } from "../../src/lib/pipeline/contracts";
import { mockCatalog } from "../../src/lib/pipeline/mocks";
import { createMockPipelineApi } from "../../src/lib/pipeline/api";
import { arrangeByStage } from "../../src/lib/pipeline/layout";
import type { NodeRunState } from "../../src/lib/pipeline/runReducer";
import { createPipelineStore } from "../../src/stores/pipeline";
import { IO_PORT_COLORS } from "../../src/components/pipeline/nodeTypes";
import { STAGE_COLORS } from "../../src/components/pipeline/stages";
import { StageStrip, StageStripView, stageNodeIds, summarizeStages } from "../../src/components/pipeline/canvas/StageStrip";
import { ZoomControls, ZoomControlsView, performArrange, type ArrangeHost } from "../../src/components/pipeline/canvas/ZoomControls";
import { TypeLegend, TypeLegendView, presentPortTypes } from "../../src/components/pipeline/canvas/TypeLegend";
import { CanvasEmptyState, CanvasEmptyStateView, showTemplates } from "../../src/components/pipeline/canvas/CanvasEmptyState";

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

console.log("pipeline-canvas: OK");
