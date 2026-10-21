import type {
  ArtifactRef, CachedFrom, Graph, L10n, Metric, NodeError, NodeStatus, OutputPreview, Progress, RunEvent, RunManifest, RunStatus,
} from "./contracts";

/** SC-2: estado de cada nodo en la corrida. Los textos L10n llegan tal cual del backend; aquí no se inventa ninguno. */
export interface NodeRunState {
  status: NodeStatus;
  progress?: Progress;
  /** Mientras `waiting`: el nodo del que depende. */
  waitingOn?: string;
  /** Mientras `skipped`: el nodo cuyo fallo lo dejó sin ejecutar. */
  skippedBecause?: string;
  durationMs?: number;
  summary?: L10n;
  error?: NodeError;
  refs?: Record<string, ArtifactRef>;
  outputPreview?: OutputPreview;
  cachedFrom?: CachedFrom;
}

/**
 * Una línea del registro. `status`, `progress` y `label` son el estado de ESE instante: se fijan al llegar el evento
 * que la produjo y no se recalculan después desde `RunState.nodes` (11.5-24 → 29). Si el evento no los traía,
 * quedan ausentes: aquí no se infiere ninguno.
 */
export interface LogLine { seq: number; t_ms: number; node_id?: string; text: L10n; label?: string; status?: NodeStatus; progress?: Progress }

export interface RunState {
  runId?: string;
  manifest?: RunManifest;
  nodes: Record<string, NodeRunState>;
  logs: LogLine[];
  /** Nombre visible de cada nodo conocido al arrancar o por el manifiesto; sólo alimenta `LogLine.label`. */
  labels?: Record<string, string>;
  metrics: Record<string, Metric[]>;
  status?: RunStatus;
  /** Reloj de pared del arranque (de la respuesta de arranque o del manifiesto). */
  startedAtMs?: number;
  /** Duración final, sólo cuando la corrida terminó. */
  finishedMs?: number;
  /** Último instante `t_ms` visto en los eventos. */
  lastTMs: number;
  lastSeq: number;
  /** Corrida antigua mostrada en sólo lectura (C-13). */
  readOnlyRunId?: string;
  transportError: "connection_lost" | "session_expired" | "backend_down" | null;
  stopping: boolean;
}

export type RunSubscriptionEvent = RunEvent | { type: "snapshot"; manifest: RunManifest; last_seq: number };

export const TERMINAL_NODE_STATUSES: readonly NodeStatus[] = ["success", "cached", "error", "skipped", "stopped"];
export const isTerminalNode = (status: NodeStatus) => TERMINAL_NODE_STATUSES.includes(status);
export const isTerminalRun = (status: RunStatus | undefined) => status !== undefined && status !== "queued" && status !== "running";
export const isRunActive = (run: Pick<RunState, "runId" | "status" | "readOnlyRunId">) =>
  run.runId !== undefined && !run.readOnlyRunId && !isTerminalRun(run.status);

export function initialRunState(): RunState {
  return { nodes: {}, logs: [], metrics: {}, lastTMs: 0, lastSeq: -1, transportError: null, stopping: false };
}

/** Estado de arranque: todo el grafo en cola hasta que lleguen eventos. */
export function queuedRunState(runId: string, graph: Graph, startedAtMs: number): RunState {
  const labels = Object.fromEntries(graph.nodes.flatMap(n => (n.label?.trim() ? [[n.id, n.label.trim()] as const] : [])));
  return {
    ...initialRunState(), runId, status: "queued", startedAtMs,
    ...(Object.keys(labels).length ? { labels } : {}),
    nodes: Object.fromEntries(graph.nodes.map(n => [n.id, { status: "queued" as const }])),
  };
}

export function progressPercent(progress?: Progress): number | null {
  if (!progress || !(progress.total > 0)) return null;
  return Math.max(0, Math.min(100, Math.round((progress.current / progress.total) * 100)));
}

function fromManifest(manifest: RunManifest, snapshotSeq: number): RunState {
  // Una corrida en cola no ha emitido nada todavía: el primer evento (seq 0) debe poder entrar.
  const lastSeq = manifest.status === "queued" ? -1 : snapshotSeq;
  const nodes: Record<string, NodeRunState> = {};
  const metrics: Record<string, Metric[]> = {};
  const labels: Record<string, string> = {};
  for (const n of manifest.nodes) {
    if (n.label?.trim()) labels[n.node_id] = n.label.trim();
    nodes[n.node_id] = {
      status: n.status,
      ...(n.duration_ms === undefined ? {} : { durationMs: n.duration_ms }),
      ...(n.summary ? { summary: n.summary } : {}),
      ...(n.error ? { error: n.error } : {}),
      ...(n.refs ? { refs: n.refs } : {}),
      ...(n.output_preview ? { outputPreview: n.output_preview } : {}),
      ...(n.cached_from ? { cachedFrom: n.cached_from } : {}),
    };
    if (n.metrics?.length) metrics[n.node_id] = [...n.metrics];
  }
  const started = Date.parse(manifest.started_at);
  return {
    ...initialRunState(), runId: manifest.run_id, manifest, nodes, metrics, status: manifest.status, lastSeq,
    ...(Object.keys(labels).length ? { labels } : {}),
    ...(Number.isNaN(started) ? {} : { startedAtMs: started }),
    ...(isTerminalRun(manifest.status) && manifest.duration_ms !== undefined ? { finishedMs: manifest.duration_ms, lastTMs: manifest.duration_ms } : {}),
  };
}

