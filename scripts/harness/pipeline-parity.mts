import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { STAGES, MATURITIES, PORT_TYPES, NODE_STATUSES, RUN_STATUSES } from "../../src/lib/pipeline/contracts";
import { mockCatalog, mockRunScenario, mockManifests, mockVersions, mockConflict, mockTemplates, mockPipelineList, mockSchema, mockOpenDocument } from "../../src/lib/pipeline/mocks";
import { NODE_META } from "../../src/components/pipeline/nodeTypes";
import { en } from "../../src/lib/i18n/en";
import { es } from "../../src/lib/i18n/es";

const BACKEND = "../../../backend/";
const read = (path: string) => readFileSync(new URL(`${BACKEND}${path}`, import.meta.url), "utf8");
const fixture = (name: string) => JSON.parse(read(`tests/fixtures/pipeline_contracts/${name}.json`));
const snapshot: { catalogVersion: string; kinds: { kind: string; stage: string; maturity: string; inputs: { name: string; type: string; required: boolean }[]; outputs: { name: string; type: string }[] }[] } = JSON.parse(read("app/services/pipeline/catalog_snapshot.json"));
const enums: Record<string, string[]> = fixture("contract_enums");

// 1. Kinds: NODE_META, the NodeKind union and the backend catalogue snapshot are the same set.
const sorted = (values: Iterable<string>) => [...values].sort();
const snapshotKinds = sorted(snapshot.kinds.map(k => k.kind));
assert.deepEqual(sorted(Object.keys(NODE_META)), snapshotKinds, "NODE_META diverge de catalog_snapshot.json");
const nodeTypesSource = readFileSync(new URL("../../src/components/pipeline/nodeTypes.ts", import.meta.url), "utf8");
const unionSource = /export type NodeKind =([^;]*);/.exec(nodeTypesSource)?.[1] ?? "";
assert.deepEqual(sorted([...unionSource.replace(/\/\/[^\n]*/g, "").matchAll(/\|\s*"([A-Za-z0-9_]+)"/g)].map(m => m[1])), snapshotKinds, "NodeKind diverge de catalog_snapshot.json");
assert.equal(new Set(snapshotKinds).size, snapshotKinds.length);

// 2. Runtime enums are the COMPLETE lists of the backend, not whatever the scenarios happen to observe.
const runtimeEnums: Record<string, readonly string[]> = { Stage: STAGES, Maturity: MATURITIES, PortType: PORT_TYPES, NodeStatus: NODE_STATUSES, RunStatus: RUN_STATUSES };
assert.deepEqual(sorted(Object.keys(runtimeEnums)), sorted(Object.keys(enums)), "contract_enums.json cambió de enums");
for (const [name, values] of Object.entries(runtimeEnums)) assert.deepEqual([...values], enums[name], `${name} diverge de contract_enums.json`);

// Scenarios are validated by membership only: they need not exercise every member.
const member = (name: string, value: unknown) => assert.ok(typeof value === "string" && enums[name].includes(value), `${name}: «${String(value)}» no pertenece al contrato`);
for (const node of mockCatalog.nodes) {
  member("Stage", node.stage);
  member("Maturity", node.maturity);
  for (const port of [...node.inputs, ...node.outputs]) member("PortType", port.type);
}
for (const event of mockRunScenario) member(event.type === "run" ? "RunStatus" : "NodeStatus", event.status);
for (const manifest of Object.values(mockManifests)) {
  member("RunStatus", manifest.status);
  for (const node of manifest.nodes) member("NodeStatus", node.status);
}
for (const item of mockPipelineList) if (item.last_run) member("RunStatus", item.last_run.status);

