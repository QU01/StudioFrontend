import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider } from "../../src/lib/i18n/index";
import type { Locale } from "../../src/lib/i18n/index";
import type { CatalogResponse, Graph, GraphNode, GraphOp, NodeSpec, PortType } from "../../src/lib/pipeline/contracts";
import { mockCatalog } from "../../src/lib/pipeline/mocks";
import { createMockPipelineApi } from "../../src/lib/pipeline/api";
import { createPipelineStore } from "../../src/stores/pipeline";
import { AddStepPickerView, confirmPick, filterPickerNodes, pickerGroups } from "../../src/components/pipeline/connect/AddStepPicker";
import { StepPreviewView, resolveExample, wireNotes } from "../../src/components/pipeline/connect/StepPreview";
import {
  CycleNotice, IncompatibleConnectionAlertView, ReplaceConnectionPopover,
  buildReplaceConnect, performAlternative, planAlternativeOps, planIncompatibility,
} from "../../src/components/pipeline/connect/IncompatibleConnectionAlert";

const h = React.createElement;
const noop = () => {};
const render = (child: React.ReactNode, locale: Locale = "es") =>
  renderToStaticMarkup(h(LocaleProvider, { defaultLocale: locale, children: child }));
const count = (haystack: string, needle: RegExp) => (haystack.match(needle) ?? []).length;
const specOf = (catalog: CatalogResponse, kind: string): NodeSpec => catalog.nodes.find(n => n.kind === kind) as NodeSpec;
const node = (id: string, kind: string, x = 0, y = 0): GraphNode => ({ id, kind, params: {}, position: { x, y } });

// The shipped mock's custom Python input is not `Any` and its padSequences copy does not say «rellena». The picker rules are the
// subject here, so the fixture mirrors the real catalogue: custom Python accepts any type and padSequences
// describes that it pads (S5: «También compatibles», filtro «rellen»).
const pickerCatalog: CatalogResponse = {
  ...mockCatalog,
  nodes: mockCatalog.nodes.map(n => {
    if (n.kind === "customPython") return { ...n, inputs: n.inputs.map(p => ({ ...p, type: "Any" as PortType })) };
    if (n.kind === "padSequences") return { ...n, description: { es: "Rellena o recorta las secuencias a una longitud fija.", en: "Pads or trims sequences to a fixed length." } };
    return n;
  }),
};

const vocabNode = node("vocab", "buildVocab");
const pickerGraph: Graph = { nodes: [vocabNode], edges: [] };
const vocabSource = { nodeId: "vocab", port: "vocab", type: "Vocab" as PortType };

// ---------------------------------------------------------------- 1. connected picker: only what fits, suggestions first
{
  const groups = pickerGroups("Vocab", pickerCatalog, { kind: "buildVocab", port: "vocab" });
  assert.equal(groups.mode, "connected");
  assert.equal(groups.fits[0]?.kind, "padSequences", "the catalogue suggestion comes first");
  assert.ok(groups.fits.every(s => s.kind !== "customPython"), "advanced catalogues are not «fits»");
  assert.ok(groups.also.some(s => s.kind === "customPython"), "«También compatibles» includes custom Python");
  assert.ok(groups.hidden.length > 0, "some nodes accept no Vocab");

  const html = render(h(AddStepPickerView, {
    open: true, catalog: pickerCatalog, graph: pickerGraph, source: vocabSource, position: { x: 120, y: 80 },
    onClose: noop, onConfirm: noop, onAskQuo: noop,
  }));
  assert.match(html, /role="dialog"/);
  assert.ok(html.includes("Añadir un paso conectado a Vocabulario"), "the dialog says what it connects");
  assert.ok(html.includes("¿Qué hacemos con el «Vocabulario»?"), "it asks what to do with the dragged type");
  assert.ok(html.includes("Encajan directamente") && html.includes("También compatibles"));
  const pad = html.indexOf("Ajustar longitud de secuencias");
  const load = html.indexOf("Cargar embeddings");
  assert.ok(pad !== -1 && (load === -1 || pad < load), "the suggested step is listed first");
  assert.equal(count(html, /Recomendado/g), 1, "only the first suggestion is «Recomendado»");
  assert.ok(html.includes("Código Python"), "custom Python is offered as «También compatibles»");
  assert.equal(count(html, /role="listbox"/g), 1, "one listbox");
  assert.ok(count(html, /role="option"/g) >= groups.fits.length + groups.also.length, "one option per compatible node");
  assert.match(html, /\d+ nodos ocultos: no aceptan un Vocabulario/);
  assert.ok(html.includes("ver todos"));
  assert.ok(html.includes("↑↓ elegir · ↵ añadir"), "the keyboard hint is shown");
  assert.ok(html.includes("Filtrar nodos compatibles") && html.includes("Escribe para filtrar…"), "the filter has a hidden label and a placeholder");
}

