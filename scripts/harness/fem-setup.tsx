// Browser-only fixture: exercises the real MeshStudio without a live backend.
import { createRoot } from "react-dom/client";
import { LocaleProvider } from "@/lib/i18n";
import { MeshStudio } from "@/components/cad/mesh/MeshStudio";
import { defaultFemRequest } from "@/lib/meshing";
import { defaultSolveRequest } from "@/lib/fem";

const meshId = "m-0123456789ab";
const reliability = new URL(location.href).searchParams.has("reliability");
const solverId = "f-0123456789ab";
const saved = { ...defaultSolveRequest(meshId), supports: [{ group: "QFACE_1", type: "fixed" }],
  loads: [{ group: "QFACE_2", type: "force", vector: [100, 0, 0] }],
  materials: [{ bodies: ["*"], material: "structural_steel" }, { bodies: ["solid"], material: "aluminum" }] };
let solveState = "ok";
let savedCase: Record<string, unknown> | null = null;
const caseHistory = new Map<number, Record<string, unknown>>();
let studyPolls = 0;
const secondId = "f-111111111111";
const previewFields = () => ({ points, triangles: [[0,1,2],[0,2,3],[4,5,6],[4,6,7]],
  groups: [], decimated: false, length: 1, fields: { safety_factor: [null,null,null,null,15,15,15,15],
    von_mises: Array(8).fill(1e6), displacement: points.map(() => [0,0,0]) } });
