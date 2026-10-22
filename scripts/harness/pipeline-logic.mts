import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mockCatalog } from "../../src/lib/pipeline/mocks";
import type { CatalogResponse, Graph, GraphEdge, GraphNode, NodeSpec, ValidationIssue } from "../../src/lib/pipeline/contracts";
import { validateGraph, mergeIssues } from "../../src/lib/pipeline/validation";
import {
  autoWirePlan, compatibleTargets, explainIncompatible, incompatibleMessage, portTypeOf, suggestedAfter, wouldCreateCycle,
} from "../../src/lib/pipeline/compat";
import { interpolateSteps, pickL10n, specOf } from "../../src/lib/pipeline/catalogText";
import { arrangeByStage, COLUMN_GAP, NODE_CARD_WIDTH, nodeCardHeight, ROW_GAP } from "../../src/lib/pipeline/layout";
import { STAGE_COLORS, STAGE_ICONS, STAGE_ORDER } from "../../src/components/pipeline/stages";
import { MaturityBadge } from "../../src/components/pipeline/MaturityBadge";
import { DemoRunBadge } from "../../src/components/pipeline/run/DemoRunBadge";
import { LocaleProvider } from "../../src/lib/i18n/index";
import { chrome } from "../../src/lib/ui/chrome";

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const node = (id: string, kind: string, params: Record<string, unknown> = {}, x = 0, y = 0): GraphNode => ({ id, kind, params, position: { x, y } });
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): GraphEdge => ({ id: `e-${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle });
const find = (issues: ValidationIssue[], code: string, nodeId?: string) => issues.filter(i => i.code === code && (nodeId === undefined || i.node_id === nodeId));

// The rules about a NumpyArray consumer and an Any input are exercised on a copy that adds them by hand, so the
// shipped nodes that take those types are left out of it.
const catalog: CatalogResponse = clone(mockCatalog);
const takesTensor = (n: NodeSpec) => n.inputs.some(p => p.type === "NumpyArray" || p.type === "Any");
const withoutTensorTakers: CatalogResponse = { ...catalog, nodes: clone(catalog.nodes.filter(n => !takesTensor(n))) };
const synthetic: CatalogResponse = clone(withoutTensorTakers);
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
  edges: [edge("src", "df", "p", "data")],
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
  nodes: [node("loop", "trainNeuralNetwork", { epochs: 2 }), node("f", "filterRows", { condition: "x" })],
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
const noAlt = explainIncompatible({ targetSpec: filterSpec, targetPort: "df", sourceSpec: numpySource, sourcePort: "arr" }, withoutTensorTakers);
assert.equal(noAlt.alternative, undefined, "no consumer of NumpyArray left in the catalogue");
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
assert.deepEqual([second?.source, second?.sourceHandle, second?.targetHandle], ["v1", "df", "data"], "the other required input takes the anchor's compatible output");
const lone = autoWirePlan(padSpec, catalog, { nodes: [node("d", "dataSource")], edges: [] }, { nodeId: "d", port: "df" });
assert.deepEqual(lone.map(w => w.targetHandle), ["data"], "vocab has no producer, so it is not invented");
assert.deepEqual(autoWirePlan(padSpec, catalog, flow, null), []);
const ancestor = autoWirePlan(padSpec, catalog, { nodes: [node("d", "dataSource"), node("v1", "buildVocab"), node("m", "trainNeuralNetwork")], edges: [edge("d", "df", "v1", "df"), edge("v1", "df", "m", "df")] }, { nodeId: "m", port: "df" });
assert.deepEqual(ancestor.map(w => `${w.source}.${w.sourceHandle}>${w.targetHandle}`).sort(), ["m.df>data", "v1.vocab>vocab"], "required inputs may come from near ancestors");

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

// 7. «Ordenar» -------------------------------------------------------------------
const messy: Graph = {
  nodes: [
    node("tr", "trainNeuralNetwork", { epochs: 3 }, 900, 500),
    node("f1", "filterRows", { condition: "a" }, 40, 10),
    node("v", "buildVocab", {}, 700, 30),
    node("d", "dataSource", {}, 400, 200),
    node("u", "doesNotExist", {}, 50, 50),
  ],
  edges: [edge("d", "df", "v", "df"), edge("v", "df", "tr", "df"), edge("d", "df", "f1", "df")],
};
const before = JSON.stringify(messy);
const arranged = arrangeByStage(messy, catalog).positions;
assert.equal(JSON.stringify(messy), before, "the graph passed in is never mutated");
assert.deepEqual(Object.keys(arranged).sort(), ["d", "f1", "tr", "u", "v"]);
assert.equal(arranged.d.x, arranged.f1.x, "same stage, same column");
assert.equal(arranged.v.x - arranged.d.x, NODE_CARD_WIDTH + COLUMN_GAP);
assert.equal(arranged.tr.x - arranged.v.x, NODE_CARD_WIDTH + COLUMN_GAP);
assert.equal(NODE_CARD_WIDTH, 220);
assert.equal(COLUMN_GAP, 48);
assert.equal(ROW_GAP, 24);
assert.equal(arranged.f1.y - arranged.d.y, nodeCardHeight(specOf(catalog, "dataSource") as NodeSpec) + ROW_GAP, "topological order inside the column, 24 px apart");
assert.ok(arranged.u.x > arranged.tr.x, "unknown kinds go to the last column instead of vanishing");
assert.equal(Math.min(...Object.values(arranged).map(p => p.x)), 40, "the layout keeps the top-left corner of the existing one");
assert.equal(Math.min(...Object.values(arranged).map(p => p.y)), 10);
assert.deepEqual(arrangeByStage({ nodes: [], edges: [] }, catalog).positions, {});
const loopArranged = arrangeByStage(cycleGraph, catalog).positions;
assert.equal(Object.keys(loopArranged).length, 2, "cycles still get a position");
assert.deepEqual(arrangeByStage(messy, catalog).positions, arranged, "deterministic");

// 8. stages ---------------------------------------------------------------------
assert.deepEqual([...STAGE_ORDER], ["data", "prepare", "model", "physics", "results", "advanced"]);
for (const stage of STAGE_ORDER) {
  assert.ok(STAGE_COLORS[stage], stage);
  assert.ok(STAGE_ICONS[stage], stage);
}
assert.deepEqual(STAGE_COLORS, { data: "#4DA3FF", prepare: "#2DD4BF", model: "#A78BFA", physics: "#F5C518", results: "#FB923C", advanced: "var(--ink-muted)" });
for (const color of Object.values(STAGE_COLORS)) {
  const m = /^#([0-9A-F]{2})([0-9A-F]{2})([0-9A-F]{2})$/i.exec(color);
  if (!m) continue;
  const [r, g, b] = [m[1], m[2], m[3]].map(v => parseInt(v, 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const hue = max === min ? 0 : (max === r ? ((g - b) / (max - min)) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4) * 60;
  const h = (hue + 360) % 360;
  assert.ok(h < 285 || h > 345, `${color} must not be magenta (hue ${h})`);
}

// 9. maturity and Demo badges ---------------------------------------------------
const h = React.createElement;
const render = (child: React.ReactNode, locale: "es" | "en" = "es") => renderToStaticMarkup(h(LocaleProvider, { defaultLocale: locale, children: child }));
const beta = render(h(MaturityBadge, { maturity: "beta", variant: "compact" }));
assert.match(beta, />Beta</);
assert.ok(beta.includes(chrome.pill.warn.text), "beta uses the warn tone");
assert.ok(beta.includes("Funciona, pero su interfaz puede cambiar."), "the D-224 definition is the tooltip");
const demo = render(h(MaturityBadge, { maturity: "demo", variant: "compact" }));
assert.match(demo, />Demo</);
assert.match(demo, /dashed/);
assert.ok(demo.includes("Ilustrativo: sin garantía de resultado."));
assert.equal(render(h(MaturityBadge, { maturity: "stable", variant: "compact" })), "");
const stablePill = render(h(MaturityBadge, { maturity: "stable", variant: "pill", showStable: true }));
assert.match(stablePill, />Estable</);
assert.ok(stablePill.includes("Probado, con contrato de puertos y test."));
assert.ok(stablePill.includes(chrome.pill.ok.text));
assert.equal(render(h(MaturityBadge, { maturity: "stable", variant: "pill" })), "", "stable stays silent unless asked");
assert.match(render(h(MaturityBadge, { maturity: "beta", variant: "pill" })), /<span[^>]*rounded-full/);
assert.match(render(h(MaturityBadge, { maturity: "beta", variant: "compact" }), "en"), />Beta</);
assert.match(render(h(MaturityBadge, { maturity: "stable", variant: "pill", showStable: true }), "en"), />Stable</);

const badge = render(h(DemoRunBadge, { nodes: ["Replay buffer"] }));
assert.match(badge, />Con nodos Demo</);
assert.match(badge, /aria-label="[^"]*Replay buffer[^"]*"/);
assert.match(badge, /title="[^"]*Replay buffer[^"]*"/);
assert.match(badge, /border-dashed/);
assert.match(badge, /lucide-flask-conical/);
assert.ok(badge.includes("sus resultados son ilustrativos y no tienen garantía"));
assert.ok(render(h(DemoRunBadge, { nodes: ["A", "B"] })).includes("(A, B)"));
assert.ok(render(h(DemoRunBadge, { nodes: ["<b>x</b>"] })).includes("&lt;b&gt;"), "node names are escaped");

console.log("pipeline-logic: OK");
