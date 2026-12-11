// 11.5-31 (D-230, D-162, D-217): the four legacy pipeline modals/panels read their copy from the dictionaries
// (es and en differ, no unresolved key) and the data view can page a persisted run output.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider, type Locale } from "../../src/lib/i18n/index";
import { en } from "../../src/lib/i18n/en";
import { es } from "../../src/lib/i18n/es";
import type { NodeResult } from "../../src/lib/api";
import {
  DataPreviewModal, NodeResultNotice, OUTPUT_PAGE_SIZE, OutputView, loadOutputPage, type DataPreviewSource,
} from "../../src/components/pipeline/DataPreviewModal";
import { AutoMLPanel, AutoMLResults } from "../../src/components/pipeline/AutoMLPanel";
import { CustomPythonEditorModal } from "../../src/components/pipeline/CustomPythonEditorModal";
import { InverseDesignConfigModal } from "../../src/components/pipeline/InverseDesignConfigModal";
import { IO_PORT_COLORS, type IOContract } from "../../src/components/pipeline/nodeTypes";
import { CadNodeView, type CadNodeContent } from "../../src/components/pipeline/run/CadNodeView";
import { nodeHasOutput } from "../../src/lib/pipeline/nodeView";

const h = React.createElement;
const noop = () => {};
const render = (child: React.ReactNode, locale: Locale) =>
  renderToStaticMarkup(h(LocaleProvider, { defaultLocale: locale, children: child }));
type Element = React.ReactElement<Record<string, unknown>>;
function inspect<P>(Component: (props: P) => React.ReactNode, props: P, locale: Locale = "es") {
  let tree: React.ReactNode;
  function Capture() { tree = Component(props); return tree; }
  render(h(Capture), locale);
  const elements: Element[] = [];
  function visit(node: React.ReactNode) {
    React.Children.forEach(node, child => {
      if (!React.isValidElement(child)) return;
      const element = child as Element;
      elements.push(element);
      visit(element.props.children as React.ReactNode);
    });
  }
  visit(tree);
  return elements;
}
const textOf = (node: React.ReactNode): string => {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  return textOf((node as Element).props.children as React.ReactNode);
};

/** Both locales must resolve every key and read differently; hostile cell/column text must come out escaped. */
function bothLocales(name: string, make: () => React.ReactNode, spanish: string, english: string) {
  const esHtml = render(make(), "es");
  const enHtml = render(make(), "en");
  assert.ok(esHtml.includes(spanish), `${name}: Spanish copy «${spanish}»`);
  assert.ok(enHtml.includes(english), `${name}: English copy «${english}»`);
  assert.notEqual(esHtml, enHtml, `${name}: locale changes the markup`);
  for (const html of [esHtml, enHtml]) {
    assert.ok(!html.includes("pipeline.modals."), `${name}: all keys resolve`);
    assert.ok(!html.includes("<script>cell"), `${name}: cell text is escaped`);
  }
  return { esHtml, enHtml };
}

// ---- DataPreviewModal ------------------------------------------------------------------------------------
const tableResult: NodeResult = {
  status: "success", rows: 12345, cols: 2, columns: ["alpha", "<script>cell</script>"],
  preview: [{ alpha: 1, "<script>cell</script>": "x" }, { alpha: null, "<script>cell</script>": "y" }],
};
bothLocales("data table", () => h(DataPreviewModal, { nodeKind: "dataSource", result: tableResult, onClose: noop }),
  "12.345 filas", "12,345 rows");

const splitResult: NodeResult = { ...tableResult, train_rows: 80, test_rows: 20, test_preview: [{ alpha: 9 }] };
// trainTestSplit is a model kind, so its train/test cards (not the legacy tab strip) are what the user sees.
bothLocales("split cards", () => h(DataPreviewModal, { nodeKind: "trainTestSplit", result: splitResult, onClose: noop }),
  "Filas de entrenamiento", "Train rows");

const modelResult: NodeResult = {
  status: "success",
  metrics: { task: "classification", accuracy: 0.9, f1: 0.8, target: "y", algorithm: "random_forest" },
  train_rows: 80, test_rows: 20,
};
bothLocales("model metrics", () => h(DataPreviewModal, { nodeKind: "trainModel", result: modelResult, onClose: noop }),
  "Exactitud", "Accuracy");
bothLocales("neural actions", () => h(DataPreviewModal, { nodeKind: "trainNeuralNetwork", result: modelResult, onClose: noop }),
  "Exportar modelo ONNX", "Export ONNX model");

