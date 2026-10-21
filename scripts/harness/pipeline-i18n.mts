// Pipeline R2 copy contract (D-230, D-162): non-empty leaves and exact locale parity.
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { en } from "../../src/lib/i18n/en";
import { es } from "../../src/lib/i18n/es";
import { LocaleProvider, translate, useT } from "../../src/lib/i18n/index";

function leaves(value: unknown, path = "pipeline"): Record<string, string> {
  if (typeof value === "string") {
    assert.ok(value.trim(), `${path} must not be empty`);
    return { [path]: value };
  }
  assert.ok(value && typeof value === "object", `${path} must contain copy`);
  const entries = Object.entries(value);
  assert.ok(entries.length, `${path} must not be an empty namespace`);
  return Object.assign({}, ...entries.map(([key, child]) => leaves(child, `${path}.${key}`)));
}

const english = leaves(en.pipeline);
const spanish = leaves(es.pipeline);
assert.deepEqual(Object.keys(spanish).sort(), Object.keys(english).sort());
for (const path of [
  "pipeline.header.title",
  "pipeline.library.fitsAfter",
  "pipeline.connect.addAndConnect",
  "pipeline.sheet.tabHow",
  "pipeline.run.repeatableTitle",
  "pipeline.errors.trainingLoopNoTrainStep",
  "pipeline.conflict.saveOnTop",
  "pipeline.quo.composerNote",
  "pipeline.gallery.quoCta",
  "pipeline.header.projectLabel",
  "pipeline.canvas.deleteEdge",
]) {
  assert.ok(path in english, `${path} must exist in both locales`);
}

function RunLabel() {
  return createElement("button", null, useT()("pipeline.header.run"));
}

assert.equal(
  renderToStaticMarkup(createElement(LocaleProvider, { defaultLocale: "es", children: createElement(RunLabel) })),
  "<button>Ejecutar</button>",
  "The app's Spanish default must be present in the static first render",
);
assert.equal(
  renderToStaticMarkup(createElement(LocaleProvider, { children: createElement(RunLabel) })),
  "<button>Run</button>",
  "Existing harness callers without a defaultLocale must keep English",
);
assert.equal(translate("es", "pipeline.save.noChanges", { version: 4 }), "Sin cambios desde la versión 4");

console.log("pipeline-i18n: OK");