/** Un fallo deja sin ejecutar lo que esperaba a ese nodo; las demás ramas siguen. */
function skipDependents(nodes: Record<string, NodeRunState>, failed: string): Record<string, NodeRunState> {
  let next = nodes;
  for (const [id, node] of Object.entries(nodes)) {
    if (node.status !== "waiting" || node.waitingOn !== failed) continue;
    if (next === nodes) next = { ...nodes };
    next[id] = { status: "skipped", skippedBecause: failed };
  }
  return next;
}

function stopRemaining(nodes: Record<string, NodeRunState>): Record<string, NodeRunState> {
  const next: Record<string, NodeRunState> = {};
  for (const [id, node] of Object.entries(nodes)) next[id] = isTerminalNode(node.status) ? node : { ...node, status: "stopped", progress: undefined, waitingOn: undefined };
  return next;
}

export function reduceRunEvent(state: RunState, event: RunSubscriptionEvent): RunState {
  if (event.type === "snapshot") {
    // Un snapshot sólo sustituye al estado local si no es más viejo que lo ya visto de la misma corrida.
    if (state.runId === event.manifest.run_id && event.last_seq < state.lastSeq) return state;
    const seeded = fromManifest(event.manifest, event.last_seq);
    return { ...seeded, readOnlyRunId: state.readOnlyRunId, transportError: state.transportError, stopping: state.stopping, logs: state.runId === seeded.runId ? state.logs : [] };
  }
  if (state.runId !== undefined && event.run_id !== state.runId) return state;
  if (event.seq <= state.lastSeq) return state;

  let next: RunState = { ...state, runId: state.runId ?? event.run_id, lastSeq: event.seq, lastTMs: Math.max(state.lastTMs, event.t_ms) };
  if (event.log_line) {
    // Estado de ESTE evento, congelado en la línea: no se reconstruye después desde `nodes`.
    const label = event.node_id ? next.labels?.[event.node_id] : undefined;
    const line: LogLine = {
      seq: event.seq, t_ms: event.log_line.t_ms, text: event.log_line.text,
      ...(event.node_id ? { node_id: event.node_id } : {}),
      ...(label ? { label } : {}),
      ...(event.type === "node" ? { status: event.status } : {}),
      ...(event.progress ? { progress: event.progress } : {}),
    };
    next = { ...next, logs: [...next.logs, line] };
  }
  if (event.metrics?.length && event.node_id) next = { ...next, metrics: { ...next.metrics, [event.node_id]: [...(next.metrics[event.node_id] ?? []), ...event.metrics] } };

  if (event.type === "run") {
    const finished = isTerminalRun(event.status);
    let nodes = next.nodes;
    if (event.status === "stopped" || event.status === "interrupted") nodes = stopRemaining(nodes);
    return { ...next, nodes, status: event.status, stopping: finished ? false : next.stopping, ...(finished ? { finishedMs: event.t_ms } : {}) };
  }
  if (event.type === "log") return next;

  const id = event.node_id;
  const prev = next.nodes[id];
  // Un nodo que ya terminó no vuelve a un estado de avance por un evento tardío.
  if (prev && isTerminalNode(prev.status) && !isTerminalNode(event.status)) return next;
  const node: NodeRunState = { ...prev, status: event.status };
  if (event.status === "waiting") node.waitingOn = event.waiting_on ?? prev?.waitingOn;
  else {
    if (event.status === "skipped") node.skippedBecause = prev?.waitingOn ?? event.waiting_on ?? prev?.skippedBecause;
    delete node.waitingOn;
  }
  if (event.progress) node.progress = event.progress;
  if (isTerminalNode(event.status)) delete node.progress;
  if (event.duration_ms !== undefined) node.durationMs = event.duration_ms;
  if (event.summary) node.summary = event.summary;
  if (event.error) node.error = event.error;
  if (event.cached_from) node.cachedFrom = event.cached_from;
  // Lo ya guardado de success/cached no se pisa si un evento posterior no lo trae.
  if (event.type === "node" && event.refs) node.refs = event.refs;
  if (event.type === "node" && event.output_preview) node.outputPreview = event.output_preview;
  let nodes = { ...next.nodes, [id]: node };
  if (event.status === "error") nodes = skipDependents(nodes, id);
  return { ...next, nodes };
}

export interface RunCounters {
  /** Nodos en estado terminal (correcto, en caché, error, omitido o detenido). */
  done: number;
  total: number;
  errors: number;
  /** Tras un error, mientras otras ramas siguen sin terminar. */
  branchesContinue: boolean;
}

export function runCounters(state: RunState): RunCounters {
  const statuses = Object.values(state.nodes).map(n => n.status);
  const done = statuses.filter(isTerminalNode).length;
  const errors = statuses.filter(s => s === "error").length;
  return { done, total: statuses.length, errors, branchesContinue: errors > 0 && done < statuses.length && !isTerminalRun(state.status) };
}

/** Cronómetro: final fijo al terminar; en curso, reloj de pared desde el arranque (o el último `t_ms` visto). */
export function runElapsed(state: RunState, nowMs: number): number {
  if (state.finishedMs !== undefined) return state.finishedMs;
  if (state.startedAtMs !== undefined) return Math.max(state.lastTMs, nowMs - state.startedAtMs);
  return state.lastTMs;
}