bothLocales("error state", () => h(DataPreviewModal, { nodeKind: "dataSource", result: { status: "error" }, onClose: noop }),
  "Se produjo un error.", "An error occurred.");

const closeEs = render(h(DataPreviewModal, { nodeKind: "dataSource", result: tableResult, onClose: noop }), "es");
assert.ok(closeEs.includes('aria-label="Cerrar"'), "close button is named");

// ---- DataPreviewModal: persisted run source (D-217) -----------------------------------------------------
const source: DataPreviewSource = { runId: "run_0123456789ab", nodeId: "source", port: "out" };
const calls: unknown[][] = [];
const fakeApi = {
  async getNodeOutput(...args: unknown[]) {
    calls.push(args);
    const offset = Number(args[3] ?? 0);
    return { columns: ["id", "name"], rows: [[offset + 1, "<script>cell</script>"]], total: 250 };
  },
  async getNodeResult() { return { status: "success" as const }; },
};
assert.equal(OUTPUT_PAGE_SIZE, 100);
const firstPage = await loadOutputPage(fakeApi, source, 0);
assert.deepEqual(calls[0], ["run_0123456789ab", "source", "out", 0, 100]);
assert.equal(firstPage.total, 250);
await loadOutputPage(fakeApi, { runId: "r", nodeId: "n" }, 200);
assert.deepEqual(calls[1], ["r", "n", undefined, 200, 100], "port is optional");

const ready = { kind: "ready" as const, page: firstPage, offset: 0 };
const { esHtml: pageEs, enHtml: pageEn } = bothLocales("output page",
  () => h(OutputView, { view: ready, onPrev: noop, onNext: noop }), "Filas 1–1 de 250", "Rows 1–1 of 250");
assert.ok(pageEs.includes("&lt;script&gt;cell"), "page cell is escaped");
assert.ok(pageEn.includes("Next"), "next control present");

let nextClicks = 0, prevClicks = 0;
const next = inspect(OutputView, { view: ready, onPrev: () => { prevClicks++; }, onNext: () => { nextClicks++; } })
  .filter(e => e.type === "button");
assert.equal(next.length, 2, "previous and next controls");
assert.equal(next[0].props.disabled, true, "no previous page on the first page");
assert.equal(next[1].props.disabled, false, "next page exists");
(next[1].props.onClick as () => void)();
assert.equal(nextClicks, 1);
assert.equal(prevClicks, 0);

const lastView = { kind: "ready" as const, page: { columns: ["id"], rows: [[201]], total: 201 }, offset: 200 };
const last = inspect(OutputView, { view: lastView, onPrev: noop, onNext: noop }).filter(e => e.type === "button");
assert.equal(last[0].props.disabled, false);
assert.equal(last[1].props.disabled, true, "no next page at the end");

bothLocales("output loading", () => h(OutputView, { view: { kind: "loading" }, onPrev: noop, onNext: noop }),
  "Cargando datos…", "Loading data…");
bothLocales("output error", () => h(OutputView, { view: { kind: "error", message: "boom" }, onPrev: noop, onNext: noop }),
  "No se pudo cargar la salida: boom", "Could not load the output: boom");
bothLocales("output empty", () => h(OutputView, { view: { kind: "ready", page: { columns: [], rows: [], total: 0 }, offset: 0 }, onPrev: noop, onNext: noop }),
  "No hay filas que mostrar.", "No rows to display.");

// With a source the modal shows the run output section (loading until the first page lands) and keeps the old
// behaviour without one.
const withSource = bothLocales("modal with source",
  () => h(DataPreviewModal, { nodeKind: "dataSource", result: { status: "success" }, onClose: noop, source, api: fakeApi }),
  "Cargando datos…", "Loading data…");
assert.ok(withSource.esHtml.includes("Salida de la corrida"), "run output heading");
assert.ok(!render(h(DataPreviewModal, { nodeKind: "dataSource", result: tableResult, onClose: noop }), "es").includes("Cargando datos"),
  "no source, no run output section");

// The chart, metrics and other extras of a node come from the persisted run: the modal says so while they load, why
// they are missing, and never leaves a chart node silently empty.
bothLocales("result loading", () => h(NodeResultNotice, { state: { kind: "loading" }, expectsChart: true }),
  "Cargando el resultado del nodo…", "Loading the node result…");
bothLocales("result error", () => h(NodeResultNotice, { state: { kind: "error", message: "boom" }, expectsChart: true }),
  "No se pudo cargar el resultado del nodo: boom", "Could not load the node result: boom");
