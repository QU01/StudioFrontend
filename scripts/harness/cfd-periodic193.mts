// tsx --tsconfig tsconfig.json scripts/harness/cfd-periodic193.mts; JSDOM_DIR required.
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import type { CfdCaseForm, MeshZone, NativeReport } from "../../src/lib/cfdNative";
import type { RotationalPeriodicSpec } from "../../src/lib/cfdPeriodic";
if (!process.env.JSDOM_DIR) throw new Error("JSDOM_DIR required");
const { JSDOM } = createRequire(pathToFileURL(`${process.env.JSDOM_DIR}/`).href)("jsdom");
const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost", pretendToBeVisual: true });
const g = globalThis as Record<string, unknown>;
for (const k of ["window", "document", "localStorage", "HTMLElement", "HTMLInputElement", "HTMLSelectElement", "Node", "Event", "MouseEvent", "location"]) g[k] = dom.window[k];
g.IS_REACT_ACT_ENVIRONMENT = true;
localStorage.setItem("quasar_access_token", "fixture"); localStorage.setItem("quasar.locale", "es");
const FRONT = new URL("../../", import.meta.url).href;
const require = createRequire(FRONT + "package.json");
const React = require("react"), { createRoot } = require("react-dom/client"), { act } = React, h = React.createElement;
const lib: typeof import("../../src/lib/cfdNative") = await import(FRONT + "src/lib/cfdNative.ts");
const per: typeof import("../../src/lib/cfdPeriodic") = await import(FRONT + "src/lib/cfdPeriodic.ts");
const { LocaleProvider, translate } = await import(FRONT + "src/lib/i18n/index.tsx");
const { CfdPeriodicPanel, CfdPeriodicResults } = await import(FRONT + "src/components/cad/cfd/CfdPeriodicPanel.tsx");
const { CfdZoneTable, CfdPhysicsInspector } = await import(FRONT + "src/components/cad/cfd/CfdPhysicsInspector.tsx");
const { CfdResultsInspector, useCfdResultsView } = await import(FRONT + "src/components/cad/cfd/CfdResultsInspector.tsx");
const { CfdReviewPanel } = await import(FRONT + "src/components/cad/cfd/CfdReviewPanel.tsx");
const { MeshSetupForm } = await import(FRONT + "src/components/cad/mesh/MeshSetupForm.tsx");
const { defaultMeshRequest } = await import(FRONT + "src/lib/meshing.ts");
const { useCfdRun } = await import(FRONT + "src/components/cad/cfd/useCfdRun.ts");
const { defaultRotation } = await import(FRONT + "src/lib/cfdRotation.ts");
const { report: baseReport }: typeof import("./fixtures/cfd19") = await import(FRONT + "scripts/harness/fixtures/cfd19.ts");
const host = document.createElement("div"); document.body.appendChild(host); const root = createRoot(host);
const render = (node: unknown, locale = "es") => act(() => root.render(h(LocaleProvider, { key: locale, defaultLocale: locale }, node)));
const settle = () => act(async () => { for (let i = 0; i < 4; i++) await new Promise(r => setTimeout(r, 0)); });
const click = (label: string) => { const el = [...host.querySelectorAll("button")].find(b => b.textContent?.trim() === label); assert.ok(el, label); act(() => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }))); };
const change = (el: Element | null, value: string) => { assert.ok(el); act(() => {
  const ctor = el instanceof dom.window.HTMLSelectElement ? dom.window.HTMLSelectElement : dom.window.HTMLInputElement;
  Object.getOwnPropertyDescriptor(ctor.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new dom.window.Event(el instanceof dom.window.HTMLSelectElement ? "change" : "input", { bubbles: true }));
}); };
let checks = 0;
const ok = (name: string) => { checks++; console.log(`ok ${name}`); };
const zones: MeshZone[] = [{ name: "inner", kind: "wall" }, { name: "outer", kind: "wall" }, { name: "pitch_a", kind: "patch" }, { name: "pitch_b", kind: "patch" }, { name: "sides", kind: "symmetry" }];
const pair: RotationalPeriodicSpec = { id: "pitch", zones: ["pitch_a", "pitch_b"], axis: [0, 0, 2], origin: [0, 0, 0], angle_deg: 90 };
const form: CfdCaseForm = { ...lib.defaultCaseForm(), periodic: [pair], physics: "euler", velocity: 10, refArea: .001, refLength: .02,
  boundaries: { sides: { type: "farfield" } }, reference: { area: .001, length: .02, vertical: [0, 1, 0] },
  fluid: { ...lib.AIR, R: 300, gamma: 1.32 }, convergence: { orders: 5, max_iterations: 2, force_tolerance: null } };
