// CFD-17 harness: isosurfaces/thresholds in the results state, snapshots by pseudo-time iteration,
// grid study card and the BVH picking against three.js. JSDOM_DIR contains jsdom; run with tsx.
//   JSDOM_DIR=<dir> npx --yes tsx --tsconfig tsconfig.json scripts/harness/cfd-advanced17.mts
// With SURFACE_DIR=<run dir with surface.json + surface.bin> it also times the picking on that surface.
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import assert from "node:assert/strict";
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
const THREE = await import("three");
const { LocaleProvider } = await import(FRONT + "src/lib/i18n/index.tsx");
const ex = await import(FRONT + "src/lib/cfdExtracts.ts");
const pick = await import(FRONT + "src/lib/cfdPick.ts");
const { useCfdResultsView } = await import(FRONT + "src/components/cad/cfd/useCfdResultsView.ts");
const { CfdExtractsPanel } = await import(FRONT + "src/components/cad/cfd/CfdExtractsPanel.tsx");
const { useCfdSnapshots, CfdSnapshotStrip } = await import(FRONT + "src/components/cad/cfd/CfdSnapshots.tsx");
const { CfdGridStudy } = await import(FRONT + "src/components/cad/cfd/CfdGridStudy.tsx");
const host = document.createElement("div"); document.body.appendChild(host); const root = createRoot(host);
const settle = () => act(async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)); });
const render = (node: unknown) => act(() => root.render(h(LocaleProvider, { defaultLocale: "es" }, node)));
const click = (label: RegExp) => { const b = [...host.querySelectorAll("button")].find(b => label.test(b.textContent?.trim() ?? "")); assert.ok(b, String(label)); act(() => b.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }))); };
const response = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
const A = "cn-111111111111";
let passed = 0;
const ok = (m: string) => { passed++; console.log(`ok ${m}`); };

// ── lógica pura ──
const iso = { ...ex.defaultExtract("isosurface", [], { id: "cell.q_criterion", component: null, display_unit: null }), value: 5 };
assert.deepEqual(ex.extractSpec(iso, "q_criterion", null, { name: "cp", component: null }), { field: "q_criterion", color_field: "cp", value: 5 });
const thr = { ...ex.defaultExtract("threshold", [iso], { id: "cell.velocity", component: "x", display_unit: null }), lower: null, upper: 10 };
assert.equal(thr.id, "x2");
assert.deepEqual(ex.extractSpec(thr, "velocity", "x", null), { field: "velocity", component: "x", upper: 10 });
assert.equal(ex.extractReady({ ...thr, upper: null }), false);
assert.equal(ex.extractReady({ ...thr, lower: 20, upper: 10 }), false);
const sweep = ex.isoSweepValues(0, 10, 5);
assert.equal(sweep.length, 5); assert.ok(sweep[0] > 0 && sweep[4] < 10 && sweep.every((v: number, i: number) => i === 0 || v > sweep[i - 1]));
assert.deepEqual(ex.isoSweepValues(null, 1, 5), []); assert.deepEqual(ex.isoSweepValues(3, 3, 5), []);
ok("extract specs, limits and value sweep (interior values, never time)");

// ── BVH frente al Raycaster ──
const sphere = new THREE.IcosahedronGeometry(1, 30).toNonIndexed();
const spos = sphere.getAttribute("position").array as Float32Array;
const smesh = new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
const bvh = pick.buildBvh(spos);
const ray = new THREE.Raycaster();
let agree = 0;
for (let k = 0; k < 200; k++) {
  const o = new THREE.Vector3(Math.sin(k) * 3, Math.cos(1.7 * k) * 3, Math.sin(0.3 * k) * 3);
  const d = new THREE.Vector3(Math.sin(2.1 * k) * 0.4, Math.cos(k) * 0.4, Math.sin(k) * 0.4).sub(o).normalize();
  ray.set(o, d);
  const ref = ray.intersectObject(smesh, false)[0];
  const got = pick.raycastBvh(bvh, spos, null, o.toArray(), d.toArray());
  if (!ref) { assert.equal(got, null); agree++; continue; }
  assert.ok(got, `ray ${k}`);
  assert.ok(Math.abs(got.t - ref.distance) < 1e-5, `distance ${k}`);
  if (got.triangle === ref.faceIndex || Math.abs(got.t - ref.distance) < 1e-7) agree++;
}
assert.equal(agree, 200);
const idx = new THREE.SphereGeometry(1, 48, 32);
assert.ok(idx.index, "indexed geometry");
const ipos = idx.getAttribute("position").array as Float32Array;
const iind = idx.index ? (idx.index.array as Uint32Array) : null;
const ib = pick.buildBvh(ipos, iind);
const ihit = pick.raycastBvh(ib, ipos, iind, [0, 0, 5], [0, 0, -1]);
assert.ok(ihit && Math.abs(ihit.point[2] - 1) < 0.01);
ok(`BVH picking matches three.js on 200 rays (${sphere.getAttribute("position").count / 3} triangles; indexed too)`);

