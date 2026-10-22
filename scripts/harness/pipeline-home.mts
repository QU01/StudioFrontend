import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider } from "../../src/lib/i18n/index";
import { mockCatalog, mockTemplates, mockManifests } from "../../src/lib/pipeline/mocks";
import { createMockPipelineApi } from "../../src/lib/pipeline/api";
import { useAgentStream } from "../../src/stores/agentStream";
import { usePipelineStore } from "../../src/stores/pipeline";
import { HomeHero, submitHomePrompt } from "../../src/components/pipeline/home/HomeHero";
import { IntentChips, createBlankPipeline, handleBlankShortcut } from "../../src/components/pipeline/home/IntentChips";
import { TemplateCard } from "../../src/components/pipeline/home/TemplateCard";
import { PipelineList, pipelineWho } from "../../src/components/pipeline/home/PipelineList";
import { PipelinesHomeView, createHomeActions, loadHomeResources, confirmHomeReplacement } from "../../src/components/pipeline/home/PipelinesHome";
import type { PipelineListItem, TemplateSpec } from "../../src/lib/pipeline/contracts";

const h = React.createElement;
const render = (child: React.ReactNode, locale: "es" | "en" = "es") => {
  Object.assign(usePipelineStore.getInitialState(), usePipelineStore.getState());
  Object.assign(useAgentStream.getInitialState(), useAgentStream.getState());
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
  assert.equal(usePipelineStore.getState().graph.nodes[0].params.dataset, "active");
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
  assert.ok(!html.includes("data-quo-dots") && !html.includes('aria-busy="true"'));
  useAgentStream.setState({ isStreaming: true });
  const busyHero = { ...hero, value: "Clasifica reseñas" };
  html = render(h(HomeHero, busyHero));
  for (const text of ['aria-busy="true"', "data-quo-dots", "Construyendo con QUO", "prefers-reduced-motion"]) assert.ok(html.includes(text), text);
  assert.match(html, /<button[^>]*disabled[^>]*aria-busy="true"|<button[^>]*aria-busy="true"[^>]*disabled/);
  assert.ok(!html.includes("Construir con QUO"));
  assert.ok(render(h(HomeHero, busyHero), "en").includes("Building with QUO"));
  useAgentStream.setState({ isStreaming: false });
  html = render(h(HomeHero, busyHero));
  assert.ok(html.includes("Construir con QUO") && !html.includes("data-quo-dots"));
  const now = Date.parse("2026-10-21T20:00:00Z");
  const items: PipelineListItem[] = ["success", "error", "running", "interrupted", "none"].map((status, index) => ({
    doc_id: `doc${index}`, name: `Pipeline ${index}`, version: 4, updated_at: new Date(now - (index + 2) * 3600000).toISOString(), last_origins: ["usuario", "quo"],
    ...(status === "none" ? {} : { last_run: { run_id: `run${index}`, status: status as "success", failed_node: "X", duration_ms: 60000, con_nodos_demo: index === 0 } }),
  }));
  const legacy = [{ remote_id: 12, name: "<img src=x onerror=alert(1)>", updated_at: new Date(now - 3600000).toISOString() }];
  const opened: string[] = [];
  const list = { items: [...items].reverse(), status: "ready" as const, now, legacyItems: legacy, onOpen: (id: string) => { opened.push(id); }, onOpenLegacy: (item: typeof legacy[number]) => { opened.push(`legacy:${item.remote_id}`); }, onRetry: () => { opened.push("retry"); } };
  html = render(h(PipelineList, list));
  for (const text of ["<table", "Nombre", "Proyecto", "Última corrida", "Versión", "Editado", "Sin proyecto", "Correcta · 1 min", "Falló en «X»", "En curso", "Interrumpida", "Sin ejecutar", "Demo", "hace 2 h · tú y QUO", "Sin importar", "min-width:680px"]) assert.ok(html.includes(text), text);
  assert.ok(html.indexOf("legacy:12") < html.indexOf("doc0"));
  assert.ok(html.indexOf("doc0") < html.indexOf("doc1"));
  assert.ok(!html.includes("<img src=x"));
  for (const el of inspect(PipelineList, list).filter(el => el.type === "button")) await click(el);
  assert.deepEqual(opened, ["legacy:12", ...items.map(item => item.doc_id)]);
  assert.ok(render(h(PipelineList, { ...list, items: [], legacyItems: [] })).includes("Aún no tienes pipelines guardados"));
  assert.equal((render(h(PipelineList, { ...list, status: "loading" })).match(/data-skeleton="pipeline-row"/g) ?? []).length, 5);
  assert.ok(render(h(PipelineList, { ...list, status: "error" })).includes("Reintentar"));
  await click(inspect(PipelineList, { ...list, status: "error" as const }).find(el => el.type === "button")!); assert.equal(opened.at(-1), "retry");
  assert.equal(pipelineWho(["mcp:solo"], key => key), "solo");
  assert.equal(pipelineWho(["quo"], key => key), "pipeline.gallery.whoQuo");
  assert.equal(pipelineWho(["usuario", "usuario"], key => key), "pipeline.gallery.whoYou");
  assert.equal(pipelineWho(["usuario", "quo", "mcp:one", "mcp:two", "usuario", "mcp:old"], (key, vars) => `${key}:${vars?.agent}`), "pipeline.gallery.whoMany:one, two");
  const resources = await loadHomeResources(api);
  assert.equal(resources.gallery.status, "ready"); assert.equal(resources.list.status, "ready");
  const demoResources = await loadHomeResources({ ...api, listDocuments: async () => [items[0]], getRun: async () => ({ ...Object.values(mockManifests)[0], demo_nodes: ["Physics demo"] }) });
  assert.deepEqual(demoResources.list.items?.[0].demo_nodes, ["Physics demo"]);
  assert.ok(render(h(PipelineList, { ...list, items: demoResources.list.items })).includes("Physics demo"));
  assert.ok(!html.includes("Demo ()"));
  const failed = await loadHomeResources({ ...api, listGallery: async () => { throw Error("offline"); }, listDocuments: async () => { throw Error("offline"); }, getActiveDataset: async () => { throw Error("offline"); } });
  assert.equal(failed.gallery.status, "error"); assert.equal(failed.list.status, "error"); assert.equal(failed.dataset.status, "error");
  let pending: (() => Promise<unknown>) | null = null, notices = 0, instances = 0;
  const realInstantiate = api.instantiateTemplate;
  api.instantiateTemplate = async (...args) => { instances++; return realInstantiate(...args); };
  const actions = createHomeActions({ dataset: () => hero.dataset, confirm: action => { pending = action; }, noDataset: () => { notices++; } });
  await usePipelineStore.getState().createDocument();
  usePipelineStore.setState({ save: { state: "saved", version: 1 } });
  await actions.useTemplate(template, true); assert.equal(instances, 1); assert.equal(usePipelineStore.getState().tab, "canvas");
  usePipelineStore.setState({ save: { state: "dirty", version: 1 } });
  await actions.useTemplate(template, false); assert.equal(instances, 1); assert.ok(pending);
  await (pending as unknown as () => Promise<unknown>)(); assert.equal(instances, 2);
  const noDataActions = createHomeActions({ dataset: () => null, confirm: action => { pending = action; }, noDataset: () => { notices++; } });
  await noDataActions.useTemplate(template, false); assert.equal(notices, 1); assert.equal(instances, 2);
  pending = null; await actions.blank(); assert.ok(pending); // blank uses the same replacement guard
  usePipelineStore.setState({ save: { state: "saved", version: 1 } });
  await usePipelineStore.getState().saveVersion();
  const savedId = usePipelineStore.getState().doc!.doc_id;
  await assert.rejects(actions.open(items[0].doc_id));
  await actions.open(savedId); assert.equal(usePipelineStore.getState().pendingOpen?.docId, savedId);
  const realSave = api.saveVersion;
  let replaced = 0;
  api.saveVersion = async () => { throw Error("offline"); };
  usePipelineStore.setState({ save: { state: "dirty", version: 1 } });
  assert.equal(await confirmHomeReplacement(async () => { replaced++; }, true), false); assert.equal(replaced, 0);
  api.saveVersion = realSave;
  assert.equal(await confirmHomeReplacement(async () => { replaced++; }, false), true); assert.equal(replaced, 1);
  assert.equal(await confirmHomeReplacement(async () => { replaced++; }, true), true); assert.equal(replaced, 2);
  let filter = "all", retries = 0, used: TemplateSpec | undefined;
  const view = { value: "", onValueChange: hero.onValueChange, dataset: hero.dataset, gallery: resources.gallery, list: resources.list,
    filter, onFilter: (next: string) => { filter = next; }, onRetryGallery: () => { retries++; }, onRetryList: list.onRetry,
    onUse: (item: TemplateSpec) => { used = item; }, onBlank: () => { blanks++; }, onOpen: list.onOpen, legacyItems: legacy, onOpenLegacy: list.onOpenLegacy, noDataset: false };
  html = render(h(PipelinesHomeView, view));
  for (const text of ["Tus pipelines", "Filtrar plantillas", 'aria-pressed="true"', "Todas", "Texto", "Tablas", "Física", "repeat(auto-fill, minmax(340px, 1fr))", "padding:64px 32px 48px"]) assert.ok(html.includes(text), text);
  assert.ok(render(h(PipelinesHomeView, { ...view, filter: "physics" })).includes("No hay plantillas de Física todavía."));
  assert.equal((render(h(PipelinesHomeView, { ...view, gallery: { status: "loading" } })).match(/data-skeleton="template"/g) ?? []).length, 3);
  assert.ok(render(h(PipelinesHomeView, { ...view, gallery: { status: "error" } })).includes("No se pudieron cargar las plantillas"));
  assert.ok(render(h(PipelinesHomeView, { ...view, noDataset: true })).includes("No hay un dataset activo."));
  const viewElements = inspect(PipelinesHomeView, view);
  const segment = viewElements.find(el => typeof el.props.onChange === "function" && el.props.ariaLabel === "Filtrar plantillas")!;
  (segment.props.onChange as (id: string) => void)("text"); assert.equal(filter, "text");
  const templateEl = viewElements.find(el => el.type === TemplateCard)!;
  (templateEl.props.onUse as (sample: boolean) => void)(true); assert.equal(used?.id, mockTemplates[0].id);
  console.log("pipeline-home: OK");
} finally {
  usePipelineStore.setState(pipelineBefore, true); useAgentStream.setState(agentBefore, true);
}
