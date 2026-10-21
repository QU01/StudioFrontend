import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider } from "../../src/lib/i18n/index";
import { mockCatalog, mockTemplates } from "../../src/lib/pipeline/mocks";
import { createMockPipelineApi } from "../../src/lib/pipeline/api";
import { useAgentStream } from "../../src/stores/agentStream";
import { usePipelineStore } from "../../src/stores/pipeline";
import { HomeHero, submitHomePrompt } from "../../src/components/pipeline/home/HomeHero";
import { IntentChips, createBlankPipeline, handleBlankShortcut } from "../../src/components/pipeline/home/IntentChips";
import { TemplateCard } from "../../src/components/pipeline/home/TemplateCard";

const h = React.createElement;
const render = (child: React.ReactNode, locale: "es" | "en" = "es") => {
  Object.assign(usePipelineStore.getInitialState(), usePipelineStore.getState());
  return renderToStaticMarkup(h(LocaleProvider, { defaultLocale: locale, children: child }));
};
type Element = React.ReactElement<Record<string, unknown>>;
function inspect<P>(Component: (props: P) => React.ReactNode, props: P): Element[] {
  let tree: React.ReactNode;
  function Capture() { tree = Component(props); return tree; }
  render(h(Capture));
  const result: Element[] = [];
  function visit(node: React.ReactNode) {
    React.Children.forEach(node, child => {
      if (!React.isValidElement(child)) return;
      const el = child as Element; result.push(el); visit(el.props.children as React.ReactNode);
    });
  }
  visit(tree); return result;
}
const click = (el: Element) => (el.props.onClick as () => unknown)();
const pipelineBefore = { ...usePipelineStore.getState() };
const agentBefore = { ...useAgentStream.getState() };
try {
  const api = createMockPipelineApi(); usePipelineStore.getState().setApi(api);
  usePipelineStore.setState({ catalog: { status: "ready", data: mockCatalog } });
  const sent: string[] = [];
  useAgentStream.setState({ sendMessage: async text => { sent.push(text); return "sent"; } });
  let value = "";
  const hero = { value, onValueChange: (v: string) => { value = v; }, dataset: { filename: "frases.csv", rows: 120 } };
  let html = render(h(HomeHero, hero));
  for (const text of ["¿Qué quieres construir?", "Describe tu pipeline", "frases.csv · 120 filas", "Construir con QUO", 'aria-disabled="true"', "Escribe qué quieres conseguir", "width:720px;height:260px", "width:480px;height:180px", "max-width:720px", "font-size:20px", "font-weight:600"]) assert.ok(html.includes(text), text);
  assert.equal((html.match(/aria-hidden="true" data-orbit/g) ?? []).length, 2);
  assert.ok(render(h(HomeHero, { ...hero, dataset: null })).includes("Sin dataset activo"));
  const chips = inspect(IntentChips, { onIntent: hero.onValueChange });
  await click(chips.find(el => el.props["data-intent"] === "intentPredict")!);
  assert.equal(value, "Predecir una columna numérica"); assert.deepEqual(sent, []);
  await submitHomePrompt("  "); assert.deepEqual(sent, []);
  await submitHomePrompt("  Clasifica reseñas  ");
  assert.deepEqual(sent, ["Clasifica reseñas"]); assert.equal(usePipelineStore.getState().tab, "canvas");
  await createBlankPipeline(hero.dataset);
  assert.equal(usePipelineStore.getState().graph.nodes[0].kind, "dataSource");
  assert.equal(usePipelineStore.getState().graph.nodes[0].params.filename, "frases.csv");
  await createBlankPipeline(null); assert.deepEqual(usePipelineStore.getState().graph.nodes[0].params, {});
  let blanks = 0, prevented = 0;
  const key = { key: "n", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, repeat: false, target: null, preventDefault: () => { prevented++; } };
  handleBlankShortcut(key, false, () => { blanks++; }); assert.equal(blanks, 0);
  handleBlankShortcut(key, true, () => { blanks++; }); assert.equal(blanks, 1); assert.equal(prevented, 1);
  handleBlankShortcut({ ...key, target: { tagName: "TEXTAREA" } }, true, () => { blanks++; }); assert.equal(blanks, 1);
  const template = { ...mockTemplates[0], estimated_duration_s: 60, nodes: [...mockTemplates[0].nodes, { ...mockTemplates[0].nodes[0], id: "fifth" }] };
  const uses: boolean[] = [];
  const card = { template, catalog: { ...mockCatalog, nodes: mockCatalog.nodes.map(n => n.kind === "buildVocab" ? { ...n, maturity: "beta" as const } : n) }, onUse: (sample: boolean) => { uses.push(sample); } };
  html = render(h(TemplateCard, card));
  for (const text of ["Clasificar texto con red neuronal", "Texto", "Nueva", "Incluye nodos Beta", "5 nodos · ≈ 1 min", "Duración estimada con un dataset de ejemplo", "Pasos de la plantilla", "Necesitas:", "Usar con mis datos", "Ver con datos de ejemplo"]) assert.ok(html.includes(text), text);
  for (const el of inspect(TemplateCard, card).filter(el => el.type === "button")) await click(el);
  assert.deepEqual(uses, [false, true]);
  assert.ok(!render(h(TemplateCard, { ...card, template: { ...template, sample_dataset: undefined } })).includes("Ver con datos de ejemplo"));
  const demoCatalog = { ...mockCatalog, nodes: mockCatalog.nodes.map(n => ({ ...n, maturity: "demo" as const })) };
  assert.ok(render(h(TemplateCard, { ...card, catalog: demoCatalog })).includes("Incluye nodos Demo"));
  assert.ok(!render(h(TemplateCard, { ...card, catalog: { ...mockCatalog, nodes: mockCatalog.nodes.map(n => ({ ...n, maturity: "stable" as const })) } })).includes("Incluye nodos Beta"));
  assert.ok(render(h(TemplateCard, { ...card, template: { ...template, nodes: [...template.nodes, { ...template.nodes[0], id: "sixth" }] } })).includes("…"));
  assert.ok(render(h(HomeHero, hero), "en").includes("Build with QUO"));
  console.log("pipeline-home: OK");
} finally {
  usePipelineStore.setState(pipelineBefore, true); useAgentStream.setState(agentBefore, true);
}
