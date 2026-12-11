import assert from "node:assert/strict";
import React from "react";
import { createRequire } from "node:module";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider } from "../../src/lib/i18n/index";
import { createMockPipelineApi } from "../../src/lib/pipeline/api";
import { createPipelineStore } from "../../src/stores/pipeline";
import { mockCatalog } from "../../src/lib/pipeline/mocks";

const require = createRequire(import.meta.url);
require.extensions[".css"] = () => {};
const moduleView = require("../../src/components/pipeline/PipelineView") as typeof import("../../src/components/pipeline/PipelineView");
const { PipelineView, startPipelineModule } = moduleView;
const { usePipelineStore } = require("../../src/stores/pipeline") as typeof import("../../src/stores/pipeline");
const h = React.createElement;
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => null } });
const render = () => renderToStaticMarkup(h(LocaleProvider, { defaultLocale: "es", children: h(PipelineView, { activeView: "pipeline" }) }));
const seed = (store: ReturnType<typeof createPipelineStore>) => {
  Object.assign(usePipelineStore.getInitialState(), store.getState());
  usePipelineStore.setState(store.getState());
};

// Startup uses the same initializer as the mounted effect; SSR gets its injected store state.
assert.equal(typeof startPipelineModule, "function", "module exposes its real startup lifecycle");
const api = createMockPipelineApi();
const getActive = api.getActiveDocument;
api.getActiveDocument = async () => null;
const store = createPipelineStore(api);
const lifecycle = startPipelineModule({ api, store, listLegacy: async () => [] });
await lifecycle.ready;
api.getActiveDocument = getActive;
assert.equal(store.getState().tab, "templates");
seed(store);
let html = render();
for (const text of ["PIPELINES", "Lienzo", "Corridas", "Versiones", "Plantillas"]) assert.ok(html.includes(text), text);
assert.ok(html.includes("data-pipeline-tab=\"templates\""));
// jsdom/SSR compute no layout: this pins the structure that makes the home scroll (a bounded flex child that owns the overflow).
const tabClass = (markup: string, tabName: string) => markup.match(new RegExp(`<div class="([^"]*)" data-pipeline-tab="${tabName}"`))?.[1].split(" ") ?? [];
for (const cls of ["min-h-0", "flex-1", "overflow-y-auto"]) assert.ok(tabClass(html, "templates").includes(cls), `templates home scrolls inside its bounded tab container (${cls})`);

const doc = await store.getState().createDocument({ name: "Integration", graph: { nodes: [], edges: [] } });
await store.getState().loadCatalog();
store.getState().setTab("canvas");
seed(store);
html = render();
assert.ok(html.includes("data-canvas-tab"));
assert.ok(html.includes("Añadir pasos"));
assert.ok(html.includes("Ningún nodo seleccionado"));
const revision = store.getState().revision;
const graph = store.getState().graph;
store.getState().setTab("versions");
store.getState().setTab("canvas");
assert.equal(store.getState().graph, graph);
assert.equal(store.getState().revision, revision);
const other = await api.createDocument({ name: "Other", activate: false });
store.getState().requestOpen("canvas", other.doc_id);
await lifecycle.consumePending();
assert.equal(store.getState().doc?.doc_id, other.doc_id);
assert.equal(store.getState().tab, "canvas");
assert.equal(store.getState().pendingOpen, null);
await store.getState().openDocument(doc.doc_id);
await api.simulateQuoOps(doc.doc_id, [{ op: "add_node", op_id: "quo-add", node: { id: "from-quo", kind: mockCatalog.nodes[0].kind, params: {}, position: { x: 0, y: 0 } } }], "turn");
assert.ok(store.getState().graph.nodes.some(node => node.id === "from-quo"), "document channel updates the shared canvas");
lifecycle.dispose();

let installed = 0, syncs = 0, stopped = 0;
const { createHttpPipelineApi } = require("../../src/lib/pipeline/http") as typeof import("../../src/lib/pipeline/http");
const requests: string[] = [];
const http = createHttpPipelineApi({ fetchImpl: async url => {
  requests.push(String(url));
  return Response.json(String(url).endsWith("/catalog") ? mockCatalog : other);
} });
const realStore = createPipelineStore();
const real = startPipelineModule({ store: realStore, createApi: () => http, installApi: candidate => { assert.equal(candidate, http); installed++; }, startSync: candidate => { assert.equal(candidate, http); syncs++; return () => { stopped++; }; }, listLegacy: async () => [] });
await real.ready;
assert.equal(installed, 1);
assert.equal(syncs, 1);
assert.equal(realStore.getState().api, http);
assert.ok(requests.some(url => url.endsWith("/documents/active")));
assert.ok(requests.some(url => url.endsWith("/catalog")));
real.dispose();
assert.equal(stopped, 1);

