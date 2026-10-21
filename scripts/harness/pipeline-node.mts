import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRequire } from "node:module";
import { LocaleProvider } from "../../src/lib/i18n/index";
import type { Locale } from "../../src/lib/i18n/index";
import type { NodeSpec } from "../../src/lib/pipeline/contracts";
import { mockCatalog } from "../../src/lib/pipeline/mocks";
import { IO_PORT_COLORS, NODE_META } from "../../src/components/pipeline/nodeTypes";
import { STAGE_COLORS } from "../../src/components/pipeline/stages";
import { PipelineNode, PipelineNodeView, shortError, type PipelineNodeData } from "../../src/components/pipeline/nodes/PipelineNode";

// The components under test are loaded as CommonJS by tsx, so React Flow's context must come from the same
// (CommonJS) copy; the ESM entry would be a second, unrelated context.
const { ReactFlowProvider } = createRequire(import.meta.url)("@xyflow/react") as typeof import("@xyflow/react");
const h = React.createElement;
const noop = () => {};
const render = (child: React.ReactNode, locale: Locale = "es") =>
  renderToStaticMarkup(h(ReactFlowProvider, null, h(LocaleProvider, { defaultLocale: locale, children: child })));
const spec = (kind: string): NodeSpec => mockCatalog.nodes.find(n => n.kind === kind) as NodeSpec;
const count = (haystack: string, needle: RegExp) => (haystack.match(needle) ?? []).length;

// React Flow warns when a Handle renders outside a real node wrapper; the harness has none.
const originalError = console.error;
const originalWarn = console.warn;
console.error = noop;
console.warn = noop;

const data = (kind: string, over: Partial<PipelineNodeData> = {}): PipelineNodeData =>
  ({ kind, params: {}, ...over }) as PipelineNodeData;
const card = (kind: string, over: Partial<PipelineNodeData> = {}, view: Record<string, unknown> = {}, locale: Locale = "es") =>
  render(h(PipelineNodeView, { id: "n1", data: data(kind, over), selected: false, spec: spec(kind), ...view } as never), locale);
const footer = (raw: string) => {
  const html = raw.replaceAll(" ", " ");
  const m = html.match(/<div[^>]*data-node-footer[\s\S]*?<\/div><\/div>|<div[^>]*data-node-footer[\s\S]*$/);
  assert.ok(m, "footer present");
  return m[0];
};

