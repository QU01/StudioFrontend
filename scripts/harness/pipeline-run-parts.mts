import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider, type Locale } from "../../src/lib/i18n/index";
import { mockManifests, mockRunScenario } from "../../src/lib/pipeline/mocks";
import type { NodeError, RunManifest } from "../../src/lib/pipeline/contracts";
import { NodeErrorCard } from "../../src/components/pipeline/run/NodeErrorCard";
import { RepeatableCard } from "../../src/components/pipeline/run/RepeatableCard";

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
console.log("pipeline-run-parts: OK");