bothLocales("result without chart", () => h(NodeResultNotice, { state: { kind: "ready", result: { status: "success" } }, expectsChart: true }),
  "Este nodo no guardó un gráfico en esta corrida.", "This node did not save a chart in this run.");
assert.equal(render(h(NodeResultNotice, { state: { kind: "ready", result: { status: "success" } }, expectsChart: false }), "es"), "",
  "a model node without a chart needs no notice");
assert.equal(render(h(NodeResultNotice, { state: { kind: "ready", result: { status: "success", chart: { chart_type: "bar", traces: [], layout: {} } } }, expectsChart: true }), "es"), "",
  "a chart node with its chart needs no notice");
bothLocales("visualize node with a source loads its result",
  () => h(DataPreviewModal, { nodeKind: "visualizeOutput", result: { status: "success" }, onClose: noop, source, api: fakeApi }),
  "Cargando el resultado del nodo…", "Loading the node result…");
const chartResult: NodeResult = { status: "success", chart: { chart_type: "scatter", traces: [], layout: { xaxis: {}, yaxis: {} } } };
// El nodo de visualización: pestañas Gráfico/Tabla y panel de opciones (sólo lectura sin nodo editable).
const { esHtml: vizEs, enHtml: vizEn } = bothLocales("visualize node with its chart",
  () => h(DataPreviewModal, { nodeKind: "visualizeOutput", result: chartResult, onClose: noop }),
  "Opciones del gráfico", "Chart options");
for (const [html, copy] of [[vizEs, ["Gráfico", "Tabla", "Título", "Leyenda", "Escala logarítmica en X", "Sólo lectura"]],
  [vizEn, ["Chart", "Table", "Title", "Legend", "Logarithmic X scale", "Read-only"]]] as const) {
  for (const text of copy) assert.ok(html.includes(text), `visualize modal shows «${text}»`);
}
assert.ok(!render(h(DataPreviewModal, { nodeKind: "dataSource", result: { status: "success" }, onClose: noop, source, api: fakeApi }), "es").includes("Cargando el resultado"),
  "a table node asks for no extras");

// ---- AutoMLPanel -----------------------------------------------------------------------------------------
bothLocales("automl", () => h(AutoMLPanel, { isOpen: true, onClose: noop, columnNames: ["a", "b"] }),
  "Búsqueda AutoML", "AutoML search");
bothLocales("automl without dataset", () => h(AutoMLPanel, { isOpen: true, onClose: noop, columnNames: [] }),
  "Sin datos cargados", "No dataset loaded");
assert.equal(render(h(AutoMLPanel, { isOpen: false, onClose: noop, columnNames: ["a"] }), "es"), "", "closed panel renders nothing");

const automl = {
  best_estimator: "lgbm", best_config: {}, best_loss: 0.1, metric: "accuracy", task: "classification",
  models_tried: [{ model: "rf", metric_value: 0.8, duration: 1 }, { model: "lgbm", metric_value: 0.9, duration: 2 }, { model: "knn", metric_value: null, duration: null }],
};
const results = bothLocales("automl results", () => h(AutoMLResults, { result: automl }), "Modelos probados", "Models tried");
const flat = results.enHtml.replace(/<[^>]*>/g, "");
assert.ok(flat.indexOf("lgbm0.9000") >= 0 && flat.indexOf("lgbm0.9000") < flat.indexOf("rf0.8000") && flat.indexOf("rf0.8000") < flat.indexOf("knn—"),
  "models are listed best first, missing scores last");

