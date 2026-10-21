import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Node } from "@xyflow/react";
import { LocaleProvider } from "../../src/lib/i18n/index";
import type { Locale } from "../../src/lib/i18n/index";
import type { NodeSchema, NodeSpec, ValidationIssue } from "../../src/lib/pipeline/contracts";
import { mockCatalog } from "../../src/lib/pipeline/mocks";
import { ConfigPanel } from "../../src/components/pipeline/ConfigPanel";
import type { PipelineNodeData } from "../../src/components/pipeline/nodes/PipelineNode";

const h = React.createElement;
const noop = () => {};
const render = (child: React.ReactNode, locale: Locale = "es") =>
  renderToStaticMarkup(h(LocaleProvider, { defaultLocale: locale, children: child }));

const baseSpec = mockCatalog.nodes.find(n => n.kind === "trainModel") as NodeSpec;
assert.ok(baseSpec, "the mock catalogue has trainModel");
const requiredTarget = (type: "string" | "column" = "string"): NodeSpec => ({
  ...baseSpec,
  params: baseSpec.params.map(p =>
    p.name === "target" ? { ...p, required: true, type, columnSource: type === "column" ? "input:df" : undefined } : p),
});

const node = (kind: PipelineNodeData["kind"], params: Record<string, unknown> = {}): Node<PipelineNodeData> => ({
  id: "train", position: { x: 0, y: 0 }, data: { kind, params, status: "idle" },
});
const panel = (extra: Record<string, unknown> = {}, n: Node<PipelineNodeData> | null = node("trainModel")) =>
  h(ConfigPanel, {
    node: n, columnNames: ["a", "b"], numericColumns: ["a"], datasetInfo: null, onParamsChange: noop, ...extra,
  });

/** The opening tag of the control that carries the data-field marker. */
const controlTag = (html: string, field: string) => {
  const match = html.match(new RegExp(`<(?:select|input|textarea)[^>]*data-field="${field}"[^>]*>`));
  assert.ok(match, `a control marked data-field="${field}" exists`);
  return match[0];
};

// ---------------------------------------------------------------- 0. no new props: identical legacy render
{
  const html = render(panel());
  assert.ok(!html.includes("obligatorio"), "no spec, nothing is required");
  assert.ok(!html.includes("aria-invalid"), "no issues, nothing is invalid");
  assert.ok(!html.includes("aria-readonly"), "not running, nothing is read-only");
  assert.ok(!html.includes("Los cambios se aplican al momento"), "the footer only appears with the new props");
  assert.ok(!html.includes("Columnas desconocidas"), "no schema, no unknown notice");
}

// ---------------------------------------------------------------- 1. required marker
{
  const html = render(panel({ spec: requiredTarget() }));
  assert.match(html, /\*<\/span><span class="sr-only">obligatorio<\/span>/, "asterisk plus hidden text");
  assert.match(html, /aria-hidden="true"[^>]*>\*<\/span>/, "the asterisk is decorative");
  assert.match(html, /var\(--warning\)[^"]*"[^>]*aria-hidden="true"|aria-hidden="true"[^>]*var\(--warning\)/, "the asterisk is warning-coloured");
  assert.equal((html.match(/<span class="sr-only">obligatorio<\/span>/g) ?? []).length, 1, "only the required field is marked");
  assert.ok(!html.includes("Este campo es obligatorio."), "a required field without an issue shows no error yet");
  const en = render(panel({ spec: requiredTarget() }), "en");
  assert.ok(en.includes('<span class="sr-only">required</span>'), "English hidden text");
}

// ---------------------------------------------------------------- 2. live-validation field error
{
  const issues: ValidationIssue[] = [
    { node_id: "train", param: "target", code: "REQUIRED_PARAM", message_es: "Falta target", message_en: "target missing" },
    { node_id: "other", param: "algorithm", code: "REQUIRED_PARAM", message_es: "x", message_en: "x" },
  ];
  const html = render(panel({ spec: requiredTarget(), issues }));
  const tag = controlTag(html, "target");
  assert.match(tag, /aria-invalid="true"/, "the control is invalid");
  const described = tag.match(/aria-describedby="([^"]+)"/);
  assert.ok(described, "the control points at its error");
  assert.match(html, new RegExp(`id="${described[1]}"[^>]*>[^<]*Este campo es obligatorio\\.`), "the described node holds the error text");
  assert.match(tag, /var\(--warning\)/, "warning border");
  assert.equal((html.match(/Este campo es obligatorio\./g) ?? []).length, 1, "another node's issue is ignored");
  assert.ok(!controlTag(html, "algorithm").includes("aria-invalid"), "other fields stay valid");
  const ok = render(panel({ spec: requiredTarget(), issues: [] }));
  assert.ok(!controlTag(ok, "target").includes("aria-invalid"), "no issue, no invalid state");
}

// ---------------------------------------------------------------- 3. read-only while running
{
  const html = render(panel({ spec: requiredTarget(), running: true }));
  assert.ok(html.includes("Ejecutando: la edición se reactiva al terminar o al detener."), "read-only notice");
  assert.match(html, /<fieldset[^>]*disabled/, "the form is one disabled group");
  for (const field of ["algorithm", "target"]) {
    const tag = controlTag(html, field);
    assert.match(tag, /aria-readonly="true"/, `${field} is aria-readonly`);
    assert.match(tag, /disabled/, `${field} cannot be edited`);
  }
  const idle = render(panel({ spec: requiredTarget(), running: false }));
  assert.ok(!idle.includes("Ejecutando:"), "no notice when idle");
  assert.ok(!/<fieldset[^>]*disabled/.test(idle), "editable when idle");
  const text = render(panel({ spec: requiredTarget(), running: true }, node("filterRows")));
  assert.match(controlTag(text, "value"), /readOnly=""|readonly=""/i, "text inputs are readOnly");
}

