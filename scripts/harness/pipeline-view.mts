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
const { PipelineView, startPipelineModule } = require("../../src/components/pipeline/PipelineView") as typeof import("../../src/components/pipeline/PipelineView");
const { usePipelineStore } = require("../../src/stores/pipeline") as typeof import("../../src/stores/pipeline");
const h = React.createElement;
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
const real = startPipelineModule({ store: createPipelineStore(), createApi: () => api, installApi: candidate => { assert.equal(candidate, api); installed++; }, startSync: () => { syncs++; return () => { stopped++; }; }, listLegacy: async () => [] });
await real.ready;
assert.equal(installed, 1);
assert.equal(syncs, 1);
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
console.log("pipeline-view: OK");