const request = lib.buildNativeRequest(form, "m-111111111111", zones, "+z");
assert.equal(request.fluid, undefined); assert.deepEqual(request.system!.periodic![0].axis, [0, 0, 1]);
assert.equal(request.system!.regions[0].frame, undefined); assert.equal(request.boundaries["pitch_a"], undefined);
assert.equal(request.system!.materials[0].properties!.R, 300);
const reopened = lib.formFromRequest(request);
assert.equal(reopened.fluid.R, 300); assert.equal(reopened.fluid.gamma, 1.32);
assert.deepEqual(lib.buildNativeRequest(reopened, request.mesh_run_id, zones, "+z"), request);
if (process.env.REQUEST_OUT) writeFileSync(process.env.REQUEST_OUT, JSON.stringify(request, null, 2));
ok("periodic-only system preserves gas, normalizes axis, excludes boundary overrides and roundtrips");

const rotating = { ...form, rotation: { ...defaultRotation(), mode: "wall", axis: [0, 0, 1], rotorZones: ["inner"], walls: { inner: "rotor" } } } as CfdCaseForm;
const both = lib.buildNativeRequest(rotating, request.mesh_run_id, zones);
assert.equal(both.system!.frames![0].rpm, 3000); assert.equal(both.system!.periodic!.length, 1);
assert.equal(both.boundaries.inner.frame, "rotor"); assert.equal(both.boundaries["pitch_a"], undefined);
const removed = lib.buildNativeRequest({ ...form, periodic: [] }, request.mesh_run_id, zones);
assert.ok(removed.fluid); assert.equal(removed.system, undefined);
ok("rotation and periodicity combine; removing the last pair restores the ordinary gas request");

assert.equal(lib.formIssues(form, zones, "quasar").length, 0);
for (const patch of [{ angle_deg: 0 }, { angle_deg: 100 }, { axis: [0, 0, 0] }, { origin: [NaN, 0, 0] }, { zones: ["pitch_a", "pitch_a"] }, { zones: ["pitch_a", "absent"] }]) {
  assert.ok(per.periodicIssues({ ...form, periodic: [{ ...pair, ...patch } as RotationalPeriodicSpec] }, zones, "quasar").length);
}
assert.ok(lib.formIssues(form, zones, "fluent").some(i => i.key.endsWith("fluent")));
assert.ok(lib.formIssues({ ...form, physics: "sa" }, zones.filter(z => z.kind !== "wall"), "quasar").some(i => i.key.endsWith("saWall")));
assert.ok(per.periodicIssues({ ...form, periodic: [pair, { ...pair, id: "other" }] }, zones, "quasar").length);
ok("invalid axes, pitches, pairings, duplicate zones, Fluent and SA with only periodic patches are blocked");

const conflict = { ...rotating, boundaries: { "pitch_a": { type: "slip_wall" as const } }, reference: { area: .001, length: .02, zones: ["pitch_a", "inner"] },
  rotation: { ...rotating.rotation!, rotorZones: ["inner", "pitch_a"], walls: { "pitch_a": "rotor" as const } } };
assert.ok(per.periodicIssues(conflict, zones, "quasar").some(i => i.key.endsWith("conflict")));
const clean = per.updatePeriodic(conflict, [pair]);
assert.equal(clean.boundaries["pitch_a"], undefined); assert.deepEqual(clean.reference!.zones, ["inner"]);
assert.deepEqual(clean.rotation!.rotorZones, ["inner"]); assert.equal(clean.rotation!.walls["pitch_a"], undefined);
ok("selecting periodic faces removes conflicting wall, rotor and reference assignments");

let current: CfdCaseForm = { ...form, periodic: [] };
function Panel() {
  const [value, setForm] = React.useState(current); current = value;
  return h(CfdPeriodicPanel, { form: value, setForm, zones });
}
render(h(Panel)); click("Periodicidad rotacional"); click("Añadir par");
assert.deepEqual(current.periodic![0].zones, ["pitch_a", "pitch_b"]);
change(host.querySelector("#pitch-1-n"), "8"); assert.equal(current.periodic![0].angle_deg, 45);
change(host.querySelector("#pitch-1-angle"), "-45"); assert.equal(current.periodic![0].angle_deg, -45);
change(host.querySelector('input[aria-label="pitch-1 · Eje periódico z"]'), "1");
assert.equal(current.periodic![0].axis[2], 1);
click("Quitar par"); assert.equal(current.periodic!.length, 0);
ok("real controls add/remove a pair and edit integer N, signed pitch and axis");

