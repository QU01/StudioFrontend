// Production React controls + production request builder, no running server required.
// JSDOM_DIR=<folder containing node_modules>; run tsx --tsconfig tsconfig.json this-file.
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import type { CfdCaseForm } from "../../src/lib/cfdNative";
if (!process.env.JSDOM_DIR) throw new Error("JSDOM_DIR required");
const { JSDOM } = createRequire(pathToFileURL(`${process.env.JSDOM_DIR}/`).href)("jsdom");
const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost", pretendToBeVisual: true });
const g = globalThis as Record<string, unknown>;
for (const k of ["window", "document", "localStorage", "HTMLElement", "HTMLInputElement", "HTMLSelectElement", "Node", "Event", "MouseEvent", "location"]) g[k] = dom.window[k];
g.IS_REACT_ACT_ENVIRONMENT = true;
localStorage.setItem("quasar_access_token", "fixture");
const FRONT = new URL("../../", import.meta.url).href;
const require = createRequire(FRONT + "package.json");
const React = require("react"), { createRoot } = require("react-dom/client");
const { act } = React, h = React.createElement;
const { LocaleProvider, translate } = await import(FRONT + "src/lib/i18n/index.tsx");
const lib: typeof import("../../src/lib/cfdNative") = await import(FRONT + "src/lib/cfdNative.ts");
const rot: typeof import("../../src/lib/cfdRotation") = await import(FRONT + "src/lib/cfdRotation.ts");
const mesh = await import(FRONT + "src/lib/meshing.ts");
const { zones, cellZones, form, history, report }: typeof import("./fixtures/cfd19") = await import(FRONT + "scripts/harness/fixtures/cfd19.ts");
const { CfdRotationPanel } = await import(FRONT + "src/components/cad/cfd/CfdRotationPanel.tsx");
const { CfdRotorResults, CfdRotorMonitor } = await import(FRONT + "src/components/cad/cfd/CfdRotorResults.tsx");
const { CfdRunSide } = await import(FRONT + "src/components/cad/cfd/CfdRunPanel.tsx");
const { CfdResultsInspector, useCfdResultsView } = await import(FRONT + "src/components/cad/cfd/CfdResultsInspector.tsx");
const { CfdPhysicsInspector, CfdZoneTable } = await import(FRONT + "src/components/cad/cfd/CfdPhysicsInspector.tsx");
const { CfdReviewPanel } = await import(FRONT + "src/components/cad/cfd/CfdReviewPanel.tsx");
const { CfdDomainInspector } = await import(FRONT + "src/components/cad/cfd/CfdDomainInspector.tsx");
const { MeshSetupForm } = await import(FRONT + "src/components/cad/mesh/MeshSetupForm.tsx");
const host = document.createElement("div"); document.body.appendChild(host); const root = createRoot(host);
const render = (node: unknown, locale = "es") => act(() => root.render(h(LocaleProvider, { key: locale, defaultLocale: locale }, node)));
const settle = () => act(async () => { for (let i = 0; i < 4; i++) await new Promise(r => setTimeout(r, 0)); });
const clickEl = (el: Element | null) => { assert.ok(el); act(() => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }))); };
const click = (label: string) => clickEl([...host.querySelectorAll("button")].find(b => b.textContent?.trim() === label) ?? null);
const change = (el: Element | null, value: string) => { assert.ok(el); act(() => {
  const ctor = el instanceof dom.window.HTMLSelectElement ? dom.window.HTMLSelectElement : dom.window.HTMLInputElement;
  Object.getOwnPropertyDescriptor(ctor.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new dom.window.Event(el instanceof dom.window.HTMLSelectElement ? "change" : "input", { bubbles: true }));
}); };
g.fetch = async () => new Response(JSON.stringify({ warnings: [], estimated_bytes: 1000, cells: 3600 }), { headers: { "Content-Type": "application/json" } });
let count = 0;
const check = (name: string) => { count++; console.log(`ok ${name}`); };

