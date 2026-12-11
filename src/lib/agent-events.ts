/**
 * Lightweight global event bus for agent → canvas communication.
 * Uses window CustomEvents so PipelineView / NeuralNetView can react
 * to agent tool calls without a shared state library.
 */

import { usePipelineStore } from "@/stores/pipeline";

// ── Payload types ─────────────────────────────────────────────────────────────

export interface AgentNNDesign {
  layers: Array<{ kind: string; params: Record<string, unknown> }>;
  inputShape?: number[];
}

export interface AgentDataLoaded {
  filename: string;
  rows: number;
  columns: number;
}

export interface AgentNNTrainComplete {
  epochs: number;
  finalLoss: number;
  finalAccuracy: number;
  valLoss?: number;
  valAccuracy?: number;
}

export interface AgentModelEvaluation {
  metrics: Record<string, unknown>;
}

export interface LoadPipelineEvent {
  id: number;
  name: string;
  nodes: any[];
  edges: any[];
}

export interface LoadArchitectureEvent {
  id: number;
  name: string;
  config: {
    inputShape: number[];
    nodes: any[];
    edges: any[];
  };
}

// ── Core helpers ──────────────────────────────────────────────────────────────

export function dispatchAgentEvent<T>(name: string, detail: T): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(`agent:${name}`, { detail }));
}

/** Returns a cleanup function — call it in useEffect return. */
export function onAgentEvent<T>(
  name: string,
  handler: (detail: T) => void
): () => void {
  if (typeof window === "undefined") return () => {};
  const listener = (e: Event) => handler((e as CustomEvent<T>).detail);
  window.addEventListener(`agent:${name}`, listener);
  return () => window.removeEventListener(`agent:${name}`, listener);
}

// ── Typed dispatchers (called from AgentChatDrawer on tool_end) ───────────────

export function agentExecutePipeline(): void {
  dispatchAgentEvent("pipeline:execute", {});
}

export function agentDesignNN(detail: AgentNNDesign): void {
  dispatchAgentEvent("nn:design", detail);
}

export function agentDataLoaded(detail: AgentDataLoaded): void {
  dispatchAgentEvent("dataLoaded", detail);
}

export function agentSwitchView(view: string): void {
  dispatchAgentEvent("switchView", { view });
}

/** Opens the side chat drawer without leaving the current view. */
export function agentOpenChat(): void {
  dispatchAgentEvent("openChat", {});
}

export function agentNNTrainComplete(detail: AgentNNTrainComplete): void {
  dispatchAgentEvent("nn:trainComplete", detail);
}

export function agentNNCheckpointLoaded(): void {
  dispatchAgentEvent("nn:checkpointLoaded", {});
}

export function agentNNSolutionLoaded(detail: any): void {
  dispatchAgentEvent("nn:solutionLoaded", detail);
}

export function agentModelEvaluation(detail: AgentModelEvaluation): void {
  dispatchAgentEvent("model:evaluation", detail);
}

export function loadPipeline(detail: LoadPipelineEvent): void {
  dispatchAgentEvent("pipeline:load", detail);
}

/**
 * Abre en el lienzo un documento del grafo compartido (D-220): PipelineView atiende la solicitud
 * del store, así que el documento abierto es el MISMO que editan el usuario y QUO, no una copia.
 */
export function openPipelineDocument(docId: string): void {
  usePipelineStore.getState().requestOpen("canvas", docId);
  agentSwitchView("pipeline");
}

export function loadArchitecture(detail: LoadArchitectureEvent): void {
  dispatchAgentEvent("architecture:load", detail);
}

/** QUO guardó una revisión nueva de un borrador CAD (`cad_script_edit` aprobado, o nombres y
 *  materiales de sus sólidos con `cad_solids_update`). */
export interface AgentCadDraftChanged {
  draftId: string;
  rev: number | null;
}

export function agentCadDraftChanged(detail: AgentCadDraftChanged): void {
  dispatchAgentEvent("cad:draftChanged", detail);
}

// ── Dashboard Builder (260913-dqw, DW-5) ─────────────────────────────────────
// Artefactos INERTES de QUO (`propose_dashboard_widget` / `propose_dashboard`): NO se
// despachan desde el puente de canvas al terminar la tool (D-128); los dispara el botón
// de la tarjeta cuando el ingeniero decide aplicarlos.

export interface AgentDashboardWidget {
  id?: string;
  type: string;
  binding: { run_id: number | null; node_id: string; field_path: string };
  config: Record<string, unknown>;
}

export interface AgentDashboardDef {
  name: string;
  layout: Array<{ i: string; x: number; y: number; w: number; h: number }>;
  widgets: AgentDashboardWidget[];
}

export function agentDashboardAddWidget(detail: AgentDashboardWidget): void {
  dispatchAgentEvent("dashboard:addWidget", detail);
}

export function agentDashboardLoad(detail: AgentDashboardDef): void {
  dispatchAgentEvent("dashboard:load", detail);
}