let imported = 0;
const legacy = { id: 3, name: "Legacy", nodes: [], edges: [], project: null };
const migration = startPipelineModule({ api, store, listLegacy: async () => [legacy], importLegacy: async (_api, item) => { imported++; assert.equal(item, legacy); return other; } });
await migration.ready;
await migration.openLegacy(legacy);
assert.equal(imported, 1);
assert.equal(store.getState().doc?.doc_id, other.doc_id);
assert.equal(store.getState().tab, "canvas");
migration.dispose();

// Header and keyboard share actions; the source graph and revision are the only editable state.
assert.equal(typeof moduleView.createPipelineActions, "function", "module exposes the actions used by its header and keyboard");
const actionApi = createMockPipelineApi();
const actionStore = createPipelineStore(actionApi);
await actionStore.getState().createDocument({ name: "Keyboard", graph: { nodes: [], edges: [] } });
await actionStore.getState().loadCatalog();
let problems = 0;
const actions = moduleView.createPipelineActions(actionStore, () => { problems++; });
const sourceNode = { id: "source", kind: "dataSource", label: "At event time", params: {}, position: { x: 0, y: 0 } };
await actionStore.getState().applyUserOps([{ op: "add_node", op_id: "add", node: sourceNode }], "Add");
const key = (value: string, shiftKey = false) => ({ key: value, ctrlKey: true, metaKey: false, shiftKey, altKey: false, defaultPrevented: false, prevented: false, preventDefault() { this.prevented = true; } });
assert.equal(moduleView.handlePipelineShortcut(key("z"), "text", actions), false);
assert.equal(actionStore.getState().graph.nodes.length, 1);
assert.equal(moduleView.handlePipelineShortcut(key("z"), "canvas", actions), true);
await actionStore.getState().settle();
await new Promise(resolve => setTimeout(resolve, 0));
assert.equal(actionStore.getState().graph.nodes.length, 0);
moduleView.handlePipelineShortcut(key("y"), "canvas", actions);
await actionStore.getState().settle();
await new Promise(resolve => setTimeout(resolve, 0));
assert.equal(actionStore.getState().graph.nodes.length, 1);
await actions.undo();
moduleView.handlePipelineShortcut(key("z", true), "canvas", actions);
await actionStore.getState().settle();
await new Promise(resolve => setTimeout(resolve, 0));
assert.equal(actionStore.getState().graph.nodes.length, 1);
await actions.save();
assert.equal(actionStore.getState().save.state, "saved");
assert.equal(actionStore.getState().save.version, 1);
await actions.save();
assert.equal(actionStore.getState().notice?.key, "pipeline.save.noChanges");
assert.deepEqual(actionStore.getState().notice?.vars, { version: 1 });
await actionApi.simulateExternalSave(actionStore.getState().doc!.doc_id, "quo");
await actions.save();
assert.equal(actionStore.getState().save.state, "conflict");
const { createConflictController } = require("../../src/components/pipeline/dialogs/ConflictDialog") as typeof import("../../src/components/pipeline/dialogs/ConflictDialog");
assert.equal(createConflictController(actionStore).getSnapshot().open, true);
assert.ok(actionStore.getState().save.conflict?.diff_sections.length);

const issue = { node_id: "source", code: "SERVER", message_es: "Servidor", message_en: "Server" };
actionStore.getState().setIssues({ server: [issue] });
let starts = 0;
actionApi.startRun = async () => { starts++; return { kind: "invalid", issues: [issue] }; };
await actions.run();
assert.equal(starts, 0);
assert.equal(problems, 1);
assert.equal(moduleView.handlePipelineShortcut(key("Enter"), "composer", actions), false);
assert.equal(moduleView.handlePipelineShortcut(key("Enter"), "canvas", actions, false), false);
actionStore.getState().setIssues({ server: [], client: [] });
await actions.run();
assert.equal(starts, 1);
assert.equal(problems, 2);
assert.deepEqual(actionStore.getState().issues.server, [issue]);
actionStore.getState().setIssues({ server: [], client: [] });

