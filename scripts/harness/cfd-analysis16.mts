// CFD-16 DOM/contract harness. JSDOM_DIR contains jsdom; execute with tsx and frontend tsconfig.
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import type { SurfaceData } from "../../src/lib/cfdNative";
if (!process.env.JSDOM_DIR) throw new Error("JSDOM_DIR required");
const { JSDOM } = createRequire(pathToFileURL(`${process.env.JSDOM_DIR}/`).href)("jsdom");
const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost", pretendToBeVisual: true });
const g = globalThis as Record<string, unknown>;
for (const k of ["window", "document", "localStorage", "HTMLElement", "HTMLInputElement", "HTMLSelectElement", "Node", "Event", "MouseEvent", "location"]) g[k] = dom.window[k];
g.IS_REACT_ACT_ENVIRONMENT = true;
localStorage.setItem("quasar_access_token", "fixture");
const FRONT = new URL("../../", import.meta.url).href;
const require = createRequire(FRONT + "package.json");
const React = require("react"); const { createRoot } = require("react-dom/client");
const { act } = React; const h = React.createElement;
const { LocaleProvider } = await import(FRONT + "src/lib/i18n/index.tsx");
const lib = await import(FRONT + "src/lib/cfdNative.ts");
const { vec } = await import(FRONT + "src/lib/cfdAnalysis.ts");
const { glyphGeometry } = await import(FRONT + "src/lib/cfdGlyphs.ts");
const { CfdConditionsPanel } = await import(FRONT + "src/components/cad/cfd/CfdConditionsPanel.tsx");
const { CfdReviewPanel } = await import(FRONT + "src/components/cad/cfd/CfdReviewPanel.tsx");
const { CfdQuantitativePanel, EMPTY_QUANTITATIVE } = await import(FRONT + "src/components/cad/cfd/CfdQuantitativePanel.tsx");
const { openStudyMember, CfdStudyBrowser } = await import(FRONT + "src/components/cad/cfd/CfdStudyBrowser.tsx");
const { sameComparisonCamera, comparisonZones } = await import(FRONT + "src/components/cad/cfd/CfdCompareViewer.tsx");
const { defaultScale, resolveScale } = await import(FRONT + "src/lib/cfdScale.ts");
const { useCadNavigation } = await import(FRONT + "src/stores/cadNavigation.ts");
const host = document.createElement("div"); document.body.appendChild(host); const root = createRoot(host);
const settle = () => act(async () => { for (let i = 0; i < 8; i++) await new Promise(r => setTimeout(r, 0)); });
const render = (node: unknown) => act(() => root.render(h(LocaleProvider, { defaultLocale: "es" }, node)));
const click = (label: string) => { const b = [...host.querySelectorAll("button")].find(b => b.textContent?.trim() === label); assert.ok(b, label); act(() => b.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }))); };
const change = (el: Element, value: string) => act(() => {
  const ctor = el instanceof dom.window.HTMLSelectElement ? dom.window.HTMLSelectElement : dom.window.HTMLInputElement;
  Object.getOwnPropertyDescriptor(ctor.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new dom.window.Event(el instanceof dom.window.HTMLSelectElement ? "change" : "input", { bubbles: true }));
});
const response = (v: unknown) => new Response(JSON.stringify(v), { headers: { "Content-Type": "application/json" } });
const A = "cn-111111111111", B = "cn-222222222222";
const calls: { url: string; body: Record<string, unknown> | null }[] = [];
let lastForm = lib.defaultCaseForm(); let lastQ = EMPTY_QUANTITATIVE;
let setQ: (v: unknown) => void;
const preview = { model: "ISA-1976", altitude_m: 0, mach: .5, alpha_deg: 0, beta_deg: 0, pressure_temperature: "manual", isa_pressure: 101325, isa_temperature: 288.15, direction: [1, 0, 0], density: 1.225, speed: 170 };
let delayedResolve: ((v: Response) => void) | null = null;
let delayAnalysis = false;
let analysisCounter = 0;
g.fetch = async (url: string, init?: RequestInit) => {
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  calls.push({ url: String(url), body });
  if (String(url).endsWith("/conditions/preview")) return response({ ...preview, ...body, direction: body?.base_direction ?? preview.direction });
  if (String(url).endsWith("/review")) return response({ warnings: [], estimated_bytes: 1000, cells: 8 });
  if (String(url).endsWith("/comparisons")) return response({ a: A, b: B, compatible: false, controlled: false, reasons: ["referencias incompatibles"], configuration_differences: [], deltas: [{ quantity: "cd", a: 1, b: 2, delta: null, percent: null, unit: "1" }] });
  if (String(url).endsWith("/analyses") && body) {
    const doc = { schema: "quasar-cfd-analysis/1", analysis_id: `a-${String(++analysisCounter).padStart(12, "0")}`, run_id: A, name: body.name, kind: body.kind, spec: body.spec,
      dataset: { run_id: A, solution_sha256: "a".repeat(64), mesh_sha256: "b".repeat(64) }, precision: "float64",
      result: { rows: [{ point: [0, 0, 0], inside: true, cell_id: 1, face_id: null, zone: null, value: 100000 }], unit: "Pa", method: "volume_cell" } };
    if (delayAnalysis) return new Promise<Response>(r => { delayedResolve = () => r(response(doc)); });
    return response(doc);
  }
  if (String(url).includes("/registry")) return response([{ run_id: A, engine: "quasar", status: "completed" }, { run_id: B, engine: "quasar", status: "completed" }]);
  if (String(url).endsWith("/studies/s-333333333333")) return response({ study_id: "s-333333333333", title: "X59", revision: 1, members: [{ run_id: A, mesh_run_id: "m-111111111111", engine: "quasar", condition: "M1.4", view_id: "saved" }] });
  return response([]);
};
function Conditions() {
  const [form, setForm] = React.useState({ ...lib.defaultCaseForm(), pressure: 95000, temperature: 310 });
  lastForm = form; return h(CfdConditionsPanel, { form, setForm, meshDirection: "+y" });
}
render(h(Conditions)); await settle();
click("Revisar condiciones derivadas"); await settle();
assert.match(host.textContent!, /Se conservarán p = 95000/);
click("Aplicar condiciones revisadas");
assert.equal(lastForm.pressure, 95000); assert.equal(lastForm.temperature, 310);
assert.equal(lastForm.flightConditions?.model, "ISA-1976");
const request = lib.buildNativeRequest({ ...lastForm, title: "X-59" }, "m-111111111111", []);
assert.equal(request.title, "X-59"); assert.deepEqual(request.freestream.direction, [0, 1, 0]);
assert.deepEqual(request.flight_conditions?.base_direction, [0, 1, 0]);
assert.equal(lib.formFromRequest(request).title, "X-59");
console.log("ok ISA preview, explicit apply, manual p/T retained, title and condition roundtrip");