// The catalogue mock agrees with the snapshot on what the backend decides: stage, maturity and ports.
const portKey = (ports: { name: string; type: string; required?: boolean }[]) => ports.map(p => `${p.name}:${p.type}${p.required === undefined ? "" : p.required ? "!" : "?"}`).join(",");
const catalogDrift = mockCatalog.nodes.flatMap(spec => {
  const backend = snapshot.kinds.find(k => k.kind === spec.kind);
  if (!backend) return [`${spec.kind}: el catálogo simulado tiene un kind que el backend no conoce`];
  const found: string[] = [];
  if (spec.stage !== backend.stage) found.push(`${spec.kind}: etapa ${spec.stage} ≠ ${backend.stage}`);
  if (spec.maturity !== backend.maturity) found.push(`${spec.kind}: madurez ${spec.maturity} ≠ ${backend.maturity}`);
  if (portKey(spec.inputs) !== portKey(backend.inputs)) found.push(`${spec.kind}: entradas ${portKey(spec.inputs)} ≠ ${portKey(backend.inputs)}`);
  if (portKey(spec.outputs.map(({ name, type }) => ({ name, type }))) !== portKey(backend.outputs)) found.push(`${spec.kind}: salidas ${portKey(spec.outputs)} ≠ ${portKey(backend.outputs)}`);
  return found;
});
assert.deepEqual(catalogDrift, [], "el catálogo simulado diverge de catalog_snapshot.json");

// 3. Shape parity: the same keys, recursively, in each canonical fixture and its mock; values may differ.
// Free-form maps keyed by data (ports, nodes of a schema, params) are compared as a wildcard or left opaque.
const OPAQUE = new Set(["params", "effective_params", "payload", "data", "expect_revs", "positions", "default", "value"]);
const WILDCARD = new Set(["refs"]);
interface Shape { paths: Set<string>; empty: Set<string> }
function shape(value: unknown, path: string, out: Shape): Shape {
  if (Array.isArray(value)) {
    out.paths.add(`${path}[]`);
    if (!value.length) out.empty.add(`${path}[]`);
    for (const item of value) shape(item, `${path}[]`, out);
  } else if (value && typeof value === "object") {
    const leaf = path.slice(path.lastIndexOf(".") + 1).replace(/\[\]$/, "");
    out.paths.add(path);
    if (!OPAQUE.has(leaf)) for (const [key, child] of Object.entries(value)) {
      shape(child, `${path}.${WILDCARD.has(leaf) ? "*" : key}`, out);
    }
  } else out.paths.add(path);
  return out;
}
// An empty array says nothing about the shape of its elements, so the other side's element keys are not drift.
const under = (empty: Set<string>, path: string) => [...empty].some(prefix => path.startsWith(prefix));
function drift(canonical: unknown, mock: unknown) {
  const a = shape(canonical, "$", { paths: new Set(), empty: new Set() });
  const b = shape(mock, "$", { paths: new Set(), empty: new Set() });
  return {
    extra: [...b.paths].filter(p => !a.paths.has(p) && !under(a.empty, p)).sort(),
    missing: [...a.paths].filter(p => !b.paths.has(p) && !under(b.empty, p)).sort(),
  };
}
function assertShape(label: string, canonical: unknown, mock: unknown) {
  const { extra, missing } = drift(canonical, mock);
  assert.deepEqual({ extra, missing }, { extra: [], missing: [] }, `${label}: el mock no tiene la forma del fixture canónico (extra = claves de más en el mock, missing = claves que faltan)`);
}
function assertKeyed<T>(label: string, canonical: T[], mock: T[], key: (item: T) => string) {
  for (const item of canonical) {
    const match = mock.find(candidate => key(candidate) === key(item));
    assert.ok(match, `${label}: falta ${key(item)} en el mock`);
    assertShape(`${label} ${key(item)}`, item, match);
  }
}

const catalogFixture = fixture("catalog");
assert.deepEqual(Object.keys(catalogFixture).sort(), Object.keys(mockCatalog).sort());
assertKeyed("catalog", catalogFixture.nodes as { kind: string }[], mockCatalog.nodes, n => n.kind);
assertKeyed("run_events", fixture("run_events") as { seq: number }[], mockRunScenario, e => String(e.seq));
assertShape("run_manifest", fixture("run_manifest"), mockManifests.withError);
assertKeyed("versions", fixture("versions") as { version: number }[], mockVersions, v => String(v.version));
assertShape("conflict_409", fixture("conflict_409"), mockConflict);
assertKeyed("templates", fixture("templates") as { id: string }[], mockTemplates, t => t.id);
assertKeyed("pipeline_list", fixture("pipeline_list") as { doc_id: string }[], mockPipelineList, p => p.doc_id);
assertShape("schema", fixture("schema"), mockSchema);
assertShape("open_document", fixture("open_document"), mockOpenDocument);