render(h(CfdZoneTable, { form, zones, engine: "quasar", selected: null, onSelect: () => {} }));
assert.match(host.querySelector('[data-testid="cond-pitch_a"]')!.textContent!, /periódica rotacional/);
render(h(CfdPhysicsInspector, { form, zones, engine: "quasar", setForm: () => {}, selectedZone: "pitch_a", bodyLength: .02, verdict: "pass", tetMesh: false, onReview: () => {} }));
assert.equal(host.querySelector('[data-testid="cfd-zone-editor"]'), null);
ok("periodic table label and read-only zone editor prevent a second boundary condition");

const report: NativeReport = { ...baseReport, system: { ...baseReport.system!, periodic: [{ ...pair, axis: [0, 0, 1], pairs: 24, sectors: 4, complete: true, loads_scope: "passage", max_centroid_gap_rel: 1e-15, max_node_gap_rel: 1e-14 }],
  periodic_balances: [{ id: "pitch", mass_flow: [1, -1], energy_flow: [100, -100], max_rotated_flux_defect_rel: 1e-16 }] } };
render(h(CfdPeriodicResults, { report })); assert.match(host.textContent!, /24 parejas/); assert.match(host.textContent!, /no se multiplican/i);
localStorage.setItem("quasar.locale", "en"); render(h(CfdPeriodicResults, { report }), "en"); assert.match(host.textContent!, /24 face pairs/);
localStorage.setItem("quasar.locale", "es");
function Results() { const view = useCfdResultsView({ runId: null, surface: null }); return h(CfdResultsInspector, { report, runId: null, surface: null, fluent: null, view }); }
render(h(Results)); click("Análisis"); assert.ok(host.querySelector('[data-testid="cfd-periodic-results"]'));
ok("results integrate coverage, conservation and passage-only load scope in es/en");

g.fetch = async () => new Response(JSON.stringify({ warnings: [], estimated_bytes: 1000, cells: 24 }), { headers: { "Content-Type": "application/json" } });
render(h(CfdReviewPanel, { stage: { input: { meshRunId: request.mesh_run_id, direction: "+z" }, native: { form, mesh: { zones }, start: async () => true, starting: false }, setReviewing: () => {} }, onLaunched: () => {} }));
await settle(); assert.match(host.querySelector('[data-testid="cfd-periodic-summary"]')!.textContent!, /N = 4/);
assert.equal(JSON.parse(host.querySelector('[data-testid="cfd-case-review"]')!.textContent!).system.periodic[0].angle_deg, 90);
ok("review carries the periodic contract and human-readable pitch summary");

let meshRequest: import("../../src/lib/meshing").CfdMeshRequest = { ...defaultMeshRequest("passage.step"), domain: { ...defaultMeshRequest().domain, mode: "internal" },
  named_selections: [{ name: "pitch_a", type: "patch", selector: { plane: "ymin" } }, { name: "pitch_b", type: "patch", selector: { plane: "xmin" } }] };
function Mesh() {
  const [value, onChange] = React.useState(meshRequest); meshRequest = value;
  return h(MeshSetupForm, { value, onChange, bodyLength: .02 });
}
render(h(Mesh)); click("Periodicidad rotacional"); click("Añadir par");
assert.deepEqual(meshRequest.periodic?.[0].zones, ["pitch_a", "pitch_b"]);
assert.equal(meshRequest.inflation.enabled, false); assert.match(host.textContent!, /quedan desactivadas/);
click(translate("es", "cad.mesh.setup.external")); assert.equal(meshRequest.periodic?.length, 0);
assert.equal(meshRequest.volume_regions, "merge");
ok("meshing form sends the same periodic constraint to Gmsh and disables unsupported inflation");

g.fetch = async (url: string) => new Response(JSON.stringify(String(url).includes("/mesh/") ? { mode: "internal", zones, periodic: [pair], cell_zones: [], body_length: .02, cells: 24, quality_verdict: "pass" } : []), { headers: { "Content-Type": "application/json" } });
let inherited: CfdCaseForm | undefined;
function Flow() { inherited = useCfdRun(true, request.mesh_run_id).form; return null; }
render(h(Flow)); await settle(); assert.deepEqual(inherited!.periodic, [pair]);
ok("mesh metadata propagates periodic pairs into the real solve state hook");
act(() => root.unmount()); dom.window.close();
console.log(`${checks} CFD-19.3 frontend checks passed`);