const request = lib.buildNativeRequest(form, "m-111111111111", zones, "+x", cellZones);
assert.equal(request.fluid, undefined); assert.equal(request.system?.materials[0].properties?.gamma, form.fluid.gamma);
assert.deepEqual(request.system?.regions.map(r => [r.id, r.cell_zones]), [["rotor", ["region-1"]], ["stator", ["region-2"]]]);
assert.equal(request.system?.interfaces?.[0].method, "shared");
assert.equal(request.boundaries.blade.frame, "rotor"); assert.equal(request.boundaries.casing.frame, "absolute");
const reopened = lib.formFromRequest(request);
assert.deepEqual(reopened.rotation, form.rotation);
assert.deepEqual(lib.buildNativeRequest(reopened, request.mesh_run_id, zones, "+x", cellZones), request);
const fixed = lib.buildNativeRequest({ ...reopened, rotation: null }, request.mesh_run_id, zones, "+x", cellZones);
assert.ok(fixed.fluid); assert.equal(fixed.system, undefined); assert.equal(fixed.boundaries.blade.frame, undefined);
if (process.env.REQUEST_OUT) writeFileSync(process.env.REQUEST_OUT, JSON.stringify(request, null, 2));
check("MRF request, gas properties, wall frames, saved-run roundtrip and disabling rotation");

const r1 = lib.buildNativeRequest({ ...form, rotation: { ...form.rotation!, mode: "wall" } }, request.mesh_run_id, zones, "+x", cellZones);
assert.equal(r1.system?.regions[0].frame, undefined); assert.equal(r1.system?.interfaces?.length, 0);
assert.equal(lib.formFromRequest(r1).rotation?.mode, "wall");
assert.equal(rot.rotationIssues(form.rotation!, zones, cellZones, "quasar").length, 0);
assert.ok(rot.rotationIssues(form.rotation!, zones, cellZones, "fluent").some(i => i.key.endsWith("fluent")));
for (const patch of [{ axis: [0, 0, 0] }, { origin: [NaN, 0, 0] }, { rpm: Infinity }, { diameter: Infinity }, { diameter: 0 }, { thrustDirection: [0, 0, 0] }, { rotorZones: ["inlet"] }, { rotatingCellZones: [] }]) {
  assert.ok(rot.rotationIssues({ ...form.rotation!, ...patch } as typeof form.rotation & {}, zones, cellZones, "quasar").length);
}
check("R1 and invalid settings, Fluent rejection");
const derived = rot.rotationDerived(form.rotation!, 10, 340);
assert.ok(Math.abs(derived.omega - 200 * Math.PI) < 1e-10); assert.equal(derived.n, 100); assert.equal(derived.advance, .5);
assert.equal(rot.rotationDerived(form.rotation!, 0, 340).static, true);
check("RPM, omega, advance and static operating point");

let current = form;
function Rotation() {
  const [value, setForm] = React.useState(form); current = value;
  return h(CfdRotationPanel, { form: value, setForm, zones, cellZones, bodyLength: .2 });
}
render(h(Rotation)); click("Vector propio");
change(host.querySelector("#rot-axis-x"), "0"); change(host.querySelector("#rot-axis-y"), "2");
assert.deepEqual(current.rotation?.axis, [0, 2, 0]); assert.deepEqual(rot.unitAxis(current.rotation!.axis), [0, 1, 0]);
change(host.querySelector("#rot-rpm"), "-6000"); assert.equal(current.rotation?.rpm, -6000);
clickEl([...host.querySelectorAll("label")].find(l => l.textContent?.trim() === "Dirección de empuje")?.querySelector("input") ?? null);
assert.ok(host.querySelector("#rot-thrust-x")); change(host.querySelector("#rot-thrust-x"), "-1");
assert.equal(current.rotation?.thrustDirection?.[0], -1);
click("Sin rotación"); assert.equal(current.rotation, null);
click("Pared que gira (R1)"); assert.equal((current as CfdCaseForm).rotation?.mode, "wall");
assert.doesNotMatch(host.textContent!, /Rotor congelado:/);
check("editable custom axis, signed RPM, thrust vector and mode switches");

render(h(CfdZoneTable, { form, zones, engine: "quasar", selected: null, onSelect: () => {} }));
assert.match(host.querySelector('[data-testid="rotation-blade"]')!.textContent!, /rotor/);
assert.equal(host.querySelector('[data-testid="rotation-casing"]')!.textContent, "fija");
assert.equal(host.querySelector('[data-testid="rotation-inlet"]'), null);
render(h(CfdPhysicsInspector, { engine: "quasar", zones, form: { ...form, rotation: { ...form.rotation!, axis: [0, 0, 0] } }, setForm: () => {}, selectedZone: null, bodyLength: .2, verdict: "pass", tetMesh: false, cellZones, onReview: () => {} }));
assert.ok([...host.querySelectorAll("button")].some(b => b.disabled && /Revisar/.test(b.textContent ?? "")));
check("wall motion tags and review blocked on invalid axis");