// «Ejecutar hasta aquí» from the node sheet answers like the header: Problemas on a 422, a toast on a failed request.
let failures = 0;
const sheetActions = moduleView.createPipelineActions(actionStore, () => { problems++; }, () => { failures++; });
let target: string | undefined;
actionApi.startRun = async request => { target = request.target_node_id; return { kind: "invalid", issues: [issue] }; };
await sheetActions.runTo("source");
assert.equal(target, "source", "the run stops at the node of the sheet");
assert.equal(problems, 3, "an invalid graph opens Problemas instead of failing silently");
actionApi.startRun = async () => { throw new Error("backend caido"); };
await sheetActions.runTo("source");
assert.equal(failures, 1, "a failed request is reported");
actionStore.getState().setIssues({ server: [], client: [] });
actionApi.startRun = async () => { starts++; return { kind: "started", run_id: "run_keyboard", run_number: 1 }; };
actionApi.subscribeRun = () => () => {};
await actions.run();
assert.equal(actionStore.getState().tab, "runs");

// Immediate client feedback, one server request per burst, and stale responses discarded across documents.
const validationApi = createMockPipelineApi();
const validationStore = createPipelineStore(validationApi);
await validationStore.getState().createDocument({ name: "Validate", graph: { nodes: [], edges: [] } });
await validationStore.getState().loadCatalog();
let validates = 0;
validationApi.validate = async () => { validates++; return [issue]; };
const stopValidation = moduleView.startPipelineValidation(validationStore);
await validationStore.getState().applyUserOps([{ op: "add_node", op_id: "v-add", node: { ...sourceNode, kind: "trainingLoop" } }], "Add");
assert.ok(validationStore.getState().issues.client.some(item => item.code === "REQUIRED_INPUT"));
await validationStore.getState().applyUserOps([{ op: "rename_node", op_id: "v-name", node_id: "source", label: "Renamed" }], "Rename");
await new Promise(resolve => setTimeout(resolve, 230));
assert.equal(validates, 1);
assert.deepEqual(validationStore.getState().issues.server, [issue]);
let finish: (issues: typeof issue[]) => void = () => {};
validationApi.validate = () => new Promise(resolve => { finish = resolve; });
await validationStore.getState().applyUserOps([{ op: "rename_node", op_id: "v-again", node_id: "source", label: "Changed" }], "Rename");
await new Promise(resolve => setTimeout(resolve, 220));
await validationStore.getState().createDocument({ name: "New document", graph: { nodes: [], edges: [] } });
finish([issue]);
await new Promise(resolve => setTimeout(resolve, 0));
assert.deepEqual(validationStore.getState().issues.server, []);
stopValidation();

// The connected RunsTab gets event-time metadata from the real source, even after terminal status/rename.
const eventLabel = actionStore.getState().run.labels?.source;
actionStore.getState().applyRunEvent({ seq: 1, run_id: "run_keyboard", type: "node", node_id: "source", status: "running", t_ms: 100, progress: { current: 3, total: 5, unit: { es: "filas", en: "rows" } }, log_line: { t_ms: 100, text: { es: "Leyendo", en: "Reading" } } });
actionStore.getState().applyRunEvent({ seq: 2, run_id: "run_keyboard", type: "node", node_id: "source", status: "success", t_ms: 200, log_line: { t_ms: 200, text: { es: "Listo", en: "Done" } } });
const oldLine = structuredClone(actionStore.getState().run.logs[0]);
assert.equal(oldLine.status, "running");
assert.equal(oldLine.label, eventLabel);
assert.equal(actionStore.getState().run.nodes.source.status, "success");
actionStore.setState({ graph: { ...actionStore.getState().graph, nodes: actionStore.getState().graph.nodes.map(node => ({ ...node, label: "Later name" })) } });
seed(actionStore);
html = render();
assert.ok(html.includes("60 %"), "real module renders event-time progress in RunLogDrawer");
assert.ok(html.includes("Leyendo"));
assert.ok(html.includes("Listo"));
assert.ok(html.includes(eventLabel!));
assert.deepEqual(actionStore.getState().run.logs[0], oldLine);

const { readFileSync } = await import("node:fs");
const source = readFileSync(new URL("../../src/components/pipeline/PipelineView.tsx", import.meta.url), "utf8");
for (const forbidden of ["DJANGO_API_BASE", "executePipeline", "useNodesState"]) assert.ok(!source.includes(forbidden), forbidden);

// Publishing forwards the selected persisted pipeline run to the real HTTP adapter.
const { publishDesigner } = require("../../src/lib/designers") as typeof import("../../src/lib/designers");
const fetchBefore = globalThis.fetch;
let published: Record<string, unknown> | undefined;
globalThis.fetch = async (_url, init) => { published = JSON.parse(String(init?.body)); return Response.json({ ok: true, data: {} }); };
try { await publishDesigner({ name: "From run", version: "1.0.0", spec: {}, run_id: "run_keyboard" }); }
finally { globalThis.fetch = fetchBefore; }
assert.equal(published?.run_id, "run_keyboard");
console.log("pipeline-view: OK");
