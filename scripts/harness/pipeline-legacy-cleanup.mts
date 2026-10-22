import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRequire } from "node:module";
import { LocaleProvider } from "../../src/lib/i18n/index";
import type { NodeSpec } from "../../src/lib/pipeline/contracts";
import { mockCatalog } from "../../src/lib/pipeline/mocks";
import * as nodeTypes from "../../src/components/pipeline/nodeTypes";
import { PipelineNodeView, type PipelineNodeData } from "../../src/components/pipeline/nodes/PipelineNode";
import { exportPDFReport, exportPipelineModel } from "../../src/lib/api";
import { loadRunModelNodes } from "../../src/components/pipeline/CustomPythonEditorModal";
import type { PipelineApi } from "../../src/lib/pipeline/api";
import type { RunManifest } from "../../src/lib/pipeline/contracts";

const { ReactFlowProvider } = createRequire(import.meta.url)("@xyflow/react") as typeof import("@xyflow/react");
const h = React.createElement;
const render = (child: React.ReactNode) =>
  renderToStaticMarkup(h(ReactFlowProvider, null, h(LocaleProvider, { defaultLocale: "es", children: child })));
const spec = (kind: string) => mockCatalog.nodes.find(n => n.kind === kind) as NodeSpec;
const data = (kind: string, over: Partial<PipelineNodeData> = {}) => ({ kind, params: {}, ...over }) as PipelineNodeData;

console.error = () => {};
console.warn = () => {};

// ---------------------------------------------------------------- 1. the catalogue only lives in the backend
{
  const exportsOf = nodeTypes as Record<string, unknown>;
  for (const name of ["IO_CONTRACTS", "defaultParams", "contractFor", "NODE_KIND_ORDER", "downstreamClosure"]) {
    assert.equal(exportsOf[name], undefined, `nodeTypes no longer exports ${name}`);
  }
  assert.ok(nodeTypes.IO_PORT_COLORS && nodeTypes.NODE_META, "visual adaptation stays");
  assert.ok(!existsSync(new URL("../../src/components/pipeline/Toolbar.tsx", import.meta.url)), "legacy Toolbar is gone");
}

// ---------------------------------------------------------------- 2. the node card reads ports from the catalogue only
{
  const withCatalog = render(h(PipelineNodeView, { id: "n1", data: data("filterRows"), selected: false, spec: spec("filterRows") } as never));
  assert.ok(withCatalog.includes('aria-label="Puerto de entrada'), "catalogue input ports are drawn");
  assert.ok(withCatalog.includes('aria-label="Puerto de salida'), "catalogue output ports are drawn");

  const without = render(h(PipelineNodeView, { id: "n1", data: data("filterRows"), selected: false } as never));
  assert.ok(!without.includes("Puerto de entrada") && !without.includes("Puerto de salida"), "no port fallback without a catalogue");
  assert.ok(without.includes('role="status"') && without.includes("Cargando"), "loading state without a catalogue");
  assert.ok(!without.includes("Filter Rows"), "no NODE_META label fallback on the card");

  const unknown = render(h(PipelineNodeView, { id: "n1", data: data("noSuchKind"), selected: false } as never));
  assert.ok(unknown.includes("noSuchKind"), "an unknown kind does not crash");
}

// ---------------------------------------------------------------- 3. export, PDF and model list go through persisted runs
const requests: { url: string; body?: string }[] = [];
(globalThis as Record<string, unknown>).localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string, init?: RequestInit) => {
  requests.push({ url: String(url), body: typeof init?.body === "string" ? init.body : undefined });
  return new Response(JSON.stringify({ detail: "stop" }), { status: 400, headers: { "Content-Type": "application/json" } });
}) as typeof fetch;

{
  await assert.rejects(exportPipelineModel("run_aaaaaaaaaaaa", "n1", "onnx"), /stop/);
  assert.ok(requests[0].url.endsWith("/api/pipeline/runs/run_aaaaaaaaaaaa/nodes/n1/export?format=onnx"), requests[0].url);

  await assert.rejects(exportPDFReport("Informe", { run_id: "run_aaaaaaaaaaaa" }), /stop/);
  assert.ok(requests[1].url.endsWith("/api/reports/generate"));
  assert.equal(JSON.parse(requests[1].body ?? "{}").run_id, "run_aaaaaaaaaaaa");
}

{
  const manifest = (n: number, nodes: Array<[string, string, string]>) => ({
    run_id: `run_${n}`, run_number: n, pipeline_id: "doc",
    nodes: nodes.map(([node_id, kind, status]) => ({
      node_id, kind, status,
      refs: kind === "trainModel" ? { model: { path: "m.pkl", sha256: "x", size: 1, kind: "model", port: "model" } } : { df: { path: "d.parquet", sha256: "y", size: 1, kind: "dataframe", port: "df" } },
    })),
  }) as unknown as RunManifest;
  const calls: string[] = [];
  const api = {
    async listRuns(docId: string) {
      calls.push(docId);
      return [manifest(1, [["old", "trainModel", "success"]]), manifest(2, [["n1", "trainModel", "success"], ["n2", "filterRows", "success"], ["n3", "trainModel", "error"]])];
    },
  } as unknown as Pick<PipelineApi, "listRuns">;
  assert.deepEqual(await loadRunModelNodes(api, "doc"), ["n1"], "models of the latest run only");
  assert.deepEqual(calls, ["doc"]);
  assert.deepEqual(await loadRunModelNodes({ async listRuns() { return []; } } as never, "doc"), []);
  assert.ok(!requests.some(r => r.url.includes("cached-models")), "no legacy model list request");
}
globalThis.fetch = realFetch;

console.log("pipeline-legacy-cleanup: OK");