let req = { ...mesh.defaultMeshRequest("rotor.step"), domain: { ...mesh.defaultMeshRequest().domain, mode: "internal" as const } };
function Meshing({ slot = false }: { slot?: boolean }) {
  const [value, onChange] = React.useState(req); req = value;
  return h(MeshSetupForm, { value, onChange, bodyLength: .6, ...(slot ? { domainSlot: h(CfdDomainInspector, { req: value, onChange, engine: "quasar", bodyLength: .6 }) } : {}) });
}
render(h(Meshing)); click("Una región de volumen por sólido");
assert.equal(req.volume_regions, "per_solid"); assert.equal(req.inflation.enabled, false);
assert.ok([...host.querySelectorAll("button")].some(b => b.disabled && b.textContent?.trim() === translate("es", "cad.mesh.setup.off")));
assert.match(host.textContent!, /capas|inflación/);
req = { ...req, volume_regions: "merge" };
render(h(Meshing, { key: "slot", slot: true }));
const domain = host.querySelector('[data-testid="cfd-domain-inspector"]')!;
const on = [...domain.querySelectorAll("button")].find(b => b.textContent?.trim() === translate("es", "cad.mesh.setup.on")); clickEl(on ?? null);
assert.equal(req.volume_regions, "per_solid"); assert.equal(req.inflation.enabled, false);
check("generic meshing and CFD domainSlot both preserve per-solid contract and disable layers");

render(h(CfdRunSide, { run: { run_id: "cn-111111111111", status: "running", mesh_run_id: request.mesh_run_id, live: history.at(-1) }, history }));
assert.ok(host.querySelector('[data-testid="cfd-rotor-monitor"]')); assert.equal(host.querySelectorAll('[data-testid="cfd-rotor-monitor"] svg').length, 3);
render(h(CfdRotorMonitor, { live: { ...history.at(-1), rotors: { rotor: { thrust: -2, torque: -.3, power: -100 } } }, history: [] }));
assert.match(host.textContent!, /-100/);
render(h(CfdRotorMonitor, { history: history.map(h => ({ ...h, rotors: null })) })); assert.equal(host.textContent, "");
check("live T/Q/P trends, signed loads, historical runs without rotor");

render(h(CfdRotorResults, { report }));
assert.match(host.textContent!, /C_T/); assert.match(host.textContent!, /0.79578/);
assert.ok(host.querySelector('[data-testid="cfd-rotor-radial"]')); assert.equal(host.querySelectorAll('[data-testid="cfd-rotor-radial"] polyline').length, 2);
assert.match(host.querySelector('[data-testid="cfd-rotor-interface"]')!.textContent!, /NO|no es/);
assert.doesNotMatch(host.innerHTML, /NaN|Infinity|cad\.cfd\.rotation/);
const staticReport = structuredClone(report); staticReport.rotors!.rotor.coefficients!.eta = null; staticReport.rotors!.rotor.coefficients!.note = "static: eta undefined";
staticReport.system!.motion!.interface!.axisymmetric = true;
render(h(CfdRotorResults, { report: staticReport })); assert.match(host.textContent!, /estático/); assert.doesNotMatch(host.textContent!, /NO es/);
localStorage.setItem("quasar.locale", "en"); render(h(CfdRotorResults, { report: staticReport }), "en"); assert.match(host.textContent!, /static operation/);
localStorage.setItem("quasar.locale", "es");
check("final loads, coefficients, signed radial series, interface warning and localized undefined eta");

function Results() {
  const view = useCfdResultsView({ runId: null, surface: null });
  return h(CfdResultsInspector, { report, runId: null, surface: null, fluent: null, view });
}
render(h(Results)); clickEl(host.querySelector('[data-testid="cfd-tab-analysis"]'));
assert.ok(host.querySelector('[data-testid="cfd-rotor-results"]'));
check("rotor card integrated in Results analysis tab");

let launches = 0;
render(h(CfdReviewPanel, { stage: { input: { meshRunId: request.mesh_run_id, direction: "+x" }, native: { form, mesh: { zones, cell_zones: cellZones }, start: async () => { launches++; return true; }, starting: false }, setReviewing: () => {} }, onLaunched: () => {} }));
await settle(); assert.match(host.querySelector('[data-testid="cfd-rotation-summary"]')!.textContent!, /6000 rpm/);
assert.deepEqual(JSON.parse(host.querySelector('[data-testid="cfd-case-review"]')!.textContent!).system, request.system);
assert.equal(launches, 0); click("Lanzar cálculo"); await settle(); assert.equal(launches, 1);
check("review summary, effective system and explicit launch");
act(() => root.unmount()); dom.window.close();
console.log(`${count} CFD-19 frontend checks passed`);
