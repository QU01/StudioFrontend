// CFD-14: diagnostics, generation isolation and the mesh/refine/solve flow without login or WebGL.
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

if (!process.env.JSDOM_DIR) throw new Error("JSDOM_DIR required (jsdom@24 outside the repository)");
const { JSDOM } = createRequire(pathToFileURL(`${process.env.JSDOM_DIR}/`).href)("jsdom");
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost", pretendToBeVisual: true });
const g = globalThis as Record<string, unknown>;
for (const key of ["window", "document", "localStorage", "HTMLElement", "HTMLInputElement", "HTMLSelectElement", "Node", "Event", "MouseEvent"]) g[key] = dom.window[key];
g.IS_REACT_ACT_ENVIRONMENT = true;
const FRONT = new URL("../../", import.meta.url).href;
const require = createRequire(FRONT + "package.json");
const React = require("react");
const { createRoot } = require("react-dom/client");
const { act } = React;
const h = React.createElement;
const { useCfdDiagnostics } = await import(FRONT + "src/components/cad/cfd/useCfdDiagnostics.ts");
const { CfdDiagnosticsPanel } = await import(FRONT + "src/components/cad/cfd/CfdDiagnosticsPanel.tsx");
const { diagnosticGeometry } = await import(FRONT + "src/lib/cfdDiagnosticGeometry.ts");
const { LocaleProvider } = await import(FRONT + "src/lib/i18n/index.tsx");
const stats = { min: 1, max: 2, count: 8, nonfinite: 0, percentiles: [1, 1, 1, 2, 2] };
const aspect = { ...stats, status: "pass", failed: 0, warnings: 0 };
const mesh = { policy: { version: "quasar-cfd-mesh-policy/1" }, orientation: aspect, closure: aspect, volumes: aspect, transitions: aspect,
  layers: { status: "unknown", requested_thickness: null, achieved_thickness_min: null, yplus: null }, distribution: {}, quality_ids: "mapped" };
const data = (id: string) => ({ format: "quasar-cfd-diagnostics/1", run_id: id, generation: "a".repeat(64),
  dataset: { kind: "final", surface_sha256: "b".repeat(64), solution_sha256: "c".repeat(64) }, rules: { version: "quasar-cfd-admissibility/1" },
  fields: [{ ...stats, field: "surface.wall_pressure_numeric", association: "boundary_face", component: null, unit: "Pa", undefined: 0, violations: { wall_traction_nonpositive: 1 } }],
  anomalies: [{ field: "surface.wall_pressure_numeric", rule: "wall_traction_nonpositive", component: null, association: "boundary_face", entity_id: 3, face_id: 3, cell_id: 7, zone: "wall", cad_domain_face: 17, value: -40000, centroid: [0, 0, 0] }],
  total: 1, offset: 0, limit: 100, groups: { wall: 1 }, mesh, entity_map: {} });
const entity = { generation: "a".repeat(64), cell_id: 7, face_id: 3, neighbours: [8], bbox: [0, 0, 0, 1, 1, 1],
  geometry: { points: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], faces: [[0, 1, 2], [0, 1, 3], [1, 2, 3], [0, 2, 3]], cell_ids: [7] },
  neighbour_geometry: { points: [[0, 0, 0], [-1, 0, 0], [0, -1, 0]], faces: [[0, 1, 2]], cell_ids: [8] },
  cad: { status: "mapped", domain_faces: [17], scope: "meshed_domain", geometry: { path: "body.step" } },
  quality: { skewness: 0.99 }, boundary_faces: [{ face_id: 3, solver_face_id: 13, quality_face_id: 42, zone: "wall" }] };
const reply = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { "Content-Type": "application/json" } });
const settle = () => act(async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); });
let state: ReturnType<typeof useCfdDiagnostics>;
function Hook({ id, panel = false }: { id: string; panel?: boolean }) {
  state = useCfdDiagnostics(id, "b".repeat(64), true);
  return panel ? h(CfdDiagnosticsPanel, { runId: id, state }) : null;
}
const host = document.createElement("div"); document.body.appendChild(host);
const root = createRoot(host);
const render = (id: string, panel = false) => act(() => root.render(h(LocaleProvider, { defaultLocale: "es" }, h(Hook, { id, panel }))));
const click = (text: string) => {
  const b = [...host.querySelectorAll("button")].find((el) => el.textContent?.includes(text));
  assert.ok(b, `Missing button: ${text}`);
  act(() => b.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })));
};
const calls: { url: string; body?: unknown }[] = [];
g.fetch = async (url: string, init: RequestInit) => {
  calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
  if (url.includes("/diagnostics/faces/")) return reply(entity);
  return reply(data("A"));
};
render("A"); await settle(); assert.equal(calls.length, 0, "do not load a large ledger until requested");
act(() => state.activate()); await settle(); assert.equal(state.data?.run_id, "A");
act(() => state.setQuery({ rule: "below", threshold: -100, zone: "wall", offset: 0 })); await settle();
assert.ok(calls.at(-1)!.url.includes("threshold=-100"));
assert.ok(calls.at(-1)!.url.includes("zone=wall"));
await act(async () => state.select(3, true));
assert.equal(state.entity?.cell_id, 7);
assert.ok(calls.at(-1)!.url.includes("generation=" + "a".repeat(64)));
assert.ok(calls.at(-1)!.url.includes("dataset_sha256=" + "b".repeat(64)));
console.log("ok  lazy ledger, field/zone/threshold filters and face → cell → CAD with generation");

