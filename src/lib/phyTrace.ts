// Tipo compartido del contrato `phy-trace/1.0` — el árbol del optimizador.
//
// Model-agnóstico: lo emiten tanto `/phyrp/runs/{id}/trace` como
// `/phycc/runs/{id}/trace`, y lo consume UN solo componente
// (`components/phy/OptimizerTree`). Los QoIs difieren por modelo (Phy-RP:
// Isp_vac/CF_vac…; Phy-CC: PR/eta_poly/Mu…), así que NO se hardcodean aquí: la
// traza trae `axes` y `round_metrics` que le dicen a la UI qué ofrecer, y cada
// candidato/ronda lleva sus valores en un dict `qois`/`metrics` genérico.
//
// Es el mismo patrón que `phyReport.ts`: un contrato de datos compartido para que
// no exista una UI por modelo (Decisión Abierta 5 de PHY-MODELS-EXPANSION.md).

export type PhyFidelityOutcome = "reached" | "diverged" | "not_attempted";

/** Un eje/métrica seleccionable — el modelo declara su etiqueta. */
export interface PhyTraceAxis {
  key: string;
  label: string;
}

/** Un candidato evaluado: θ, sus QoIs (dict genérico), violación y desenlace. */
export interface PhyTraceCandidate {
  family: string;
  theta: number[] | null;
  /** QoIs del modelo por clave. `violation` va aparte (universal). */
  qois: Record<string, number | null>;
  /** sum(max(g,0)) — 0 ⇒ factible. Derivada por el backend. */
  violation: number | null;
  source: string;
  fidelity_outcome: PhyFidelityOutcome;
}

/** Una ronda del optimizador, con las métricas del surrogate de esa iteración. */
export interface PhyTraceRound {
  round: number | null;
  family: string;
  /** Métricas del modelo por clave (PR/eta… en Phy-CC, Isp_vac… en Phy-RP). */
  metrics: Record<string, number | null>;
  best_fitness: number | null;
  n_evals: number | null;
  surrogate: {
    r2?: Record<string, number>;
    coverage_2sigma?: number;
    n_train?: number;
  } | null;
}

export interface PhyTrace {
  run_id?: string;
  status?: string;
  contract: string;
  model: string;
  families: string[];
  requested_fidelity: string;
  rounds: PhyTraceRound[];
  candidates: PhyTraceCandidate[];
  pareto: PhyTraceCandidate[];
  var_names: Record<string, string[]>;
  /** Ejes que ofrecer en la nube (incluye siempre `violation`). */
  axes: PhyTraceAxis[];
  /** Métricas seleccionables en la trayectoria por ronda. */
  round_metrics: PhyTraceAxis[];
  degradation: {
    reached: number;
    diverged: number;
    not_attempted: number;
    total: number;
    by_source: Record<string, number>;
  };
  /** Degradación honesta: gate del surrogate no superado, checkpoint ausente… */
  warnings: string[];
}
