import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider } from "../../src/lib/i18n/index";
import type { Locale } from "../../src/lib/i18n/index";
import { en } from "../../src/lib/i18n/en";
import { es } from "../../src/lib/i18n/es";
import type { CatalogResponse, NodeSpec } from "../../src/lib/pipeline/contracts";
import { mockCatalog, mockManifests } from "../../src/lib/pipeline/mocks";
import { HowItWorksTab, outputFacts } from "../../src/components/pipeline/sheet/HowItWorksTab";
import { LiveMetricChartView } from "../../src/components/pipeline/run/LiveMetricChart";
import { DataTabView } from "../../src/components/pipeline/sheet/DataTab";
import { NodeSheetView } from "../../src/components/pipeline/sheet/NodeSheet";
import type { NodeSheetModel } from "../../src/components/pipeline/sheet/NodeSheet";

const h = React.createElement;
const noop = () => {};
const render = (child: React.ReactNode, locale: Locale = "es") =>
  renderToStaticMarkup(h(LocaleProvider, { defaultLocale: locale, children: child }));
const count = (haystack: string, needle: RegExp) => (haystack.match(needle) ?? []).length;
const specOf = (catalog: CatalogResponse, kind: string): NodeSpec => catalog.nodes.find(n => n.kind === kind) as NodeSpec;

const labels: Record<string, string> = Object.fromEntries(mockCatalog.nodes.map(n => [n.kind, n.label.es]));
const vocabSpec = specOf(mockCatalog, "buildVocab");
const sourceSpec = specOf(mockCatalog, "dataSource");
const replaySpec = specOf(mockCatalog, "replayBuffer");

// ---------------------------------------------------------------- 1. «QUÉ HACE» interpolates the node's current params
{
  const two = render(h(HowItWorksTab, { spec: vocabSpec, params: { column: "texto", min_freq: 2 }, labels }));
  assert.ok(two.includes("frecuencia mínima 2"), "current min_freq is in the step");
  const three = render(h(HowItWorksTab, { spec: vocabSpec, params: { column: "texto", min_freq: 3 }, labels }));
  assert.ok(three.includes("frecuencia mínima 3"), "changing min_freq to 3 changes the text");
  assert.ok(!three.includes("frecuencia mínima 2"), "the old value is gone");
  assert.match(two, /<ol aria-label="Cómo fluyen los datos por este nodo"/, "the flow is an accessible ordered list");
  assert.match(two, /<li[^>]*>Conserva palabras con frecuencia mínima 2\.<\/li>/, "each step is a numbered item");
}

// ---------------------------------------------------------------- 2. a first step needs nothing in
{
  const html = render(h(HowItWorksTab, { spec: sourceSpec, params: {}, labels }));
  assert.ok(html.includes("Nada — es el primer paso; no necesita conexiones."));
  assert.ok(html.includes("Entra") && html.includes("Sale"));
}

// ---------------------------------------------------------------- 3. data figures only from the persisted run
{
  const bare = render(h(HowItWorksTab, { spec: vocabSpec, params: {}, labels }));
  assert.ok(!bare.includes("filas"), "without a run there are no row figures (AG-1)");
  assert.ok(!bare.includes("columnas"), "without a run there are no column figures either");

  const sourceEntry = mockManifests.ok.nodes.find(n => n.node_id === "source");
  assert.ok(sourceEntry?.output_preview, "the mock manifest carries a real preview");
  const facts = outputFacts(sourceEntry.output_preview, undefined, "es");
  assert.equal(facts.figures, "5 filas · 2 columnas");
  const withRun = render(h(HowItWorksTab, { spec: sourceSpec, params: {}, labels, facts }));
  assert.ok(withRun.includes("5 filas") && withRun.includes("2 columnas"), "the figures come from that manifest's real rows");
}

// ---------------------------------------------------------------- 4. D-226: a Demo step says what it is missing, before the flow
{
  assert.equal(replaySpec.maturity, "demo");
  const html = render(h(HowItWorksTab, { spec: replaySpec, params: {}, labels }));
  assert.ok(html.includes("Qué le falta"));
  const missing = "PER sin SumTree; nodo ilustrativo.";
  assert.ok(html.includes(missing), "the catalogue text, not an invented one");
  assert.ok(html.indexOf(missing) < html.indexOf("Entra"), "it is painted before ENTRA");
}

