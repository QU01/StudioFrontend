import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ConfigPanel } from "../../src/components/pipeline/ConfigPanel";
import { createParamsChangeHandler } from "../../src/components/pipeline/canvas/CanvasTab";
import { LocaleProvider, translate, type Locale } from "../../src/lib/i18n/index";
import { createMockPipelineApi, type PipelineApi } from "../../src/lib/pipeline/api";
import { createHttpPipelineApi, PipelineHttpError } from "../../src/lib/pipeline/http";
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
  const onParamsChange = createParamsChangeHandler((ops, label) => {
    assert.equal(ops.length, 1);
    assert.equal(ops[0].op, "set_params");
    assert.equal(ops[0].op === "set_params" && ops[0].replace, true);
    assert.equal(label, translate(locale, "pipeline.sheet.tabConfig"));
    const outcome = store.getState().applyUserOps(ops, label);
    outcomes.push(outcome);
    return outcome;
  }, translate(locale, "pipeline.sheet.tabConfig"));
  const binding = {
    docId: store.getState().doc!.doc_id, nodeId: "vectors", running: false,
    onChange: (params: Record<string, unknown>) => onParamsChange("vectors", params),
  };
  const controller = createEmbeddingUploadController({ getState: store.getState, binding });
  // The mounted controller observes transitions, including away-and-back before completion.
  const connect = () => controller.connect(store.subscribe);
  const params = () => store.getState().graph.nodes.find(n => n.id === "vectors")!.params;
  const view = (running = false) => LoadEmbeddingsConfigView({ nodeId: "vectors", params: params(), running, state: controller.getSnapshot(), onFile: controller.choose, onPath: controller.editPath, onDim: controller.editDim, onCancel: controller.cancel, t: (key, vars) => translate(locale, key, vars), focusField: "embedding_id" });
  async function choose(chosen: File | undefined = file, absent = false) {
    const input = find(view(), e => e.type === "input" && e.props.type === "file");
    const target = { files: chosen && !absent ? [chosen] : [], value: "chosen" };
    const pending = (input.props.onChange as (e: unknown) => Promise<void>)({ currentTarget: target });
    assert.equal(target.value, "", "input resets immediately, including after cancelling a pending upload");
    await pending;
    assert.equal(target.value, "", "input resets so the same file can be retried");
    await Promise.all(outcomes);
    await store.getState().settle();
  }
  return { store, calls, outcomes, binding, controller, params, view, choose, locale, connect };
}

const unhandled: unknown[] = [];
const onUnhandled = (error: unknown) => { unhandled.push(error); };
process.on("unhandledRejection", onUnhandled);

