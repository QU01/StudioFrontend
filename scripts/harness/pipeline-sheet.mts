import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider } from "../../src/lib/i18n/index";
import type { Locale } from "../../src/lib/i18n/index";
import type { CatalogResponse, NodeSpec } from "../../src/lib/pipeline/contracts";
import { mockCatalog, mockManifests } from "../../src/lib/pipeline/mocks";
import { HowItWorksTab, outputFacts } from "../../src/components/pipeline/sheet/HowItWorksTab";
import { LiveMetricChartView } from "../../src/components/pipeline/run/LiveMetricChart";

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
  assert.ok(withRun.includes("texto") && withRun.includes("clase"));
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
  assert.ok(vocab.includes("Datos"), "the after chip uses the catalogue label");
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

console.log("pipeline-sheet: OK");
