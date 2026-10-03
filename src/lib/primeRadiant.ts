import { API_BASE } from "./agent-api";
import { fetchWithAuth } from "./auth";

export interface AnalystConfig {
  lens: string;
  provider: string;
  model_id: string;
  training_cutoff: string | null;
  evidence_window_days?: number;
}
export interface SwarmConfig {
  analysts: AnalystConfig[];
  d1_model: string;
  d1_training_cutoff: string | null;
  d1_runs: number;
  budget_usd: number;
}
export interface Question {
  id: string;
  text: string;
  rules: string;
  closes_at: string;
  outcome: 0 | 1 | null;
  resolved_at: string | null;
}
export interface Forecast {
  p_final?: number;
  p_d1?: number;
  aggregate?: number;
  base_rate?: number;
  as_of?: string;
  calibrator?: { method: string; n: number; version: string };
  analysts?: {
    lens: string;
    provider: string;
    resolved_model: string;
    p: number;
    rationale: string;
  }[];
  traces?: {
    role: string;
    provider: string;
    resolved_model: string;
    latency_s: number;
    cost_usd: number | null;
  }[];
  n?: number;
  groups?: Record<string, { train_n: number; holdout: Ablation }>;
}
export interface Run {
  run_id: string;
  question_id?: string;
  status: string;
  phase?: string;
  error?: string;
  result?: Forecast;
  ledger_hash?: string;
  kind?: string;
}
export interface Metrics {
  n: number;
  brier: number;
  log_score: number;
  brier_ci95: number[];
  reliability: { predicted: number; observed: number; n: number }[];
}
export interface Ablation {
  n: number;
  models: Record<string, Metrics>;
  note?: string;
}
export interface Report {
  n: number;
  groups: Record<string, Ablation>;
}
export interface ModuleConfig {
  enabled: boolean;
  swarm: SwarmConfig | null;
  d1_model: string;
  max_budget_usd: number;
}

export async function prApi<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetchWithAuth(API_BASE + "/api/prime-radiant" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok)
    throw new Error(
      typeof data.detail === "string"
        ? data.detail
        : "No se pudo completar la acción. Revisa los campos y el presupuesto.",
    );
  return data as T;
}
