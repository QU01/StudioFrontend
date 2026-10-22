import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ConfigPanel } from "../../src/components/pipeline/ConfigPanel";
import { LocaleProvider, translate, type Locale } from "../../src/lib/i18n/index";
import { createMockPipelineApi, type PipelineApi } from "../../src/lib/pipeline/api";
import { createHttpPipelineApi } from "../../src/lib/pipeline/http";
import { createPipelineStore } from "../../src/stores/pipeline";
import { newOpId } from "../../src/lib/pipeline/undo";

const h = React.createElement;
const render = (child: React.ReactNode, locale: Locale = "es") =>
  renderToStaticMarkup(h(LocaleProvider, { defaultLocale: locale, children: child }));
const panel = render(h(ConfigPanel, {
  node: { id: "vectors", position: { x: 0, y: 0 }, data: { kind: "loadEmbeddings", params: { dim: 100 } } },
  columnNames: [], numericColumns: [], datasetInfo: null, onParamsChange() {},
}));
assert.match(panel, /type="file"/, "ConfigPanel must mount the real embedding file input");

// Loaded after the existing UI assertion so RED demonstrates the actual missing route.
const { LoadEmbeddingsConfigView, createEmbeddingUploadController } = await import("../../src/components/pipeline/LoadEmbeddingsConfig");
type Element = React.ReactElement<Record<string, unknown>>;
function elements(tree: React.ReactNode): Element[] {
  if (!React.isValidElement(tree)) return [];
  const element = tree as Element;
  return [element, ...React.Children.toArray(element.props.children as React.ReactNode).flatMap(elements)];
}
const find = (tree: React.ReactNode, predicate: (e: Element) => boolean) => {
  const element = elements(tree).find(predicate);
  assert.ok(element, "production view contains the requested control");
  return element;
};
const file = new File(["hello 0.1 0.2\nworld 0.3 0.4\n"], "tiny.txt", { type: "text/plain" });
const response = { embedding_id: "emb_contract", sha256: "a".repeat(64), dim: 2, tokens: 2, format: "glove" };

async function setup(upload?: PipelineApi["uploadEmbeddings"], locale: Locale = "es") {
  const api = createMockPipelineApi();
  const calls: File[] = [];
  const uploadImpl = upload ?? api.uploadEmbeddings.bind(api);
  api.uploadEmbeddings = async chosen => { calls.push(chosen); return uploadImpl(chosen); };
  const store = createPipelineStore(api);
  await store.getState().createDocument({ graph: { nodes: [{ id: "vectors", kind: "loadEmbeddings", params: { dim: 100, path: "old.txt", embedding_path: "legacy.txt", unrelated: "keep" }, position: { x: 0, y: 0 } }], edges: [] } });
  const outcomes: ReturnType<ReturnType<typeof store.getState>["applyUserOps"]>[] = [];
  const binding = {
    docId: store.getState().doc!.doc_id, nodeId: "vectors", running: false,
    onChange(params: Record<string, unknown>) {
      const outcome = store.getState().applyUserOps([{ op: "set_params", op_id: newOpId("params"), node_id: "vectors", params, replace: true }], translate(locale, "pipeline.sheet.tabConfig"));
      outcomes.push(outcome);
      return outcome;
    },
  };
  const controller = createEmbeddingUploadController({ getState: store.getState, binding });
  const params = () => store.getState().graph.nodes.find(n => n.id === "vectors")!.params;
  const view = (running = false) => LoadEmbeddingsConfigView({ nodeId: "vectors", params: params(), running, state: controller.getSnapshot(), onFile: controller.choose, onPath: controller.editPath, onDim: controller.editDim, t: (key, vars) => translate(locale, key, vars) });
  async function choose(chosen: File | undefined = file) {
    const input = find(view(), e => e.type === "input" && e.props.type === "file");
    const target = { files: chosen ? [chosen] : [], value: "chosen" };
    await (input.props.onChange as (e: unknown) => Promise<void>)({ currentTarget: target });
    assert.equal(target.value, "", "input resets so the same file can be retried");
    await Promise.all(outcomes);
    await store.getState().settle();
  }
  return { store, calls, outcomes, binding, controller, params, view, choose, locale };
}

for (const locale of ["en", "es"] as const) {
  const fixture = await setup(async chosen => { assert.equal(chosen, file); return response; }, locale);
  const revision = fixture.store.getState().revision;
  await fixture.choose();
  assert.equal(fixture.calls.length, 1);
  assert.equal(fixture.outcomes.length, 1);
  assert.equal((await fixture.outcomes[0]).applied, true);
  assert.ok(fixture.store.getState().revision > revision);
  assert.deepEqual(fixture.params(), { dim: 2, embedding_id: response.embedding_id, unrelated: "keep" });
  const html = render(fixture.view(), locale);
  assert.ok(html.includes("tiny.txt") && html.includes("glove"));
  assert.ok(html.includes(translate(locale, "pipeline.config.loadEmbeddings.fileMetadata", { tokens: 2, dim: 2, format: "glove" })));
  const input = find(fixture.view(), e => e.type === "input" && e.props.type === "file");
  assert.equal(input.props.accept, ".txt,.vec");
  assert.ok(elements(fixture.view()).some(e => e.type === "label" && e.props.htmlFor === input.props.id));
  const path = find(fixture.view(), e => e.type === "input" && e.props["data-field"] === "path");
  (path.props.onChange as (e: unknown) => void)({ currentTarget: { value: "embeddings/glove.6B.100d.txt" } });
  await fixture.store.getState().settle();
  assert.deepEqual(fixture.params(), { dim: 2, path: "embeddings/glove.6B.100d.txt", unrelated: "keep" });
  assert.ok(!render(fixture.view(), locale).includes("tiny.txt"));
}

{
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => "harness-token", setItem() {}, removeItem() {} } });
  const api = createHttpPipelineApi({ apiBase: "http://local.test", fetchImpl: async (url, init) => {
    assert.equal(String(url), "http://local.test/api/pipeline/embeddings");
    assert.equal(init?.method, "POST");
    assert.ok(init?.body instanceof FormData);
    assert.equal(init.body.get("file"), file);
    assert.ok(!new Headers(init.headers).get("Content-Type"), "multipart boundary is owned by fetch");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer harness-token");
    return new Response(JSON.stringify(response), { status: 200 });
  } });
  const fixture = await setup(api.uploadEmbeddings);
  await fixture.choose();
  assert.equal(fixture.params().embedding_id, response.embedding_id);
}
{
  const fixture = await setup();
  await fixture.choose();
  assert.equal(fixture.params().dim, 2, "existing mock parses actual GloVe content");
  assert.ok(fixture.params().embedding_id);
  assert.equal(fixture.controller.getSnapshot().metadata?.tokens, 2);
  assert.equal(fixture.controller.getSnapshot().metadata?.format, "glove");
}
console.log("pipeline-embeddings-upload: OK (file callback → API → set_params → store + SSR en/es)");