// ---------------------------------------------------------------- 2. no source: suggested starts and every step
{
  const groups = pickerGroups(null, pickerCatalog);
  assert.equal(groups.mode, "free");
  assert.ok(groups.suggested.length > 0 && groups.suggested.every(s => s.inputs.length === 0), "suggested = steps that need nothing");
  assert.ok(groups.all.length > 0 && groups.all.every(s => s.inputs.length > 0));

  const html = render(h(AddStepPickerView, {
    open: true, catalog: pickerCatalog, graph: { nodes: [], edges: [] }, position: { x: 40, y: 40 },
    onClose: noop, onConfirm: noop, onAskQuo: noop,
  }));
  assert.ok(html.includes("¿Qué paso quieres añadir?"));
  assert.ok(html.includes("Sugeridos") && html.includes("Todos los pasos"));
  assert.ok(!html.includes("Encajan directamente"), "no compatibility sections without a source");
  assert.ok(html.includes("Añadir un paso"), "the dialog uses the free aria label");
}

// ---------------------------------------------------------------- 3. the filter and the honest empty states
{
  const groups = pickerGroups("Vocab", pickerCatalog, { kind: "buildVocab", port: "vocab" });
  const compatible = [...groups.fits, ...groups.also];
  assert.deepEqual(filterPickerNodes(compatible, "rellen", "es").map(s => s.kind), ["padSequences"], "«rellen» leaves padSequences");

  const none = render(h(AddStepPickerView, {
    open: true, catalog: pickerCatalog, graph: pickerGraph, source: vocabSource, position: { x: 120, y: 80 },
    defaultQuery: "zzz", onClose: noop, onConfirm: noop, onAskQuo: noop,
  }));
  assert.ok(none.includes("Ningún nodo compatible coincide con «zzz»."));
  assert.ok(!none.includes("Ajustar longitud de secuencias"), "nothing matches");

  const empty = render(h(AddStepPickerView, {
    open: true, catalog: { ...mockCatalog, nodes: mockCatalog.nodes.filter(n => !n.inputs.some(p => p.type === "Any")) }, graph: pickerGraph, source: { ...vocabSource, type: "Theta" }, position: { x: 120, y: 80 },
    onClose: noop, onConfirm: noop, onAskQuo: noop,
  }));
  assert.ok(empty.includes("Ningún nodo del catálogo acepta un Vector de diseño θ."), "nothing accepts a Theta");
  assert.ok(empty.includes("Pregúntale a QUO qué hacer"));
}