// ---------------------------------------------------------------- 5. usual neighbours and common mistakes
{
  const vocab = render(h(HowItWorksTab, { spec: vocabSpec, params: {}, labels }));
  assert.ok(vocab.includes("Suele ir después de") && vocab.includes("Suele ir antes de"));
  assert.ok(vocab.includes("Fuente de datos"), "the after chip uses the catalogue label");
  assert.ok(vocab.includes("Ajustar longitud de secuencias"), "the before chip uses the catalogue label");
  assert.match(vocab, /<details(?![^>]*\bopen\b)[^>]*>/, "common mistakes start closed");
  assert.ok(vocab.includes("Errores comunes") && vocab.includes("No hay texto.") && vocab.includes("Elige una columna de texto."));

  const none = render(h(HowItWorksTab, { spec: replaySpec, params: {}, labels }));
  assert.equal(count(none, /Ninguno/g), 2, "both empty lists say Ninguno");
}

// ---------------------------------------------------------------- 6. LiveMetricChart paints real curves only
{
  const chart = render(h(LiveMetricChartView, {
    series: [
      { name: "train", points: [{ step: 0, value: 0.9 }, { step: 1, value: 0.412 }] },
      { name: "val", points: [{ step: 0, value: 0.7 }, { step: 1, value: 0.438 }] },
    ],
    metric: "pérdida",
    unit: "época",
  }));
  assert.equal(count(chart, /<path /g), 2, "one path per series");
  assert.ok(chart.includes("pérdida por época · en vivo"));
  assert.ok(chart.includes("entrenamiento 0,412"), "last real train value, Spanish decimals");
  assert.ok(chart.includes("validación 0,438"), "last real val value, Spanish decimals");
  assert.match(chart, /<svg[^>]*role="img"/);

  const empty = render(h(LiveMetricChartView, { series: [{ name: "train", points: [] }], metric: "loss", unit: "epoch" }));
  assert.equal(count(empty, /<path /g), 0, "no metrics, no curve");
  assert.ok(empty.includes("Ejecuta el pipeline para ver aquí las métricas reales de entrenamiento."));
}

// ---------------------------------------------------------------- 7. DataTab: the persisted run's first rows (D-217)
const NOW = Date.parse("2026-10-20T18:05:00Z");
const sourcePreview = mockManifests.ok.nodes.find(n => n.node_id === "source")?.output_preview;
assert.ok(sourcePreview, "the fixture run carries a preview");
const previewRun = {
  runId: "run_1",
  runNumber: 3,
  startedAt: "2026-10-20T18:00:00Z",
  entry: { status: "success" as const, durationMs: 12_400, outputPreview: sourcePreview },
};
const tabProps = { onRunUpToHere: noop, onViewRun: noop, onViewAllData: noop };
{
  const table = render(h(DataTabView, { ...tabProps, nodeId: "source", spec: sourceSpec, run: previewRun, now: NOW }));
  assert.ok(table.includes("Salida de la última corrida · primeras filas"));
  assert.equal(count(table, /<tr/g), 6, "one header plus five rows, never more");
  assert.ok(table.includes("Una turbina eficiente"), "the real cells are rendered as text");
  assert.ok(table.includes("Corrida #3") && table.includes("hace 5 min") && table.includes("12,4 s"));
  assert.ok(table.includes("Ver todos los datos"));
}

// ---------------------------------------------------------------- 8. DataTab: real training metrics, honest empty, last-run error
{
  const trainRun = {
    runId: "run_2",
    runNumber: 4,
    startedAt: "2026-10-20T18:00:00Z",
    entry: { status: "success" as const },
    metrics: [
      { name: "train_loss", step: 1, value: 0.9 },
      { name: "train_loss", step: 2, value: 0.4 },
      { name: "val_loss", step: 1, value: 0.8 },
      { name: "val_loss", step: 2, value: 0.45 },
    ],
  };
  const train = render(h(DataTabView, { ...tabProps, nodeId: "train", spec: specOf(mockCatalog, "trainingLoop"), run: trainRun, now: NOW }));
  assert.equal(count(train, /<path /g), 2, "two real curves");
  assert.match(train, /<svg/);
  assert.ok(train.includes("entrenamiento") && train.includes("validación"), "the tiles name both series");
  assert.ok(train.includes("0,4") && train.includes("0,45"), "tile values use the Spanish decimal separator");

  const empty = render(h(DataTabView, { ...tabProps, nodeId: "vocab", spec: vocabSpec }));
  assert.ok(empty.includes("Aún no hay resultados"));
  assert.ok(empty.includes("Ejecuta el pipeline para ver aquí las primeras filas de su salida."));
  assert.ok(empty.includes("Ejecutar hasta aquí"));
  assert.ok(!/<button[^>]*\sdisabled=""/.test(empty), "idle: the button is live");

  const busy = render(h(DataTabView, { ...tabProps, nodeId: "vocab", spec: vocabSpec, locked: true }));
  assert.match(busy, /<button[^>]*\sdisabled=""[^>]*>Ejecutar hasta aquí/, "with a run in progress the button is visibly disabled");
  assert.ok(busy.includes("Ejecutando: la edición se reactiva al terminar o al detener."), "and the reason is written next to it");

  const emptyTraining = render(h(DataTabView, { ...tabProps, nodeId: "train", spec: specOf(mockCatalog, "trainingLoop") }));
  assert.ok(emptyTraining.includes("métricas reales de entrenamiento"));

  const errorRun = {
    runId: "run_3",
    runNumber: 5,
    entry: {
      status: "error" as const,
      error: { code: "FILE_MISSING", message_es: "No se pudo leer el archivo.", message_en: "Could not read the file.", fix_steps_es: [], fix_steps_en: [], detail: "" },
    },
  };
  const failed = render(h(DataTabView, { ...tabProps, nodeId: "vocab", spec: vocabSpec, run: errorRun }));
  assert.ok(failed.includes("No se pudo leer el archivo.") && failed.includes("Ver la corrida"));
}

