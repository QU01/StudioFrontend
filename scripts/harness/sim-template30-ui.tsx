// Fixture visual del constructor de plantillas del nivel caro (fase 30) con el componente real y `fetch`
// simulado. El borrador imita el de una corrida FEM real de la brida paramétrica. Se empaqueta con
// `cfd-rotation19-ui.mts` (ENTRY_POINT=scripts/harness/sim-template30-ui.tsx).
import { createRoot } from "react-dom/client";
import { LocaleProvider } from "@/lib/i18n";
import { SimTemplateBuilder } from "@/components/cad/SimTemplateBuilder";

const draft = {
  engine: "fem", source_run_id: "f-f218ed8fad61", has_cad: true, has_mesh: true, estimate_s_per_point: 13.4, warnings: [],
  template: {
    cad: { generator_ref: "brida-parametrica@1.0.0", params: { d_ext: 20, thickness: 8, bore: 8 } },
    mesh: { contract: "fem-mesh/1.0", geometry: { cad_invocation_id: "91cccc73f0e3" }, sizing: { max_size: 0.004 },
            face_groups: [{ name: "base", type: "fixed", selector: { plane: "zmin" } },
                          { name: "top", type: "load", selector: { faces: [3] } }] },
    solve: { materials: [{ material: "structural_steel" }], supports: [{ group: "base", type: "fixed" }],
             loads: [{ group: "top", type: "normal_force", value: 40000 }] },
  },
  face_groups: [{ name: "base", type: "fixed", selector: { plane: "zmin" }, by_face_ids: false },
                { name: "top", type: "load", selector: { faces: [3] }, by_face_ids: true }],
  paths: [
    { path: "cad.params.d_ext", value: 20, unit: "mm", min: 10, max: 200, stage: "cad" },
    { path: "cad.params.thickness", value: 8, unit: "mm", min: 2, max: 50, stage: "cad" },
    { path: "cad.params.bore", value: 8, unit: "mm", min: 2, max: 100, stage: "cad" },
    { path: "mesh.size_factor", value: 1, unit: "1", stage: "mesh" },
    { path: "solve.loads.0.value", value: 40000, unit: null, stage: "solve" },
  ],
  catalog: [
    { label: "σ_vM máxima", extractor: { name: "von_mises_max", kind: "fem_max", quantity: "von_mises" } },
    { label: "|u| máximo", extractor: { name: "displacement_max", kind: "fem_max", quantity: "displacement" } },
    { label: "Primera frecuencia propia", extractor: { name: "f1", kind: "fem_mode", quantity: "frequency", index: 1 } },
    { label: "σ_vM en un punto", extractor: { name: "von_mises_probe", kind: "fem_probe", quantity: "von_mises", point: [0, 0, 0] } },
  ],
};
const spec = {
  dm_schema_version: "1.0", dominio: "brida", descripcion: "",
  theta_vars: [{ nombre: "d_ext", unidad: "mm", min: 15, max: 40 }, { nombre: "espesor", unidad: "mm", min: 4, max: 20 }],
  qois: [{ nombre: "masa", unidad: "kg", transform: "none" }, { nombre: "vm_max", unidad: "Pa", transform: "none" }],
  constraints: [{ nombre: "g_vm", descripcion: "σ ≤ 100 MPa", unidad: "adim" }],
  fidelity_ladder: [{ nombre: "L0", costo: "barato" }], envelope: {}, forward_src: "…", ml_defaults: {},
};

localStorage.setItem("quasar_access_token", "fixture");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  const w = window as unknown as { __calls: string[]; __bodies: unknown[] };
  (w.__calls ??= []).push(`${init?.method ?? "GET"} ${url}`);
  if (init?.body) (w.__bodies ??= []).push(JSON.parse(String(init.body)));
  if (url.includes("/sim-templates/draft/")) return json(draft);
  if (url.endsWith("/api/domain-models/")) return json({ domain_models: [{ name: "brida-uat", version: "1.0.0", sha256: "x", dominio: "brida" }] });
  if (url.endsWith("/api/domain-models/brida-uat/1.0.0")) return json({ name: "brida-uat", version: "1.0.0", spec, sha256: "x" });
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  if (url.endsWith("/sim-templates/check")) {
    const missing = body.sim_template.theta_map.filter((m: { path: string }) => !m.path);
    return json(missing.length ? { ok: false, errors: [{ campo: "theta_map", regla: "theta_sin_mapear", mensaje: `θ '${missing[0].theta}' no llega a la simulación` }] }
      : { ok: true, errors: [], template_sha256: "459de502" });
  }
  if (url.endsWith("/sim-templates/smoke")) return json({ ok: true, ran: true, errors: [], theta: { d_ext: 27.5, espesor: 12 }, cheap_level: "L0",
    sim: { run_id: "f-00000000abcd", batch_id: "bt-00000000abcd", cost_s: 13.2 },
    rows: [{ qoi: "masa", expensive: 0.2477, cheap: 0.2477 }, { qoi: "vm_max", expensive: 2.31e7, cheap: 1.52e7 }] });
  if (url.endsWith("/sim-templates/attach")) return json({ status: "published", model_ref: `brida-uat@${body.version}`, sha256: "y" });
  return json({ detail: "no simulado" }, 404);
};

createRoot(document.getElementById("root")!).render(
  <LocaleProvider defaultLocale="es">
    <main style={{ padding: 16, color: "var(--ink-primary)", maxWidth: 1000, margin: "auto" }}>
      <h1 style={{ fontSize: 20, margin: "0 0 6px" }}>Plantilla del nivel caro a mano (fase 30)</h1>
      <p style={{ color: "var(--ink-dim)", fontSize: 12, margin: "0 0 16px" }}>Fixture visual · datos sintéticos · componente real</p>
      <SimTemplateBuilder engine="fem" runId="f-f218ed8fad61" />
    </main>
  </LocaleProvider>,
);