let launches = 0, reviewed = false;
const stage = { input: { meshRunId: "m-111111111111", direction: "+x" }, native: { form: lastForm, mesh: { zones: [] }, start: async () => { launches++; return true; }, starting: false }, setReviewing: () => { reviewed = true; } };
render(h(CfdReviewPanel, { stage, onLaunched: () => {} })); await settle();
assert.equal(launches, 0); assert.ok(host.querySelector('[data-testid="cfd-case-review"]'));
click("Lanzar cálculo"); await settle(); assert.equal(launches, 1);
click("Volver a editar"); assert.equal(reviewed, true);
console.log("ok review preflight does not launch; separate launch action");

const view = { toViewBody: () => null, applyView: () => [] };
function Panel({ runId }: { runId: string }) {
  const [state, update] = React.useState(EMPTY_QUANTITATIVE); lastQ = state;
  setQ = update;
  return h(CfdQuantitativePanel, { key: runId, runId, state, setState: (p: Record<string, unknown>) => update((s: Record<string, unknown>) => ({ ...s, ...p })), view });
}
render(h(Panel, { runId: A })); await settle(); click("Calcular y fijar"); await settle();
assert.equal(lastQ.selected?.kind, "probe"); assert.equal(lastQ.selected?.result.rows?.[0].value, 100000);
const submitted = calls.filter(c => c.url.endsWith("/analyses") && c.body).at(-1)!.body!;
assert.equal((submitted.spec as Record<string, unknown>).association, "volume");
assert.equal((submitted.dataset as Record<string, unknown>).run_id, A);
console.log("ok pinned named probe, explicit association, dataset provenance and readout");

const assoc = [...host.querySelectorAll("select")].find(s => [...s.options].some(o => o.value === "surface"))!;
change(assoc, "surface"); click("Fijar sonda por clic"); assert.equal(lastQ.picking, true);
act(() => setQ({ ...lastQ, pickedFace: 17, picking: false }));
const zoneInput = [...host.querySelectorAll("label")].find(l => l.textContent?.includes("Zona de la sonda"))!.querySelector("input")!;
change(zoneInput, "wall, farfield"); click("Calcular y fijar"); await settle();
assert.match(host.textContent!, /una sola zona/);
change(zoneInput, "wall"); click("Calcular y fijar"); await settle();
const clicked = calls.filter(c => c.url.endsWith("/analyses") && c.body).at(-1)!.body!;
assert.equal((clicked.spec as Record<string, unknown>).face_id, 17);
assert.equal((clicked.spec as Record<string, unknown>).zone, "wall");
console.log("ok surface picking submits original boundary face ID");