// ---------------------------------------------------------------- 1. the S3 states: icon AND text
{
  // Sin ejecutar
  let html = card("dataSource");
  assert.match(footer(html), /data-icon="CircleDashed"/);
  assert.ok(footer(html).includes("Sin ejecutar"));
  assert.match(html, /data-state="notRun"/);

  // Falta configurar (one and many required fields)
  const pad = { params: {} };
  html = card("padSequences", pad);
  assert.match(footer(html), /data-icon="TriangleAlert"/);
  assert.match(footer(html), /Falta: |Faltan \d+ campos/);
  assert.match(html, /data-state="missing"/);
  const ft = spec("filterRows");
  const required = ft.params.filter(p => p.required).length;
  html = card("filterRows", { params: {} });
  if (required === 1) assert.ok(footer(html).includes("Falta: "));
  else if (required > 1) assert.ok(footer(html).includes(`Faltan ${required} campos`));
  // once the fields are filled the warning goes away
  const filled = Object.fromEntries(ft.params.filter(p => p.required).map(p => [p.name, "x"]));
  html = card("filterRows", { params: filled });
  assert.ok(!footer(html).includes("Falta") && footer(html).includes("Sin ejecutar"));

  // En cola
  html = card("dataSource", { runStatus: "queued" });
  assert.match(footer(html), /data-icon="Circle"/);
  assert.ok(footer(html).includes("En cola"));

  // En espera
  html = card("dataSource", { runStatus: "waiting", waitingOn: "Cargar datos" });
  assert.match(footer(html), /data-icon="Hourglass"/);
  assert.ok(footer(html).includes("En espera: depende de «Cargar datos»"));
  assert.match(html, /border:1px dashed rgba\(255,255,255,0\.16\)/);
  assert.match(html, /background:var\(--surface-1\)/);

  // En curso con progreso
  html = card("dataSource", { runStatus: "running", progress: { current: 64, total: 100, unit: { es: "filas", en: "rows" }, phase: { es: "Analizando columnas", en: "Analysing columns" } } });
  assert.ok(footer(html).includes("Analizando columnas · 64 %"), footer(html));
  assert.match(footer(html), /role="progressbar"[^>]*aria-valuenow="64"|aria-valuenow="64"[^>]*role="progressbar"/);
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /data-state="running"/);
  const noPhase = card("dataSource", { runStatus: "running", progress: { current: 3, total: 10, unit: { es: "época", en: "epoch" } } });
  assert.ok(footer(noPhase).includes("época 3 de 10 · 30 %"), footer(noPhase));
  const indeterminate = card("dataSource", { runStatus: "running" });
  assert.ok(footer(indeterminate).includes("En curso") && !footer(indeterminate).includes("progressbar"));

  // Correcto: summary + duration
  html = card("dataSource", { runStatus: "success", summary: "12 400 filas", durationMs: 1200 });
  assert.match(footer(html), /data-icon="CircleCheck"/);
  assert.ok(footer(html).includes("12 400 filas") && footer(html).includes("1,2 s"), footer(html));
  assert.match(html, /data-state="success"/);
  const l10nSummary = card("dataSource", { runStatus: "success", summary: { es: "8 930 palabras", en: "8,930 words" } });
  assert.ok(footer(l10nSummary).includes("8 930 palabras"));
  assert.ok(footer(card("dataSource", { runStatus: "success", summary: { es: "8 930 palabras", en: "8,930 words" } }, {}, "en")).includes("8,930 words"));

  // En caché
  html = card("dataSource", { runStatus: "cached" });
  assert.match(footer(html), /data-icon="RotateCcw"/);
  assert.ok(footer(html).includes("En caché · sin cambios"));
  assert.match(card("dataSource", { runStatus: "success", cached: true }), /data-state="cached"/);

  // Error: short message only on the failing node, full text in the title
  const long = "No se encontró la columna «reseña_texto» en la tabla de entrada";
  html = card("dataSource", { runStatus: "error", errorShort: shortError(long), errorMessage: long, durationMs: 80 });
  assert.match(footer(html), /data-icon="CircleX"/);
  assert.ok(shortError(long).length <= 32 && shortError(long).endsWith("…"));
  assert.equal(shortError("Falta la columna"), "Falta la columna");
  assert.ok(footer(html).includes(shortError(long)));
  assert.ok(footer(html).includes(`title="${long}"`), "full message in the tooltip");
  assert.match(html, /data-state="error"/);
  assert.match(html, /border:1px solid var\(--error\)/);
  const nodeError = card("dataSource", { runStatus: "error" }, { run: { status: "error", error: { code: "X", message_es: "Algo salió mal en este paso del flujo", message_en: "Something broke in this step of the flow", fix_steps_es: [], fix_steps_en: [], detail: "" } } });
  assert.ok(footer(nodeError).includes("Algo salió mal en este paso …") || footer(nodeError).includes(shortError("Algo salió mal en este paso del flujo")));
  assert.ok(footer(nodeError).includes('title="Algo salió mal en este paso del flujo"'));
  assert.ok(footer(card("dataSource", { runStatus: "error" }, { run: { status: "error", error: { code: "X", message_es: "es", message_en: "Something broke", fix_steps_es: [], fix_steps_en: [], detail: "" } } }, "en")).includes("Something broke"));

  // Omitido: opacity .55 and the cause
  html = card("dataSource", { runStatus: "skipped", skippedBecause: "Filtrar filas" });
  assert.match(footer(html), /data-icon="CircleSlash"/);
  assert.ok(footer(html).includes("Omitido: depende de «Filtrar filas», que falló"));
  assert.match(html, /opacity:0\.55/);
  assert.ok(!/opacity:0\.55/.test(card("dataSource", { runStatus: "success" })), "only skipped cards fade");

  // Detenido
  html = card("dataSource", { runStatus: "stopped" });
  assert.match(footer(html), /data-icon="Square"/);
  assert.ok(footer(html).includes("Detenido"));

  // Desactualizado: chip + dashed warning border, footer keeps the last result
  html = card("dataSource", { runStatus: "success", summary: "12 400 filas", stale: true });
  assert.ok(html.includes("Desactualizado") && /data-icon="RefreshCw"/.test(html));
  assert.ok(html.includes("Un nodo anterior cambió. Ejecutar repite sólo lo afectado."), "tooltip hint");
  assert.match(html, /border:1px dashed var\(--warning\)/);
  assert.ok(footer(html).includes("12 400 filas"));
  assert.ok(card("dataSource", { dirty: true }).includes("Desactualizado"), "legacy dirty flag still shows the chip");

  // Destino incompatible
  html = card("dataSource", { incompatibleTarget: true });
  assert.match(html, /data-incompatible="true"/);
  assert.match(html, /border:1px solid color-mix\(in srgb, var\(--error\) 60%, transparent\)/);
  assert.ok(!card("dataSource").includes("data-incompatible"));
}

