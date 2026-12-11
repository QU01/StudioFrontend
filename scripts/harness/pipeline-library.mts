import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider } from "../../src/lib/i18n/index";
import type { Locale } from "../../src/lib/i18n/index";
import type { CatalogResponse, Graph, NodeSpec } from "../../src/lib/pipeline/contracts";
import { mockCatalog, mockOpenDocument } from "../../src/lib/pipeline/mocks";
import { STAGE_COLORS } from "../../src/components/pipeline/stages";
import { LibraryRow, NODE_KIND_DRAG_TYPE } from "../../src/components/pipeline/library/LibraryRow";
import { FitsAfterBlock } from "../../src/components/pipeline/library/FitsAfterBlock";
import { MaturityLegend } from "../../src/components/pipeline/library/MaturityLegend";
import { LibraryRail } from "../../src/components/pipeline/library/LibraryRail";
import { NodeLibrary, NodeLibraryView, filterNodes, normalizeSearch, performAdd, planAddNode, resolveDroppedKind, type AddHost } from "../../src/components/pipeline/library/NodeLibrary";
import { createMockPipelineApi } from "../../src/lib/pipeline/api";
import { createPipelineStore, type CatalogState } from "../../src/stores/pipeline";
import { translate } from "../../src/lib/i18n/index";
import { NODE_CARD_WIDTH, COLUMN_GAP } from "../../src/lib/pipeline/layout";

