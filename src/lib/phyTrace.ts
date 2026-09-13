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

// ── Guard del contrato (08-34) ────────────────────────────────────────────────
//
// `readPhyTrace` es la ÚNICA costura entre un dict `unknown` que llega del
// backend fuera de la superficie Phy (una campaña de Design con
// `result.phycore_trace`, un nodo de pipeline `phycoreDesign` con
// `results[node_id].phy_trace`) y el árbol compartido `OptimizerTree`. La
// superficie Phy no la necesita: `GET …/trace` ya viene tipado como `PhyTrace`.
//
// Honestidad (T-08-123 / RQ-G-3): si el dict no declara `contract ===
// "phy-trace/1.0"` o no trae `candidates`/`rounds` reales, devuelve `null` y el
// consumidor lo dice (nunca un árbol vacío). Cuando `degradation` falta, el
// default es de CEROS con `total: 0` — `OptimizerTree` sólo pinta el bloque de
// fidelidad si `total > 0`, así que la ausencia del dato queda oculta y no se
// disfraza de dato: `total` NUNCA se deriva del número de candidatos (eso
// mostraría «0 alcanzaron» de N como si fuera una degradación medida).

export const PHY_TRACE_CONTRACT = "phy-trace/1.0";

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function asAxes(v: unknown): PhyTraceAxis[] {
  if (!Array.isArray(v)) return [];
  const out: PhyTraceAxis[] = [];
  for (const item of v) {
    const r = asRecord(item);
    if (r && typeof r.key === "string") {
      out.push({ key: r.key, label: typeof r.label === "string" ? r.label : r.key });
    }
  }
  return out;
}

function asCount(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function readDegradation(v: unknown): PhyTrace["degradation"] {
  const r = asRecord(v);
  if (!r) return { reached: 0, diverged: 0, not_attempted: 0, total: 0, by_source: {} };
  const bySourceRaw = asRecord(r.by_source) ?? {};
  const by_source: Record<string, number> = {};
  for (const [k, n] of Object.entries(bySourceRaw)) {
    if (typeof n === "number" && Number.isFinite(n)) by_source[k] = n;
  }
  return {
    reached: asCount(r.reached),
    diverged: asCount(r.diverged),
    not_attempted: asCount(r.not_attempted),
    total: asCount(r.total),
    by_source,
  };
}

/**
 * Lee un dict `unknown` como `PhyTrace` si cumple el contrato `phy-trace/1.0`;
 * `null` en caso contrario. Normaliza los campos opcionales con defaults vacíos
 * (nunca inventa candidatos ni degradación).
 */
export function readPhyTrace(raw: unknown): PhyTrace | null {
  const r = asRecord(raw);
  if (!r) return null;
  if (r.contract !== PHY_TRACE_CONTRACT) return null;
  if (!Array.isArray(r.candidates) || !Array.isArray(r.rounds)) return null;

  const varNamesRaw = asRecord(r.var_names) ?? {};
  const var_names: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(varNamesRaw)) var_names[k] = asStringArray(v);

  return {
    run_id: typeof r.run_id === "string" ? r.run_id : undefined,
    status: typeof r.status === "string" ? r.status : undefined,
    contract: PHY_TRACE_CONTRACT,
    model: typeof r.model === "string" ? r.model : "",
    families: asStringArray(r.families),
    requested_fidelity: typeof r.requested_fidelity === "string" ? r.requested_fidelity : "",
    rounds: r.rounds as PhyTraceRound[],
    candidates: r.candidates as PhyTraceCandidate[],
    pareto: Array.isArray(r.pareto) ? (r.pareto as PhyTraceCandidate[]) : [],
    var_names,
    axes: asAxes(r.axes),
    round_metrics: asAxes(r.round_metrics),
    degradation: readDegradation(r.degradation),
    warnings: asStringArray(r.warnings),
  };
}