// ---------------------------------------------------------------- 9. NodeSheet: empty, node tabs, ConfigPanel, chips and id
const sheetProps = {
  onAddPreviewToCanvas: noop, onAskQuo: noop, onRunUpToHere: noop, onViewRun: noop, onViewAllData: noop,
  configPanelProps: { columnNames: [], numericColumns: [], datasetInfo: null, onParamsChange: noop },
};
const vocabGraphNode = { id: "vocab", kind: "buildVocab", params: { column: "texto", min_freq: 2 }, position: { x: 0, y: 0 } };
const nodeModel: NodeSheetModel = { mode: "node", tab: "how", spec: vocabSpec, node: vocabGraphNode, labels };
{
  const none = render(h(NodeSheetView, { ...sheetProps, model: null }));
  assert.match(none, /<aside aria-label="Nodo seleccionado"/);
  assert.ok(none.includes("Ningún nodo seleccionado") && none.includes("Selecciona un paso en el lienzo"));

  const html = render(h(NodeSheetView, { ...sheetProps, model: nodeModel }));
  assert.match(html, /<aside aria-label="Nodo seleccionado"/);
  assert.match(html, /role="tablist" aria-label="Ficha del nodo"/);
  assert.ok(/aria-selected="true"[^>]*>Cómo funciona</.test(html), "Cómo funciona is the default tab");
  assert.ok(html.includes("Preparar"), "stage chip from the catalogue");
  assert.ok(html.includes("Estable"), "maturity pill with the D-224 definition as tooltip");
  assert.ok(html.includes(">vocab<"), "the node id in mono");
  assert.ok(html.includes("Preguntar a QUO sobre este nodo"));

  const panelClass = html.match(/<div class="([^"]*)"><div class="flex flex-col gap-4"><p /)?.[1] ?? "";
  assert.ok(panelClass.split(" ").includes("shrink-0") && !panelClass.split(" ").includes("min-h-0"), "the tab panel grows with its content instead of collapsing under the QUO button");
  const askButton = html.match(/<button[^>]*class="([^"]*)"[^>]*>Preguntar a QUO sobre este nodo/)?.[1] ?? "";
  assert.ok(askButton && !/\b(absolute|fixed|sticky)\b/.test(askButton), "the QUO button flows after the panel");
  assert.ok(html.indexOf("Preguntar a QUO sobre este nodo") > html.indexOf("Suele ir después de"), "the QUO button comes after the neighbour chips");

  const config = render(h(NodeSheetView, { ...sheetProps, model: { ...nodeModel, tab: "config" } }));
  assert.ok(config.includes(es.pipeline.config.nodeNames.buildVocabulary), "the existing ConfigPanel is mounted in Spanish");
  const englishConfig = render(h(NodeSheetView, { ...sheetProps, model: { ...nodeModel, tab: "config" } }), "en");
  assert.ok(englishConfig.includes(en.pipeline.config.nodeNames.buildVocabulary), "the existing ConfigPanel is mounted in English");

  const data = render(h(NodeSheetView, { ...sheetProps, model: { ...nodeModel, tab: "data", run: previewRun } }));
  assert.ok(data.includes("Ver todos los datos"));
}

// ---------------------------------------------------------------- 10. NodeSheet preview mode: no Configurar/Datos tabs
{
  const preview = render(h(NodeSheetView, { ...sheetProps, model: { mode: "preview", tab: "how", spec: vocabSpec, labels } }));
  assert.ok(preview.includes("Vista previa: este paso aún no está en el lienzo."));
  assert.ok(preview.includes("Añadir al lienzo"));
  assert.ok(!preview.includes('role="tablist"'), "no tabs while previewing");
  assert.ok(!preview.includes("Configurar") && !preview.includes(">Datos<"), "no Configurar or Datos");
}

console.log("pipeline-sheet: OK");