// Delay the edit acknowledgement, not the upload: optimistic params are not success.
for (const locale of ["en", "es"] as const) {
  for (const rejectEdit of [false, true]) {
    const fixture = await setup(async () => response, locale);
    fixture.connect();
    const previous = { ...fixture.params() };
    const api = fixture.store.getState().api;
    const applyOps = api.applyOps.bind(api);
    const entered = deferred<void>();
    const acknowledgement = deferred<void>();
    api.applyOps = async (...args) => {
      entered.resolve();
      await acknowledgement.promise;
      return applyOps(...args);
    };
    let successes = 0;
    const unsubscribe = fixture.controller.subscribe(() => {
      const state = fixture.controller.getSnapshot();
      if (!state.busy && state.metadata?.embedding_id === response.embedding_id) successes++;
    });
    const upload = fixture.choose();
    await entered.promise;
    await Promise.resolve();
    assert.equal(fixture.params().embedding_id, response.embedding_id, "the store has already applied optimistic params");
    assert.equal(fixture.controller.getSnapshot().busy, true, "upload stays busy until the canvas edit is acknowledged");
    assert.equal(fixture.controller.getSnapshot().metadata, undefined, "optimistic params cannot publish success metadata");
    assert.equal(successes, 0, "no success before the server acknowledgement");
    const pendingHtml = render(fixture.view(), locale);
    assert.ok(pendingHtml.includes(translate(locale, "pipeline.config.loadEmbeddings.uploading")));
    assert.ok(!pendingHtml.includes(translate(locale, "pipeline.config.loadEmbeddings.uploaded", { id: response.embedding_id })));

    if (rejectEdit) acknowledgement.reject(new Error("edit acknowledgement rejected"));
    else acknowledgement.resolve();
    await upload;
    assert.equal(fixture.outcomes.length, 1, "one edit for one chosen file");
    assert.equal((await fixture.outcomes[0]).applied, !rejectEdit);
    assert.equal(fixture.controller.getSnapshot().busy, false);
    if (rejectEdit) {
      assert.deepEqual(fixture.params(), previous, "rejected edit restores the previous source and parameters");
      assert.equal(successes, 0);
      assert.equal(fixture.controller.getSnapshot().metadata, undefined);
      const failedHtml = render(fixture.view(), locale);
      assert.match(failedHtml, /role="alert"/);
      assert.ok(failedHtml.includes(translate(locale, "pipeline.config.loadEmbeddings.uploadFailed")));
      assert.ok(!failedHtml.includes("tiny.txt"));
      api.applyOps = applyOps;
      await fixture.choose();
      assert.equal(fixture.outcomes.length, 2, "rejected edit allows the same File to be retried");
      assert.ok(!render(fixture.view(), locale).includes('role="alert"'));
    }
    assert.equal(successes, 1, "only the confirmed edit publishes success, exactly once");
    assert.equal(fixture.controller.getSnapshot().metadata?.embedding_id, response.embedding_id);
    assert.ok(render(fixture.view(), locale).includes("tiny.txt"));
    unsubscribe();
  }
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
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const clickCancel = (tree: React.ReactNode) => {
  const button = find(tree, e => e.type === "button");
  (button.props.onClick as () => void)();
};
const editPath = (tree: React.ReactNode, value: string) => {
  const input = find(tree, e => e.type === "input" && e.props["data-field"] === "path");
  (input.props.onChange as (event: unknown) => void)({ currentTarget: { value } });
};

for (const locale of ["en", "es"] as const) {
  // No File preserves both an existing source and its locally known metadata.
  const empty = await setup(async () => response, locale);
  empty.connect();
  await empty.choose();
  const before = { ...empty.params() };
  const metadata = empty.controller.getSnapshot().metadata;
  await empty.choose(undefined, true);
  assert.equal(empty.calls.length, 1);
  assert.deepEqual(empty.params(), before);
  assert.deepEqual(empty.controller.getSnapshot().metadata, metadata);
  const staleMetadata = LoadEmbeddingsConfigView({ nodeId: "vectors", params: { embedding_id: "another-id", dim: 2 }, running: false, state: empty.controller.getSnapshot(), onFile: empty.controller.choose, onPath: empty.controller.editPath, onDim: empty.controller.editDim, onCancel: empty.controller.cancel, t: (key, vars) => translate(locale, key, vars) });
  assert.ok(!render(staleMetadata, locale).includes("tiny.txt"), "metadata never belongs to a different embedding id");

  for (const error of [
    new PipelineHttpError("http_error", "unsafe", 413, "<script>size</script>"),
    new PipelineHttpError("invalid", "unsafe", 422, "<img src=x>"),
    new PipelineHttpError("invalid", "unsafe", 422, { secret: "do not render" }),
    new PipelineHttpError("backend_down", "unsafe"),
    new PipelineHttpError("session_expired", "unsafe", 401),
    new Error("private transport detail"),
  ]) {
    let fail = false;
    const fixture = await setup(async () => { if (fail) throw error; return response; }, locale);
    fixture.connect();
    await fixture.choose();
    const previous = { ...fixture.params() };
    fail = true;
    await fixture.choose();
    assert.deepEqual(fixture.params(), previous);
    assert.equal(fixture.outcomes.length, 1);
    const html = render(fixture.view(), locale);
    assert.match(html, /role="alert"/);
    const errorKey = error instanceof PipelineHttpError
      ? error.code === "backend_down" ? "backendDown" : error.code === "session_expired" ? "sessionExpired" : error.status === 413 ? "tooLarge" : "invalidFile"
      : "uploadFailed";
    assert.ok(html.includes(translate(locale, `pipeline.config.loadEmbeddings.${errorKey}` as Parameters<typeof translate>[1])));
    assert.ok(html.includes("tiny.txt"), "failed replacement preserves previous metadata");
    assert.ok(!html.includes("<script>") && !html.includes("<img") && !html.includes("unsafe") && !html.includes("do not render") && !html.includes("private transport detail"));
    if (typeof (error as PipelineHttpError).detail === "string") assert.match(html, /&lt;/);
    fail = false;
    await fixture.choose();
    assert.equal(fixture.calls.length, 3, "the same File is retryable");
    assert.equal(fixture.outcomes.length, 2);
    assert.ok(!render(fixture.view(), locale).includes('role="alert"'));
  }

  const pending = deferred<typeof response>();
  const busy = await setup(() => pending.promise, locale);
  busy.connect();
  const upload = busy.choose();
  const html = render(busy.view(), locale);
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /role="status"/);
  assert.ok(html.includes(translate(locale, "pipeline.config.loadEmbeddings.uploading")));
  const cancel = find(busy.view(), e => e.type === "button");
  assert.equal(cancel.props.children, translate(locale, "pipeline.config.loadEmbeddings.cancelUpload" as Parameters<typeof translate>[1]));
  assert.match(String(cancel.props.className), /focus-visible/);
  clickCancel(busy.view());
  assert.ok(render(busy.view(), locale).includes(translate(locale, "pipeline.config.loadEmbeddings.cancelled" as Parameters<typeof translate>[1])));
  pending.resolve(response);
  await upload;
  assert.equal(busy.outcomes.length, 0);

  const running = await setup(async () => response, locale);
  running.connect();
  running.controller.setBinding({ ...running.binding, running: true });
  await running.choose();
  assert.equal(running.calls.length, 0);
  const locked = render(running.view(true), locale);
  assert.ok(locked.includes(translate(locale, "pipeline.config.loadEmbeddings.running" as Parameters<typeof translate>[1])));
  for (const input of elements(running.view(true)).filter(e => e.type === "input")) assert.equal(input.props.disabled, true);
  assert.match(String(find(running.view(), e => e.props.type === "file").props.className), /focus-visible/);
  assert.equal(find(running.view(), e => e.props.type === "file").props["data-autofocus"], "true");
  assert.equal(find(running.view(), e => e.props["data-field"] === "path").props.value, "old.txt");
}

