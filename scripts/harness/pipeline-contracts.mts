import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STAGES, MATURITIES, PORT_TYPES, NODE_STATUSES, RUN_STATUSES } from "../../src/lib/pipeline/contracts";
import { mockCatalog, mockRunScenario, mockManifests, mockConflict, mockTemplates } from "../../src/lib/pipeline/mocks";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../../../backend/tests/fixtures/pipeline_contracts/${name}.json`, import.meta.url), "utf8"));
const enums = fixture("contract_enums");
for (const [key, values] of Object.entries({ Stage: STAGES, Maturity: MATURITIES, PortType: PORT_TYPES, NodeStatus: NODE_STATUSES, RunStatus: RUN_STATUSES })) assert.deepEqual(values, enums[key]);
assert.deepEqual(new Set(mockCatalog.nodes.map(n => n.stage)), new Set(STAGES));
for (const kind of ["dataSource", "filterRows", "tokenize", "buildVocab", "padSequences", "loadEmbeddings", "trainNeuralNetwork", "predictModel", "trainModel", "dataProfile", "exportPDF", "replayBuffer", "trainingLoop", "domainModel", "customPython"]) assert.ok(mockCatalog.nodes.some(n => n.kind === kind), kind);
function checkL10n(value: unknown): void {
  if (!value || typeof value !== "object") return;
  const obj = value as Record<string, unknown>;
  if ("es" in obj || "en" in obj) { assert.ok(typeof obj.es === "string" && obj.es.trim()); assert.ok(typeof obj.en === "string" && obj.en.trim()); }
  Object.values(obj).forEach(checkL10n);
}
checkL10n([mockCatalog, mockRunScenario, mockTemplates]);
for (const node of mockCatalog.nodes) for (const next of node.suggestedNext) assert.ok(mockCatalog.nodes.some(n => n.kind === next.kind));
assert.equal(mockCatalog.nodes.find(n => n.kind === "replayBuffer")?.maturity, "demo");
assert.ok(mockCatalog.nodes.find(n => n.kind === "replayBuffer")?.howTo.missing);
assert.equal(mockCatalog.nodes.find(n => n.kind === "trainingLoop")?.maturity, "beta");
assert.equal(mockCatalog.nodes.find(n => n.kind === "domainModel")?.stage, "physics");
assert.equal(mockCatalog.nodes.find(n => n.kind === "customPython")?.stage, "advanced");
const waiting = mockRunScenario.findIndex(e => e.status === "waiting" && e.waiting_on);
const error = mockRunScenario.findIndex((e, i) => i > waiting && e.node_id === mockRunScenario[waiting].waiting_on && e.status === "error");
assert.ok(waiting >= 0 && error > waiting);
assert.ok(mockRunScenario[error].error?.code && mockRunScenario[error].error?.fix_steps_es.length && mockRunScenario[error].error?.fix_steps_en.length);
const skipped = mockRunScenario.findIndex((e, i) => i > error && e.node_id === mockRunScenario[waiting].node_id && e.status === "skipped");
assert.ok(skipped > error);
assert.ok(mockRunScenario.some((e, i) => i > skipped && e.status === "success"));
for (const status of ["success", "cached"]) assert.ok(mockRunScenario.some(e => e.status === status && e.refs && e.output_preview));
assert.equal(mockManifests.ok.status, "success");
assert.equal(mockManifests.withBeta.beta_nodes.length, 1);
assert.equal(mockManifests.withDemo.con_nodos_demo, true);
assert.equal(mockManifests.datasetChanged.dataset?.reproducible, "changed");
assert.equal(mockManifests.datasetMissing.dataset?.reproducible, "missing");
assert.ok(Object.values(mockManifests).some(m => m.dataset?.copied && m.dataset.copy_path?.startsWith("inputs/")));
assert.ok(Object.values(mockManifests).some(m => m.dataset && !m.dataset.copied && m.dataset.copy_path === null && m.dataset.size > 10_000_000));
assert.deepEqual(mockConflict.diff_sections.map(s => s.id), ["nodes", "edges", "params"]);
assert.ok(mockConflict.diff_sections.some(s => s.status === "changed" && s.diff.length));
assert.ok(mockTemplates.some(t => t.id === "text_classification_nn" && t.sample_dataset && t.estimated_duration_s > 0));
const { createMockPipelineApi } = await import("../../src/lib/pipeline/api");
const { pipelineWsUrl } = await import("../../src/lib/pipeline/ws");
const storage = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (key: string) => storage.get(key) ?? null } });
storage.set("quasar_access_token", "abc");
assert.ok(pipelineWsUrl("/api/pipeline/run-node/ws").endsWith("?token=abc"));
storage.set("quasar_access_token", "a+b /?");
assert.ok(pipelineWsUrl("/api/pipeline/run-node/ws").endsWith("?token=a%2Bb%20%2F%3F"));
storage.clear();
assert.throws(() => pipelineWsUrl("/api/pipeline/run-node/ws"), /No hay sesión: vuelve a iniciar sesión/);

type GraphOp = import("../../src/lib/pipeline/contracts").GraphOp;
const mock = createMockPipelineApi();
const source = (id: string) => ({ id, kind: "dataSource", params: {}, position: { x: 0, y: 0 } });
const doc = await mock.createDocument({ name: "Test", graph: { nodes: [source("a"), source("b")], edges: [] }, activate: true });
const patch = (op_id: string, node_id: string, value: number): GraphOp => ({ op: "set_params", op_id, node_id, params: { value } });
assert.equal((await mock.simulateQuoOps(doc.doc_id, [patch("quo1", "a", 1)], "turn1")).applied, true);
assert.equal((await mock.applyOps(doc.doc_id, { base_revision: 0, mode: "atomic", ops: [patch("user1", "a", 2)] })).applied, true);
// A QUO callback captures its turn's base revision, even after the user edits.
const conflict = await mock.simulateQuoOps(doc.doc_id, [patch("quo2", "a", 3)], "turn1");
assert.equal(conflict.applied, false);
assert.equal(conflict.conflict?.reason, "revision");
assert.equal(conflict.conflict?.document?.graph.nodes[0].params.value, 2);
assert.equal((await mock.simulateQuoOps(doc.doc_id, [patch("quo3", "b", 3)], "turn1")).applied, true);
const before = (await mock.openDocument(doc.doc_id)).graph;
const result = await mock.applyOps(doc.doc_id, { base_revision: 0, mode: "atomic", ops: [patch("user2", "a", 8)] });
assert.ok(result.applied && result.inverse.length);
await mock.applyOps(doc.doc_id, { base_revision: result.revision, mode: "undo", ops: result.inverse });
assert.deepEqual((await mock.openDocument(doc.doc_id)).graph, before);
const add: GraphOp = { op: "add_node", op_id: "add-c", node: source("c") };
await mock.applyOps(doc.doc_id, { base_revision: 0, mode: "atomic", ops: [add] });
await mock.applyOps(doc.doc_id, { base_revision: 0, mode: "atomic", ops: [add] });
assert.equal((await mock.openDocument(doc.doc_id)).graph.nodes.filter(n => n.id === "c").length, 1);
const saved = await mock.saveVersion(doc.doc_id, 0);
assert.equal(saved.kind, "saved");
assert.equal(await mock.saveVersion(doc.doc_id, 1).then(r => r.kind), "no_changes");
await mock.applyOps(doc.doc_id, { base_revision: 0, mode: "atomic", ops: [patch("user3", "b", 99)] });
assert.equal(await mock.saveVersion(doc.doc_id, 1).then(r => r.kind === "saved" ? r.entry.version : -1), 2);
await mock.simulateExternalSave(doc.doc_id, "quo");
const saveConflict = await mock.saveVersion(doc.doc_id, 2);
assert.equal(saveConflict.kind, "conflict");
if (saveConflict.kind === "conflict") assert.ok(saveConflict.payload.diff_sections.some(s => s.diff));
const invalid = await mock.createDocument({ graph: { nodes: [{ ...source("vocab"), kind: "buildVocab" }], edges: [] } });
const badRun = await mock.startRun({ doc_id: invalid.doc_id });
assert.equal(badRun.kind, "invalid");
if (badRun.kind === "invalid") assert.ok(badRun.issues.some(i => i.node_id === "vocab"));
const run = await mock.startRun({ doc_id: doc.doc_id });
assert.equal(run.kind, "started");
if (run.kind === "started") {
  const events: import("../../src/lib/pipeline/contracts").RunEvent[] = [];
  const unsubscribe = mock.subscribeRun(run.run_id, e => { if (e.type !== "snapshot") events.push(e); });
  await mock.flushRun(run.run_id);
  assert.deepEqual(events.map(e => ({ ...e, run_id: mockRunScenario[0].run_id })), mockRunScenario);
  unsubscribe();
}
// All eight graph operations round-trip, including incident edges and absent labels.
for (const op of [
  { op: "add_node", op_id: "round-add", node: source("round") },
  { op: "remove_node", op_id: "round-remove", node_id: "a" },
  { op: "connect", op_id: "round-connect", edge: { id: "ab", source: "a", target: "b", sourceHandle: "df", targetHandle: "df" } },
  { op: "disconnect", op_id: "round-disconnect", edge_id: "existing" },
  { op: "set_params", op_id: "round-params", node_id: "a", params: { x: 1 } },
  { op: "move_nodes", op_id: "round-move", positions: { a: { x: 4, y: 5 }, b: { x: 6, y: 7 } } },
  { op: "rename_node", op_id: "round-rename", node_id: "a", label: "New label" },
  { op: "replace_graph", op_id: "round-replace", graph: { nodes: [source("other")], edges: [] }, reason: "clear" },
] satisfies GraphOp[]) {
  const d = await mock.createDocument({ graph: { nodes: [source("a"), source("b")], edges: [{ id: "existing", source: "a", target: "b", sourceHandle: "df", targetHandle: "df" }] } });
  const r = await mock.applyOps(d.doc_id, { base_revision: 0, mode: "atomic", ops: [op] });
  assert.equal(r.applied, true, op.op);
  assert.ok(r.inverse.length, op.op);
  const undo = await mock.applyOps(d.doc_id, { base_revision: r.revision, mode: "undo", ops: r.inverse });
  assert.equal(undo.skipped?.length, 0, op.op);
  assert.deepEqual((await mock.openDocument(d.doc_id)).graph, d.graph, op.op);
}
const partial = await mock.createDocument({ graph: { nodes: [source("a"), source("b")], edges: [] } });
const changes = await mock.applyOps(partial.doc_id, { base_revision: 0, mode: "atomic", ops: [patch("pa", "a", 1), patch("pb", "b", 2)] });
await mock.applyOps(partial.doc_id, { base_revision: 0, mode: "atomic", ops: [patch("pa2", "a", 3)] });
const partialUndo = await mock.applyOps(partial.doc_id, { base_revision: changes.revision, mode: "undo", ops: changes.inverse });
assert.equal(partialUndo.ops.length, 1);
assert.ok(partialUndo.skipped?.some(s => s.entity_id === "a"));
assert.deepEqual((await mock.openDocument(partial.doc_id)).graph.nodes.map(n => n.params), [{ value: 3 }, {}]);
const atomicBefore = await mock.openDocument(partial.doc_id);
const atomicFailure = await mock.applyOps(partial.doc_id, { base_revision: 0, mode: "atomic", ops: [patch("atomic-a", "a", 40), patch("atomic-missing", "missing", 2)] });
assert.equal(atomicFailure.applied, false);
assert.deepEqual(await mock.openDocument(partial.doc_id), atomicBefore);
// A snapshot inverse cannot overwrite an entity added after it was generated.
const removal = await mock.applyOps(partial.doc_id, { base_revision: 0, mode: "atomic", ops: [{ op: "remove_node", op_id: "remove-snapshot", node_id: "b" }] });
await mock.applyOps(partial.doc_id, { base_revision: 0, mode: "atomic", ops: [{ op: "add_node", op_id: "new-after-snapshot", node: source("new") }] });
const guarded = await mock.applyOps(partial.doc_id, { base_revision: removal.revision, mode: "undo", ops: removal.inverse });
assert.equal(guarded.ops.length, 0);
assert.ok((await mock.openDocument(partial.doc_id)).graph.nodes.some(n => n.id === "new"));

const versioned = await mock.createDocument({ graph: { nodes: [source("v")], edges: [] } });
await mock.saveVersion(versioned.doc_id, 0);
await mock.applyOps(versioned.doc_id, { base_revision: 0, mode: "atomic", ops: [patch("v2-param", "v", 2)] });
await mock.saveVersion(versioned.doc_id, 1);
const diff = await mock.getVersionDiff(versioned.doc_id, 2, 1);
assert.equal(diff.find(s => s.id === "params")?.status, "changed");
assert.equal(diff.find(s => s.id === "nodes")?.status, "unchanged");
const restored = await mock.restoreVersion(versioned.doc_id, 1, 2);
assert.equal(restored.kind, "saved");
if (restored.kind === "saved") { assert.equal(restored.entry.version, 3); assert.equal(restored.entry.restored_from, 1); }
assert.deepEqual((await mock.reloadVersion(versioned.doc_id, 2)).graph.nodes[0].params, { value: 2 });
const history = await mock.listVersions(versioned.doc_id, 1, 1);
assert.equal(history.total, 3);
assert.equal(history.items[0].version, 2);
const copy = await mock.copyDocument(versioned.doc_id, "Copy");
assert.notEqual(copy.doc_id, versioned.doc_id);
assert.equal(copy.head_version, 0);
assert.deepEqual(copy.graph, (await mock.openDocument(versioned.doc_id)).graph);
const cloneCheck = await mock.openDocument(copy.doc_id);
cloneCheck.graph.nodes.length = 0;
assert.equal((await mock.openDocument(copy.doc_id)).graph.nodes.length, 1);
const updated = await mock.updateMeta(copy.doc_id, { name: "Renamed", project: { remote_id: 10, name: "Project" } });
assert.equal(updated.name, "Renamed");
await mock.reportSelection(copy.doc_id, ["v", "missing"]);
assert.deepEqual((await mock.getActiveDocument())?.selected_node_ids, ["v"]);
const docEvents: string[] = [];
const offDocs = mock.subscribeDocuments(e => docEvents.push(e.type));
await mock.updateMeta(copy.doc_id, { name: "Event" });
offDocs();
await mock.updateMeta(copy.doc_id, { name: "After unsubscribe" });
assert.deepEqual(docEvents, ["doc.meta"]);

const runDoc = await mock.createDocument({ graph: { nodes: [source("source")], edges: [] } });
const stoppable = await mock.startRun({ doc_id: runDoc.doc_id });
assert.equal(stoppable.kind, "started");
if (stoppable.kind === "started") {
  assert.equal((await mock.startRun({ doc_id: runDoc.doc_id })).kind, "busy");
  assert.equal((await mock.applyOps(runDoc.doc_id, { base_revision: 0, mode: "atomic", ops: [patch("run-edit", "source", 2)] })).conflict?.reason, "running");
  await mock.stopRun(stoppable.run_id);
  await mock.flushRun(stoppable.run_id);
  assert.equal((await mock.getRun(stoppable.run_id)).status, "stopped");
  assert.equal((await mock.openDocument(runDoc.doc_id)).running_run_id, undefined);
}
const listedRuns = await mock.listRuns(doc.doc_id);
assert.ok(listedRuns.length);
const output = await mock.getNodeOutput(listedRuns[0].run_id, "source", undefined, 0, 1);
assert.equal(output.rows.length, 1);
assert.ok(output.total >= 1);
assert.equal((await mock.getNodeResult(listedRuns[0].run_id, "source")).status, "success");
await assert.rejects(() => mock.getNodeResult(listedRuns[0].run_id, "absent"));
assert.ok((await mock.listDocuments()).some(d => d.doc_id === copy.doc_id));
assert.ok((await mock.inferSchema(runDoc.doc_id)).nodes.source);
const gallery = await mock.listGallery();
const fromTemplate = await mock.instantiateTemplate(gallery[0].id, true);
assert.equal(fromTemplate.graph.nodes.length, gallery[0].nodes.length);
assert.equal((await mock.getActiveDataset())?.filename, gallery[0].sample_dataset?.filename);
assert.deepEqual(await mock.validate(fromTemplate.graph), [], "sample template validates against mock catalogue");
const imported = await mock.importLegacy({ remote_id: 20, name: "Legacy", nodes: [source("legacy")], edges: [] });
assert.equal(imported.remote_id, 20);
assert.equal((await mock.listVersions(imported.doc_id, 0, 10)).items[0].imported, true);
const embedding = await mock.uploadEmbeddings(new File(["2 2\nhello 0.1 0.2\nworld 0.3 0.4\n"], "vectors.txt"));
assert.equal(embedding.dim, 2);
assert.equal(embedding.tokens, 2);
assert.match(embedding.sha256, /^[a-f0-9]{64}$/);
await assert.rejects(mock.uploadEmbeddings(new File(["hello 0.1\nworld wrong"], "invalid.txt")), /dimensiones válidas/);
const concurrent = await mock.createDocument({ graph: { nodes: [source("concurrent")], edges: [] } });
const concurrentSaves = await Promise.all([mock.saveVersion(concurrent.doc_id, 0), mock.saveVersion(concurrent.doc_id, 0)]);
assert.deepEqual(concurrentSaves.map(s => s.kind).sort(), ["conflict", "saved"]);
const concurrentRunDoc = await mock.createDocument({ graph: { nodes: [source("parallel")], edges: [] } });
const concurrentStarts = await Promise.all([mock.startRun({ doc_id: concurrentRunDoc.doc_id }), mock.startRun({ doc_id: concurrentRunDoc.doc_id })]);
assert.deepEqual(concurrentStarts.map(s => s.kind).sort(), ["busy", "started"]);
console.log("pipeline-contracts: OK");
