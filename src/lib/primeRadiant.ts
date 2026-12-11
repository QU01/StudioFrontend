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
  simulation?: SimulationConfig | null;
}
export type ModelRef = Pick<AnalystConfig, "provider" | "model_id" | "training_cutoff">;
export interface SimulationConfig {
  enabled: boolean;
  game_master: ModelRef;
  actor_pool: ModelRef[];
  runs: number;
  turns: number;
  max_actors: number;
  messages_per_turn: number;
  budget_usd: number;
}
export interface SimulationResult {
  frequencies: Distribution;
  entropy: number;
  dispersion: Distribution;
  escalation_by_turn: number[];
  escalation_by_model: Record<string, number>;
  recognized: number;
  recognized_rate: number;
  recognized_completed?: number;
  recognized_frequencies?: Distribution;
  runs: number;
  attempted_runs: number;
  bifurcations: { text: string; citations: string[] }[];
  transcript_hash: string;
  budget_reserved_usd: number;
  elapsed_s: number;
  cost_usd?: number | null;
  warnings: string[];
  /** Protocol 3 (ADR 0017): absent from older results. */
  counts?: Record<string, number>;
  intervals?: Record<string, [number, number]>;
  by_model?: GroupStats;
  by_variant?: GroupStats;
  diagnostics?: SimulationDiagnostics;
}
export interface GroupStats {
  groups?: Record<string, { n: number; frequencies: Distribution }>;
  eta2?: number | null;
  p_value?: number | null;
}
export interface SimulationDiagnostics {
  control_drift?: {
    treated_by_turn: Record<string, number>;
    control_by_turn: Record<string, number>;
    difference_by_turn: Record<string, number>;
    control_runs: number;
  } | null;
  sudden_jumps?: { count: number; transitions: number; rate: number | null; runs?: unknown };
  action_entropy?: Record<string, { entropy: number; normalized: number | null; choices: Record<string, number> }>;
  arbiter_probabilities?: { histogram: Record<string, number>; mean: number | null };
  dyads?: Record<string, Record<string, number>>;
  tension_by_model?: Record<string, number>;
  escalation_score_mean?: number | null;
  tension_series_by_run?: Record<string, number[]>;
}
export interface SimulationDiagnostic {
  run_id?: string;
  status: string;
  code?: string;
  message?: string;
  failures?: { code: string; message: string }[];
  result?: SimulationResult;
  computed?: SimulationResult;
}
export type Quad = "verbal_cooperation" | "material_cooperation" | "verbal_conflict" | "material_conflict";
export interface ScenarioActor {
  alias: string;
  real_name: string;
  objectives: string[];
  selectorate: string;
  constraints: string[];
  red_lines: string[];
  decision_style: string;
  perceptions: string;
  private_information: string;
  evidence_ids: string[];
  /** Protocol 3: literal quotes from the evidence and a map-only location. */
  grounding?: { quote: string; evidence_id: string }[];
  location?: { lat: number; lon: number; label: string; iso3?: string | null } | null;
}
export interface ScenarioAction {
  id: string;
  description: string;
  requires_target: boolean;
  event?: string | null;
  effects?: { recipient: "self" | "target"; track: string; delta: number }[];
  severity?: number | null;
  quad?: Quad | null;
}
export interface TrackDef {
  id: string;
  label: string;
  low?: string;
  high?: string;
}
export interface TensionStep {
  level: number;
  label: string;
}
/** Scenario (ADR 0013 + protocol 3). Everything beyond actors/aliases is optional so older
 *  transcripts keep rendering. */