// ── extracciones en el estado de resultados ──
const field = (id: string, name: string, ops: string[], extra: Record<string, unknown> = {}) => ({ id, label: id, label_key: `cad.cfd.fields.${id.replace(".", "_")}`, unit: "1", association: "cell", definition: name, source: { kind: "cell", name }, method: "m", components: [], references: [], physics: [], available: true, reason: null, operations: ops, sign: "any", display_units: [], stats: null, ...extra });
const VOL = ["color", "probe", "slice", "streamlines_color", "isosurface", "threshold"];
const catalog = { format: "quasar-cfd-fields/1", run_id: A, physics: "euler", dataset: { kind: "final", generation: null, iteration: 10, surface_format: "quasar-cfd-surface/2", surface_sha256: null }, references: {},
  fields: [field("cell.cp", "cp", VOL), field("cell.mach", "mach", VOL, { stats: { min: 0, max: 2 } }), field("cell.q_criterion", "q_criterion", VOL), field("cell.nu_tilde", "nu_tilde", VOL, { available: false, reason: "physics" })] };
const calls: { url: string; body: Record<string, unknown> | null }[] = [];
const gradInfo = { kind: "gradient", method: "Q = ½(‖Ω‖² − ‖S‖²)", boundary: "physical velocity at walls", association: "cell", invalid_cells: 3, degenerate_stencil_cells: 3, nonfinite_stencil_cells: 0, boundary_cells: 10, min_stencil_ratio: 0, stencil_ratio_threshold: 1e-6, mask: "NaN where degenerate" };
let snapshotIndex: number | "gone" = "gone";
g.fetch = async (url: string, init?: RequestInit) => {
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  calls.push({ url: String(url), body });
  const u = String(url);
  if (u.endsWith("/post-jobs") && body) {
    const spec = body.spec;
    const result = body.kind === "isosurface"
      ? { schema: "quasar-cfd-isosurface/1", kind: "isosurface", field: spec.color_field ?? spec.field, component: null, unit: "1", sampling: { mode: "interpolated", association: "point", method: "marching tetrahedra", smooths_discontinuities: true },
          points: [0, 0, 0, 1, 0, 0, 0, 1, 0], triangles: [0, 1, 2], triangle_cells: [0], values: [0.1, 0.2, 0.3], min: 0.1, max: 0.3, nonfinite: 0, area: 0.5, cells_crossed: 1, candidate_cells: 1, nonfinite_cells: 0,
          iso: { field: spec.field, component: null, unit: "1/s2", value: spec.value, field_info: gradInfo }, iso_range: [0, 10] }
      : { schema: "quasar-cfd-threshold/1", kind: "threshold", field: spec.color_field ?? spec.field, component: null, unit: "1", sampling: { mode: "cell", association: "triangle", method: "whole cells", smooths_discontinuities: false },
          points: [0, 0, 0, 1, 0, 0, 0, 1, 0], triangles: [0, 1, 2], triangle_cells: [4], values: [1.5], min: 1.5, max: 1.5, nonfinite: 0, area: 0.5, selected_cells: 7, volume: 0.25, volume_fraction: 0.125,
          filter: { field: spec.field, component: null, unit: "1", lower: spec.lower ?? null, upper: spec.upper ?? null, field_info: null } };
    return response({ job_id: `pj-${calls.length}`, run_id: A, kind: body.kind, status: "done", spec, seconds: 0.1, error: null, result });
  }
  if (u.endsWith("/snapshots")) return response({ format: "quasar-cfd-snapshots/1", run_id: A, status: "ok", axis: { kind: "pseudo_time_iteration", unit: "iteration", physical_time: null, note: "steady solver" }, snapshot_every: 25, snapshot_keep: 4,
    snapshots: [{ generation: 2, iteration: 50, bytes: 10, sha256: null, dataset: "partial" }, { generation: 3, iteration: 75, bytes: 10, sha256: null, dataset: "partial" }, { generation: null, iteration: 90, bytes: 10, sha256: null, dataset: "final" }] });
  if (u.includes("/surface?partial=true&generation=")) {
    snapshotIndex = Number(new URL(u).searchParams.get("generation"));
    return response({ detail: { errors: [{ campo: "surface", regla: "generacion_retirada", mensaje: "la generación ya no existe" }] } }, 410);
  }
  if (u.endsWith("/grid-convergence")) return response({ format: "quasar-cfd-grid-convergence/1", method: "Celik 2008", quantity: body.quantity, p_formal: 2, dimension: 3, tolerances: {},
    grids: body.run_ids.map((r: string, i: number) => ({ label: r, run_id: r, cells: 1000 * 2 ** (3 - i), h: 0.01 * 1.5 ** i, value: 0.3 + 0.01 * i, iterative_error: 1e-5 })), used: body.run_ids,
    prerequisites: [{ check: "same_request", ok: true, detail: "identical" }, { check: "iterative_error", ok: true, detail: "small" }],
    verdict: "not_asymptotic", result: { r21: 1.5, r32: 1.5, epsilon21: 0.01, epsilon32: 0.01, R: 0.99, convergence: "monotonic", observed_order: 0.03, order_iteration_converged: true, extrapolated: null, e_a21: 0.03, e_ext21: null, gci_fine: null, gci_medium: null, asymptotic_ratio: 1.0, asymptotic: false, reasons: ["observed order 0.03 outside the plausible band [1, 3] for formal order 2"] },
    domain_note: "domain-size sensitivity is a separate study", scope: "discretization uncertainty only" });
  return response([]);
};