for (const lockedBy of ["selection", "run", "docRun"] as const) {
  const fixture = await setup(async () => response);
  fixture.connect();
  const state = fixture.store.getState();
  if (lockedBy === "selection") fixture.store.setState({ selection: ["other-node"] });
  if (lockedBy === "run") fixture.store.setState({ run: { ...state.run, runId: "active", status: "running" } });
  if (lockedBy === "docRun") fixture.store.setState({ doc: { ...state.doc!, running_run_id: "active" } });
  await fixture.choose();
  assert.equal(fixture.calls.length, 0, `store ${lockedBy} blocks starting an upload even before props catch up`);
}

// All transitions must invalidate even if the original selection/doc/source returns.
for (const transition of ["bindingNode", "bindingDoc", "selection", "doc", "delete", "kind", "unmount", "manual", "source", "run", "docRun", "propRun"] as const) {
  const pending = deferred<typeof response>();
  const fixture = await setup(() => pending.promise);
  const dispose = fixture.connect();
  const upload = fixture.choose();
  const store = fixture.store;
  if (transition === "bindingNode" || transition === "bindingDoc") {
    fixture.controller.setBinding({ ...fixture.binding, ...(transition === "bindingNode" ? { nodeId: "other" } : { docId: "other" }) });
    fixture.controller.setBinding(fixture.binding);
  } else if (transition === "selection") {
    store.setState({ selection: ["other"] });
    store.setState({ selection: [] });
  } else if (transition === "doc") {
    const original = store.getState().doc!;
    store.setState({ doc: { ...original, doc_id: "document-B-same-node-id" } });
    store.setState({ doc: original });
  } else if (transition === "delete" || transition === "kind") {
    const original = store.getState().graph;
    store.setState({ graph: { ...original, nodes: transition === "delete" ? [] : original.nodes.map(node => ({ ...node, kind: "loadData" })) } });
    store.setState({ graph: original });
  } else if (transition === "unmount") dispose();
  else if (transition === "manual") {
    editPath(fixture.view(), "embeddings/manual.vec");
    await store.getState().settle();
  } else if (transition === "source") {
    const original = store.getState().graph;
    store.setState({ graph: { ...original, nodes: original.nodes.map(node => ({ ...node, params: { ...node.params, embedding_id: "another" } })) } });
    store.setState({ graph: original });
  } else if (transition === "run") {
    const original = store.getState().run;
    store.setState({ run: { ...original, runId: "run-pending", status: "running" } });
    store.setState({ run: original });
  } else if (transition === "docRun") {
    const original = store.getState().doc!;
    store.setState({ doc: { ...original, running_run_id: "run-pending" } });
    store.setState({ doc: original });
  } else {
    fixture.controller.setBinding({ ...fixture.binding, running: true });
    fixture.controller.setBinding(fixture.binding);
  }
  pending.resolve(response);
  await upload;
  assert.equal(fixture.outcomes.length, transition === "manual" ? 1 : 0, transition);
  assert.ok(!fixture.params().embedding_id, transition);
  assert.equal(fixture.controller.getSnapshot().busy, false, transition);
}

