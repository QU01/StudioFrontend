// Fixture visual de la pantalla 17 (fase 30 del CFD) con los componentes reales y `fetch` simulado. Valores
// sintéticos, nunca datos de validación. Se empaqueta con `cfd-rotation19-ui.mts`
// (ENTRY_POINT=scripts/harness/design-sim30-ui.tsx).
import { createRoot } from "react-dom/client";
import { LocaleProvider } from "@/lib/i18n";
import type { DesignRunResult } from "@/lib/designers";
import { CampaignResultCards } from "@/components/design-workflows/run/CampaignResultCards";
import { CampaignRunMonitor } from "@/components/design-workflows/run/CampaignRunMonitor";

const simulation = {
  ladder: [
    { nombre: "L0", costo: "barato", simulation: false, engine: null },
    { nombre: "FEM", costo: "caro", simulation: true, engine: "fem" },
  ],
  levels: {
    FEM: { engine: "fem", template_sha256: "4c1d…", evaluated: 7, with_data: 6, no_data: 1, cache_hits: 2,
           reused_from_other_runs: 2, charged_s: 812.4, batches: ["bt-0123456789ab", "bt-0123456789ac"],
           runs: [], measured_cost_s: 135.4, cost_prior_s: 120, verify_recommended: true },
  },
  solver_budget: { hours: 0.5, spent_s: 812.4, spent_hours: 0.2257, truncated: true },
  no_data: [{ level: "FEM", theta: [0.82, 1.4], reason: { code: "mallado_fallido", message: "Gmsh no cerró el volumen" } }],
  selection: [
    { context: "staircase", level: "FEM", theta: [0.12, 0.3], info_nats: 2.41, info_basis: "sigma_surrogate", est_cost_s: 120,
      cost_basis: "previa_plantilla", score: 0.0201, rank: 1, chosen: true, why: "mayor información por segundo de solver" },
    { context: "staircase", level: "FEM", theta: [0.5, 0.9], info_nats: 3.02, info_basis: "sigma_surrogate", est_cost_s: 190,
      cost_basis: "vecinos_medidos", score: 0.0159, rank: 2, chosen: true, why: "mayor información por segundo de solver" },
    { context: "staircase", level: "FEM", theta: [0.82, 1.4], info_nats: 3.9, info_basis: "sigma_surrogate", est_cost_s: 1400,
      cost_basis: "vecinos_medidos", score: 0.0028, rank: 3, chosen: false, why: "no cabe en las horas de solver restantes" },
  ],
  verifications: [
    { theta: [0.12, 0.3], level: "FEM", passed: false, run_id: "f-00000000a1b2", batch_id: "bt-0123456789ac",
      reasons: [{ code: "restriccion_violada", message: "1 restricción(es) con g > 0" }] },
    { theta: [0.18, 0.22], level: "FEM", passed: true, run_id: "f-00000000a1b3", batch_id: "bt-0123456789ac", reasons: [] },
  ],
  calibration: {
    FEM: { cheap_level: "L0", level: "FEM", n_pairs: 17, n_pairs_run: 5, lineage: ["f-1", "f-2", "f-3"], design_runs: ["a", "b"],
           per_qoi: { sigma_vm: { stage: "residual", sigma_cal: 1.8e6, n_pairs: 17 }, masa: { stage: "residual", sigma_cal: 0.0021, n_pairs: 17 } } },
  },
  checkpoint: { round: 4, updated_at: "2026-10-30T12:00:00Z", resumes: 1 },
};

const result = {
  pareto_front: [], history: [], budget_consumed: { n_evals: 40, wall_clock_s: 950 }, truncated_by_time: false,
  truncated_by_user: false, seed: 71, strategy: "nsga2",
  fidelity_schedule_report: { mode: "staircase", init_level: "L0", verify_level: "FEM", cheap_evals: 34, front_cheap: 9,
                              verified: 5, pairs: 5, truncated: true, selection: "informacion_por_segundo" },
  sigma_cal_source: { source: "simulation_pairs", level: "FEM", n_pairs: 17, stages: { sigma_vm: "residual", masa: "residual" } },
  simulation,
} as unknown as DesignRunResult;

localStorage.setItem("quasar_access_token", "fixture");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let resumed = false;
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  const w = window as unknown as { __calls: string[] };
  (w.__calls ??= []).push(`${init?.method ?? "GET"} ${url}`);
  if (url.endsWith("/resume")) {
    resumed = true;
    return json({ run_id: "rid-interrumpida", resumed: true }, 202);
  }
  if (url.includes("/api/designers/design-runs/rid-interrumpida")) {
    return json(resumed
      ? { run_id: "rid-interrumpida", status: "running", progress: { phase: "sim_verification", evals_done: 38, n_evals: 40, round: 4 }, stalled: false }
      : { run_id: "rid-interrumpida", status: "interrupted", resumable: true, stalled: false,
          progress: { phase: "checkpoint", round: 4, evals_done: 31, n_evals: 40, solver_s: 812.4 } });
  }
  return json({ detail: "no simulado" }, 404);
};

createRoot(document.getElementById("root")!).render(
  <LocaleProvider defaultLocale="es">
    <main style={{ padding: 16, color: "var(--ink-primary)", maxWidth: 1100, margin: "auto" }}>
      <h1 style={{ fontSize: 20, margin: "0 0 6px" }}>CFD/FEM como nivel caro (fase 30 · pantalla 17)</h1>
      <p style={{ color: "var(--ink-dim)", fontSize: 12, margin: "0 0 16px" }}>Fixture visual · datos sintéticos · componentes reales de la aplicación</p>
      <section><h2>Resultado de la campaña</h2><CampaignResultCards result={result} /></section>
      <section><h2>Corrida interrumpida</h2>
        <CampaignRunMonitor runId="rid-interrumpida" active workflowRef="placa@1.0.0" onBack={() => undefined} />
      </section>
    </main>
  </LocaleProvider>,
);
