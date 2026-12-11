// Real CFD-24 artifacts: delayed catalog, automatic phase slice and saved-view replay.
// JSDOM_DIR=<node_modules parent> CFD24_FIXTURE_DIR=<exported drop artifacts> tsx --tsconfig tsconfig.json ...
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import type { FieldCatalog } from "../../src/lib/cfdFields";
import type { CfdNativeRequest, SurfaceIndex } from "../../src/lib/cfdNative";
import type { CfdResultsView } from "../../src/components/cad/cfd/useCfdResultsView";

if (!process.env.JSDOM_DIR || !process.env.CFD24_FIXTURE_DIR) throw new Error("JSDOM_DIR and CFD24_FIXTURE_DIR required");
const { JSDOM } = createRequire(pathToFileURL(`${process.env.JSDOM_DIR}/`).href)("jsdom");
const dom = new JSDOM("<!doctype html><body><div id='root'></div></body>", { url: "http://localhost" });
const g = globalThis as Record<string, unknown>;
for (const k of ["window", "document", "localStorage", "HTMLElement", "Node", "Event", "MouseEvent", "location"]) g[k] = dom.window[k];
g.IS_REACT_ACT_ENVIRONMENT = true;
localStorage.setItem("quasar_access_token", "fixture-not-a-real-token");
const FRONT = new URL("../../", import.meta.url).href;
const require = createRequire(FRONT + "package.json");
const React = require("react"), { createRoot } = require("react-dom/client");
const { act } = React;
const { useCfdResultsView } = await import(FRONT + "src/components/cad/cfd/useCfdResultsView.ts");
const { decodeSurface, formFromRequest, buildNativeRequest, formIssues }: typeof import("../../src/lib/cfdNative") = await import(FRONT + "src/lib/cfdNative.ts");
const json = (name: string) => JSON.parse(readFileSync(join(process.env.CFD24_FIXTURE_DIR!, name + ".json"), "utf-8"));
const catalog = json("catalog") as FieldCatalog, saved = json("view"), slice = json("slice");
const bytes = readFileSync(join(process.env.CFD24_FIXTURE_DIR, "surface.bin"));
const surface = decodeSurface(json("surface") as SurfaceIndex, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const originalRequest = json("request") as CfdNativeRequest;
const form = formFromRequest(originalRequest);
const zones = surface.index.zones.map(z => ({ name: z.name, kind: z.kind }));
const rebuilt = buildNativeRequest(form, originalRequest.mesh_run_id, zones);
assert.deepEqual(rebuilt.system, originalRequest.system);
assert.equal(rebuilt.boundaries.top.volume_fraction, 0);
assert.equal(formIssues(form, zones, "quasar").length, 0);
assert.ok(formIssues({ ...form, physics: "sa" }, zones, "quasar").some(i => i.key === "cad.cfd.vof.formInvalid"));
console.log("ok reopening preserves VOF phases, initial geometry, physical time and boundary alpha; unsupported SA is blocked");
const posts: { kind: string; spec: { field: string; sampling: string } }[] = [];
g.fetch = async (input: string, init?: RequestInit) => {
  if (String(input).endsWith("/post-jobs") && init?.method === "POST") {
    const body = JSON.parse(String(init.body)); posts.push(body);
    return new Response(JSON.stringify({ job_id: `j-${posts.length}`, status: "done", result: slice }));
  }
  return new Response("[]");
};
let view: CfdResultsView;
function Probe({ fields }: { fields: FieldCatalog | null }) {
  view = useCfdResultsView(catalog.run_id, surface, fields);
  return React.createElement("output", null, `${view.volumeChoice.id}:${view.sliceLayers.length}`);
}
const root = createRoot(document.getElementById("root"));
const render = (fields: FieldCatalog | null) => act(() => root.render(React.createElement(Probe, { fields })));
const settle = () => act(async () => { for (let i = 0; i < 12; i++) await new Promise(r => setTimeout(r, 0)); });
render(null); await settle();
assert.equal(view!.volumeChoice.id, "cell.cp");
assert.equal(posts.length, 0);
render(catalog); await settle();
assert.equal(view!.surfaceChoice.id, "surface.wall_pressure_numeric");
assert.equal(view!.volumeChoice.id, "cell.volume_fraction");
assert.equal(view!.layers.surface.visible, false);
assert.equal(view!.layers.slice.visible, true);
assert.equal(view!.sliceLayers.length, 1);
assert.equal(posts.length, 1);
assert.equal(posts[0].spec.field, "volume_fraction");
assert.equal(posts[0].spec.sampling, "cell");
assert.ok(view!.sliceLayers[0].values!.some(v => v !== null && v > .99));
assert.ok(view!.sliceLayers[0].values!.some(v => v !== null && v < .01));
assert.deepEqual(view!.layerScale.slice!.resolved.range, [0, 1]);
assert.equal(view!.cameraCommand!.kind, "set");
assert.ok(!view!.pendingAnalysis.length);
console.log("ok direct mesh opening waits for the VOF catalog, selects alpha, frames the drop and calculates a bounded phase slice");

act(() => view!.setVolumeChoice({ id: "cell.pressure" })); await settle();
render({ ...catalog }); await settle();
assert.equal(view!.volumeChoice.id, "cell.pressure");
console.log("ok later catalog renders preserve the user's field choice");

const count = posts.length;
act(() => assert.deepEqual(view!.applyView(saved), [])); await settle();
assert.equal(view!.volumeChoice.id, "cell.volume_fraction");
assert.equal(view!.sliceLayers.length, 1);
assert.equal(posts.length, count + 1);
assert.ok(!view!.pendingAnalysis.length);
await settle();
assert.equal(posts.length, count + 1);
console.log("ok opening the saved study view recalculates its visible slice once without requiring Apply");
act(() => root.unmount());