const group = diagnosticGeometry(entity);
assert.equal(group.children.length, 2, "selected complete cell and one-ring neighbour geometry");
assert.equal(group.children[1].children[0].geometry.attributes.position.count, 12);
group.traverse((o: any) => { o.geometry?.dispose(); if (Array.isArray(o.material)) o.material.forEach((m: any) => m.dispose()); else o.material?.dispose(); });
console.log("ok  full cell topology and neighbour overlay, not centroid-only selection");

const pending: { resolve: (v: Response) => void; signal?: AbortSignal; url: string }[] = [];
g.fetch = (url: string, init: RequestInit) => new Promise((resolve) => pending.push({ resolve, signal: init.signal ?? undefined, url }));
render("B"); assert.equal(state.data, null); assert.equal(state.entity, null);
act(() => state.activate());
assert.ok(pending[0].url.includes("/B/"));
render("C"); act(() => state.activate());
assert.equal(pending[0].signal?.aborted, true);
pending[1].resolve(reply(data("C"))); await settle();
pending[0].resolve(reply(data("B"))); await settle();
assert.equal(state.data?.run_id, "C"); assert.equal(state.entity, null);
console.log("ok  out-of-order ledgers and selections cannot cross datasets");

act(() => root.unmount());
const panelRoot = createRoot(host);
g.fetch = async (url: string, init: RequestInit) => {
  calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
  if (url.includes("/diagnostics/faces/")) return reply(entity);
  if (url.includes("refinement-proposals") && url.endsWith("/run")) return reply({ run_id: "m-0123456789ab", status: "running" });
  if (url.endsWith("refinement-proposals") && !init?.method) return reply([]);
  if (url.includes("refinement-proposals")) return reply({ proposal_id: "ref-0123456789ab", generation: entity.generation, cell_id: 7, request: { sizing: { refinement_boxes: [{ bbox: [0, 0, 0, 1, 1, 1], size: 0.1 }] } } });
  if (url.includes("mesh-comparison")) return reply({ status: url.includes("solver_run_id") ? "measured" : "awaiting_solver", before: mesh, after_quality: { verdict: "pass" }, solver_response: url.includes("solver_run_id") ? { before: {}, after: {} } : null });
  if (url.endsWith("/request")) return reply({ mesh_run_id: "m-000000000000", freestream: { mach: 1 }, numerics: { order: 1 } });
  if (url.endsWith("/api/cfd/solve")) return reply({ run_id: "cn-0123456789ab", status: "queued" });
  if (url.includes("/api/meshing/runs/") || url.endsWith("/cn-0123456789ab")) return reply({ status: "ok" });
  return reply(data("A"));
};
act(() => panelRoot.render(h(LocaleProvider, { defaultLocale: "es" }, h(Hook, { id: "A", panel: true }))));
await settle(); click("7 / 3"); await settle();
assert.ok(host.textContent?.includes("17")); assert.ok(host.textContent?.includes("body.step"));
click("Proponer refinamiento local"); await settle();
const proposalCall = calls.findLast((c) => c.url.endsWith("/refinement-proposals"));
assert.deepEqual(proposalCall?.body, { generation: entity.generation, cell_id: 7, factor: 0.5 });
click("Generar otra malla"); await settle();
assert.ok(host.textContent?.includes("m-0123456789ab"));
click("Resolver la malla refinada"); await settle();
const solve = calls.findLast((c) => c.url.endsWith("/api/cfd/solve"));
assert.equal((solve?.body as any)?.mesh_run_id, "m-0123456789ab");
assert.equal((solve?.body as any)?.freestream.mach, 1);
assert.ok(host.textContent?.includes("Distribución de calidad y respuesta del solver"));
act(() => panelRoot.unmount());
console.log("ok  anomaly table → persistent proposal → new mesh → same-case solve → before/after evidence");
console.log("4 pruebas pasaron");
