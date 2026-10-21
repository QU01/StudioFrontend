import assert from "node:assert/strict";
import { mockCatalog } from "../../src/lib/pipeline/mocks";
import type { CatalogResponse, Graph, GraphEdge, GraphNode, NodeSpec, ValidationIssue } from "../../src/lib/pipeline/contracts";
import { validateGraph, mergeIssues } from "../../src/lib/pipeline/validation";
import {
  autoWirePlan, compatibleTargets, explainIncompatible, incompatibleMessage, portTypeOf, suggestedAfter, wouldCreateCycle,
} from "../../src/lib/pipeline/compat";
import { interpolateSteps, pickL10n, specOf } from "../../src/lib/pipeline/catalogText";

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const node = (id: string, kind: string, params: Record<string, unknown> = {}, x = 0, y = 0): GraphNode => ({ id, kind, params, position: { x, y } });
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): GraphEdge => ({ id: `e-${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle });
const find = (issues: ValidationIssue[], code: string, nodeId?: string) => issues.filter(i => i.code === code && (nodeId === undefined || i.node_id === nodeId));

// The shipped mock catalogue has no NumpyArray consumer and no Any-input node; a derived copy covers both rules.
const catalog: CatalogResponse = clone(mockCatalog);
const synthetic: CatalogResponse = clone(mockCatalog);
const customPython = synthetic.nodes.find(n => n.kind === "customPython") as NodeSpec;
customPython.inputs[0].type = "Any";
const numpyTool: NodeSpec = clone(synthetic.nodes.find(n => n.kind === "trainModel") as NodeSpec);
numpyTool.kind = "numpyTool";
numpyTool.stage = "model";
numpyTool.inputs = [{ ...numpyTool.inputs[0], name: "arr", type: "NumpyArray" }];
synthetic.nodes.push(numpyTool);

// 1. client validation ---------------------------------------------------------
const graph1: Graph = {
  nodes: [
    node("t", "trainModel", {}),
    node("p", "padSequences", { max_length: 10 }),
    node("src", "dataSource"),
    node("x", "doesNotExist"),
  ],
  edges: [edge("src", "df", "p", "df")],
};
const issues1 = validateGraph(graph1, catalog);
const requiredParam = find(issues1, "REQUIRED_PARAM", "t");
assert.equal(requiredParam.length, 1);
assert.equal(requiredParam[0].param, "target");
assert.match(requiredParam[0].message_es, /Elige .*antes de ejecutar/);
assert.match(requiredParam[0].message_en, /Choose/);
assert.equal(find(issues1, "REQUIRED_PARAM", "p").length, 0);
const requiredInput = find(issues1, "REQUIRED_INPUT", "p");
assert.equal(requiredInput.length, 1);
assert.equal(requiredInput[0].port, "vocab");
assert.match(requiredInput[0].message_es, /Conecta la entrada Vocabulario\./, "the port is named by its type, as the node cards do");
assert.equal(find(issues1, "REQUIRED_INPUT", "t").length, 1, "trainModel df is required and unconnected");
assert.equal(find(issues1, "UNKNOWN_KIND", "x").length, 1);
assert.equal(find(issues1, "REQUIRED_INPUT", "src").length, 0);
assert.equal(validateGraph({ nodes: [], edges: [] }, catalog).length, 0);

const cycleGraph: Graph = {
  nodes: [node("A", "filterRows", { condition: "a > 1" }), node("B", "filterRows", { condition: "b > 1" })],
  edges: [edge("A", "df", "B", "df"), edge("B", "df", "A", "df")],
};
const cycles = find(validateGraph(cycleGraph, catalog), "CYCLE");
assert.equal(cycles.length, 1);
assert.deepEqual(cycles[0].nodes, ["A", "B"]);
assert.ok(cycles[0].node_id === "A");
assert.equal(find(validateGraph(cycleGraph, catalog), "REQUIRED_INPUT").length, 0);
const selfLoop = validateGraph({ nodes: [node("S", "filterRows", { condition: "c" })], edges: [edge("S", "df", "S", "df")] }, catalog);
assert.deepEqual(find(selfLoop, "CYCLE")[0].nodes, ["S"]);

const typeGraph: Graph = {
  nodes: [node("loop", "trainingLoop", { epochs: 2 }), node("f", "filterRows", { condition: "x" })],
  edges: [edge("loop", "model", "f", "df")],
};
const typeIssues = find(validateGraph(typeGraph, catalog), "PORT_TYPE");
assert.equal(typeIssues.length, 1);
assert.equal(typeIssues[0].node_id, "f");
assert.equal(typeIssues[0].port, "df");
assert.match(typeIssues[0].message_es, /trabaja con el tipo Tabla/);
assert.match(typeIssues[0].message_en, /works with type/);

// 2. merge without duplicates ------------------------------------------------
const clientParam = requiredParam[0];
const serverParam: ValidationIssue = { node_id: "t", param: "target", code: "REQUIRED_PARAM", message_es: "server", message_en: "server" };
const serverOther: ValidationIssue = { node_id: "p", code: "REQUIRED_INPUT", port: "vocab", message_es: "s", message_en: "s" };
const serverNew: ValidationIssue = { node_id: "p", code: "REQUIRED_PARAM", param: "max_length", message_es: "s", message_en: "s" };
const merged = mergeIssues([clientParam], [serverParam]);
assert.equal(merged.length, 1);
assert.equal(merged[0].message_es, clientParam.message_es, "the client copy wins on duplicates");
const merged2 = mergeIssues([clientParam, requiredInput[0]], [serverParam, serverOther, serverNew]);
assert.equal(merged2.length, 3);
assert.deepEqual(mergeIssues([], [serverParam, serverParam]).length, 1);
const clientCycle = cycles[0];
assert.equal(mergeIssues([clientCycle], [{ code: "CYCLE", nodes: ["B", "A"], message_es: "x", message_en: "x" }]).length, 1);

// 3. compatibility ---------------------------------------------------------
const vocab = compatibleTargets("Vocab", catalog, {});
const kindsOf = (list: NodeSpec[]) => list.map(s => s.kind);
assert.ok(kindsOf(vocab.fits).includes("padSequences"));
assert.ok(kindsOf(vocab.fits).includes("trainNeuralNetwork"), "optional inputs still accept the type");
assert.ok(!kindsOf(vocab.fits).includes("filterRows"));
assert.ok(kindsOf(vocab.hidden).includes("filterRows"));
assert.ok(kindsOf(vocab.hidden).includes("dataSource"), "nodes without inputs accept nothing");
assert.equal(vocab.fits.length + vocab.also.length + vocab.hidden.length, catalog.nodes.length);
const vocabAny = compatibleTargets("Vocab", synthetic, {});
assert.ok(kindsOf(vocabAny.also).includes("customPython"), "Any inputs and the advanced stage land in also");
assert.ok(!kindsOf(vocabAny.fits).includes("customPython"));
const frame = compatibleTargets("DataFrame", catalog, { sourceKind: "buildVocab", viaOutput: "vocab" });
assert.equal(frame.fits[0].kind, "padSequences", "suggestedNext of the source comes first");
const frame2 = compatibleTargets("DataFrame", catalog, { sourceKind: "dataSource" });
assert.equal(frame2.fits[0].kind, "tokenize");
const stageRank = (s: NodeSpec) => ["data", "prepare", "model", "physics", "results", "advanced"].indexOf(s.stage);
const rest = frame2.fits.slice(1).map(stageRank);
assert.deepEqual([...rest].sort((a, b) => a - b), rest, "after the suggestions fits follow the stage order");
assert.ok(kindsOf(frame2.also).includes("customPython"), "advanced nodes are listed as also");
assert.equal(compatibleTargets("Any", catalog, {}).hidden.length, catalog.nodes.filter(n => n.inputs.length === 0).length);
assert.deepEqual(compatibleTargets("Scalar", catalog, {}).fits.map(s => s.kind), []);

assert.equal(portTypeOf(graph1, catalog, "src", "df", "output"), "DataFrame");
assert.equal(portTypeOf(graph1, catalog, "p", "vocab", "input"), "Vocab");
assert.equal(portTypeOf(graph1, catalog, "p", "nope", "input"), undefined);
assert.equal(portTypeOf(graph1, catalog, "ghost", "df", "input"), undefined);

// 4. explanation of an incompatible drop -------------------------------------
const filterSpec = specOf(synthetic, "filterRows") as NodeSpec;
const numpySource = clone(filterSpec);
numpySource.kind = "numpySource";
numpySource.outputs = [{ ...numpySource.outputs[0], name: "arr", type: "NumpyArray" }];
const explained = explainIncompatible({ targetSpec: filterSpec, targetPort: "df", sourceSpec: numpySource, sourcePort: "arr" }, synthetic);
assert.equal(explained.expected, "DataFrame");
assert.equal(explained.actual, "NumpyArray");
assert.deepEqual(explained.alternative, { kind: "numpyTool", port: "arr" });
const withGraph: Graph = { nodes: [node("n1", "numpyTool"), node("s", "dataSource")], edges: [] };
const explainedGraph = explainIncompatible({ targetSpec: filterSpec, targetPort: "df", sourceSpec: numpySource, sourcePort: "arr" }, synthetic, withGraph);
assert.deepEqual(explainedGraph.alternative, { nodeId: "n1", port: "arr" }, "a free port of the open graph beats a new catalogue node");
const busy: Graph = { nodes: [node("n1", "numpyTool"), node("s", "dataSource")], edges: [edge("s", "df", "n1", "arr")] };
assert.deepEqual(explainIncompatible({ targetSpec: filterSpec, targetPort: "df", sourceSpec: numpySource, sourcePort: "arr" }, synthetic, busy).alternative, { kind: "numpyTool", port: "arr" });
const noAlt = explainIncompatible({ targetSpec: filterSpec, targetPort: "df", sourceSpec: numpySource, sourcePort: "arr" }, catalog);
assert.equal(noAlt.alternative, undefined, "no consumer of NumpyArray in the shipped mock catalogue");
const text = incompatibleMessage(explained, filterSpec, numpySource, "es");
assert.match(text, /«[^»]+» trabaja con el tipo Tabla y «[^»]+» entrega el tipo Tensor \(una matriz de números sin columnas\)\./);
assert.match(incompatibleMessage(explained, filterSpec, numpySource, "en"), /works with type/);

// 5. cycles --------------------------------------------------------------------
const chain: Graph = { nodes: [node("A", "filterRows"), node("B", "filterRows"), node("C", "filterRows")], edges: [edge("A", "df", "B", "df"), edge("B", "df", "C", "df")] };
assert.equal(wouldCreateCycle(chain, "B", "A"), true);
assert.equal(wouldCreateCycle(chain, "C", "A"), true, "indirect path");
assert.equal(wouldCreateCycle(chain, "A", "C"), false);
assert.equal(wouldCreateCycle(chain, "A", "A"), true);

// suggestions and automatic wiring ---------------------------------------------
const tokenize = specOf(catalog, "tokenize") as NodeSpec;
const flow: Graph = { nodes: [node("t1", "tokenize", { column: "text" }), node("v1", "buildVocab", { column: "text", min_freq: 2 })], edges: [edge("t1", "df", "v1", "df")] };
assert.deepEqual(suggestedAfter(tokenize, catalog, { nodes: [node("t1", "tokenize")], edges: [] }, "t1").map(s => s.spec.kind), ["buildVocab"]);
assert.deepEqual(suggestedAfter(tokenize, catalog, flow, "t1"), [], "already present downstream");
assert.deepEqual(suggestedAfter(tokenize, catalog, flow).map(s => s.spec.kind), []);
assert.equal(suggestedAfter(tokenize, catalog, { nodes: [], edges: [] })[0].viaOutput, "df");

const padSpec = specOf(catalog, "padSequences") as NodeSpec;
const wires = autoWirePlan(padSpec, catalog, flow, { nodeId: "v1", port: "vocab" });
assert.equal(wires.length, 2);
const primary = wires.find(w => w.primary);
assert.deepEqual([primary?.source, primary?.sourceHandle, primary?.targetHandle], ["v1", "vocab", "vocab"]);
const second = wires.find(w => !w.primary);
assert.deepEqual([second?.source, second?.sourceHandle, second?.targetHandle], ["v1", "df", "df"], "the other required input takes the anchor's compatible output");
const lone = autoWirePlan(padSpec, catalog, { nodes: [node("d", "dataSource")], edges: [] }, { nodeId: "d", port: "df" });
assert.deepEqual(lone.map(w => w.targetHandle), ["df"], "vocab has no producer, so it is not invented");
assert.deepEqual(autoWirePlan(padSpec, catalog, flow, null), []);
const ancestor = autoWirePlan(padSpec, catalog, { nodes: [node("d", "dataSource"), node("v1", "buildVocab"), node("m", "trainNeuralNetwork")], edges: [edge("d", "df", "v1", "df"), edge("v1", "df", "m", "df")] }, { nodeId: "m", port: "df" });
assert.deepEqual(ancestor.map(w => `${w.source}.${w.sourceHandle}>${w.targetHandle}`).sort(), ["m.df>df", "v1.vocab>vocab"], "required inputs may come from near ancestors");

// 6. catalogue texts -----------------------------------------------------------
const buildVocab = specOf(catalog, "buildVocab") as NodeSpec;
const stepsEs = interpolateSteps(buildVocab, { column: "texto", min_freq: 3 }, "es");
assert.ok(stepsEs.some(s => s.includes("fija la frecuencia mínima en 3")), stepsEs.join(" | "));
assert.ok(stepsEs.every(s => !s.includes("{min_freq}")));
assert.ok(stepsEs[0].includes("texto"));
assert.ok(interpolateSteps(buildVocab, { min_freq: 1200.5 }, "en").some(s => s.includes("1,200.5")));
const unset = interpolateSteps(buildVocab, {}, "es");
assert.ok(unset.every(s => !/\{(column|min_freq)\}/.test(s)), "unset params never leak a raw placeholder");
assert.equal(specOf(catalog, "nope"), undefined);
assert.equal(pickL10n({ es: "hola", en: "hello" }, "es"), "hola");
assert.equal(pickL10n({ en: "hello" } as unknown as NodeSpec["label"], "es"), "hello");
assert.equal(pickL10n({ es: "  ", en: "hello" }, "es"), "hello");
assert.equal(pickL10n({ es: "hola", en: "hello" }, "fr" as never), "hello");
assert.equal(pickL10n(undefined, "es"), "");
const hostile = interpolateSteps({ ...buildVocab, howTo: { ...buildVocab.howTo, steps: [{ es: "usa {column}", en: "use {column}" }] } }, { column: "<img src=x onerror=alert(1)>" }, "en");
assert.equal(hostile[0], "use <img src=x onerror=alert(1)>", "interpolation is plain text, React escapes it");

console.log("pipeline-logic: OK");