// ---------------------------------------------------------------- 2. QUO touched and selection
{
  const touched = card("dataSource", { touchedByQuo: true });
  assert.ok(touched.includes(">QUO<") && touched.includes("Lo añadió o cambió QUO en su último turno"));
  assert.match(touched, /class="[^"]*quo-touched/);
  assert.ok(!card("dataSource").includes(">QUO<") && !card("dataSource").includes("quo-touched\""));
  assert.match(touched, /prefers-reduced-motion/);
  assert.ok(card("dataSource", { agentAdded: true }).includes("quo-touched"), "legacy agentAdded keeps highlighting");

  const selected = card("dataSource", {}, { selected: true });
  assert.match(selected, /aria-pressed="true"/);
  assert.match(selected, /border:1px solid var\(--electric\)/);
  assert.match(selected, /0 0 0 3px color-mix\(in srgb, var\(--electric\) 22%, transparent\)/);
  assert.match(card("dataSource"), /aria-pressed="false"/);
  assert.match(card("dataSource", {}, {}), /border:1px solid rgba\(255,255,255,0\.10\)/);
}

// ---------------------------------------------------------------- 3. maturity badges and header
{
  assert.ok(card("replayBuffer").includes(">Demo<"));
  assert.ok(card("trainingLoop").includes(">Beta<"));
  const stable = card("dataSource");
  assert.ok(!stable.includes(">Demo<") && !stable.includes(">Beta<") && !stable.includes(">Estable<"));
  const html = card("buildVocab");
  assert.ok(html.includes("Construir vocabulario"), "catalogue name");
  assert.ok(html.includes(STAGE_COLORS.prepare), "stage tile uses the stage colour");
  assert.match(html, /height:44px/);
  assert.ok(card("buildVocab", {}, {}, "en").includes(spec("buildVocab").label.en));
  assert.ok(card("buildVocab", { label: "Mi vocabulario" }).includes("Mi vocabulario"), "graph label wins");
  assert.match(html, /width:220px/);
  const hostile = card("buildVocab", { label: "<script>alert(1)</script>" });
  assert.ok(!hostile.includes("<script>") && hostile.includes("&lt;script&gt;"), "labels are escaped");
}

