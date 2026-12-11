import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ConfigPanel } from "../../src/components/pipeline/ConfigPanel";
import { LocaleProvider, type Locale } from "../../src/lib/i18n/index";
import { en } from "../../src/lib/i18n/en";
import { es } from "../../src/lib/i18n/es";
import type { NodeKind } from "../../src/components/pipeline/nodeTypes";
import type { PipelineNodeData } from "../../src/components/pipeline/nodes/PipelineNode";
import type { NodeResult } from "../../src/lib/api";

const h = React.createElement;
const render = (kind: NodeKind | null, locale: Locale, params: Record<string, unknown> = {}, data: Partial<PipelineNodeData> = {}) =>
  renderToStaticMarkup(h(LocaleProvider, { defaultLocale: locale, children: h(ConfigPanel, {
    node: kind ? { id: "node-1", position: { x: 0, y: 0 }, data: { kind, params, ...data } as PipelineNodeData } : null,
    columnNames: ["text", "target", "<script>column</script>"],
    numericColumns: ["target"], datasetInfo: null, onParamsChange: () => {},
  }) }));

const samples = [
  ["trainModel", "Columna objetivo", "Target column"],
  ["tokenize", "Columna de texto", "Text column"],
  ["exportPDF", "Título del reporte", "Report title"],
  ["customPython", "Código Python", "Python Code"],
] as const;

for (const [kind, spanish, english] of samples) {
  const esHtml = render(kind, "es");
  const enHtml = render(kind, "en");
  assert.ok(esHtml.includes(spanish), `${kind}: Spanish copy`);
  assert.ok(enHtml.includes(english), `${kind}: English copy`);
  assert.notEqual(esHtml, enHtml, `${kind}: locale changes the markup`);
  for (const html of [esHtml, enHtml]) {
    assert.ok(!html.includes("pipeline.config."), `${kind}: all keys resolve`);
    assert.ok(!html.includes("<script>column"), `${kind}: column names are escaped`);
  }
}

// Translation changes must not change the persisted algorithm/tokenizer/port IDs.
for (const locale of ["es", "en"] as const) {
  assert.match(render("trainModel", locale), /value="logistic_regression"/);
  assert.match(render("tokenize", locale), /value="regex_word"/);
  assert.match(render("customPython", locale, { io_contract: { inputs: [{ name: "features", type: "DataFrame" }], outputs: [] } }), /value="DataFrame"/);
  assert.ok(!render(null, locale).includes("pipeline.config."));
  const errorHtml = render("trainModel", locale, {}, { status: "error", result: { status: "error", error: "<img src=x>" } });
  assert.ok(errorHtml.includes("&lt;img src=x&gt;"), "backend errors are escaped");
  assert.ok(errorHtml.includes(locale === "es" ? "Vista previa" : "Preview"), "translated result tabs");
  assert.ok(errorHtml.includes("bg-[var(--error)]/10"), "error text and background retain contrast");
}

// Select the existing preview tab for SSR without changing the production API.
const reactRuntime = createRequire(import.meta.url)("react") as typeof React;
const useState = reactRuntime.useState;
reactRuntime.useState = ((initial: unknown) => useState(initial === "config" ? "preview" : initial)) as typeof React.useState;
try {
  for (const locale of ["es", "en"] as const) {
    // Export PDF is a supported backend result; the legacy NodeResult metrics union only lists ML tasks.
    const pdfResult = { status: "success", metrics: { task: "export_pdf", filename: "report.pdf", size_bytes: 2048, pages: 3 } } as unknown as NodeResult;
    const pdf = render("exportPDF", locale, {}, { status: "success", result: pdfResult });
    assert.ok(pdf.includes(locale === "es" ? "Reporte generado" : "Report generated"));
    assert.ok(pdf.includes(locale === "es" ? "Descargar PDF" : "Download PDF"));
    assert.ok(pdf.includes("2.0 KB · 3"), "PDF units and counts interpolate");
    assert.ok(!pdf.includes("pipeline.config."));
  }
} finally {
  reactRuntime.useState = useState;
}

function leaves(value: unknown, prefix = ""): Record<string, string> {
  if (typeof value === "string") { assert.ok(value.trim(), `nonempty ${prefix}`); return { [prefix]: value }; }
  return Object.assign({}, ...Object.entries(value as Record<string, unknown>).map(([key, child]) => leaves(child, `${prefix}.${key}`)));
}
const enKeys = leaves(en.pipeline.config);
const esKeys = leaves(es.pipeline.config);
assert.deepEqual(Object.keys(enKeys), Object.keys(esKeys), "dictionary leaf parity");
for (const key of Object.keys(enKeys)) {
  const vars = (text: string) => [...text.matchAll(/(?<!%)\{(\w+)\}/g)].map(match => match[1]).sort();
  assert.deepEqual(vars(enKeys[key]), vars(esKeys[key]), `interpolation parity: ${key}`);
}

const source = readFileSync(new URL("../../src/components/pipeline/ConfigPanel.tsx", import.meta.url), "utf8");
assert.equal((source.match(/@pipeline-ui-gate/g) ?? []).length, 1, "migrated component joins C-1");
assert.ok(!/#[0-9a-fA-F]{3,8}/.test(source), "all component-owned colours use tokens");
console.log("pipeline-config-i18n: OK");
