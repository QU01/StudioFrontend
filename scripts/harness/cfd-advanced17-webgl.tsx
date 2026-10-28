// Interactive fixture for CFD-17; no login, backend or real solution. Bundle with cfd-advanced17-webgl.mts.
// A flat plate (surface) and a manufactured isosurface (sphere) colored by z through the real panel,
// state hook and viewer. «Comprobar visor» reports canvases, the extract layer, a pixel on the sphere
// and the BVH readout under a synthetic pointer move.
import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import * as THREE from "three";
import { LocaleProvider } from "@/lib/i18n";
import { CfdResultsViewer, type ViewerApi } from "@/components/cad/cfd/CfdResultsViewer";
import { CfdExtractsPanel } from "@/components/cad/cfd/CfdExtractsPanel";
import { useCfdResultsView } from "@/components/cad/cfd/useCfdResultsView";
import { fallbackCatalog, type FieldCatalog } from "@/lib/cfdFields";
import type { SurfaceData, SurfaceIndex } from "@/lib/cfdNative";

const A = "cn-111111111111";
// placa 60×60 cuadrados en z = 0 (7200 triángulos, una cara por triángulo)
const N = 60;
const pts: number[] = [], tris: number[] = [];
for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) pts.push(-1.5 + (3 * i) / N, -1.5 + (3 * j) / N, 0);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1;
  tris.push(a, b, d, a, d, c);
}
const nTri = tris.length / 3;
const blocks: [string, Float32Array | Uint32Array | Uint16Array, number[]][] = [
  ["points", new Float32Array(pts), [pts.length / 3, 3]],
  ["triangles", new Uint32Array(tris), [nTri, 3]],
  ["tri_face", Uint32Array.from({ length: nTri }, (_, k) => k), [nTri]],
  ["face_zone", new Uint16Array(nTri), [nTri]],
  ["p", Float32Array.from({ length: nTri }, (_, k) => 100000 + (k % 97)), [nTri]],
];
const meta: Record<string, unknown> = {};
let offset = 0;
for (const [name, values, shape] of blocks) {
  meta[name] = { offset, shape, dtype: values instanceof Float32Array ? "<f4" : values instanceof Uint16Array ? "<u2" : "<u4" };
  offset += values.byteLength;
}
const index = { format: "quasar-cfd-surface/2", byte_order: "little", faces: nTri, bytes: offset, blocks: meta, sha256: null,
  zones: [{ index: 0, name: "wall", kind: "wall", faces: nTri }], iteration: 90, partial: false, units: { p: "Pa" } } as unknown as SurfaceIndex;
const surface = { index, points: blocks[0][1], triangles: blocks[1][1], triFace: blocks[2][1], faceZone: blocks[3][1], fields: { p: blocks[4][1] } } as SurfaceData;
const base = fallbackCatalog(surface, A);
const cp = base.fields.find((f) => f.id === "cell.cp")!;
const catalog: FieldCatalog = { ...base, fields: [...base.fields.map((f) => (f.association === "cell" ? { ...f, operations: [...f.operations, "isosurface", "threshold"] } : f)),
  { ...cp, id: "cell.q_criterion", label: "Q criterion", label_key: "cad.cfd.fields.cell_q_criterion", unit: "1/s2", definition: "q_criterion", source: { kind: "cell", name: "q_criterion" }, stats: { min: 0, max: 10 } }] } as FieldCatalog;

