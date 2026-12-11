import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider, type Locale } from "../../src/lib/i18n/index";
import { mockManifests, mockRunScenario } from "../../src/lib/pipeline/mocks";
import type { NodeError, RunManifest } from "../../src/lib/pipeline/contracts";
import { NodeErrorCard } from "../../src/components/pipeline/run/NodeErrorCard";
import { RepeatableCard } from "../../src/components/pipeline/run/RepeatableCard";
import { RunLogDrawer, RunProblemsList, formatLogTime, shouldFollowRunLog, type RunLogLine } from "../../src/components/pipeline/run/RunLogDrawer";
import { NodeProgressTable } from "../../src/components/pipeline/run/NodeProgressTable";

const h = React.createElement;
const noop = () => {};
const render = (child: React.ReactNode, locale: Locale = "es") => renderToStaticMarkup(h(LocaleProvider, { defaultLocale: locale, children: child }));
type Element = React.ReactElement<Record<string, unknown>>;
function inspect<P>(Component: (props: P) => React.ReactNode, props: P) {
  let tree: React.ReactNode;
  function Capture() { tree = Component(props); return tree; }
  render(h(Capture));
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
const click = (element: Element) => (element.props.onClick as () => void | Promise<void>)();
const error = mockRunScenario.find(event => event.error)?.error as NodeError;
assert.ok(error);
const errorProps = { nodeId: "embeddings", label: "Cargar embeddings", error, onFixAction: noop, onViewOnCanvas: noop, onAskQuoFix: noop };
const html = render(h(NodeErrorCard, errorProps));
for (const text of ['role="alert"', "«Cargar embeddings» no pudo terminar", "Qué pasó", error.message_es, "Cómo arreglarlo", "Elegir archivo…", "Ver en el lienzo", "Que lo arregle QUO", "<details", "Detalle técnico", "código: EMBEDDINGS_FILE_MISSING", "Copiar detalle técnico"]) assert.ok(html.includes(text), text);
for (const step of error.fix_steps_es) assert.ok(html.includes(step));
assert.match(html, /<ol/);
const english = render(h(NodeErrorCard, errorProps), "en");
assert.ok(english.includes(error.message_en));
for (const step of error.fix_steps_en) assert.ok(english.includes(step));
const detail = Array.from({ length: 400 }, (_, i) => `line ${i}: <script>engine</script>`).join("\n");
const long = render(h(NodeErrorCard, { ...errorProps, error: { ...error, detail } }));
assert.equal((long.match(/line \d+:/g) ?? []).length, 400);
assert.ok(long.includes("&lt;script&gt;engine&lt;/script&gt;"));
assert.match(long, /max-height:45vh/);
for (const code of ["FILE_NOT_FOUND", "VOCAB_FILE_MISSING", "REQUIRED_PARAM", "MISSING_COLUMN", "UNKNOWN_ALGORITHM", "ENGINE_CRASH"]) {
  const output = render(h(NodeErrorCard, { ...errorProps, error: { ...error, code } }));
  assert.equal(output.includes("Elegir archivo…"), code === "FILE_NOT_FOUND" || code.endsWith("_FILE_MISSING"));
  assert.equal(output.includes("Ir al campo"), ["REQUIRED_PARAM", "MISSING_COLUMN", "UNKNOWN_ALGORITHM"].includes(code));
}
const ok: RunManifest = { ...mockManifests.ok, draft: false, version: 4, graph_sha256: "a81c" + "0".repeat(57) + "07e", dataset: { ...mockManifests.ok.dataset!, filename: "reseñas.csv", sha256: "3f9a" + "0".repeat(57) + "c21", size: 50_000_000 } };
const repeat = (manifest: RunManifest) => render(h(RepeatableCard, { manifest, onRepeat: noop }));
const good = repeat(ok);
for (const text of ["Se puede repetir igual", "v4 · a81c…07e", "reseñas.csv · 3f9a…c21 · copiado", "Semilla", "Motor", `Quasar ${ok.app_version} · torch ${ok.torch_version}`, "Repetir corrida"]) assert.ok(good.includes(text), text);
assert.ok(!good.includes('aria-disabled="true"'));
assert.ok(repeat(mockManifests.withBeta).includes("Incluye 1 nodo Beta · sin nodos Demo"));
const demo = repeat(mockManifests.withDemo);
assert.ok(demo.includes("Con nodos Demo"));
for (const name of mockManifests.withDemo.demo_nodes) assert.ok(demo.includes(name));
assert.ok(!demo.includes('aria-disabled="true"'));
for (const [key, reason] of [["datasetChanged", "el dataset cambió"], ["datasetMissing", "el dataset ya no existe"]]) {
  const output = repeat(mockManifests[key]);
  for (const text of ["No se puede repetir igual", reason, mockManifests[key].dataset!.path, 'aria-disabled="true"', 'aria-describedby=']) assert.ok(output.includes(text), text);
  assert.ok(output.includes(mockManifests[key].dataset!.sha256));
}
assert.ok(repeat({ ...ok, draft: true }).includes("borrador · a81c…07e"));
assert.ok(repeat({ ...ok, dataset: { ...ok.dataset!, copied: false } }).includes("no copiado, 50 MB"));
assert.ok(!repeat({ ...ok, torch_version: undefined }).includes("torch undefined"));
// Capture the real rendered handlers in a React render context; no mocked hooks or inert action adapters.
let fixed = "", viewed = 0, asked = "", repeated = 0;
const actions = inspect(NodeErrorCard, { ...errorProps, onFixAction: code => { fixed = code; }, onViewOnCanvas: () => { viewed++; }, onAskQuoFix: text => { asked = text; } }).filter(element => element.type === "button");
await click(actions[0]); await click(actions[1]); await click(actions[2]);
assert.equal(fixed, error.code); assert.equal(viewed, 1);
assert.ok(asked.includes(error.message_es) && asked.includes(error.detail) && asked.includes(error.code));
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
let copied = "";
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard: { writeText: async (text: string) => { copied = text; } } } });
try { await click(actions[3]); assert.equal(copied, `${error.detail}\ncódigo: ${error.code}`); }
finally { if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator); else Reflect.deleteProperty(globalThis, "navigator"); }
for (const manifest of [ok, mockManifests.withDemo, mockManifests.datasetChanged, mockManifests.datasetMissing]) {
  const before = repeated;
  const button = inspect(RepeatableCard, { manifest, onRepeat: () => { repeated++; } }).find(element => element.type === "button")!;
  await click(button);
  assert.equal(repeated - before, !manifest.dataset || manifest.dataset.reproducible === "yes" ? 1 : 0);
}
// Task 2: true event times, status and engine detail; no invented percentages.
const logs: RunLogLine[] = [
  { seq: 1, t_ms: 2500, node_id: "source", label: "Cargar datos", status: "success", text: { es: "12 400 filas · sha256 3f9a…c21", en: "12,400 rows · sha256 3f9a…c21" } },
  { seq: 2, t_ms: 2610, node_id: "train", status: "running", progress: { current: 64, total: 100, unit: { es: "épocas", en: "epochs" } }, text: { es: "pérdida 0,4", en: "loss 0.4" } },
  { seq: 3, t_ms: 2700, node_id: "embeddings", status: "error", text: { es: "<script>fallo</script>", en: "<script>failure</script>" } },
];
const problems = [{ nodeId: "embeddings", label: "Cargar embeddings", error }];
const logProps = { logs, problems, collapsed: false, onToggle: noop, onViewOnCanvas: noop };
const drawer = render(h(RunLogDrawer, logProps));
for (const text of ['<section', 'aria-label="Registro de la corrida"', 'role="tablist"', 'role="tab"', 'aria-live="off"', "Registro", "Problemas", "00:02.5", "Cargar datos", "ok", "error", "64 %", "12 400 filas", "&lt;script&gt;fallo&lt;/script&gt;", "height:160px"]) assert.ok(drawer.includes(text), text);
assert.ok(render(h(RunLogDrawer, logProps), "en").includes("12,400 rows"));
assert.ok(!drawer.includes("<script>"));
// The store's existing plain LogLine has no historical status/progress: do not fabricate either.
const plain = render(h(RunLogDrawer, { ...logProps, logs: [{ seq: 9, t_ms: 1400, node_id: "raw-node", text: { es: "detalle original", en: "original detail" } }] }));
assert.ok(plain.includes("raw-node") && plain.includes("detalle original") && plain.includes("00:01.4"));
assert.ok(!plain.includes("64 %") && !plain.includes(">ok</span>") && !plain.includes(">error</span>"));
const collapsed = render(h(RunLogDrawer, { ...logProps, collapsed: true }));
assert.ok(collapsed.includes("Desplegar registro")); assert.ok(!collapsed.includes("00:02.5")); assert.ok(!collapsed.includes('role="tabpanel"'));
assert.equal(formatLogTime(2500), "00:02.5"); assert.equal(formatLogTime(65010), "01:05.0");
assert.equal(shouldFollowRunLog({ scrollTop: 10, scrollHeight: 1000, clientHeight: 160 }), false);
assert.equal(shouldFollowRunLog({ scrollTop: 839, scrollHeight: 1000, clientHeight: 160 }), true);
let toggled = 0, problemNode = "";
const drawerElements = inspect(RunLogDrawer, { ...logProps, onToggle: () => { toggled++; } });
await click(drawerElements.find(element => element.type === "button" && element.props["aria-expanded"] !== undefined)!); assert.equal(toggled, 1);
const problemRows = inspect(RunProblemsList, { problems, onViewOnCanvas: (id: string) => { problemNode = id; } });
assert.ok(render(h(RunProblemsList, { problems, onViewOnCanvas: noop })).includes(error.message_es));
await click(problemRows.find(element => element.type === "button")!); assert.equal(problemNode, "embeddings");
const nodes = { source: { status: "success" as const, durationMs: 2000 }, wait: { status: "waiting" as const }, queued: { status: "queued" as const }, embeddings: { status: "error" as const, durationMs: 500 }, train: { status: "running" as const } };
const manifest = { ...ok, nodes: [
  { node_id: "source", kind: "dataSource", label: "Cargar datos", status: "success" as const, duration_ms: 2000 },
  { node_id: "wait", kind: "model", label: "Esperar modelo", status: "waiting" as const },
  { node_id: "queued", kind: "model", label: "En cola", status: "queued" as const },
  { node_id: "embeddings", kind: "loadEmbeddings", label: "Cargar embeddings", status: "error" as const },
  { node_id: "train", kind: "model", label: "Entrenar", status: "running" as const },
] };
const tableProps = { manifest, nodes, totalMs: 4000, onSelectNode: noop };
const table = render(h(NodeProgressTable, tableProps));
for (const text of ['role="table"', "Progreso por nodo", "Cargar datos", "en espera", "en cola", "width:50%", "width:112px", "height:4px", 'tabindex="0"']) assert.ok(table.includes(text), text);
assert.equal((table.match(/role="row"/g) ?? []).length, 5);
const tableRows = table.match(/<div role="row"[\s\S]*?(?=<div role="row"|<\/section>)/g)!;
assert.ok(!tableRows[1].includes("data-duration-bar")); assert.ok(!tableRows[2].includes("data-duration-bar")); assert.ok(!tableRows[4].includes("data-duration-bar"));
assert.ok(tableRows[3].includes("#FCA5A5"));
assert.ok(!render(h(NodeProgressTable, { ...tableProps, totalMs: 0 })).includes("NaN"));
let selected = "";
const row = inspect(NodeProgressTable, { ...tableProps, onSelectNode: (id: string) => { selected = id; } }).find(element => element.props.role === "row")!;
await click(row); assert.equal(selected, "source"); selected = "";
let prevented = false;
(row.props.onKeyDown as (event: unknown) => void)({ key: " ", preventDefault: () => { prevented = true; } });
assert.equal(selected, "source"); assert.ok(prevented);
selected = "";
(row.props.onKeyDown as (event: unknown) => void)({ key: "Enter", preventDefault: noop }); assert.equal(selected, "source");
selected = "";
(row.props.onKeyDown as (event: unknown) => void)({ key: "ArrowDown", preventDefault: noop }); assert.equal(selected, "");
const noManifest = render(h(NodeProgressTable, { nodes: { source: { status: "running", label: "Nombre vivo" } }, totalMs: 1000, onSelectNode: noop }));
assert.ok(noManifest.includes("Nombre vivo") && !noManifest.includes("data-duration-bar"));
const manifestOnly = render(h(NodeProgressTable, { manifest, nodes: {}, totalMs: 4000, onSelectNode: noop }));
assert.ok(manifestOnly.includes("width:50%"));

// «Ver …» per row: only rows with output in this run get the button, and it opens the node without selecting the row.
assert.ok(!table.includes("data-node-view"), "without onViewNode the table has no view column");
const viewTable = render(h(NodeProgressTable, { ...tableProps, onViewNode: noop }));
assert.equal((viewTable.match(/data-node-view/g) ?? []).length, 1, "only the finished node can be viewed");
assert.ok(viewTable.includes('aria-label="Ver el contenido de «Cargar datos»"') && viewTable.includes("Ver datos — Cargar datos"));
let viewedNode = "", reselected = "";
const viewButton = inspect(NodeProgressTable, { ...tableProps, onSelectNode: (id: string) => { reselected = id; }, onViewNode: (id: string) => { viewedNode = id; } })
  .find(element => element.type === "button" && element.props["data-node-view"] !== undefined)!;
(viewButton.props.onClick as (event: unknown) => void)({ stopPropagation: noop });
assert.equal(viewedNode, "source"); assert.equal(reselected, "");
console.log("pipeline-run-parts: OK");
