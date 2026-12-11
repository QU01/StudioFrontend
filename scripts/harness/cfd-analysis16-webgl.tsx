// Interactive fixture for CFD-16; no login, backend or real solution. Bundle with the companion .mts.
import { useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { LocaleProvider } from "@/lib/i18n";
import { CfdQuantitativePanel, EMPTY_QUANTITATIVE } from "@/components/cad/cfd/CfdQuantitativePanel";
import { CfdCompareViewer } from "@/components/cad/cfd/CfdCompareViewer";
import { CfdResultsViewer, type CfdResultsViewerProps } from "@/components/cad/cfd/CfdResultsViewer";
import { useCfdResultsView } from "@/components/cad/cfd/useCfdResultsView";
import { defaultScale, resolveScale } from "@/lib/cfdScale";
import { DEFAULT_LAYERS } from "@/lib/cfdView";
import { fallbackCatalog } from "@/lib/cfdFields";
import type { SurfaceData, SurfaceIndex } from "@/lib/cfdNative";

const A = "cn-111111111111", B = "cn-222222222222";
const blocks: [string, Float32Array | Uint32Array | Uint16Array, number[]][] = [
  ["points", new Float32Array([0,0,0, 1,0,0, 2,0,0, 0,1,0, 1,1,0, 2,1,0, 0,2,0, 1,2,0, 2,2,0]), [9,3]],
  ["triangles", new Uint32Array([0,1,4, 0,4,3, 1,2,5, 1,5,4, 3,4,7, 3,7,6, 4,5,8, 4,8,7]), [8,3]],
  ["tri_face", new Uint32Array([0,0,1,1,2,2,3,3]), [8]],
  ["face_zone", new Uint16Array([0,0,1,1]), [4]], ["p", new Float32Array([100000,100100,100000000,-100000000]), [4]],
];
const raw = new Uint8Array(blocks.reduce((n, [,v]) => n + v.byteLength, 0));
const meta: Record<string, unknown> = {}; let offset = 0;
for (const [name, values, shape] of blocks) {
  raw.set(new Uint8Array(values.buffer), offset);
  meta[name] = { offset, shape, dtype: values instanceof Float32Array ? "<f4" : values instanceof Uint16Array ? "<u2" : "<u4" };
  offset += values.byteLength;
}
const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", raw))].map(v => v.toString(16).padStart(2, "0")).join("");
const index = { format: "quasar-cfd-surface/2", byte_order: "little", faces: 4, bytes: raw.length, blocks: meta,
  sha256: digest, zones: [{ index: 0, name: "wall", kind: "wall", faces: 2 }, { index: 1, name: "farfield", kind: "farfield", faces: 2 }], iteration: 6, partial: false,
  units: { p: "Pa" } } as unknown as SurfaceIndex;
const surface = { index, points: blocks[0][1], triangles: blocks[1][1], triFace: blocks[2][1], faceZone: blocks[3][1], fields: { p: blocks[4][1] } } as SurfaceData;
const catalog = fallbackCatalog(surface, A);
const field = catalog.fields.find(f => f.id === "surface.wall_pressure_numeric")!;
let serial = 0;
const reply = (v: unknown) => new Response(JSON.stringify(v), { headers: { "Content-Type": "application/json" } });
localStorage.setItem("quasar_access_token", "fixture-not-a-real-token");
window.fetch = async (input, init) => {
  const url = String(input), body = init?.body ? JSON.parse(String(init.body)) : null;
  if (url.includes("surface.bin")) return new Response(raw);
  if (url.includes("/surface")) return reply(index);
  if (url.includes("/fields")) return reply({ ...catalog, run_id: B });
  if (url.includes("/registry")) return reply([{ run_id: A, engine: "quasar", status: "completed" }, { run_id: B, engine: "quasar", status: "completed" }]);
  if (url.includes("/analyses") && body) return reply({ schema: "quasar-cfd-analysis/1", analysis_id: `a-${String(++serial).padStart(12,"0")}`, name: body.name, kind: body.kind, run_id: A, spec: body.spec,
    dataset: { run_id: A, solution_sha256: "a".repeat(64), mesh_sha256: "b".repeat(64) }, precision: "float64", result: body.kind === "glyphs" ? glyphs :
      body.kind === "profile" ? { rows: Array.from({ length: 40 }, (_,i) => ({ distance: i/39, value: 100000 + 300 * Math.sin(i/39*Math.PI), inside: true, cell_id: i })), unit: "Pa", method: "manufactured_fixture" } :
      { rows: [{ point: [.5,.5,0], inside: true, face_id: body.spec.face_id ?? 0, cell_id: 0, zone: "wall", value: 100000 }], unit: "Pa", method: "manufactured_fixture" } });
  if (url.includes("/comparisons")) return reply({ a: A, b: B, compatible: true, controlled: true, same_mesh: true, reasons: [], configuration_differences: [], deltas: [{ quantity: "cd", unit: "1", a: .1, b: .1, delta: 0, percent: 0 }] });
  return reply([]);
};
const glyphs = { points: [[.5,.5,.02],[1.5,.5,.02],[.5,1.5,.02],[1.5,1.5,.02]], vectors: [[1,0,0],[0,1,0],[-1,0,0],[0,-1,0]], entity_ids: [0,1,2,3], instances: 4, unit: "m/s", length_per_unit: .3 };

function Page() {
  const [q, setQ] = useState(EMPTY_QUANTITATIVE);
  const [compare, setCompare] = useState(false);
  const count = useRef(0);
  const [checks, setChecks] = useState("");
  const view = useCfdResultsView(A, surface, catalog, 1);
  const values = blocks[4][1] as Float32Array;
  const scale = useMemo(() => resolveScale(defaultScale("face_pressure_numeric"), [{ values, visible: i => surface.faceZone[i] === 0 }]), [values]);
  const camera = useMemo(() => ({ nonce: 1, kind: "set" as const, state: { projection: "orthographic" as const, position: [1,1,5] as [number,number,number], target: [1,1,0] as [number,number,number], up: [0,1,0] as [number,number,number], fov: 40, zoom: 1 } }), []);
  const props: CfdResultsViewerProps = { active: true, surface, surfaceValues: values, surfaceScale: scale,
    zoneShown: z => z === 0, selectedZone: null, onSelectZone: () => {}, onPickFace: face => setQ(s => ({ ...s, pickedFace: face, picking: false })),
    slices: [], sliceScale: null, lines: null, lineValues: null, linesScale: null, layers: DEFAULT_LAYERS,
    legendItems: [{ key: "p", title: "p", unit: "Pa", resolved: scale }], legend: { show: true, title: null, ticks: 5 },
    readout: { surface: "p", surfaceUnit: "Pa", volume: "", volumeUnit: "" }, cameraCommand: camera,
    glyphs: q.selected?.kind === "glyphs" ? q.selected.result as typeof glyphs : glyphs,
    probePoint: q.selected?.kind === "probe" ? [.5,.5,0] : null };
  return <main style={{ display: "flex", flexDirection: "column", height: "100vh", background: "#0A0E14", color: "#DCE4EF", fontFamily: "Inter, sans-serif" }}>
    <header style={{ padding: 12, borderBottom: "1px solid #2A3340" }}><strong>CFD-16 · Datos fabricados de prueba</strong><button onClick={() => setCompare(v => !v)} style={{ marginLeft: 25 }}>Alternar visor A/B</button><button style={{ marginLeft: 20 }} onClick={() => setChecks(JSON.stringify({ canvases: document.querySelectorAll("canvas").length, camera_events: count.current, camera_stable: count.current < 20, webgl_error: document.body.textContent?.includes("Error al iniciar WebGL") }))}>Comprobar visor</button><output id="checks" style={{ marginLeft: 20 }}>{checks}</output></header>
    <div style={{ display: "flex", minHeight: 0, flex: 1 }}><div style={{ display: "flex", minWidth: 0, flex: 1 }}>
      {compare || q.compareId ? <CfdCompareViewer a={A} b={B} props={props} view={{ ...view, surfaceField: field, surfaceChoice: { id: field.id, component: null, display_unit: null }, onCamera: c => { count.current++; view.onCamera(c); } }} /> : <CfdResultsViewer {...props} />}
    </div><aside style={{ width: 350, flexShrink: 0, padding: 14, overflow: "auto", borderLeft: "1px solid #2A3340" }}><CfdQuantitativePanel runId={A} state={q} setState={patch => setQ(s => ({ ...s, ...patch }))} view={view} /></aside></div>
  </main>;
}
createRoot(document.getElementById("root")!).render(<LocaleProvider defaultLocale="es"><Page /></LocaleProvider>);