const sphere = new THREE.SphereGeometry(0.5, 48, 32).translate(0, 0, 0.8);
const spos = Array.from(sphere.getAttribute("position").array as Float32Array);
const sidx = Array.from(sphere.index!.array as Uint32Array);
const reply = (v: unknown) => new Response(JSON.stringify(v), { headers: { "Content-Type": "application/json" } });
localStorage.setItem("quasar_access_token", "fixture-not-a-real-token");
window.fetch = async (input, init) => {
  const url = String(input), body = init?.body ? JSON.parse(String(init.body)) : null;
  if (url.endsWith("/post-jobs") && body?.kind === "isosurface") {
    const values = spos.filter((_, i) => i % 3 === 2).map((z) => z); // color: z del punto
    return reply({ job_id: "pj-1", run_id: A, kind: "isosurface", status: "done", spec: body.spec, seconds: 0.01, error: null, result: {
      schema: "quasar-cfd-isosurface/1", kind: "isosurface", field: body.spec.color_field, component: null, unit: "1", precision: "float64",
      sampling: { mode: "interpolated", association: "point", method: "manufactured fixture", smooths_discontinuities: true },
      points: spos, triangles: sidx, triangle_cells: sidx.filter((_, i) => i % 3 === 0).map(() => 0), values, min: 0.3, max: 1.3, nonfinite: 0,
      area: 4 * Math.PI * 0.25, cells_crossed: 400, candidate_cells: 410, nonfinite_cells: 0,
      iso: { field: body.spec.field, component: null, unit: "1/s2", value: body.spec.value, field_info: { kind: "gradient", method: "Q = ½(‖Ω‖² − ‖S‖²)", boundary: "physical velocity at walls", association: "cell", invalid_cells: 12, degenerate_stencil_cells: 12, nonfinite_stencil_cells: 0, boundary_cells: 50, min_stencil_ratio: 0, stencil_ratio_threshold: 1e-6, mask: "NaN where degenerate" } },
      iso_range: [0, 10] } });
  }
  return reply([]);
};

function Page() {
  const view = useCfdResultsView(A, surface, catalog, 1);
  const api = useRef<ViewerApi | null>(null);
  const [checks, setChecks] = useState("");
  const camera = { nonce: 1, kind: "set" as const, state: { projection: "perspective" as const, position: [3, -3, 2.5] as [number, number, number], target: [0, 0, 0.4] as [number, number, number], up: [0, 0, 1] as [number, number, number], fov: 40, zoom: 1 } };
  const sBar = view.layerScale.surface, vBar = view.layerScale.slice;
  const check = () => {
    const v = api.current;
    const top = v?.project([0, 0, 1.3]), plate = v?.project([1.2, -1.2, 0]);
    const px = top ? v!.readPixel(top[0], top[1]) : null;
    const host = document.querySelector('[data-testid="cfd-results-viewer"] > div') as HTMLDivElement;
    const rect = host.getBoundingClientRect();
    if (plate) host.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: rect.left + plate[0], clientY: rect.top + plate[1] }));
    setTimeout(() => setChecks(JSON.stringify({
      canvases: document.querySelectorAll("canvas").length,
      extract_layers: view.sliceLayers.filter((l) => l.id.startsWith("x:")).length,
      sphere_pixel: px, legend_bars: view.bars.length,
      readout: document.querySelector('[data-testid="cfd-readout"]')?.textContent ?? null,
      width: window.innerWidth,
      webgl_error: !!document.querySelector('[data-testid="cfd-webgl-error"]'),
    })), 50);
  };
  return <main style={{ display: "flex", flexDirection: "column", height: "100vh", background: "#0A0E14", color: "#DCE4EF", fontFamily: "Inter, sans-serif" }}>
    <header style={{ padding: 12, borderBottom: "1px solid #2A3340" }}><strong>CFD-17 · Datos fabricados de prueba</strong><button style={{ marginLeft: 20 }} onClick={check}>Comprobar visor</button><output id="checks" style={{ marginLeft: 20, fontSize: 11 }}>{checks}</output></header>
    <div style={{ display: "flex", minHeight: 0, flex: 1, flexWrap: "wrap" }}>
      <div style={{ display: "flex", minWidth: 320, flex: 1, minHeight: 360 }}>
        <CfdResultsViewer active surface={surface} surfaceValues={view.surfaceValues} surfaceScale={sBar?.resolved ?? null} zoneShown={view.zoneShown} selectedZone={null}
          slices={view.sliceLayers} sliceScale={vBar?.resolved ?? null} lines={null} lineValues={null} linesScale={null} layers={view.layers}
          legendItems={view.bars.map((b) => ({ key: b.key, title: b.field.label, unit: b.unit, resolved: b.resolved }))} legend={view.legend}
          readout={{ surface: "Cp", surfaceUnit: "", volume: "Cp", volumeUnit: "" }} cameraCommand={camera} apiRef={api} />
      </div>
      <aside style={{ width: 340, maxWidth: "100%", flexShrink: 0, padding: 14, overflow: "auto", borderLeft: "1px solid #2A3340" }}><CfdExtractsPanel view={view} /></aside>
    </div>
  </main>;
}
createRoot(document.getElementById("root")!).render(<LocaleProvider defaultLocale="es"><Page /></LocaleProvider>);
