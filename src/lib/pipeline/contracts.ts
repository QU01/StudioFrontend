/** D-231 wire contract. Catalogue aliases are camelCase; execution data is snake_case. */
export type { DiffSection } from "@/components/agent/cockpit/DiffView";
import type { DiffSection } from "@/components/agent/cockpit/DiffView";

export const STAGES = ["data", "prepare", "model", "physics", "results", "advanced"] as const;
export const MATURITIES = ["stable", "beta", "demo"] as const;
export const PORT_TYPES = ["DataFrame", "NumpyArray", "TorchModel", "Dict", "Scalar", "Vocab", "Any", "DomainModel", "Theta", "QoIs"] as const;
export const NODE_STATUSES = ["queued", "waiting", "running", "success", "cached", "error", "skipped", "stopped"] as const;
export const RUN_STATUSES = ["queued", "running", "success", "error", "stopped", "interrupted"] as const;
export type Stage = typeof STAGES[number];
export type Maturity = typeof MATURITIES[number];
export type PortType = typeof PORT_TYPES[number];
export type NodeStatus = typeof NODE_STATUSES[number];
export type RunStatus = typeof RUN_STATUSES[number];
export type Origin = "usuario" | "quo" | `mcp:${string}`;
export type Reproducible = "yes" | "changed" | "missing";
export interface L10n { es: string; en: string }
export interface PortSpec { name: string; type: PortType; required: boolean; description: L10n }
export interface ParamSpec {
  name: string; label: L10n;
  type: "string" | "text" | "integer" | "number" | "boolean" | "enum" | "column" | "columns" | "json" | "code" | "file" | "embedding" | "domain_model_ref" | "generator_ref" | "string_list";
  required: boolean; default: unknown; help?: L10n; columnSource?: `input:${string}`;
  options?: { value: unknown; label: L10n }[]; min?: number; max?: number;
}
export interface NodeSpec {
  kind: string; stage: Stage; category: string; icon: string; maturity: Maturity;
  label: L10n; summary: L10n; why: L10n; description: L10n;
  inputs: PortSpec[]; outputs: PortSpec[]; params: ParamSpec[];
  howTo: { steps: L10n[]; after: string[]; before: string[]; commonErrors: { symptom: L10n; fix: L10n }[]; missing?: L10n; template?: string };
  suggestedNext: { kind: string; viaOutput: string; why: L10n }[];
  compat: { port: string; why: L10n }[]; example?: { before: L10n; after: L10n };
  cacheable: boolean; handlerVersion: string;
}
export interface CatalogResponse { catalogVersion: string; nodes: NodeSpec[] }
export interface NodeError { code: string; message_es: string; message_en: string; fix_steps_es: string[]; fix_steps_en: string[]; detail: string; file?: string }
export interface ArtifactRef { path: string; sha256: string; size: number; kind: "dataframe" | "model" | "vocab" | "artifact" | "result"; port?: string }
export interface OutputPreview { columns: string[]; rows: unknown[][] }
export interface Progress { current: number; total: number; unit: L10n; phase?: L10n }
export interface Metric { name: string; step: number; value: number }
export interface CachedFrom { run_id: string; node_id: string }
interface RunEventFields {
  seq: number; run_id: string; t_ms: number; node_id?: string; waiting_on?: string;
  progress?: Progress; metrics?: Metric[]; duration_ms?: number; cached_from?: CachedFrom;
  summary?: L10n; error?: NodeError; log_line?: { t_ms: number; text: L10n };
}
export type RunEvent = RunEventFields & (
  | { type: "run"; status: RunStatus; refs?: never; output_preview?: never }
  | { type: "log"; status?: never; refs?: never; output_preview?: never }
  | { type: "node"; node_id: string; status: "success" | "cached"; refs?: Record<string, ArtifactRef>; output_preview?: OutputPreview }
  | { type: "node"; node_id: string; status: Exclude<NodeStatus, "success" | "cached">; refs?: never; output_preview?: never }
);
export interface DatasetRef { path: string; filename: string; sha256: string; size: number; copied: boolean; copy_path: string | null; reproducible: Reproducible }
export interface RunNodeEntry { node_id: string; kind: string; label?: string; status: NodeStatus; duration_ms?: number; cached_from?: CachedFrom; refs?: Record<string, ArtifactRef>; output_preview?: OutputPreview; metrics?: Metric[]; summary?: L10n; error?: NodeError }
export interface RunManifest {
  run_id: string; run_number: number; started_by: Origin; pipeline_id: string; version: number | null;
  draft: boolean; base_version: number; graph_sha256: string; status: RunStatus; started_at: string;
  finished_at?: string; duration_ms?: number; seed: number; app_version: string; engine_version: string; torch_version?: string;
  con_nodos_demo: boolean; demo_nodes: string[]; beta_nodes: string[]; dataset?: DatasetRef; nodes: RunNodeEntry[];
  target_node_id?: string; from_node_id?: string; repeat_of?: string; effective_params: Record<string, Record<string, unknown>>;
  candidate_only: boolean; committed_revision: number | null;
}
export interface PipelineTurnTarget { doc_id: string; revision: number }
export interface VersionEntry { version: number; sha256: string; graph_sha256: string; origin: Origin; parent: number | null; restored_from?: number; imported?: boolean; created_at: string; name: string }
export interface ConflictPayload { conflict: "version"; base_version: number; current_version: number; origin: Origin; diff_sections: DiffSection[] }
export interface Position { x: number; y: number }
export interface GraphNode { id: string; kind: string; params: Record<string, unknown>; position: Position; label?: string }
export interface GraphEdge { id: string; source: string; sourceHandle: string; target: string; targetHandle: string }
export interface Graph { nodes: GraphNode[]; edges: GraphEdge[] }
interface OpBase { op_id: string; expect_revs?: Record<string, number> }
export type GraphOp = OpBase & (
  | { op: "add_node"; node: GraphNode }
  | { op: "remove_node"; node_id: string }
  | { op: "connect"; edge: GraphEdge; replace_edge_id?: string }
  | { op: "disconnect"; edge_id: string }
  | { op: "set_params"; node_id: string; params: Record<string, unknown>; replace?: boolean }
  | { op: "move_nodes"; positions: Record<string, Position> }
  | { op: "rename_node"; node_id: string; label: string }
  | { op: "replace_graph"; graph: Graph; reason: "template" | "clear" | "reload" | "restore" | "agent" | "import" }
);
export interface OpsRequest { base_revision: number; ops: GraphOp[]; turn_id?: string; mode: "atomic" | "undo" }
export interface ProjectRef { remote_id: number; name: string }
export interface OpenDocument {
  doc_id: string; name: string; project: ProjectRef | null; base_version: number; head_version: number;
  revision: number; graph: Graph; dirty: boolean; running_run_id?: string;
  touched_by_turn?: { turn_id: string; node_ids: string[]; edge_ids: string[] };
  selected_node_ids: string[]; created_at: string; updated_at: string; remote_id?: number;
}
export interface SkippedOp { op_id: string; entity_id: string; reason: string }
export interface OpConflict { reason: "revision" | "running" | "demo_requires_approval" | "unknown_kind" | "invalid"; entities: string[]; message_es: string; message_en: string; document?: OpenDocument }
export interface OpResult { applied: boolean; revision: number; ops: GraphOp[]; inverse: GraphOp[]; skipped?: SkippedOp[]; conflict?: OpConflict }
export interface DocEvent { type: "doc.patched" | "doc.activated" | "doc.replaced" | "doc.saved" | "doc.meta" | "index.pending"; doc_id: string; revision?: number; ops?: GraphOp[]; inverse?: GraphOp[]; origin?: Origin; turn_id?: string; version?: number }
export interface ValidationIssue { node_id?: string; port?: string; param?: string; code: string; message_es: string; message_en: string; nodes?: string[] }
export interface ValidationResponse { issues: ValidationIssue[] }
export interface SchemaColumn { name: string; dtype?: string; created_by?: string }
export interface NodeSchema { status: "known" | "unknown"; columns: SchemaColumn[]; reason?: L10n; unknown_until?: string }
export interface SchemaResponse { nodes: Record<string, NodeSchema> }
export interface TemplateSpec { id: string; category: "text" | "tables" | "physics"; title: L10n; description: L10n; needs: L10n; nodes: GraphNode[]; edges: GraphEdge[]; estimated_duration_s: number; sample_dataset?: { id: string; filename: string; rows: number }; is_new?: boolean }
export interface PipelineListItem { doc_id: string; name: string; project?: ProjectRef | null; version: number; updated_at: string; last_origins: Origin[]; last_run?: { run_id: string; status: RunStatus; failed_node?: string; duration_ms?: number; con_nodos_demo: boolean }; legacy_remote_id?: number }
export interface IndexOutboxEntry { entry_id: string; kind: "pipeline" | "run"; local_id: string; payload: Record<string, unknown>; created_at: string; attempts: number }
export interface StartRunRequest { doc_id: string; target_node_id?: string; from_node_id?: string; repeat_of?: string; seed?: number }
export interface ToolOutcome { ok: boolean; outcome: "applied" | "rejected" | "failed" | "conflict" | "pending_approval" | "started"; doc_id?: string; revision?: number; run_id?: string; message_es: string; message_en?: string; data?: Record<string, unknown> }
