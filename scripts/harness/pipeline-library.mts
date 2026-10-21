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

console.log("pipeline-library: OK");