// ---- CustomPythonEditorModal -----------------------------------------------------------------------------
const contract: IOContract = {
  inputs: [{ name: "df", type: "DataFrame" }, { name: "model", type: "TorchModel" }],
  outputs: [{ name: "result", type: "DataFrame" }],
};
const python = bothLocales("custom python", () => h(CustomPythonEditorModal, {
  nodeLabel: "<script>cell</script>", code: "outputs = {}", ioContract: contract, timeout: 30, onSave: noop, onClose: noop,
}), "Editor de Python personalizado", "Custom Python editor");
for (const html of [python.esHtml, python.enHtml]) {
  assert.ok(html.includes(IO_PORT_COLORS.DataFrame), "port dot colour comes from IO_PORT_COLORS");
}
assert.ok(python.esHtml.includes("Guardar y cerrar") && python.enHtml.includes("Save &amp; close"), "save action");
assert.ok(python.esHtml.includes("Prueba de ejecución") && python.enHtml.includes("Test run"), "run action");
assert.ok(python.esHtml.includes("Aún no hay salida") && python.enHtml.includes("No output yet"), "empty log");
const customSource = readFileSync(new URL("../../src/components/pipeline/CustomPythonEditorModal.tsx", import.meta.url), "utf8");
assert.ok(customSource.includes('pipelineWsUrl("/api/pipeline/run-node/ws")'), "the run protocol and its endpoint do not change");
assert.ok(!/#[0-9a-fA-F]{3,8}/.test(customSource), "no local hex colours");

// ---- InverseDesignConfigModal ----------------------------------------------------------------------------
const inverse = bothLocales("inverse design", () => h(InverseDesignConfigModal, {
  isOpen: true, onClose: noop, onConfirm: noop, initialParams: {}, availableColumns: ["x", "y", "<script>cell</script>"],
}), "Configuración de diseño inverso", "Inverse design configuration");
assert.ok(inverse.esHtml.includes("Objetivos de salida") && inverse.enHtml.includes("Output targets"), "targets section");
assert.ok(inverse.esHtml.includes("Guardar configuración") && inverse.enHtml.includes("Save configuration"), "save action");
bothLocales("inverse design without columns", () => h(InverseDesignConfigModal, {
  isOpen: true, onClose: noop, onConfirm: noop, initialParams: {}, availableColumns: [],
}), "No hay columnas numéricas como objetivo.", "No numeric columns available to target.");
assert.equal(render(h(InverseDesignConfigModal, { isOpen: false, onClose: noop, onConfirm: noop, initialParams: {}, availableColumns: [] }), "es"), "", "closed modal renders nothing");

// ---- copy parity -----------------------------------------------------------------------------------------
function leaves(value: unknown, path: string): Record<string, string> {
  if (typeof value === "string") { assert.ok(value.trim(), `${path} must not be empty`); return { [path]: value }; }
  assert.ok(value && typeof value === "object", `${path} must contain copy`);
  return Object.assign({}, ...Object.entries(value).map(([key, child]) => leaves(child, `${path}.${key}`)));
}
// ---- «Ver gráfico» and «Ver 3D» show only their content; other nodes keep the run's output table ------------
{
  const run: DataPreviewSource = { runId: "run_0123456789ab", nodeId: "viz" };
  const modal = (nodeKind: string) => render(h(DataPreviewModal, { nodeKind, result: { status: "success" }, onClose: noop, source: run, api: fakeApi } as never), "es");
  assert.ok(modal("dataSource").includes("Salida de la corrida"), "a data node shows the run's table");
  assert.ok(!modal("visualizeOutput").includes("Salida de la corrida"), "a chart node shows only the chart");
  assert.ok(!modal("cadGeometry").includes("Salida de la corrida"), "a CAD node shows only the part and its files");

  const cad: CadNodeContent = {
    invocation_id: "abc12345ffff", generator_ref: "impeller@1.2", params: { blades: 7, tip_diameter_mm: 120 },
    artifacts: [
      { kind: "stl", path: "C:\\runs\\pipeline\\c\\abc\\part.stl", sha256: null, size_bytes: 4_400_000 },
      { kind: "step", path: "/runs/pipeline/c/abc/part.step", sha256: null, size_bytes: 1_900_000 },
    ],
  };
  const { esHtml, enHtml } = bothLocales("cad node view", () => h(CadNodeView, { data: cad, runId: "run_0123456789ab", nodeId: "c" }),
    "Descargar STEP", "Download STEP");
  assert.ok(esHtml.indexOf("Descargar STEP") < esHtml.indexOf("Descargar STL"), "the STEP comes first");
  for (const text of ["Archivos", "Parámetros de entrada", "blades", "impeller@1.2 · abc12345", "4,2 MB"]) assert.ok(esHtml.includes(text), text);
  assert.ok(enHtml.includes("Input parameters"));
  assert.ok(!esHtml.includes("no hay vista 3D"), "with an STL the viewer is mounted");
  const noStl = render(h(CadNodeView, { data: { ...cad, artifacts: [cad.artifacts![1]] }, runId: "r", nodeId: "c" }), "es");
  assert.ok(noStl.includes("no hay vista 3D") && noStl.includes("Descargar STEP"));
  assert.ok(nodeHasOutput("cached") && nodeHasOutput("success") && !nodeHasOutput("skipped") && !nodeHasOutput(undefined));
}

const english = leaves((en.pipeline as Record<string, unknown>).modals, "pipeline.modals");
const spanish = leaves((es.pipeline as Record<string, unknown>).modals, "pipeline.modals");
assert.deepEqual(Object.keys(spanish).sort(), Object.keys(english).sort(), "modals keys match in both locales");

console.log("pipeline-modals-i18n: OK");