// ---------------------------------------------------------------- 4. typed handles
{
  const html = card("padSequences");
  assert.ok(html.includes('aria-label="Puerto de entrada vocab: Vocabulario"'), "input handle name");
  assert.ok(html.includes('aria-label="Puerto de salida df: Tabla"'), "output handle name");
  assert.ok(html.includes('data-handleid="vocab"'), "handle ids are the port names");
  assert.ok(html.includes("Vocabulario") && html.includes("Tabla"), "ports are labelled by type");
  assert.match(html, /height:24px/);

  // NumpyArray reads «Tensor»
  const tensorSpec: NodeSpec = { ...spec("padSequences"), inputs: [{ name: "x", type: "NumpyArray", required: false, description: { es: "Matriz", en: "Matrix" } }] };
  const tensor = card("padSequences", {}, { spec: tensorSpec });
  assert.ok(tensor.includes('aria-label="Puerto de entrada x: Tensor"') && tensor.includes(">Tensor<"));
  assert.ok(tensor.includes("Matriz"), "catalogue description in the tooltip");

  // required input with no connection: label in warning, plus a non-colour hint
  const bare = card("padSequences", {}, { connectedInputs: new Set<string>() });
  assert.match(bare, /color:var\(--warning\)/);
  const wired = card("padSequences", {}, { connectedInputs: new Set<string>(["vocab", "df", "data"]) });
  assert.ok(!wired.includes("Conecta la entrada"), "connected inputs carry no hint");
  assert.ok(bare.includes("Conecta la entrada"), "hint text for the unconnected required input");
  assert.ok(count(bare, /color:var\(--warning\)/g) > count(wired, /color:var\(--warning\)/g));

  // DataFrame labels stay muted, the other types use their R-7 colour
  assert.match(card("dataSource"), /color:var\(--ink-muted\)[^"]*"[^>]*>Tabla</);
  assert.ok(card("padSequences").includes(`color:${IO_PORT_COLORS.Vocab}`));
}

// ---------------------------------------------------------------- 5. fallback without catalogue (connected component)
{
  const props = { id: "n1", type: "pipeline", data: data("dataSource"), selected: false, dragging: false, zIndex: 0, isConnectable: true, positionAbsoluteX: 0, positionAbsoluteY: 0, draggable: true, selectable: true, deletable: true };
  const html = render(h(PipelineNode, props as never));
  assert.ok(html.includes(NODE_META.dataSource.label), "NODE_META label as fallback");
  assert.ok(html.includes('aria-label="Puerto de salida df: Tabla"'), "contract ports as fallback");
  assert.ok(!html.includes("Falta"), "no catalogue, no required-field warning");
  const view = render(h(PipelineNodeView, { id: "n1", data: data("dataSource"), selected: false } as never));
  assert.ok(view.includes(NODE_META.dataSource.label));
  const unknown = render(h(PipelineNodeView, { id: "n1", data: data("noSuchKind"), selected: false } as never));
  assert.ok(unknown.includes("noSuchKind"), "an unknown kind does not crash");
}

// ---------------------------------------------------------------- 6. IO_PORT_COLORS R-7
{
  assert.deepEqual(IO_PORT_COLORS, {
    DataFrame: "#4DA3FF", Vocab: "#5EEAD4", NumpyArray: "#C4B5FD", TorchModel: "#F472B6", Dict: "#FBBF24",
    Scalar: "#A5B4FC", Any: "#9AA6B4", DomainModel: "#FDBA74", Theta: "#F5C518", QoIs: "#5CC8E8",
  });
  assert.ok(!Object.values(IO_PORT_COLORS).some(c => c.toLowerCase() === "#e23ec0"), "no brand magenta");
  assert.equal(IO_PORT_COLORS.DomainModel, "#FDBA74");
  assert.ok(!Object.values(NODE_META).some(m => m.color.toLowerCase() === "#e23ec0"), "NODE_META physics colour is the stage colour");
  assert.equal(NODE_META.domainModel.color, STAGE_COLORS.physics);
}

console.error = originalError;
console.warn = originalWarn;
console.log("pipeline-node: OK");