change(host.querySelector('select[aria-label="Run B"]')!, B); click("Comparar"); await settle();
assert.match(host.textContent!, /referencias incompatibles/); assert.doesNotMatch(host.textContent!, /100%/);
console.log("ok incompatible comparison explains gate before percentages");

delayAnalysis = true; click("Calcular y fijar"); await settle();
render(h(Panel, { key: B, runId: B })); await settle();
await act(async () => delayedResolve?.(response({}))); await settle();
assert.equal(lastQ.selected, null, "late A response must not overwrite selection after switching dataset");
console.log("ok late analysis response discarded when dataset component unmounts");

const glyphs = glyphGeometry({ points: [[0, 0, 0], [1, 1, 1]], vectors: [[-10, 0, 0], [0, 0, 0]], entity_ids: [0, 1], instances: 2, unit: "m/s", length_per_unit: .1 });
assert.equal(glyphs.children.length, 2); assert.equal(glyphs.children[0].count, 1);
const THREE = require("three"); const matrix = new THREE.Matrix4(); glyphs.children[1].getMatrixAt(0, matrix);
assert.ok(matrix.elements[12] < 0, "signed vector must point toward negative x");
glyphs.traverse((o: { geometry?: { dispose: () => void }; material?: { dispose: () => void } }) => { o.geometry?.dispose(); o.material?.dispose(); });
assert.deepEqual(vec("1, 2, 3"), [1, 2, 3]); assert.throws(() => vec("1 NaN 3"));
console.log("ok bounded instanced signed glyphs, zero vector skipped, coordinate validation");

const savedView = { schema: "quasar-cfd-view/1", revision: 2 };
openStudyMember({ run_id: A, mesh_run_id: "m-111111111111", engine: "quasar", condition: "M1.4", view_id: "saved", view: savedView, analysis_id: "a-000000000001" });
assert.equal(useCadNavigation.getState().pendingOpen.solveViewSnapshot.revision, 2);
assert.equal(useCadNavigation.getState().pendingOpen.solveRunId, A);
assert.equal(useCadNavigation.getState().pendingOpen.solveAnalysisId, "a-000000000001");
console.log("ok study navigation carries mesh, run, analysis and immutable view snapshot");

dom.window.location.hash = "cfd-study=s-333333333333";
render(h(CfdStudyBrowser, { key: "browser1" })); await settle();
const countFollow = () => calls.filter(c => c.url.endsWith("/studies/s-333333333333")).length;
assert.equal(countFollow(), 1);
render(h(CfdStudyBrowser, { key: "browser2" })); await settle();
assert.equal(countFollow(), 1, "remounting the workspace must not follow its own hash again");
console.log("ok study links deduplicate navigation across workspace remounts");
const camera = { projection: "orthographic", position: [1, 2, 3], target: [0, 0, 0], up: [0, 0, 1], fov: 40, zoom: 1 };
assert.equal(sameComparisonCamera(camera, { ...camera, position: [1 + 1e-12, 2, 3] }), true);
assert.equal(sameComparisonCamera(camera, { ...camera, position: [2, 2, 3] }), false);
console.log("ok linked cameras suppress echo events while accepting user movement");
const zonesA = { index: { zones: [{ name: "wall", index: 0 }, { name: "farfield", index: 1 }] }, faceZone: new Uint16Array([0, 1]) } as unknown as SurfaceData;
const zonesB = { index: { zones: [{ name: "farfield", index: 0 }, { name: "wall", index: 1 }] }, faceZone: new Uint16Array([1, 0]) } as unknown as SurfaceData;
const selected = comparisonZones(zonesA, zonesB, (z: number) => z === 0);
assert.deepEqual([...selected.bIndices], [1]); assert.deepEqual(selected.missing, []);
const scale = resolveScale({ ...defaultScale("pressure"), mode: "auto_visible" }, [
  { values: [10, 10000], visible: (i: number) => zonesA.faceZone[i] === 0 },
  { values: [20, -10000], visible: (i: number) => selected.bIndices.has(zonesB.faceZone[i]) },
]);
assert.deepEqual(scale.range, [10, 20]);
assert.deepEqual(comparisonZones(zonesA, { ...zonesB, index: { ...zonesB.index, zones: [] } }, (z: number) => z === 0).missing, ["wall"]);
console.log("ok A/B links zone names despite reordered indices and excludes hidden farfield values from scale");
act(() => root.unmount()); console.log("11 CFD-16 frontend checks passed");