let V: ReturnType<typeof useCfdResultsView>;
function Probe() { V = useCfdResultsView(A, null, catalog, 1); return h(CfdExtractsPanel, { view: V }); }
render(h(Probe)); await settle();
click(/^Isosuperficie$/); await settle();
assert.equal(V!.extracts.length, 1); assert.equal(V!.extracts[0].field.id, "cell.cp"); // el campo de volumen vigente
act(() => V!.updateExtract("x1", { field: { id: "cell.q_criterion", component: null, display_unit: null }, value: 5 })); await settle();
await act(async () => { await V!.computeExtract("x1"); }); await settle();
const job = calls.find(c => c.url.endsWith("/post-jobs"));
assert.equal(job?.body?.kind, "isosurface"); assert.deepEqual(job?.body?.spec, { field: "q_criterion", value: 5, color_field: "cp" });
assert.equal(V!.extractStates.x1.summary?.triangles, 1); assert.ok(V!.extractStates.x1.fieldMatches);
assert.ok(V!.sliceLayers.some((l: { id: string; values: unknown }) => l.id === "x:x1" && l.values !== null));
assert.match(host.textContent!, /celdas enmascaradas 3/); assert.match(host.textContent!, /no es tiempo físico/);
ok("isosurface job carries the defining field and the color field; layer shares the slice scale; gradient mask shown");

const before = calls.filter(c => c.url.endsWith("/post-jobs")).length;
act(() => V!.setVolumeChoice({ id: "cell.mach", component: null, display_unit: null })); await settle(); await settle();
const recolor = calls.filter(c => c.url.endsWith("/post-jobs"));
assert.equal(recolor.length, before + 1); assert.equal(recolor.at(-1)!.body!.spec && (recolor.at(-1)!.body!.spec as Record<string, unknown>).color_field, "mach");
assert.ok(V!.extractStates.x1.fieldMatches);
ok("changing the volume (color) field recomputes the extract by itself, same definition");

click(/^Umbral$/); await settle();
act(() => V!.updateExtract("x2", { field: { id: "cell.mach", component: null, display_unit: null }, lower: 1 })); await settle();
await act(async () => { await V!.computeExtract("x2"); }); await settle();
assert.equal(V!.extractStates.x2.summary?.volumeFraction, 0.125);
assert.match(host.textContent!, /Valor de celda por triángulo/);
const nuOption = [...host.querySelectorAll("option")].find(o => o.value === "cell.nu_tilde") as HTMLOptionElement | undefined;
assert.ok(nuOption?.disabled);
ok("threshold declares whole cells and volume fraction; unavailable fields are disabled");

const extractsBefore = V!.extracts.length;
await act(async () => { await V!.startIsoSweep("x1", 4); }); await settle();
const sweepJobs = calls.filter(c => c.url.endsWith("/post-jobs")).slice(-4).map(c => (c.body!.spec as Record<string, number>).value);
assert.equal(sweepJobs.length, 4); assert.ok(sweepJobs.every(v => v > 0 && v < 10));
assert.equal(V!.extracts.length, extractsBefore); assert.equal(V!.isoSweep, null);
ok("value sweep walks the field range of the last result, one job per step");