// ---------------------------------------------------------------- 4. footer notes
{
  const three = render(panel({ spec: requiredTarget(), dependentsCount: 3 }));
  assert.ok(three.includes("Los cambios se aplican al momento; «Guardar versión» los fija."), "applied note");
  assert.ok(three.includes("Si cambias un valor, se marcarán para volver a ejecutar este nodo y los 3 que dependen de él."), "impactOther with the real count");
  const one = render(panel({ spec: requiredTarget(), dependentsCount: 1 }));
  assert.ok(one.includes("este nodo y el que depende de él."), "impactOne");
  const none = render(panel({ spec: requiredTarget(), dependentsCount: 0 }));
  assert.ok(none.includes("Si cambias un valor, se marcará para volver a ejecutar este nodo."), "impactNone");
  assert.ok(!none.includes("que dependen de él"), "no dependants, no count");
  const en = render(panel({ spec: requiredTarget(), dependentsCount: 3 }), "en");
  assert.ok(en.includes("Changes apply right away; «Save version» locks them in."), "English applied note");
}

// ---------------------------------------------------------------- 5. focus the field
{
  const html = render(panel({ spec: requiredTarget(), focusField: "target" }));
  assert.match(controlTag(html, "target"), /data-autofocus="true"/, "the target control is the autofocus one");
  assert.ok(!/data-autofocus/.test(controlTag(html, "algorithm")), "only that control");
  const none = render(panel({ spec: requiredTarget() }));
  assert.ok(!none.includes("data-autofocus"), "no focus request, no autofocus");
}

// ---------------------------------------------------------------- 6. column selectors from the inferred schema
const known: NodeSchema = {
  status: "known",
  columns: [{ name: "a", dtype: "int64" }, { name: "b", dtype: "string" }, { name: "reseña_tokens", dtype: "list", created_by: "Tokenizar" }],
};
{
  const html = render(panel({ spec: requiredTarget("column"), schema: known }, node("trainModel")));
  assert.ok(html.includes('value="reseña_tokens"'), "the inferred column is offered without running");
  assert.ok(html.includes('value="a"') && html.includes('value="b"'), "the dataset columns too");
  assert.ok(html.includes("Sugerida: la crea «Tokenizar», sin ejecutar antes"), "the created-upstream hint");
  assert.equal((html.match(/<option[^>]*>[^<]*Sugerida: la crea/g) ?? []).length, 1, "only the created column's option is hinted");
  assert.ok(!/<option value="a"[^>]*>[^<]*Sugerida/.test(html), "dataset columns carry no hint");
  assert.ok(!html.includes("Columnas desconocidas"), "a known schema is not unknown");
  assert.ok(!controlTag(html, "target").includes("disabled"), "the select stays editable");
  const chosen = render(panel({ spec: requiredTarget("column"), schema: known }, node("trainModel", { target: "reseña_tokens" })));
  assert.match(chosen, /<option value="reseña_tokens" selected=""/, "the saved value stays selected");
}

// ---------------------------------------------------------------- 7. unknown schema explained, run up to here
{
  const unknown: NodeSchema = { status: "unknown", columns: [], unknown_until: "TF-IDF" };
  let ran = 0;
  const html = render(panel({ spec: requiredTarget("column"), schema: unknown, onRunUpToHere: () => { ran++; } }));
  assert.ok(html.includes("Columnas desconocidas hasta ejecutar «TF-IDF»."), "unknown notice names the node");
  assert.match(controlTag(html, "target"), /disabled/, "the column select is disabled");
  assert.match(html, /<button[^>]*type="button"[^>]*>Ejecutar hasta aquí<\/button>/, "run-up-to-here action");
  const noHandler = render(panel({ spec: requiredTarget("column"), schema: unknown }));
  assert.ok(!noHandler.includes("Ejecutar hasta aquí"), "without a handler there is no dead button");
  assert.equal(ran, 0, "rendering never runs anything");
  const en = render(panel({ spec: requiredTarget("column"), schema: unknown, onRunUpToHere: noop }), "en");
  assert.ok(en.includes("Columns unknown until «TF-IDF» runs."), "English notice");
}

// ---------------------------------------------------------------- 8. no schema: previous behaviour
{
  const html = render(panel({ spec: requiredTarget("column") }));
  assert.ok(html.includes('value="a"') && html.includes('value="b"'), "the previous columns are used");
  assert.ok(!html.includes("Sugerida"), "no hints without a schema");
  assert.ok(!html.includes("Columnas desconocidas"), "no unknown notice without a schema");
  assert.ok(!controlTag(html, "target").includes("disabled"), "the select is editable");
}

// ---------------------------------------------------------------- 9. column names are text, never markup
{
  const evil: NodeSchema = { status: "known", columns: [{ name: "<img src=x onerror=alert(1)>", created_by: "<b>x</b>" }] };
  const html = render(panel({ spec: requiredTarget("column"), schema: evil }));
  assert.ok(!html.includes("<img src=x"), "the column name is escaped");
  assert.ok(!html.includes("<b>x</b>"), "the node name is escaped");
}

console.log("pipeline-configure: OK");
