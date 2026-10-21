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
console.log("pipeline-contracts: OK");