const h = React.createElement;
const noop = () => {};
const render = (child: React.ReactNode, locale: Locale = "es") => renderToStaticMarkup(h(LocaleProvider, { defaultLocale: locale, children: child }));
const spec = (kind: string): NodeSpec => mockCatalog.nodes.find(n => n.kind === kind) as NodeSpec;
const count = (haystack: string, needle: string | RegExp) => (haystack.match(typeof needle === "string" ? new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g") : needle) ?? []).length;

// ---------------------------------------------------------------- 1. LibraryRow
const rowProps = { onToggle: noop, onAdd: noop, onOpenSheet: noop };
{
  const closed = render(h(LibraryRow, { spec: spec("buildVocab"), expanded: false, ...rowProps }));
  assert.match(closed, /<button[^>]*aria-expanded="false"/);
  assert.ok(closed.includes("Construir vocabulario"));
  assert.ok(closed.includes(spec("buildVocab").summary.es));
  assert.ok(closed.includes(STAGE_COLORS.prepare), "stage tile uses the stage colour");
  assert.match(closed, /font-semibold/);
  assert.ok(!closed.includes("Añadir al lienzo") && !closed.includes("Ver ficha completa"), "closed rows show no actions");
  assert.match(closed, /draggable="true"/);
  assert.equal(NODE_KIND_DRAG_TYPE, "application/x-quasar-node-kind");

  const open = render(h(LibraryRow, { spec: spec("buildVocab"), expanded: true, ...rowProps }));
  assert.match(open, /aria-expanded="true"/);
  assert.ok(open.includes('aria-label="Entra: Tabla. Sale: Vocabulario, Tabla"'), "in/out aria-label");
  assert.ok(open.includes("Úsalo para construir vocabulario."), "why comes from the catalogue");
  assert.ok(open.includes("Añadir al lienzo") && open.includes("Ver ficha completa"));
  assert.ok(!open.includes("Añadir conectado"), "no connected action outside the fits-after block");
  assert.ok(open.includes("Entra") && open.includes("Sale"));

  const connected = render(h(LibraryRow, { spec: spec("padSequences"), expanded: true, connectedTo: "Construir vocabulario", onAddConnected: noop, ...rowProps }));
  assert.ok(connected.includes("Añadir conectado a «Construir vocabulario»"));
  assert.ok(!connected.includes("Añadir al lienzo"), "the connected action replaces add to canvas");

  const source = render(h(LibraryRow, { spec: spec("dataSource"), expanded: true, ...rowProps }));
  assert.ok(source.includes('aria-label="Entra: nada. Sale: Tabla"'), "no inputs reads «nada»");

  const locked = render(h(LibraryRow, { spec: spec("buildVocab"), expanded: false, disabled: true, ...rowProps }));
  assert.match(locked, /aria-disabled="true"/);
  assert.ok(locked.includes('title="No disponible mientras se ejecuta"'));
  assert.match(locked, /draggable="false"/);

  const english = render(h(LibraryRow, { spec: spec("buildVocab"), expanded: true, ...rowProps }), "en");
  assert.ok(english.includes("Add to canvas") && english.includes("See full sheet"));
  assert.ok(english.includes(spec("buildVocab").label.en));

  // catalogue text is escaped by React, never injected
  const hostile: NodeSpec = { ...spec("buildVocab"), label: { es: "<script>alert(1)</script>", en: "x" } };
  const escaped = render(h(LibraryRow, { spec: hostile, expanded: false, ...rowProps }));
  assert.ok(!escaped.includes("<script>") && escaped.includes("&lt;script&gt;"));
}

// ---------------------------------------------------------------- 2. maturity badges on rows
{
  const demo = render(h(LibraryRow, { spec: spec("replayBuffer"), expanded: false, ...rowProps }));
  assert.ok(demo.includes(">Demo<") && demo.includes("dashed"));
  assert.ok(render(h(LibraryRow, { spec: spec("trainingLoop"), expanded: false, ...rowProps })).includes(">Beta<"));
  const stable = render(h(LibraryRow, { spec: spec("dataSource"), expanded: false, ...rowProps }));
  assert.ok(!stable.includes(">Demo<") && !stable.includes(">Beta<") && !stable.includes(">Estable<"));
}

// ---------------------------------------------------------------- 3 / 4. FitsAfterBlock
const blockProps = { catalog: mockCatalog, expandedId: null, onToggle: noop, onAdd: noop, onAddConnected: noop, onOpenSheet: noop };
{
  const withSelection = render(h(FitsAfterBlock, { ...blockProps, graph: mockOpenDocument.graph, selectedNodeId: "vocab" }));
  assert.ok(withSelection.includes("Encaja después de"));
  assert.ok(withSelection.includes("«Construir vocabulario»"));
  assert.ok(withSelection.includes(`${STAGE_COLORS.prepare}`) || withSelection.includes("var(--cyan)"));
  assert.match(withSelection, /var\(--cyan\)/);
  const rows = count(withSelection, /aria-expanded="/g);
  assert.ok(rows >= 1 && rows <= 3, `at most 3 suggestions, got ${rows}`);
  assert.ok(withSelection.includes("Ajustar longitud de secuencias"), "padSequences takes the Vocab output");
  const opened = render(h(FitsAfterBlock, { ...blockProps, graph: mockOpenDocument.graph, selectedNodeId: "vocab", expandedId: "fits:padSequences" }));
  assert.ok(opened.includes("Añadir conectado a «Construir vocabulario»"));
  // every suggested row accepts Vocab or Table (the types the selected node outputs)
  for (const kind of ["padSequences"]) {
    const s = spec(kind);
    assert.ok(s.inputs.some(p => p.type === "Vocab" || p.type === "DataFrame"));
  }

  // already downstream: the suggestion disappears
  const chained: Graph = { nodes: [...mockOpenDocument.graph.nodes, { id: "pad", kind: "padSequences", params: {}, position: { x: 600, y: 0 } }],
    edges: [...mockOpenDocument.graph.edges, { id: "e-pad", source: "vocab", sourceHandle: "vocab", target: "pad", targetHandle: "vocab" }] };
  assert.equal(render(h(FitsAfterBlock, { ...blockProps, graph: chained, selectedNodeId: "vocab" })), "", "nothing left to suggest renders nothing");

  const start = render(h(FitsAfterBlock, { ...blockProps, graph: { nodes: [], edges: [] }, selectedNodeId: null }));
  assert.ok(start.includes("Para empezar"));
  assert.ok(start.includes("Fuente de datos") && start.includes("Modelo de dominio"));
  assert.ok(!start.includes("Encaja después de"));
  assert.ok(!start.includes("Memoria de repetición"), "only nodes without inputs");
  assert.equal(render(h(FitsAfterBlock, { ...blockProps, graph: mockOpenDocument.graph, selectedNodeId: null })), "", "no selection and a used canvas renders nothing");
  assert.equal(render(h(FitsAfterBlock, { ...blockProps, graph: mockOpenDocument.graph, selectedNodeId: "ghost" })), "", "unknown selection renders nothing");
  assert.ok(render(h(FitsAfterBlock, { ...blockProps, graph: { nodes: [], edges: [] }, selectedNodeId: null }), "en").includes("To get started"));
  const empty: CatalogResponse = { ...mockCatalog, nodes: mockCatalog.nodes.filter(n => n.inputs.length > 0) };
  assert.equal(render(h(FitsAfterBlock, { ...blockProps, catalog: empty, graph: { nodes: [], edges: [] }, selectedNodeId: null })), "");
}

// ---------------------------------------------------------------- 5. MaturityLegend
{
  const legend = render(h(MaturityLegend, {}));
  assert.ok(legend.includes("Madurez de los nodos"));
  for (const text of ["Probado, con contrato de puertos y test.", "Funciona, pero su interfaz puede cambiar.", "Ilustrativo: sin garantía de resultado."]) assert.ok(legend.includes(text), text);
  for (const label of [">Estable<", ">Beta<", ">Demo<"]) assert.ok(legend.includes(label), label);
  assert.ok(render(h(MaturityLegend, {}), "en").includes("Node maturity"));
}

// ---------------------------------------------------------------- 6. LibraryRail
{
  const rail = render(h(LibraryRail, { onExpand: noop, onAddStep: noop }));
  assert.ok(rail.includes('aria-label="Abrir biblioteca"') && rail.includes('aria-label="Añadir paso"'));
  assert.equal(count(rail, /<button/g), 2);
  assert.equal(count(rail, /h-10 w-10/g), 2, "40x40 buttons");
  assert.ok(rail.includes('aria-label="Biblioteca plegada"'));
}

// ================================================================ Task 2: NodeLibrary
const ready: CatalogState = { status: "ready", data: mockCatalog };
const viewProps = {
  catalog: ready, graph: { nodes: [], edges: [] } as Graph, selection: [] as string[], locked: false, collapsed: false,
  onToggleCollapsed: noop, onRetry: noop, onAskQuo: noop, onAdd: noop, onAddConnected: noop, onOpenSheet: noop,
};
const stageOrder = ["data", "prepare", "model", "physics", "results", "advanced"];

// ---------------------------------------------------------------- 7. loading and error
{
  const loading = render(h(NodeLibraryView, { ...viewProps, catalog: { status: "loading" } }));
  assert.equal(count(loading, /data-skeleton="true"/g), 6);
  assert.ok(loading.includes("h-[52px]"));
  assert.match(loading, /aria-busy="true"/);
  assert.equal(count(render(h(NodeLibraryView, { ...viewProps, catalog: { status: "idle" } })), /data-skeleton="true"/g), 6, "idle looks like loading");

  const failed = render(h(NodeLibraryView, { ...viewProps, catalog: { status: "error", error: "boom" } }));
  assert.match(failed, /role="alert"/);
  assert.ok(failed.includes("No se pudo cargar el catálogo de nodos."));
  assert.ok(failed.includes("Sin catálogo no se pueden añadir nodos."));
  assert.match(failed, /<button[^>]*>Reintentar<\/button>/);
  assert.ok(failed.includes("Añadir pasos") && failed.includes("Madurez de los nodos"), "the shell and legend stay visible");
  assert.ok(!failed.includes("boom"), "the raw error is not shown");
}

// ---------------------------------------------------------------- 8. populated: shell, chips, groups
{
  const html = render(h(NodeLibraryView, viewProps));
  assert.match(html, /<aside[^>]*aria-label="Añadir pasos"/);
  assert.ok(html.includes("w-[280px]") && html.includes(" max-[1279px]:hidden"), "280 px aside hidden under 1280 px by CSS");
  assert.ok(html.includes("Biblioteca plegada") && html.includes("max-[1279px]:flex"), "the rail takes over under 1280 px by CSS");
  assert.match(html, /<h2[^>]*>Añadir paso<\/h2>/);
  assert.match(html, /<kbd[^>]*>\/<\/kbd>/);
  assert.ok(html.includes("o pulsa ") && html.includes(" en el lienzo"));
  assert.match(html, /<label[^>]*class="[^"]*sr-only[^"]*"[^>]*>Buscar nodos<\/label>/);
  assert.ok(html.includes('placeholder="Buscar por nombre o por lo que quieres hacer…"'));
  assert.ok(html.includes('aria-label="Plegar biblioteca"'));
  assert.match(html, /role="group"[^>]*aria-label="Filtrar por etapa"|aria-label="Filtrar por etapa"[^>]*role="group"/);
  assert.equal(count(html, /aria-pressed="/g), 6, "Todos + 5 stages, Avanzado has no chip");
  assert.equal(count(html, /aria-pressed="true"/g), 1);
  assert.match(html, /aria-pressed="true"[^>]*>(?:<[^>]*>)*Todos/);
  // six groups in the fixed order
  const positions = stageOrder.map(stage => html.indexOf(`data-stage-group="${stage}"`));
  assert.ok(positions.every(p => p >= 0), "six groups");
  assert.deepEqual([...positions].sort((a, b) => a - b), positions, "fixed order");
  assert.match(html, /data-stage-group="data"[\s\S]*?Datos[\s\S]*?>2</, "group counter");
  assert.ok(html.includes("Avanzado"));
  assert.equal(count(render(h(NodeLibraryView, { ...viewProps, graph: mockOpenDocument.graph })), /aria-expanded="/g), mockCatalog.nodes.length, "one row per catalogue node");
  assert.ok(html.includes("Madurez de los nodos"));
  assert.ok(!html.includes("Encaja después de") && html.includes("Para empezar"), "empty canvas -> Para empezar");

  const withSelection = render(h(NodeLibraryView, { ...viewProps, graph: mockOpenDocument.graph, selection: ["vocab"] }));
  assert.ok(withSelection.includes("Encaja después de") && withSelection.includes("«Construir vocabulario»"));
  const used = render(h(NodeLibraryView, { ...viewProps, graph: mockOpenDocument.graph }));
  assert.ok(!used.includes("Encaja después de") && !used.includes("Para empezar"));
  const two = render(h(NodeLibraryView, { ...viewProps, graph: mockOpenDocument.graph, selection: ["vocab", "source"] }));
  assert.ok(!two.includes("Encaja después de"), "a multiple selection has no anchor");

  const open = render(h(NodeLibraryView, { ...viewProps, defaultOpenId: "group:trainingLoop" }));
  assert.equal(count(open, /aria-expanded="true"/g), 1, "one row open");
  assert.ok(open.includes("Añadir al lienzo"));
  const en = render(h(NodeLibraryView, viewProps), "en");
  assert.ok(en.includes("Add steps") && en.includes("Node maturity") && en.includes("Filter by stage"));

  const collapsed = render(h(NodeLibraryView, { ...viewProps, collapsed: true }));
  assert.ok(!collapsed.includes("<aside") && collapsed.includes('aria-label="Abrir biblioteca"') && collapsed.includes('aria-label="Añadir paso"'));
}

// ---------------------------------------------------------------- 9. search, stage filter and empty states
{
  const names = (query: string, stage: "all" | "model" | "physics" = "all", locale: Locale = "es") =>
    filterNodes(mockCatalog.nodes, query, stage, locale, key => translate(locale, key)).map(n => n.kind);
  assert.equal(normalizeSearch("  VocabuláRio "), "vocabulario");
  for (const query of ["vocabulario", "VOCABULARIO", "vocabulário", "construir vocab"]) assert.ok(names(query).includes("buildVocab"), query);
  assert.ok(names("fisica").includes("domainModel"), "matches the stage name without accent");
  assert.ok(names("modelo").includes("trainingLoop"));
  assert.deepEqual(names("zzzz"), []);
  assert.equal(names("", "model").every(kind => mockCatalog.nodes.find(n => n.kind === kind)?.stage === "model"), true);
  assert.ok(names("", "model").length > 0 && names("", "model").length < mockCatalog.nodes.length);
  assert.deepEqual(names("vocabulario", "physics"), [], "search and stage combine");
  assert.ok(names("vocabulary", "all", "en").includes("buildVocab"), "searches the active language");

  const filtered = render(h(NodeLibraryView, { ...viewProps, defaultStage: "model" }));
  assert.ok(filtered.includes("Bucle de entrenamiento") && !filtered.includes("Ajustar longitud de secuencias"));
  assert.ok(!filtered.includes('data-stage-group="data"') && filtered.includes('data-stage-group="model"'));
  assert.match(filtered, /aria-pressed="true"[^>]*>(?:<[^>]*>)*Modelo/);

  const none = render(h(NodeLibraryView, { ...viewProps, defaultQuery: "zzzz" }));
  assert.ok(none.includes("Ningún nodo coincide.") && none.includes("Pide a QUO que te sugiera uno."));
  assert.ok(!none.includes("Ver todas las etapas"));
  const noneInStage = render(h(NodeLibraryView, { ...viewProps, defaultStage: "physics", defaultQuery: "vocabulario" }));
  assert.ok(noneInStage.includes("Ningún nodo de Física coincide.") && noneInStage.includes("Ver todas las etapas"));
  assert.ok(!noneInStage.includes("Pide a QUO"));
  assert.ok(render(h(NodeLibraryView, { ...viewProps, defaultStage: "physics", defaultQuery: "vocabulario" }), "en").includes("No Physics node matches."));
}

// ---------------------------------------------------------------- 10. locked while running
{
  const locked = render(h(NodeLibraryView, { ...viewProps, graph: mockOpenDocument.graph, locked: true }));
  assert.equal(count(locked, /aria-disabled="true"/g), mockCatalog.nodes.length, "every row is aria-disabled");
  assert.ok(locked.includes("No disponible mientras se ejecuta"));
  assert.ok(!render(h(NodeLibraryView, viewProps)).includes("aria-disabled"));
}

// ---------------------------------------------------------------- 11. connected shell renders from the initial store state
{
  const html = render(h(NodeLibrary, { collapsed: false, onToggleCollapsed: noop, onAskQuo: noop }));
  assert.match(html, /<aside[^>]*aria-label="Añadir pasos"/);
}

// ---------------------------------------------------------------- 12. actions: one applyUserOps call, one undo entry (no DOM)
{
  const DOC = mockOpenDocument.doc_id;
  const api = createMockPipelineApi();
  const store = createPipelineStore(api);
  await store.getState().loadCatalog();
  await store.getState().openDocument(DOC);
  const calls: { ops: unknown[]; label: string }[] = [];
  const host = (): AddHost => ({
    ...store.getState(),
    applyUserOps: async (ops, label, opts) => { calls.push({ ops, label }); return store.getState().applyUserOps(ops, label, opts); },
  });
  const vocab = mockOpenDocument.graph.nodes.find(n => n.id === "vocab")!;
  let counter = 0;
  const newId = () => `new${++counter}`;

  // add connected from buildVocab through its Vocab output
  const added = await performAdd(host(), "padSequences", { label: "Añadir paso: Ajustar", anchor: { nodeId: "vocab", port: "vocab" }, newId });
  assert.ok(added && added.outcome.applied);
  assert.equal(calls.length, 1, "ONE applyUserOps call");
  const ops = calls[0].ops as { op: string; node?: { id: string; kind: string; position: { x: number; y: number } }; edge?: { source: string; sourceHandle: string; target: string; targetHandle: string } }[];
  assert.equal(ops[0].op, "add_node");
  assert.equal(ops[0].node?.kind, "padSequences");
  assert.equal(ops[0].node?.position.x, vocab.position.x + NODE_CARD_WIDTH + COLUMN_GAP);
  assert.equal(ops[0].node?.position.x, vocab.position.x + 268);
  assert.equal(ops[0].node?.position.y, vocab.position.y);
  assert.equal(ops[1].op, "connect");
  assert.deepEqual([ops[1].edge?.source, ops[1].edge?.sourceHandle, ops[1].edge?.target, ops[1].edge?.targetHandle], ["vocab", "vocab", "new1", "vocab"], "first compatible output wired first");
  assert.ok(ops.slice(1).every(o => o.op === "connect"));
  const state = store.getState();
  assert.ok(state.graph.nodes.some(n => n.id === "new1") && state.graph.edges.some(e => e.target === "new1" && e.sourceHandle === "vocab"));
  assert.equal(state.undo.length, 1, "one undo entry for node + connections");
  assert.equal(state.undo[0].label, "Añadir paso: Ajustar");
  assert.deepEqual(state.selection, ["new1"]);
  assert.deepEqual([state.sheet?.mode, state.sheet?.tab], ["node", "config"], "padSequences has an empty required field -> Configurar");

  // a second node from the same anchor does not land on top of the first one
  const second = await performAdd(host(), "padSequences", { label: "otra", anchor: { nodeId: "vocab", port: "vocab" }, newId });
  assert.ok(second);
  assert.equal(second.plan.position.x, vocab.position.x + 268);
  assert.ok(second.plan.position.y > vocab.position.y, "moved down to avoid overlap");

  // loose add: right of the rightmost node, and «Cómo funciona» when nothing is required
  const loose = await performAdd(host(), "dataSource", { label: "Añadir paso", newId });
  assert.ok(loose && loose.outcome.applied);
  const looseOps = calls.at(-1)!.ops as { op: string }[];
  assert.deepEqual(looseOps.map(o => o.op), ["add_node"], "no autoconnection without anchor");
  assert.ok(loose.plan.position.x >= vocab.position.x + 268 + NODE_CARD_WIDTH);
  assert.equal(store.getState().sheet?.tab, "how");

  // dropped at a point: that point wins
  const dropped = await performAdd(host(), "filterRows", { label: "Añadir paso", position: { x: 1234, y: 567 }, newId });
  assert.deepEqual(dropped?.plan.position, { x: 1234, y: 567 });

  // pure planning: defaults prefilled, empty canvas starts at the top-left margin
  const plan = planAddNode(spec("buildVocab"), mockCatalog, { nodes: [], edges: [] }, { newId: () => "first" });
  assert.equal(plan.ops.length, 1);
  assert.deepEqual(plan.position, { x: COLUMN_GAP, y: COLUMN_GAP });
  assert.equal(plan.needsConfig, false, "every required field of buildVocab has a catalogue default");
  assert.deepEqual((plan.ops[0] as { node: { params: unknown } }).node.params, { column: "texto", min_freq: 2 }, "defaults prefilled");
  assert.equal(plan.nodeId, "first");
  assert.equal(planAddNode(spec("padSequences"), mockCatalog, { nodes: [], edges: [] }).needsConfig, true, "max_length has no default");

  // unknown kinds and a dropped payload are validated against the catalogue
  const before = calls.length;
  assert.equal(await performAdd(host(), "nope", { label: "x", newId }), null);
  assert.equal(calls.length, before, "nothing is sent for an unknown kind");
  assert.equal(resolveDroppedKind("buildVocab", mockCatalog), "buildVocab");
  for (const bad of ["nope", "", "<img src=x onerror=alert(1)>", "__proto__", undefined, null]) assert.equal(resolveDroppedKind(bad, mockCatalog), null, String(bad));
  assert.equal(resolveDroppedKind("buildVocab", undefined), null);

  // a run in progress refuses the add and does not touch selection
  const lockedStore = createPipelineStore(createMockPipelineApi());
  await lockedStore.getState().loadCatalog();
  await lockedStore.getState().openDocument(DOC);
  const started = await lockedStore.getState().startRun();
  assert.equal(started.kind, "started");
  const selectionBefore = [...lockedStore.getState().selection];
  const refused = await performAdd({ ...lockedStore.getState() }, "dataSource", { label: "x", newId });
  assert.ok(refused && !refused.outcome.applied);
  assert.deepEqual(lockedStore.getState().selection, selectionBefore);
}

console.log("pipeline-library: OK");
