// Fixture visual del progreso de una corrida de diseño con nivel FEM en el chat de QUO (fase 30): el
// `OperationsStream` real con entradas `run_progress` sintéticas. Se empaqueta con `cfd-rotation19-ui.mts`
// (ENTRY_POINT=scripts/harness/run-progress30-ui.tsx).
import { createRoot } from "react-dom/client";
import { LocaleProvider } from "@/lib/i18n";
import { OperationsStream } from "@/components/agent/cockpit/OperationsStream";
import type { StreamEntry } from "@/components/agent/AgentPage";

const now = Date.now();
const entries = [
  { kind: "run_progress", id: "rp-1", runId: "2410accfa7284e118edb48dd952d6772", status: "running", ts: now,
    progress: { phase: "sim_eval", message: "FEM_giro: punto 2/4 (done)", evals_done: 52, n_evals: 60, round: 3,
                sim: { level: "FEM_giro", engine: "fem", point_done: 2, point_total: 4, batch_id: "bt-25c9749225fa",
                       evaluated: 6, with_data: 6, no_data: 0, spent_h: 0.0412, cap_h: 0.5 } } },
  { kind: "run_progress", id: "rp-2", runId: "9b1e0c4a3f7d4e2b8a6c5d4e3f2a1b0c", status: "running", ts: now,
    progress: { phase: "round", evals_done: 30, n_evals: 60, round: 2 } },
] as unknown as StreamEntry[];

createRoot(document.getElementById("root")!).render(
  <LocaleProvider defaultLocale="es">
    <main style={{ padding: 16, color: "var(--ink-primary)", maxWidth: 760, margin: "auto", height: 560 }}>
      <h1 style={{ fontSize: 18, margin: "0 0 12px" }}>Progreso de corrida en el chat (fase 30)</h1>
      <OperationsStream entries={entries} verdicts={{}} onRespond={() => undefined} />
    </main>
  </LocaleProvider>,
);