// The manifest fixture is the recorded run that fails: the mock for that scenario must say the same.
assert.equal(mockManifests.withError.run_id, fixture("run_manifest").run_id);
assert.equal(mockManifests.withError.status, fixture("run_manifest").status);

// Dataset reference and refs/output_preview survive the recursive check even when they are optional.
const manifest = fixture("run_manifest");
assert.ok(manifest.dataset && "copy_path" in manifest.dataset, "el fixture canónico perdió DatasetRef.copy_path");
assert.ok(manifest.nodes.some((n: { refs?: unknown; output_preview?: unknown }) => n.refs && n.output_preview), "el fixture canónico perdió refs/output_preview");
assertShape("DatasetRef", manifest.dataset, mockManifests.withError.dataset);

// Every edge of a template mock joins ports that exist in the backend catalogue.
const ports = (kind: string, side: "inputs" | "outputs") => snapshot.kinds.find(k => k.kind === kind)?.[side].map(p => p.name) ?? [];
for (const template of mockTemplates) {
  const kindOf = new Map(template.nodes.map(n => [n.id, n.kind]));
  for (const edge of template.edges) {
    assert.ok(ports(kindOf.get(edge.source) ?? "", "outputs").includes(edge.sourceHandle), `${template.id}: ${edge.id} sale de un puerto que no existe (${edge.sourceHandle})`);
    assert.ok(ports(kindOf.get(edge.target) ?? "", "inputs").includes(edge.targetHandle), `${template.id}: ${edge.id} llega a un puerto que no existe (${edge.targetHandle})`);
  }
}

// Every literal t("pipeline.…") key used by the module exists in both locales.
const sourceFiles = (directory: URL): URL[] => readdirSync(directory, { withFileTypes: true }).flatMap(entry =>
  entry.isDirectory() ? sourceFiles(new URL(`${entry.name}/`, directory)) : /\.tsx?$/.test(entry.name) ? [new URL(entry.name, directory)] : []);
const leafAt = (tree: unknown, key: string) => key.split(".").reduce<unknown>((node, part) => (node && typeof node === "object" ? (node as Record<string, unknown>)[part] : undefined), tree);
const unresolved: string[] = [];
let used = 0;
for (const directory of ["../../src/components/pipeline/", "../../src/lib/pipeline/"]) {
  for (const file of sourceFiles(new URL(directory, import.meta.url))) {
    for (const [, key] of readFileSync(file, "utf8").matchAll(/\bt\(\s*["'`](pipeline\.[A-Za-z0-9_.]+)["'`]/g)) {
      used++;
      for (const [locale, tree] of [["en", en], ["es", es]] as const) {
        if (typeof leafAt(tree, key) !== "string") unresolved.push(`${key} (${locale}) en ${file.pathname.split("/src/")[1]}`);
      }
    }
  }
}
assert.ok(used > 100, "el escaneo de claves t(\"pipeline.…\") no encontró las del módulo");
assert.deepEqual(unresolved, [], "claves t(\"pipeline.…\") sin texto en en.ts o es.ts");

// 4. The harness itself must fail on drift: an extra or missing key, or a mutated enum, is caught.
const conflict = fixture("conflict_409");
assert.deepEqual(drift(conflict, mockConflict), { extra: [], missing: [] });
assert.deepEqual(drift(conflict, { ...mockConflict, invented: 1 }).extra, ["$.invented"]);
const { origin: _origin, ...withoutOrigin } = mockConflict;
assert.deepEqual(drift(conflict, withoutOrigin).missing, ["$.origin"]);
assert.throws(() => assert.deepEqual([...STAGES, "invented"], enums.Stage));
assert.throws(() => assert.deepEqual(STAGES.slice(1), enums.Stage));

console.log("pipeline-parity: OK");