export interface Scenario {
  actors: ScenarioActor[];
  aliases: { real_name: string; alias: string; variants: string[] }[];
  action_menu?: ScenarioAction[];
  public_state?: string;
  trigger?: string | null;
  track_defs?: TrackDef[];
  tension_scale?: TensionStep[];
  tracks?: Record<string, Record<string, number>>;
  turns?: number;
  days_per_turn?: number;
  terminal_conditions?: {
    outcome: string;
    events?: string[];
    tracks?: { actor: string; track: string; operator: "gte" | "lte"; value: number }[];
  }[];
  default_outcome?: string;
  outcome_labels?: Record<string, string>;
  variants?: { name: string; changes?: { actor: string; track: string; delta: number }[]; control?: boolean }[];
}
export interface InjectDelta {
  actor: string;
  track: string;
  delta: number;
}
/** White-team inject (ADR 0017), applied at the start of `turn`. */
export interface Inject {
  turn: number;
  kind: "event" | "force_action" | "private_intel";
  text?: string;
  actor?: string | null;
  action?: string | null;
  target?: string | null;
  deltas?: InjectDelta[];
  event?: string | null;
}
export interface SimulationTranscript {
  run_id: string;
  transcript_hash: string;
  scenario: Scenario | null;
  /** Fields of the independent simulator (protocol 3); all optional. */
  protocol?: number;
  kind?: string;
  wargame_id?: string;
  exploration_only?: boolean;
  status?: string;
  config?: SimulationConfig;
  anonymized?: boolean;
  injects?: Inject[];
  parent?: { sim_id: string; from_turn: number; run_id: string } | null;
  sampling?: { temperature: number | null; fixed: boolean; note?: string };
  message_cap?: number;
  reidentification?: {
    model?: string;
    guess?: { case?: string; actors?: Record<string, string>; confidence?: string };
    hits?: Record<string, boolean>;
    rate?: number | null;
    case_named?: boolean;
    error?: string;
  };
  failures?: { code: string; message: string }[];
  result?: SimulationResult | null;
  runs: {
    id: string; seed: number; variant: string; recognized: boolean; status: string; outcome: string | null;
    justification?: string;
    models: Record<string, ModelRef>;
    failure?: { code: string; message: string } | null;
    control?: boolean;
    parent?: { run_id: string; seed: number; from_turn: number } | null;
    turns: {
      turn: number;
      messages: { from: string; to: string; text: string }[];
      actions: Record<string, { action: string; target: string | null; reasoning: string }>;
      adjudication: { escalation: number; rulings: { actor: string; arguments_for: string; arguments_against: string; success_probability: number; success_narrative: string; failure_narrative: string; escalation?: number | null }[] };
      rolls: Record<string, number>;
      successes: Record<string, boolean>;
      consequences: string[];
      tracks_before: Record<string, Record<string, number>>;
      tracks: Record<string, Record<string, number>>;
      events: string[];
      injects?: Inject[];
      forced?: string[];
      /** Protocol 3: tension per actor computed by code from the action severity. */
      tension?: Record<string, number>;
      quads?: Record<string, Quad | null>;
    }[];
  }[];
}
export const simulationCalls = (s: SimulationConfig) => 2 + s.runs * (s.turns * (s.max_actors * (1 + Number(s.messages_per_turn > 0)) + 1) + 1);
export interface ChoiceOption {
  id: string;
  label: string;
  description?: string;
}
/** Probability per option id (multiple-choice questions). */
export type Distribution = Record<string, number>;
export interface Condition {
  question_id: string;
  outcome: 0 | 1 | string;
}
export interface Question {
  id: string;
  text: string;
  rules: string;
  closes_at: string;
  /** "binary" (Yes/No, outcome 0/1), "choice" (outcome = option id) or "numeric" (ordered
   *  intervals b0…bN derived from `edges`; outcome = interval id). Absent = binary. */
  kind?: "binary" | "choice" | "numeric";
  options?: ChoiceOption[] | null;
  unit?: string | null;
  edges?: number[] | null;
  /** Premises of a conditional question (ADR 0014). */
  conditions?: Condition[];
  /** Derived by the backend: "failed" means the question is void. */
  condition_status?: "pending" | "met" | "failed";
  outcome: 0 | 1 | string | null;
  outcome_value?: number | null;
  resolved_at: string | null;
}
/** Choice and numeric questions forecast a distribution over option ids. */
export const isDistributional = (q?: Pick<Question, "kind"> | null) => q?.kind === "choice" || q?.kind === "numeric";
export interface Judgment {
  /** Binary questions. */
  p?: number;
  /** Multiple-choice questions. */
  probabilities?: Distribution;
  rationale: string;
  evidence_ids?: string[];
}
export interface EvidenceDoc {
  id: string;
  source: string;
  url: string;
  event_time: string;
  known_time: string;
  summary: string;
}
export interface Forecast {
  simulation?: SimulationResult | null;
  simulation_run_id?: string;
  simulation_diagnostics?: SimulationDiagnostic;
  simulation_feeds_d1?: boolean;
  p_final_nosim?: number;
  p_final_withsim?: number;
  distribution_nosim?: Distribution;
  distribution_withsim?: Distribution;
  d1_nosim?: Forecast["d1"];
  d1_withsim?: Forecast["d1"];
  kind?: "binary" | "choice" | "numeric";
  options?: ChoiceOption[];
  unit?: string;
  edges?: number[];
  quantiles?: { values: Record<string, number>; extrapolated: string[] };
  horizon_days?: number;
  calibrator_guard?: { code: string; message: string; horizon_days: number; max_horizon_days: number | null };
  premises?: { question: string; resolved_as: string }[];
  distribution?: Distribution;
  distribution_d1?: Distribution;
  distribution_aggregate?: Distribution;
  distribution_base?: Distribution;
  p_final?: number;
  p_d1?: number;
  aggregate?: number;
  dispersion?: number;
  base_rate?: number;
  base_rate_proposal?: {
    reference_class: string;
    events: number;
    trials: number;
    window_days: number;
    sources: string[];
  };
  as_of?: string;
  calibration_signature?: string;
  calibrator?: { method: string; n: number; version?: string };
  analysts?: ({
    lens: string;
    provider: string;
    resolved_model: string;
  } & Judgment)[];
  independent?: Judgment[];
  red_team?: { alternative: string; counterevidence: string[] };
  d1?: {
    p?: number;
    distribution?: Distribution;
    resolved_model: string;
    runs: {
      p?: number;
      distribution?: Distribution;
      injection: number;
      ambiguity: number;
      resolved_model: string;
      cost_usd: number | null;
    }[];
  };
  evidence?: EvidenceDoc[];
  budget_reserved_usd?: number;
  citation_retries?: CitationRetry[];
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
export interface RunFailure {
  stage: string;
  code: string;
  message: string;
  details: Record<string, unknown>;
}
export interface PartialJudgment extends Judgment {
  lens: string;
  provider: string;
  model_id: string;
}
/** Outputs computed before a run failed (backend `diagnostics`). */
export interface RunPartial {
  simulation?: SimulationDiagnostic;
  definition?: {
    binary: boolean;
    resolvable: boolean;
    yes: string;
    no: string;
    source: string;
    closes_at: string;
    edge_cases: string[];
  };
  base_rate_proposal?: Forecast["base_rate_proposal"];
  base_rate?: number;
  distribution_base?: Distribution;
  as_of?: string;
  evidence?: EvidenceDoc[];
  independent?: (PartialJudgment | null)[];
  red_team?: { alternative: string; counterevidence: string[] };
  revised?: (PartialJudgment | null)[];
  aggregate?: { p?: number; distribution?: Distribution; dispersion: number };
  traces?: Forecast["traces"];
  citation_retries?: CitationRetry[];
}
export interface CitationRetry {
  role: string;
  lens: string;
  attempt: number;
  invalid_ids: string[];
}
export interface Run {
  run_id: string;
  question_id?: string;
  status: string;
  phase?: string;
  error?: string;
  result?: Forecast;
  failure?: RunFailure;
  partial?: RunPartial;
  ledger_hash?: string;
  kind?: string;
  created_at?: string;
  updated_at?: string;
  /** Situation jobs (ADR 0014): progress and parent links. */
  situation_id?: string;
  parent_run_id?: string;
  origin?: "manual" | "tracking";
  completed?: number;
  n?: number;
  current?: string;
}
export interface Metrics {
  n: number;
  rps?: number;
  coverage_80?: number;
  brier: number;
  log_score: number;
  brier_ci95: number[];
  reliability: { predicted: number; observed: number; n: number }[];
}
export interface Ablation {
  n: number;
  kind?: "binary" | "choice" | "numeric";
  models: Record<string, Metrics>;
  paired_comparisons?: Record<
    string,
    { n: number; brier_delta: number; delta_ci95: number[] }
  >;
  best_observed_analyst?: string | null;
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
  if (!response.ok) {
    const detail = typeof data.detail === "string" ? data.detail : validationMessage(data.detail);
    throw new Error(detail || "No se pudo completar la acción. Revisa los campos y el presupuesto.");
  }
  return data as T;
}

// FastAPI answers 422 with a list of Pydantic errors; show their messages instead of a generic notice.
function validationMessage(detail: unknown): string {
  if (!Array.isArray(detail)) return "";
  return detail
    .map((e: { loc?: unknown[]; msg?: unknown }) => {
      const msg = String(e?.msg ?? "").replace(/^Value error, /, "");
      const loc = (e?.loc ?? []).filter((p) => p !== "body").join(".");
      return msg && loc ? loc + ": " + msg : msg;
    })
    .filter(Boolean)
    .join(" · ");
}

// ── Situations (ADR 0014) ────────────────────────────────────────────────────

export interface DraftOption {
  id: string;
  label: string;
  description?: string;
}
export type DataSource = "fred" | "worldbank" | "imf" | "acled";
/** A structured data series fetched as dated evidence (ADR 0015). */
export interface SeriesRef {
  source: DataSource;
  id: string;
  country?: string | null;
  label?: string;
}
export interface DataSourcesStatus {
  enabled: DataSource[];
  fred: { configured: boolean; from_env: boolean };
  acled: { configured: boolean; email: string | null; expires_at: string | null };
}
export interface QuestionDraft {
  key: string;
  text: string;
  rules: string;
  closes_at: string;
  kind: "binary" | "choice" | "numeric";
  options?: DraftOption[] | null;
  unit?: string | null;
  edges?: number[] | null;
  series?: string | null;
  search_queries: string[];
  data_series?: SeriesRef[];
}
export interface SignpostDraft extends QuestionDraft {
  favors: string[];
}
export interface Branch {
  key: string;
  name: string;
  narrative: string;
  outcomes: { uncertainty: string; outcome: string }[];
}
export interface Decomposition {
  drivers: { name: string; description: string; evidence_ids: string[] }[];
  uncertainties: QuestionDraft[];
  branches: Branch[];
  signposts: SignpostDraft[];
  wildcards: QuestionDraft[];
}
export type MemberRole = "uncertainty" | "conditional" | "check" | "signpost" | "wildcard";
export interface Member {
  question_id: string;
  key: string;
  role: MemberRole;
  uncertainty: string | null;
  path: { uncertainty: string; outcome: string }[];
  series: string | null;
  favors: string[];
  data_series?: SeriesRef[];
}
export interface TrackingPlan {
  cadence_days: 7 | 14 | 30;
  scope: "all_open" | "tree_and_signposts";
  budget_total_usd: number;
  ends_at: string;
  alert_delta: number;
  status: "active" | "paused" | "ended" | "revoked";
  created_at: string;
  spent_reserved_usd: number;
  runs: number;
  last_run_at: string | null;
  next_run_at: string | null;
  reason: string | null;
}
export interface SnapshotMember {
  key: string;
  role: MemberRole;
  question_id: string;
  outcome: 0 | 1 | string | null;
  condition_status: string;
  p: number | null;
  distribution: Distribution | null;
  as_of: string | null;
  calibrator: string | null;
  calibrator_guard: boolean;
}
export interface SituationAlert {
  type: "branch_moved" | "signpost_resolved";
  branch?: string;
  from?: number;
  to?: number;
  signpost?: string;
  outcome?: 0 | 1 | string;
  favors?: string[];
}
export interface Snapshot {
  computed_at: string;
  branches: { key: string; name: string; p: number | null }[];
  complete: boolean;
  missing: string[];
  derived_marginals: Record<string, Distribution>;
  realized_branch: string | null;
  coherence: {
    conditional: { uncertainty: string; direct: Distribution; derived: Distribution; gap: number; flagged: boolean }[];
    series: Record<string, { key: string; closes_at: string; raw: number; coherent: number; adjustment: number }[]>;
  };
  members: SnapshotMember[];
  alerts: SituationAlert[];
}
export interface SituationSummary {
  id: string;
  title: string;
  status: "draft" | "proposed" | "approved";
  horizon_end: string;
  created_at: string;
  members: number;
  tracking: TrackingPlan["status"] | null;
}
export interface SituationView {
  id: string;
  title: string;
  description: string;
  horizon_end: string;
  created_at: string;
  status: SituationSummary["status"];
  decomposition: Decomposition | null;
  approved_at: string | null;
  members: Member[];
  tracking: (Omit<TrackingPlan, never> & { config: { fingerprint: string } }) | null;
  memory_size: number;
  plan_problems?: string[];
  planned_questions?: number;
  questions?: Question[];
  current?: Snapshot;
  warnings: string[];
  live_run_id: string | null;
  data_sources?: DataSourcesStatus;
  /** Simulator as branch proposer (ADR 0014 §6): bifurcations only, never probabilities. */
  simulation?: {
    run_id: string;
    uncertainty: string;
    status?: string | null;
    code?: string | null;
    bifurcations: { text: string; citations?: string[] }[];
    revised: boolean;
    revision_error?: string;
  } | null;
}
export interface TrajectoryPoint {
  computed_at: string;
  branches: { key: string; name: string; p: number | null }[];
  alerts: SituationAlert[];
  origin: "manual" | "tracking";
  run_id: string;
  complete: boolean;
  realized_branch: string | null;
}
export interface SituationReport {
  members: {
    key: string;
    role: MemberRole;
    forecasts: number;
    outcome: 0 | 1 | string | null;
    condition_status: string;
    brier_last?: number;
    brier_time_averaged?: number | null;
    rps_last?: number;
  }[];
  resolved_scored: number;
  signposts_resolved: number;
  branch_score: { realized_branch: string; snapshot_at: string; brier: number; log_score: number; n_snapshots: number } | null;
  snapshots: number;
  note: string;
}
export interface SituationCostReview {
  requires_confirmation: true;
  questions: number;
  budget_per_question_usd: number;
  budget_usd: number;
  providers: string[];
  subscription_usage: boolean;
  recurring?: boolean;
  cadence_days?: number;
  ends_at?: string;
  budget_per_run_usd?: number;
}
/** Result of a situation forecast job (per-question outcomes). */
export interface SituationForecastResult {
  forecasts: { key: string; question_id: string; run_id: string; status: string; code?: string;
    data_failures?: { series: string; code: string; message: string }[] }[];
  budget_reserved_usd: number;
}

// ── Independent simulator (ADR 0017) ─────────────────────────────────────────

export interface WargameOutcome {
  id: string;
  label: string;
  description?: string;
}
export type WargameJobStatus = "queued" | "running" | "completed" | "failed" | "interrupted";
export interface WargameSummary {
  id: string;
  title: string;
  kind: "real" | "hypothetical";
  domain: string;
  status: "draft" | "designing" | "designed" | "failed";
  anonymize: boolean;
  horizon_days: number;
  created_at: string;
  updated_at: string;
  simulations: number;
  job_status: string | null;
}
export interface PairedComparison {
  parent: { sim_id: string; run_id: string; outcome: string | null };
  same_seed_run: string;
  branch_outcome: string | null;
  outcome_changed: boolean;
  tension_parent: Record<string, number>;
  tension_branch: Record<string, number>;
  tension_difference: Record<string, number>;
  identical: boolean;
}
export interface WargameSimulation {
  sim_id: string;
  kind: "runs" | "branch";
  status: "running" | "completed" | "simulation_skipped" | "failed" | "interrupted";
  job_run_id?: string;
  created_at: string;
  runs: number;
  anonymized?: boolean;
  control?: boolean;
  injects?: Inject[];
  parent?: { sim_id: string; run_id: string; turn: number } | null;
  code?: string | null;
  message?: string | null;
  transcript_hash?: string;
  budget_reserved_usd?: number;
  result?: Partial<SimulationResult> | null;
  paired?: PairedComparison;
}
export interface Wargame {
  id: string;
  title: string;
  brief: string;
  kind: "real" | "hypothetical";
  domain: string;
  horizon_days: number;
  outcomes: WargameOutcome[] | null;
  outcome_ids: string[] | null;
  use_evidence: boolean;
  anonymize: boolean;
  control: boolean;
  status: WargameSummary["status"];
  created_at: string;
  updated_at: string;
  scenario: Scenario | null;
  scenario_edited: boolean;
  evidence: EvidenceDoc[];
  design?: {
    run_id: string;
    evidence_count: number;
    grounding_rejected: { actor: string; quote: string; evidence_id: string }[];
    budget_reserved_usd: number;
    evidence_warning: string | null;
    models: [string, string][];
    designed_at: string;
  } | null;
  job: {
    run_id: string;
    kind: "wargame_design" | "wargame_runs" | "wargame_branch" | string;
    status: WargameJobStatus;
    phase: string;
    error: string | null;
    failure: { code?: string; message?: string; stage?: string } | null;
    sim_id: string | null;
  } | null;
  simulations: WargameSimulation[];
  exploration_only: boolean;
}
/** Body of the 409 cost review returned by design, runs and branches. */
export interface WargameCostReview {
  requires_confirmation: true;
  kind: "design" | "runs" | "branch";
  calls: number;
  turns: number;
  budget_usd: number;
  providers: string[];
  subscription_usage: boolean;
  runs: number;
}

/** POST that answers 409 with a cost review instead of throwing (ADR 0017 cost gate). */
export async function prApiReview<T>(
  path: string,
  body: unknown,
): Promise<{ review: WargameCostReview } | { data: T }> {
  const response = await fetchWithAuth(API_BASE + "/api/prime-radiant" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (response.status === 409 && data?.detail?.requires_confirmation) return { review: data.detail as WargameCostReview };
  if (!response.ok) {
    const detail = typeof data.detail === "string" ? data.detail : validationMessage(data.detail);
    throw new Error(detail || "No se pudo completar la acción. Revisa los campos y el presupuesto.");
  }
  return { data: data as T };
}