// ── instantáneas ──
function Snaps() { const s = useCfdSnapshots(A, true); return h(CfdSnapshotStrip, { state: s }); }
render(h(Snaps)); await settle();
assert.match(host.textContent!, /pseudotiempo, no tiempo físico/);
assert.deepEqual([...host.querySelectorAll('[data-testid="cfd-snapshots"] option')].slice(1).map(o => o.textContent), ["it. 50", "it. 75", "it. 90 · final"]);
assert.doesNotMatch(host.textContent!, /\d+\s*s\b/);
click(/Reproducir/); await settle();
assert.equal(snapshotIndex, 2);
assert.match(host.textContent!, /ya no existe/); // generación retirada: error visible y la reproducción se para
ok("snapshots listed by pseudo-time iteration, never seconds; retired generation reported");

// ── estudio de malla ──
render(h(CfdGridStudy, { runIds: ["cn-a00000000001", "cn-a00000000002", "cn-a00000000003"] })); await settle();
click(/Analizar 3 corridas/); await settle();
const gc = calls.find(c => c.url.endsWith("/grid-convergence"));
assert.deepEqual(gc?.body, { run_ids: ["cn-a00000000001", "cn-a00000000002", "cn-a00000000003"], quantity: "cd" });
assert.match(host.textContent!, /sin régimen asintótico/); assert.doesNotMatch(host.textContent!, /GCI \d/);
assert.match(host.textContent!, /plausible band/);
render(h(CfdGridStudy, { runIds: ["a", "b"] })); await settle();
assert.equal(host.querySelector('[data-testid="cfd-grid-study"]'), null);
ok("grid study card: no GCI outside the asymptotic range, reasons shown; needs three runs");

// ── rendimiento del picking (opcional, con una superficie guardada) ──
if (process.env.SURFACE_DIR) {
  const { decodeSurface } = await import(FRONT + "src/lib/cfdNative.ts");
  const dir = process.env.SURFACE_DIR;
  const index = JSON.parse(readFileSync(join(dir, "surface.json"), "utf8"));
  const raw = readFileSync(join(dir, "surface.bin"));
  const surf = decodeSurface(index, raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const measure = (name: string, pos: Float32Array) => {
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    let t = performance.now(); const tree = pick.buildBvh(pos); const build = performance.now() - t;
    geo.computeBoundingBox(); const c = geo.boundingBox!.getCenter(new THREE.Vector3()); const size = geo.boundingBox!.getSize(new THREE.Vector3()).length();
    const nTri = pos.length / 9; const brute: number[] = []; const fast: number[] = []; let same = 0;
    for (let k = 0; k < 50; k++) {
      const tri = Math.floor(((k + 0.5) / 50) * nTri);
      const target = new THREE.Vector3(); for (let j = 0; j < 3; j++) target.add(new THREE.Vector3(pos[9 * tri + 3 * j], pos[9 * tri + 3 * j + 1], pos[9 * tri + 3 * j + 2]));
      target.multiplyScalar(1 / 3);
      const o = c.clone().add(new THREE.Vector3(1, -1.4, 0.9).normalize().multiplyScalar(size * 1.5)); const d = target.clone().sub(o).normalize();
      ray.set(o, d);
      t = performance.now(); const r = ray.intersectObject(mesh, false)[0]; brute.push(performance.now() - t);
      t = performance.now(); const b = pick.raycastBvh(tree, pos, null, o.toArray(), d.toArray()); fast.push(performance.now() - t);
      if ((!r && !b) || (r && b && (r.faceIndex === b.triangle || Math.abs(r.distance - b.t) < 1e-6 * size))) same++;
    }
    const med = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1]; const max = (a: number[]) => Math.max(...a);
    const out = { name, triangles: nTri, bvh_build_ms: +build.toFixed(1), raycaster_median_ms: +med(brute).toFixed(3), raycaster_max_ms: +max(brute).toFixed(3), bvh_median_ms: +med(fast).toFixed(4), bvh_max_ms: +max(fast).toFixed(3), same_hit: same };
    console.log(JSON.stringify(out));
    assert.equal(same, 50);
  };
  const { points, triangles } = surf;
  const pos = new Float32Array(triangles.length * 3);
  for (let i = 0; i < triangles.length; i++) pos.set(points.subarray(3 * triangles[i], 3 * triangles[i] + 3), 3 * i);
  measure("surface", pos);
  measure("synthetic", new THREE.IcosahedronGeometry(1, 160).toNonIndexed().getAttribute("position").array as Float32Array);
  ok("picking timed on a saved surface and a larger synthetic one");
}
console.log(`${passed} CFD-17 frontend checks passed`);
root.unmount();