{
  const older = deferred<typeof response>();
  const newer = deferred<typeof response>();
  let calls = 0;
  const fixture = await setup(() => ++calls === 1 ? older.promise : newer.promise);
  fixture.connect();
  const first = fixture.choose();
  const second = fixture.choose();
  newer.resolve({ ...response, embedding_id: "newest" });
  await second;
  older.resolve({ ...response, embedding_id: "oldest" });
  await first;
  assert.equal(fixture.params().embedding_id, "newest");
  assert.equal(fixture.outcomes.length, 1);
  assert.equal(fixture.controller.getSnapshot().metadata?.embedding_id, "newest");
}
{
  const older = deferred<typeof response>();
  const newer = deferred<typeof response>();
  let calls = 0;
  const fixture = await setup(() => ++calls === 1 ? older.promise : newer.promise);
  fixture.connect();
  const first = fixture.choose();
  const second = fixture.choose();
  older.reject(new PipelineHttpError("backend_down", "old failure"));
  await first;
  assert.equal(fixture.controller.getSnapshot().busy, true, "stale finally cannot clear the newer upload");
  assert.ok(!render(fixture.view()).includes('role="alert"'));
  newer.resolve(response);
  await second;
  assert.equal(fixture.outcomes.length, 1);
}
{
  const pending = deferred<typeof response>();
  const fixture = await setup(() => pending.promise);
  fixture.connect();
  const upload = fixture.choose();
  await fixture.store.getState().applyUserOps([{ op: "set_params", op_id: newOpId("other"), node_id: "vectors", params: { unrelated: "changed while uploading", another: 42 } }], "Other parameters");
  pending.resolve(response);
  await upload;
  assert.equal(fixture.params().unrelated, "changed while uploading");
  assert.equal(fixture.params().another, 42);
  assert.equal(fixture.outcomes.length, 1);
}
{
  const fixture = await setup(async () => response);
  fixture.connect();
  await fixture.store.getState().applyUserOps([{ op: "set_params", op_id: newOpId("legacy"), node_id: "vectors", params: { embedding_path: "legacy.txt", dim: 100 }, replace: true }], "Legacy source");
  assert.equal(find(fixture.view(), e => e.props["data-field"] === "path").props.value, "legacy.txt");
  editPath(fixture.view(), "embeddings/relative.vec");
  await fixture.store.getState().settle();
  assert.deepEqual(fixture.params(), { path: "embeddings/relative.vec", dim: 100 });
}
await new Promise<void>(resolve => setImmediate(resolve));
assert.deepEqual(unhandled, [], "upload and edit failures do not leave unhandled promises");
process.off("unhandledRejection", onUnhandled);
console.log("pipeline-embeddings-upload: OK (canvas edit acknowledgement/rejection/retry; real file/cancel callbacks → API → set_params/store; stale transitions, latest params, multipart, SSR en/es)");
