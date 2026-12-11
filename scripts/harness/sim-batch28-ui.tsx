// Fixture visual de la pantalla 15 (fase 28) con el componente real y `fetch` simulado. Todos los valores son
// sintéticos, nunca datos de validación. Se empaqueta con `cfd-rotation19-ui.mts` (ENTRY_POINT=…/sim-batch28-ui.tsx).
import { createRoot } from "react-dom/client";
import { LocaleProvider } from "@/lib/i18n";
import { SimBatchPanel } from "@/components/cad/cfd/SimBatchPanel";

const variables = [{ name: "mach", path: "solve.freestream.mach", unit: "1", lo: 0.3, hi: 0.8, values: null }];
const states = ["done", "done", "unconverged", "failed", "running", "pending"] as const;
const points = states.map((state, i) => ({
  point_id: `p${String(i).padStart(4, "0")}`, index: i, theta: { mach: 0.3 + 0.1 * i }, state,
  stage: state === "running" ? "solver" : null, run_id: state === "pending" ? undefined : `cn-${String(i + 1).padStart(12, "0")}`,
  mesh_ref: "m-000000000abc", mesh_reused: i > 0 && state !== "pending", estimate_s: 120, elapsed_s: state === "pending" || state === "running" ? undefined : 100 + 9 * i,
  reason: state === "failed" ? { code: "divergencia", message: "NaN en la iteración 212", stage: "solver" }
    : state === "unconverged" ? { code: "max_iterations", message: "terminó sin alcanzar el criterio de convergencia" } : undefined,
}));
const counts = states.reduce<Record<string, number>>((acc, s) => ({ ...acc, [s]: (acc[s] ?? 0) + 1 }), {});
const batch = {
  batch_id: "bt-0123456789ab", status: "running", engine: "cfd-native", kind: "batch", title: "cn-79ef06cfec33 · barrido de Mach",
  source_run_id: "cn-79ef06cfec33", n_points: 6, created_at: "2026-10-30T10:00:00Z", running: true, variables,
  warnings: [], progress: { total: 6, finished: 4, counts, fraction: 4 / 6 },
  timing: { estimated_total_s: 720, prior_s_per_point: 120, measured_s_per_point: 113.5, real_elapsed_s: 454, remaining_s: 227, budget_s: 1800 },
  points,
};
const template = {
  engine: "cfd-native", source_run_id: "cn-79ef06cfec33", status: "ok", notes: [], estimate_s_per_point: 120,
  template: { solve: { mesh_run_id: "m-000000000abc" }, mesh: { sizing: { max_size: 0.5 } }, cad: null },
  suggestions: [
    { path: "mesh.size_factor", value: 1, unit: "1" }, { path: "solve.freestream.mach", value: 0.5, unit: "1" },
    { path: "solve.freestream.pressure", value: 101325, unit: "Pa" }, { path: "solve.freestream.temperature", value: 288.15, unit: "K" },
  ],
};
const preview = {
  n_points: 8, variables: [{ name: "mach", path: "solve.freestream.mach", unit: "1", lo: 0.3, hi: 0.8 }],
  estimate: { seconds_per_point: 120, total_s: 960 }, warnings: [{ code: "presupuesto_tiempo_insuficiente", message: "con la estimación previa caben 5 de 8 puntos" }],
  points: Array.from({ length: 8 }, (_, i) => ({ point_id: `p${String(i).padStart(4, "0")}`, theta: { mach: 0.3 + 0.0625 * i } })),
};

localStorage.setItem("quasar_access_token", "fixture");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  const w = window as unknown as { __calls: string[] };
  (w.__calls ??= []).push(`${init?.method ?? "GET"} ${url}`);
  if (url.includes("/from-run/")) return json(template);
  if (url.endsWith("/preview")) {
    const body = JSON.parse(String(init?.body ?? "{}"));
    if (body.variables?.some((v: { unit: string }) => v.unit === "K")) {
      return json({ detail: { errors: [{ campo: "variables.mach.unit", regla: "unidad_incoherente", mensaje: "solve.freestream.mach va en 1 y la variable declara K" }] } }, 422);
    }
    return json(preview);
  }
  if (/\/sim-batches\/bt-[0-9a-f]+$/.test(url)) return json(batch);
  if (url.includes("/sim-batches?")) return json(url.includes("engine=fem") ? [] : [batch]);
  return json({ detail: "no simulado" }, 404);
};

createRoot(document.getElementById("root")!).render(
  <LocaleProvider defaultLocale="es">
    <main style={{ padding: 16, color: "var(--ink-primary)", maxWidth: 1200, margin: "auto" }}>
      <h1 style={{ fontSize: 20, margin: "0 0 6px" }}>Lotes CFD y FEM (fase 28)</h1>
      <p style={{ color: "var(--ink-dim)", fontSize: 12, margin: "0 0 16px" }}>Fixture visual · datos sintéticos · componente real de la aplicación</p>
      <div className="fixture-grid" style={{ gridTemplateColumns: "2fr 1fr" }}>
        <section><h2>CFD · resultados de cn-79ef06cfec33</h2><SimBatchPanel engine="cfd-native" sourceRunId="cn-79ef06cfec33" onOpenRun={() => undefined} /></section>
        <section><h2>FEM</h2><SimBatchPanel engine="fem" sourceRunId="f-000000000001" /></section>
      </div>
    </main>
  </LocaleProvider>,
);