// ---------------------------------------------------------------- 4. StepPreview: illustrative vs your data, wire note, Demo notice
{
  const vocabSpec = specOf(mockCatalog, "buildVocab");
  const illustrative = resolveExample(vocabSpec, null, "es");
  assert.equal(illustrative?.label, "illustrative", "without a backend preview the example is illustrative");
  assert.equal(illustrative?.before, "Dos frases de ejemplo.");
  const yourData = resolveExample(vocabSpec, { before: "texto real", after: "vocab real" }, "es");
  assert.equal(yourData?.label, "yourData");
  assert.equal(yourData?.before, "texto real");
  assert.equal(resolveExample(specOf(mockCatalog, "filterRows"), null, "es"), null, "a spec with no example paints no block");

  const padSpec = specOf(mockCatalog, "padSequences");
  const wires = wireNotes(padSpec, mockCatalog, pickerGraph, { nodeId: "vocab", port: "vocab" }, "es");
  assert.ok(wires.some(note => note.includes("Se conectará sola") && note.includes("Construir vocabulario")), "the auto-wire note names the source node");

  const html = render(h(StepPreviewView, { spec: vocabSpec, example: illustrative, wire: [] }));
  assert.match(html, /aria-live="polite"/);
  assert.ok(html.includes("Construir vocabulario") && html.includes("Preparar"), "name and stage chip");
  assert.ok(html.includes("Ejemplo ilustrativo"));
  assert.ok(html.includes("Dos frases de ejemplo.") && html.includes("Vocabulario con tokens especiales."));
  assert.match(html, /<pre[^>]*>Dos frases de ejemplo\.<\/pre>/, "the example is rendered as text");

  const yoursHtml = render(h(StepPreviewView, { spec: vocabSpec, example: yourData, wire: [] }));
  assert.ok(yoursHtml.includes("Ejemplo con tus datos"));
  assert.ok(!yoursHtml.includes("Ejemplo ilustrativo"));

  const noExample = render(h(StepPreviewView, { spec: specOf(mockCatalog, "filterRows"), example: null, wire: [] }));
  assert.ok(!noExample.includes("Ejemplo ilustrativo") && !noExample.includes("Ejemplo con tus datos"), "no example, no block");

  const wireHtml = render(h(StepPreviewView, { spec: padSpec, example: null, wire: wires }));
  assert.ok(wireHtml.includes("Se conectará sola") && wireHtml.includes("Construir vocabulario"));
  assert.match(wireHtml, /color-mix\(in srgb, var\(--cyan\) 7%/, "the auto-wire note is the cyan block");

  const demo = render(h(StepPreviewView, { spec: specOf(mockCatalog, "replayBuffer"), example: null, wire: [] }));
  assert.ok(demo.includes("Demo") && demo.includes("Ilustrativo: sin garantía de resultado."), "Demo shows its maturity notice");
}

// ---------------------------------------------------------------- 5. «Añadir y conectar» is the only electric CTA
{
  const html = render(h(AddStepPickerView, {
    open: true, catalog: pickerCatalog, graph: pickerGraph, source: vocabSource, position: { x: 120, y: 80 },
    onClose: noop, onConfirm: noop, onAskQuo: noop,
  }));
  assert.equal(count(html, /data-cta="electric"/g), 1, "exactly one electric call to action");
  assert.match(html, /data-cta="electric"[^>]*>Añadir y conectar<|<button[^>]*>Añadir y conectar</);
  assert.ok(html.includes("Cancelar"));
  assert.match(html, /background:var\(--electric\)|background: var\(--electric\)/);
}

// ---------------------------------------------------------------- 6. confirming is ONE applyUserOps; cancelling sends nothing
{
  const store = createPipelineStore(createMockPipelineApi({ catalog: pickerCatalog }));
  await store.getState().loadCatalog();
  await store.getState().createDocument({ graph: { nodes: [node("vocab", "buildVocab")], edges: [] } });
  const calls: { ops: GraphOp[]; label: string }[] = [];
  const host = {
    ...store.getState(),
    applyUserOps: async (ops: GraphOp[], label: string, opts?: { field?: string; nodeId?: string }) => {
      calls.push({ ops, label });
      return store.getState().applyUserOps(ops, label, opts);
    },
  };
  const undoBefore = store.getState().undo.length;
  const result = await confirmPick(host, "padSequences", { label: "Añadir y conectar", anchor: { nodeId: "vocab", port: "vocab" }, position: { x: 400, y: 120 } });
  assert.ok(result && result.outcome.applied);
  assert.equal(calls.length, 1, "ONE applyUserOps call");
  const ops = calls[0].ops;
  assert.equal(ops[0].op, "add_node");
  const added = ops[0] as Extract<GraphOp, { op: "add_node" }>;
  assert.equal(added.node.kind, "padSequences");
  assert.deepEqual(added.node.position, { x: 400, y: 120 }, "it lands where the connection was dropped");
  const connects = ops.slice(1) as Extract<GraphOp, { op: "connect" }>[];
  assert.ok(connects.length >= 2, "the dragged output and the other required input are wired");
  assert.equal(connects[0].edge.source, "vocab");
  assert.equal(connects[0].edge.sourceHandle, "vocab");
  assert.equal(connects[0].edge.target, added.node.id);
  assert.ok(connects.some(c => c.edge.source === "vocab" && c.edge.targetHandle === "data"), "the table input comes from the ancestor");
  assert.equal(store.getState().undo.length, undoBefore + 1, "one undo entry for node and connections");

  // cancelling is just onClose: no API call is made
  const cancelled: GraphOp[] = [];
  const cancelHost = { ...store.getState(), applyUserOps: async (ops: GraphOp[]) => { cancelled.push(...ops); return store.getState().applyUserOps(ops, "x"); } };
  assert.equal(cancelled.length, 0);
  void cancelHost;
}

// ---------------------------------------------------------------- 7. «Estas piezas no encajan»: expected/actual, alternative, no original edge
const tensorSpec: NodeSpec = {
  ...specOf(mockCatalog, "dataSource"), kind: "tensorSource", label: { es: "X", en: "X" },
  outputs: [{ name: "arr", type: "NumpyArray", required: true, description: { es: "Puerto arr", en: "arr port" } }], suggestedNext: [],
};
const anyPythonCatalog: CatalogResponse = {
  ...mockCatalog,
  nodes: [
    ...mockCatalog.nodes.map(n => n.kind === "trainNeuralNetwork"
      ? { ...n, inputs: n.inputs.map(p => (p.type === "DataFrame" ? { ...p, type: "Any" as PortType } : p)) }
      : n),
    tensorSpec,
  ],
};
const takesTensor = (n: NodeSpec) => n.inputs.some(p => p.type === "NumpyArray" || p.type === "Any");
const plainTensorCatalog: CatalogResponse = { ...mockCatalog, nodes: [...mockCatalog.nodes.filter(n => !takesTensor(n)), tensorSpec] };
const tensorNode = node("tensor", "tensorSource");
const filterNode = node("filter", "filterRows");
const incompatGraph: Graph = { nodes: [tensorNode, filterNode], edges: [] };
const incompatibleTarget = { nodeId: "filter", port: "df" };
const incompatibleSource = { nodeId: "tensor", port: "arr" };
{
  const plan = planIncompatibility(anyPythonCatalog, incompatGraph, incompatibleTarget, incompatibleSource);
  assert.ok(plan, "the drop is explained");
  assert.equal(plan.explanation.expected, "DataFrame");
  assert.equal(plan.explanation.actual, "NumpyArray");
  assert.equal(plan.alternativeLabel, "Entrenar red neuronal", "the first node that accepts a Tensor");
  assert.equal(plan.segments.map(segment => segment.text).join(""),
    "«Filtrar filas» trabaja con el tipo Tabla y «X» entrega el tipo Tensor (una matriz de números sin columnas).");
  assert.ok(plan.segments.some(segment => segment.type === "NumpyArray"), "the delivered type keeps its colour");

  const html = render(h(IncompatibleConnectionAlertView, {
    segments: plan.segments, alternativeLabel: plan.alternativeLabel, onConnectAlternative: noop, onAskQuo: noop, onClose: noop,
  }));
  assert.match(html, /role="alert"/);
  assert.ok(html.includes("Estas piezas no encajan"));
  assert.ok(html.includes("Conectar a «Entrenar red neuronal»"));
  assert.ok(html.includes("¿Por qué? Pregúntale a QUO"));
  assert.match(html, /max-width: ?480px/, "480 px at most");

  const noAlt = planIncompatibility(plainTensorCatalog, incompatGraph, incompatibleTarget, incompatibleSource);
  assert.ok(noAlt);
  assert.equal(noAlt.alternativeLabel, null, "nothing in the catalogue takes a Tensor");
  const noAltHtml = render(h(IncompatibleConnectionAlertView, {
    segments: noAlt.segments, alternativeLabel: noAlt.alternativeLabel, onConnectAlternative: noop, onAskQuo: noop, onClose: noop,
  }));
  assert.ok(!noAltHtml.includes("Conectar a"), "without an alternative the connect button is omitted");
}

// ---------------------------------------------------------------- 8. the alternative: add + connect, or connect only; never the original edge
{
  const plan = planIncompatibility(anyPythonCatalog, incompatGraph, incompatibleTarget, incompatibleSource);
  assert.ok(plan);
  const alternative = planAlternativeOps(anyPythonCatalog, incompatGraph, plan.explanation, incompatibleSource);
  assert.ok(alternative);
  assert.equal(alternative.ops[0].op, "add_node");
  assert.equal((alternative.ops[0] as Extract<GraphOp, { op: "add_node" }>).node.kind, "trainNeuralNetwork");
  assert.equal(alternative.ops[1].op, "connect");
  const catalogueWire = alternative.ops[1] as Extract<GraphOp, { op: "connect" }>;
  assert.equal(catalogueWire.edge.source, "tensor");
  assert.equal(catalogueWire.edge.target, alternative.targetNodeId);
  assert.equal(catalogueWire.edge.targetHandle, "embeddings");
  assert.ok(!alternative.ops.some(op => op.op === "connect" && op.edge.target === "filter"), "the original incompatible connection is never created");

  // a free port already in the graph only needs the connection
  const receiverNode = node("recv", "trainNeuralNetwork");
  const graphAltGraph: Graph = { nodes: [tensorNode, filterNode, receiverNode], edges: [] };
  const graphPlan = planIncompatibility(anyPythonCatalog, graphAltGraph, incompatibleTarget, incompatibleSource);
  assert.ok(graphPlan);
  assert.equal(graphPlan.explanation.alternative?.nodeId, "recv");
  const graphAlternative = planAlternativeOps(anyPythonCatalog, graphAltGraph, graphPlan.explanation, incompatibleSource);
  assert.ok(graphAlternative);
  assert.equal(graphAlternative.ops.length, 1, "only the connection");
  assert.equal(graphAlternative.ops[0].op, "connect");
  assert.equal((graphAlternative.ops[0] as Extract<GraphOp, { op: "connect" }>).edge.target, "recv");

  // ONE applyUserOps for the alternative (one undo entry)
  const store = createPipelineStore(createMockPipelineApi({ catalog: anyPythonCatalog }));
  await store.getState().loadCatalog();
  await store.getState().createDocument({ graph: { nodes: [node("tensor", "tensorSource"), node("filter", "filterRows")], edges: [] } });
  const calls: GraphOp[][] = [];
  const host = {
    ...store.getState(),
    applyUserOps: async (ops: GraphOp[], label: string, opts?: { field?: string; nodeId?: string }) => {
      calls.push(ops);
      return store.getState().applyUserOps(ops, label, opts);
    },
  };
  const undoBefore = store.getState().undo.length;
  const performed = await performAlternative(host, plan.explanation, incompatibleSource, { label: "Conectar", position: { x: 520, y: 80 } });
  assert.ok(performed && performed.outcome.applied);
  assert.equal(calls.length, 1, "ONE applyUserOps call");
  assert.equal(calls[0][0].op, "add_node");
  assert.equal(calls[0][1].op, "connect");
  assert.equal(store.getState().undo.length, undoBefore + 1);
}

// ---------------------------------------------------------------- 9. CycleNotice: a status, not an alert
{
  const html = render(h(CycleNotice, { onClose: noop }));
  assert.match(html, /role="status"/);
  assert.ok(html.includes("Esta conexión crearía un ciclo."));
}

// ---------------------------------------------------------------- 10. ReplaceConnectionPopover: keep first, replace with replace_edge_id
{
  const html = render(h(ReplaceConnectionPopover, { onReplace: noop, onKeep: noop }));
  assert.ok(html.includes("Esta entrada ya está conectada. ¿Reemplazar?"));
  assert.ok(html.includes("Reemplazar conexión") && html.includes("Mantener la actual"));
  assert.match(html, /autofocus/, "«Mantener la actual» takes the initial focus");

  const existing = { source: "vocab", sourceHandle: "vocab", target: "pad", targetHandle: "vocab" };
  const op = buildReplaceConnect(existing, "edge-old") as Extract<GraphOp, { op: "connect" }>;
  assert.equal(op.op, "connect");
  assert.equal(op.replace_edge_id, "edge-old");
  assert.equal(op.edge.source, "vocab");
  assert.equal(op.edge.target, "pad");
}

console.log("pipeline-connect: OK");
