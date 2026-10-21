// Pipeline R2 copy contract (D-230, D-162): non-empty leaves and exact locale parity.
import assert from "node:assert/strict";
import { en } from "../../src/lib/i18n/en";
import { es } from "../../src/lib/i18n/es";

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

console.log("pipeline-i18n: OK");