const points = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0],
  [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
const quads = [[0, 3, 7, 4], [1, 5, 6, 2], [0, 4, 5, 1],
  [3, 2, 6, 7], [0, 1, 2, 3], [4, 7, 6, 5]];
const groups = quads.map((q, i) => ({ name: `QFACE_${i + 1}`, face_id: i + 1,
  selection: i === 0 ? "fixed" : "free", type: i === 0 ? "fixed" : "free",
  triangles: [[q[0], q[1], q[2]], [q[0], q[2], q[3]]] }));
const report = { status: "ok", kind: "fem", domain: { mode: "solid", body_box: [0, 0, 0, 1, 1, 1],
  domain_box: [0, 0, 0, 1, 1, 1], body_length: 1, units: "m" },
  selections: [{ name: "fixed", type: "fixed", faces: [1], mesh_faces: 2 },
    { name: "free", type: "free", faces: [2, 3, 4, 5, 6], mesh_faces: 10 }],
  selectable_faces: groups.map(({ name, face_id, selection }) => ({ name, face_id, selection, type: "group" })),
  body_groups: [{ name: "solid", bodies: [1], elements: 6, volume_error: 0 }],
  files: [{ format: "abaqus", path: "mesh.inp", bytes: 1000 }], output_units: "m" };

window.fetch = async (input, options) => {
  const url = new URL(String(input), location.href);
  const path = url.pathname;
  let data: unknown;
  if (path === "/api/fem/cases" && options?.method === "POST") {
    const body = JSON.parse(String(options.body));
    savedCase = { case_id: "c-0123456789ab", revision: Number(savedCase?.revision ?? 0)+1,
      title: body.title, request: body.request, source_state: "unchanged", saved_at: "2026-10-16", mesh_sha256: "abc123", case_hash: "casehash" };
    data = savedCase;
    caseHistory.set(Number(savedCase.revision), savedCase);
  } else if (path === "/api/fem/cases") data = savedCase ? [savedCase] : [];
  else if (path.startsWith("/api/fem/cases/")) data = caseHistory.get(Number(url.searchParams.get("revision") ?? savedCase?.revision));
  else if (path === "/api/fem/compare") {
    const ids = JSON.parse(String(options?.body));
    data = { reference_run_id: ids[0], same_mesh: true, same_geometry: true, note: "fixture",
      rows: ids.map((run_id: string, i: number) => ({ run_id, metrics: { displacement_m: (i+1)*1e-5 }, relative_to_first: { displacement_m: i } })) };
  } else if (path === "/api/fem/studies" && options?.method === "POST") {
    (window as unknown as { studyRequest: unknown }).studyRequest = JSON.parse(String(options.body));
    studyPolls = 0; data = { study_id: "s-0123456789ab", base_run_id: solverId, status: "queued", levels: [] };
  } else if (path === "/api/fem/studies") data = [];
  else if (path.startsWith("/api/fem/studies/")) data = { study_id: "s-0123456789ab", base_run_id: solverId,
    status: ++studyPolls > 0 ? "ok" : "running", stage: "completado",
    levels: [1,.7,.5].map((size_factor) => ({ size_factor, run_id: secondId, mesh_run_id: meshId, dof: 400 })),
    assessment: { converged: true, stress_checked: false, intervals: [{ displacement_m: { relative_change: .01, tolerance: .02, passed: true } }], note: "fixture" } };
  else if (reliability && path.startsWith("/api/fem/runs/")) {
    const requestedId = path.split("/")[4];
    if (path.endsWith("/request")) data = saved;
    else if (path.endsWith("/report")) data = { status: "ok", kind: "static", mesh: { element_type: "C3D10", elements: 6, nodes: 8 },
      solver: { method: "direct", dof_free: 12 }, warnings: [],
      results: { min_safety_factor: 37, safety_coverage: { complete: false, included_bodies: ["solid"], excluded_bodies: ["unknown"] },
        body_groups: [{ name: "unknown", material: "custom", mass: 1, max_von_mises: 1e6, min_safety_factor: null }] } };
    else if (path.endsWith("/preview")) data = previewFields();
    else if (path.endsWith("/section")) data = { ...previewFields(), section: { axis: url.searchParams.get("axis"), value_m: Number(url.searchParams.get("value")), geometry: "fixture" } };
    else if (path.endsWith("/probe")) data = { point_m: [.5,.5,.5], outside: false, averaging: "element", hits: [
      { body: "strong", element: 1, von_mises_Pa: 200e6, displacement_m: [1e-6,0,0], safety_factor: 1.25 },
      { body: "unknown", element: 2, von_mises_Pa: 20e6, displacement_m: [1e-6,0,0], safety_factor: null }] };
    else if (path.endsWith("/rerun")) { solveState = "queued"; data = { run_id: solverId, status: solveState, kind: "static" }; }
    else if (path.endsWith("/cancel")) { solveState = "cancelled"; data = { run_id: solverId, status: solveState, kind: "static" }; }
    else data = { run_id: requestedId, status: requestedId === solverId ? solveState : "ok", kind: "static" };
  }
  else if (path === "/api/meshing/availability") data = { available: true, gmsh_version: "fixture" };
  else if (path === `/api/meshing/runs/${meshId}`) data = { run_id: meshId, kind: "fem", status: "ok" };
  else if (path.endsWith("/request")) data = { ...defaultFemRequest("cube.step"),
    face_groups: [{ name: "fixed", type: "fixed", selector: { plane: "xmin" } }] };
  else if (path.endsWith("/report")) data = report;
  else if (path.endsWith("/preview")) data = { points, groups, decimated: false };
  else if (path.endsWith("/section")) data = null;
  else if (path === "/api/fem/materials") data = [{ id: "structural_steel", name: "Acero estructural",
    E: 200e9, nu: 0.3, density: 7850 }, { id: "aluminum", name: "Aluminio", E: 70e9, nu: .3, density: 2700 }];
  else if (path === "/api/fem/runs") data = reliability ? [solverId, secondId].map((id) => ({ run_id: id, status: "ok", kind: "static", mesh: { mesh_run_id: meshId } })) : [];
  else if (path === "/api/fem/solve") {
    (window as unknown as { submitted: unknown }).submitted = JSON.parse(String(options?.body));
    solveState = reliability ? "queued" : "error";
    data = { run_id: solverId, status: solveState, kind: "static" };
  } else if (path.startsWith("/api/fem/runs/")) data = { status: "error", kind: "static", run_id: "f-0123456789ab" };
  else throw new Error(`Unexpected fixture request: ${path}`);
  return new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });
};
localStorage.setItem("quasar.locale", "es");
createRoot(document.getElementById("root")!).render(<LocaleProvider>
  <MeshStudio active target={{ kind: "mesh", runId: meshId }} focus="solve" embedded />
</LocaleProvider>);
