import type {
  CatalogResponse, ConflictPayload, DiffSection, DocEvent, Graph, GraphOp,
  OpenDocument, OpResult, OpsRequest, Origin, PipelineListItem, ProjectRef,
  RunEvent, RunManifest, SchemaResponse, StartRunRequest, TemplateSpec,
  ValidationIssue, VersionEntry,
} from "./contracts";
import type { NodeResult } from "@/lib/api";
import { ancestorsOf } from "./compat";
import { mockCatalog,mockManifests, mockOpenDocument, mockRunScenario, mockSchema, mockTemplates, mockVersions } from "./mocks";

export type SaveResult = { kind: "saved"; entry: VersionEntry } | { kind: "no_changes"; version: number } | { kind: "conflict"; payload: ConflictPayload };
export type StartRunResult = { kind: "started"; run_id: string; run_number: number } | { kind: "invalid"; issues: ValidationIssue[] } | { kind: "busy"; run_id: string };
type RunSubscriptionEvent = RunEvent | { type: "snapshot"; manifest: RunManifest; last_seq: number };

export interface PipelineApi {
  getCatalog(): Promise<CatalogResponse>;
  validate(graph: Graph): Promise<ValidationIssue[]>;
  inferSchema(docId: string): Promise<SchemaResponse>;
  listDocuments(): Promise<PipelineListItem[]>;
  createDocument(req: { name?: string; graph?: Graph; activate?: boolean }): Promise<OpenDocument>;
  getActiveDocument(): Promise<OpenDocument | null>;
  openDocument(docId: string): Promise<OpenDocument>;
  applyOps(docId: string, req: OpsRequest): Promise<OpResult>;
  updateMeta(docId: string, patch: { name?: string; project?: ProjectRef | null }): Promise<OpenDocument>;
  reportSelection(docId: string, nodeIds: string[]): Promise<void>;
  saveVersion(docId: string, baseVersion: number): Promise<SaveResult>;
  listVersions(docId: string, offset: number, limit: number): Promise<{ items: VersionEntry[]; total: number }>;
  getVersionDiff(docId: string, version: number, against?: number): Promise<DiffSection[]>;
  restoreVersion(docId: string, version: number, baseVersion: number): Promise<SaveResult>;
  reloadVersion(docId: string, version: number): Promise<OpenDocument>;
  copyDocument(docId: string, name: string): Promise<OpenDocument>;
  importLegacy(req: { remote_id: number; name: string; nodes: unknown[]; edges: unknown[]; project?: ProjectRef | null }): Promise<OpenDocument>;
  listGallery(): Promise<TemplateSpec[]>;
  instantiateTemplate(templateId: string, useSample: boolean): Promise<OpenDocument>;
  startRun(req: StartRunRequest): Promise<StartRunResult>;
  stopRun(runId: string): Promise<void>;
  getRun(runId: string): Promise<RunManifest>;
  listRuns(docId: string): Promise<RunManifest[]>;
  getNodeOutput(runId: string, nodeId: string, port?: string, offset?: number, limit?: number): Promise<{ columns: string[]; rows: unknown[][]; total: number }>;
  getNodeResult(runId: string, nodeId: string): Promise<Partial<NodeResult>>;
  subscribeDocuments(onEvent: (e: DocEvent) => void): () => void;
  subscribeRun(runId: string, onEvent: (e: RunSubscriptionEvent) => void): () => void;
  uploadEmbeddings(file: File): Promise<{ embedding_id: string; sha256: string; dim: number; tokens: number; format: string }>;
  listProjects(): Promise<ProjectRef[]>;
  getActiveDataset(): Promise<{ filename: string; rows: number } | null>;
  previewNode(kind: string, params: Record<string, unknown>): Promise<{ before: string; after: string } | null>;
}

type StoredDocument = {
  document: OpenDocument;
  revs: Map<string, number>;
  seen: Set<string>;
  turns: Map<string, number>;
  versions: { entry: VersionEntry; graph: Graph }[];
};
type StoredRun = { manifest: RunManifest; events: RunEvent[]; cursor: number; last_seq: number; subscribers: Set<(e: RunSubscriptionEvent) => void> };
const clone = <T>(value: T): T => structuredClone(value);
const now = () => new Date().toISOString();
const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sorted);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sorted(v)]));
  return value;
};
/** Explicit projection discards React Flow/UI state while preserving persisted positions. */
const canonicalGraph = (graph: Graph): Graph => ({
  nodes: graph.nodes.map(n => ({ id: n.id, kind: n.kind, params: clone(n.params), position: { x: n.position.x, y: n.position.y }, ...(n.label === undefined ? {} : { label: n.label }) })).sort((a, b) => a.id.localeCompare(b.id)),
  edges: graph.edges.map(e => ({ id: e.id, source: e.source, sourceHandle: e.sourceHandle, target: e.target, targetHandle: e.targetHandle })).sort((a, b) => a.id.localeCompare(b.id)),
});
const serialize = (value: unknown) => JSON.stringify(sorted(value));
async function sha256(data: Uint8Array): Promise<string> {
  const bytes = new Uint8Array(data);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
const graphHash = (graph: Graph) => sha256(new TextEncoder().encode(serialize(canonicalGraph(graph))));
function diffGraphs(before: Graph, after: Graph): DiffSection[] {
  const sections = (g: Graph) => {
    const canonical = canonicalGraph(g);
    return { nodes: canonical.nodes.map(({ params: _params, ...n }) => n), edges: canonical.edges, params: Object.fromEntries(canonical.nodes.map(n => [n.id, n.params])) };
  };
  const a = sections(before), b = sections(after);
  return (["nodes", "edges", "params"] as const).map(id => {
    const oldText = JSON.stringify(sorted(a[id]), null, 2), newText = JSON.stringify(sorted(b[id]), null, 2);
    if (oldText === newText) return { id, status: "unchanged", diff: "" };
    const oldLines = oldText.split("\n"), newLines = newText.split("\n");
    return { id, status: "changed", diff: `--- ${id}@before\n+++ ${id}@after\n@@ -1,${oldLines.length} +1,${newLines.length} @@\n${oldLines.map(l => `-${l}`).join("\n")}\n${newLines.map(l => `+${l}`).join("\n")}`, added: newLines.length, removed: oldLines.length, fullContent: newText };
  });
}

/** In-memory adapter for UI development; all returned payloads are isolated copies. */
export function createMockPipelineApi(opts?: { catalog?: CatalogResponse; origin?: Origin }): PipelineApi & {
  simulateExternalSave(docId: string, origin: Origin): Promise<VersionEntry>;
  simulateQuoOps(docId: string, ops: GraphOp[], turnId: string): Promise<OpResult>;
  flushRun(runId: string): Promise<void>;
} {
  const catalog = clone(opts?.catalog ?? mockCatalog);
  const origin = opts?.origin ?? "usuario";
  const documents = new Map<string, StoredDocument>();
  const runs = new Map<string, StoredRun>();
  const listeners = new Set<(e: DocEvent) => void>();
  let active: string | null = null;
  let activeDataset: { filename: string; rows: number } | null = null;
  let serial = 0;
  const id = (prefix: string) => `${prefix}_${(++serial).toString(16).padStart(12, "0")}`;
  const emit = (event: DocEvent) => listeners.forEach(listener => listener(clone(event)));
  const stored = (docId: string) => {
    const state = documents.get(docId);
    if (!state) throw new Error(`No existe el pipeline ${docId}.`);
    return state;
  };
  const runState = (runId: string) => {
    const run = runs.get(runId);
    if (!run) throw new Error(`No existe la corrida ${runId}.`);
    return run;
  };
  const versionState = (state: StoredDocument, version: number) => {
    const saved = state.versions.find(v => v.entry.version === version);
    if (!saved) throw new Error(`No existe la versión ${version}.`);
    return saved;
  };
  const entities = (graph: Graph) => [...graph.nodes.map(n => n.id), ...graph.edges.map(e => e.id)];
  function touched(op: GraphOp, graph: Graph): string[] {
    switch (op.op) {
      case "add_node": return [op.node.id];
      case "remove_node": return [op.node_id, ...graph.edges.filter(e => e.source === op.node_id || e.target === op.node_id).flatMap(e => [e.id, e.source, e.target])];
      case "set_params": case "rename_node": return [op.node_id];
      case "move_nodes": return Object.keys(op.positions);
      case "connect": {
        const old = graph.edges.find(e => e.id === op.replace_edge_id);
        return [op.edge.id, op.edge.source, op.edge.target, ...(old ? [old.id, old.source, old.target] : [])];
      }
      case "disconnect": {
        const edge = graph.edges.find(e => e.id === op.edge_id);
        return [op.edge_id, ...(edge ? [edge.source, edge.target] : [])];
      }
      case "replace_graph": return [...new Set([...entities(graph), ...entities(op.graph)])];
    }
  }
  function applyOne(op: GraphOp, graph: Graph): GraphOp[] {
    const inverseId = () => id("inverse");
    const snapshot = () => [{ op: "replace_graph" as const, op_id: inverseId(), reason: "restore" as const, graph: clone(graph) }];
    const node = (nodeId: string) => {
      const n = graph.nodes.find(n => n.id === nodeId);
      if (!n) throw new Error(`No existe el nodo ${nodeId}.`);
      return n;
    };
    switch (op.op) {
      case "add_node":
        if (graph.nodes.some(n => n.id === op.node.id)) throw new Error("El nodo ya existe.");
        if (!catalog.nodes.some(n => n.kind === op.node.kind)) throw new Error("Tipo de nodo desconocido.");
        graph.nodes.push(clone(op.node));
        return [{ op: "remove_node", op_id: inverseId(), node_id: op.node.id }];
      case "remove_node": {
        node(op.node_id);
        const inverse = snapshot();
        graph.nodes = graph.nodes.filter(n => n.id !== op.node_id);
        graph.edges = graph.edges.filter(e => e.source !== op.node_id && e.target !== op.node_id);
        return inverse;
      }
      case "set_params": {
        const n = node(op.node_id), params = clone(n.params);
        n.params = op.replace ? clone(op.params) : { ...n.params, ...clone(op.params) };
        return [{ op: "set_params", op_id: inverseId(), node_id: n.id, params, replace: true }];
      }
      case "rename_node": {
        const n = node(op.node_id);
        const inverse: GraphOp[] = n.label === undefined ? snapshot() : [{ op: "rename_node", op_id: inverseId(), node_id: n.id, label: n.label }];
        n.label = op.label;
        return inverse;
      }
      case "move_nodes": {
        const positions = Object.fromEntries(Object.keys(op.positions).map(key => [key, clone(node(key).position)]));
        Object.entries(op.positions).forEach(([key, position]) => { node(key).position = clone(position); });
        return [{ op: "move_nodes", op_id: inverseId(), positions }];
      }
      case "connect": {
        node(op.edge.source); node(op.edge.target);
        const inverse = snapshot();
        if (op.replace_edge_id && !graph.edges.some(e => e.id === op.replace_edge_id)) throw new Error("La conexión a sustituir no existe.");
        graph.edges = graph.edges.filter(e => e.id !== op.replace_edge_id);
        if (graph.edges.some(e => e.id === op.edge.id)) throw new Error("La conexión ya existe.");
        graph.edges.push(clone(op.edge));
        return inverse;
      }
      case "disconnect": {
        if (!graph.edges.some(e => e.id === op.edge_id)) throw new Error("La conexión no existe.");
        const inverse = snapshot();
        graph.edges = graph.edges.filter(e => e.id !== op.edge_id);
        return inverse;
      }
      case "replace_graph": {
        const inverse = snapshot();
        graph.nodes = clone(op.graph.nodes); graph.edges = clone(op.graph.edges);
        return inverse;
      }
    }
  }
  function apply(docId: string, req: OpsRequest, actor: Origin): OpResult {
    const state = stored(docId), document = state.document;
    const rejected = (reason: NonNullable<OpResult["conflict"]>["reason"], ids: string[], message: string): OpResult => ({ applied: false, revision: document.revision, ops: [], inverse: [], conflict: { reason, entities: ids, message_es: message, message_en: "The operation could not be applied.", document: clone(document) } });
    if (document.running_run_id) return rejected("running", [], "Espera a que termine la corrida.");
    const graph = clone(document.graph), ops: GraphOp[] = [], inverse: GraphOp[] = [], skipped: NonNullable<OpResult["skipped"]> = [];
    const changed = new Set<string>();
    for (const op of req.ops) {
      if (state.seen.has(op.op_id) || ops.some(o => o.op_id === op.op_id)) continue;
      const ids = touched(op, graph);
      const mismatches = Object.entries(op.expect_revs ?? {}).filter(([key, rev]) => (state.revs.get(key) ?? 0) !== rev).map(([key]) => key);
      const stale = actor === "usuario" ? [] : ids.filter(key => (state.revs.get(key) ?? 0) > req.base_revision);
      if (req.mode === "undo" && mismatches.length) {
        skipped.push(...mismatches.map(entity_id => ({ op_id: op.op_id, entity_id, reason: "revision" })));
        continue;
      }
      if (req.mode !== "undo" && stale.length) return rejected("revision", stale, "El usuario cambió esta entidad después de iniciar el turno.");
      if (req.mode !== "undo" && mismatches.length && actor !== "usuario") return rejected("revision", mismatches, "La revisión ya cambió.");
      try {
        const undone = applyOne(op, graph);
        inverse.unshift(...undone);
      } catch (error) {
        return rejected("invalid", ids, error instanceof Error ? error.message : "Operación inválida.");
      }
      ids.forEach(key => changed.add(key)); ops.push(clone(op));
    }
    if (!ops.length) return { applied: true, revision: document.revision, ops, inverse, skipped };
    document.revision += 1;
    changed.forEach(key => state.revs.set(key, document.revision));
    state.revs.set("__graph__", document.revision);
    // Snapshot inverses guard the complete graph, including entities removed by this batch.
    for (const op of inverse) {
      const keys = op.op === "replace_graph" ? [...new Set(["__graph__", ...entities(graph), ...entities(op.graph), ...changed])] : touched(op, graph);
      op.expect_revs = Object.fromEntries(keys.map(key => [key, state.revs.get(key) ?? 0]));
    }
    document.graph = graph; document.updated_at = now();
    const latest = state.versions.at(-1)?.graph ?? { nodes: [], edges: [] };
    document.dirty = serialize(canonicalGraph(graph)) !== serialize(canonicalGraph(latest));
    if (req.turn_id) document.touched_by_turn = { turn_id: req.turn_id, node_ids: [...changed].filter(key => graph.nodes.some(n => n.id === key)), edge_ids: [...changed].filter(key => graph.edges.some(e => e.id === key)) };
    ops.forEach(op => state.seen.add(op.op_id));
    emit({ type: "doc.patched", doc_id: docId, revision: document.revision, ops, inverse, origin: actor, ...(req.turn_id ? { turn_id: req.turn_id } : {}) });
    return clone({ applied: true, revision: document.revision, ops, inverse, skipped });
  }
  function conflictFor(state: StoredDocument, baseVersion: number): SaveResult | null {
    const current = state.document.head_version;
    if (baseVersion === current) return null;
    const baseline = state.versions.find(v => v.entry.version === baseVersion)?.graph ?? { nodes: [], edges: [] };
    return { kind: "conflict", payload: { conflict: "version", base_version: baseVersion, current_version: current, origin: state.versions.at(-1)?.entry.origin ?? origin, diff_sections: diffGraphs(baseline, state.document.graph) } };
  }
  async function save(docId: string, baseVersion: number, actor: Origin, restoredFrom?: number): Promise<SaveResult> {
    const state = stored(docId), document = state.document;
    const conflict = conflictFor(state, baseVersion);
    if (conflict) return clone(conflict);
    const graph = clone(document.graph), hash = await graphHash(graph);
    const concurrentConflict = conflictFor(state, baseVersion);
    if (concurrentConflict) return clone(concurrentConflict);
    if (state.versions.at(-1)?.entry.graph_sha256 === hash) return { kind: "no_changes", version: document.head_version };
    const entry: VersionEntry = { version: document.head_version + 1, sha256: hash, graph_sha256: hash, origin: actor, parent: document.head_version || null, created_at: now(), name: document.name, ...(restoredFrom === undefined ? {} : { restored_from: restoredFrom }) };
    state.versions.push({ entry, graph });
    document.base_version = entry.version; document.head_version = entry.version;
    document.dirty = serialize(canonicalGraph(document.graph)) !== serialize(canonicalGraph(graph));
    document.updated_at = now();
    emit({ type: "doc.saved", doc_id: docId, version: entry.version, origin: actor });
    return { kind: "saved", entry: clone(entry) };
  }
  function deliver(run: StoredRun, event: RunEvent) {
    run.last_seq = event.seq;
    const manifest = run.manifest;
    if (event.type === "run") manifest.status = event.status;
    if (event.type === "node") {
      let node = manifest.nodes.find(n => n.node_id === event.node_id);
      if (!node) {
        node = { node_id: event.node_id, kind: mockManifests.withError.nodes.find(n => n.node_id === event.node_id)?.kind ?? "dataSource", status: event.status };
        manifest.nodes.push(node);
      }
      node.status = event.status;
      for (const key of ["duration_ms", "cached_from", "refs", "output_preview", "metrics", "summary", "error"] as const) if (event[key] !== undefined) Object.assign(node, { [key]: clone(event[key]) });
    }
    if (event.type === "run" && !["queued", "running"].includes(event.status)) {
      manifest.finished_at = now(); manifest.duration_ms = event.t_ms;
      const document = stored(manifest.pipeline_id).document;
      if (document.running_run_id === manifest.run_id) delete document.running_run_id;
    }
    run.subscribers.forEach(listener => listener(clone(event)));
  }
  const api: PipelineApi = {
    async getCatalog() { return clone(catalog); },
    async validate(graph) {
      const issues: ValidationIssue[] = [];
      for (const node of graph.nodes) {
        const spec = catalog.nodes.find(n => n.kind === node.kind);
        if (!spec) { issues.push({ node_id: node.id, code: "UNKNOWN_KIND", message_es: "Tipo de nodo desconocido.", message_en: "Unknown node kind." }); continue; }
        for (const param of spec.params) if (param.required && (node.params[param.name] === undefined || node.params[param.name] === null || node.params[param.name] === "")) issues.push({ node_id: node.id, param: param.name, code: "REQUIRED_PARAM", message_es: `Completa ${param.name}.`, message_en: `Fill in ${param.name}.` });
        for (const port of spec.inputs) if (port.required && !graph.edges.some(e => e.target === node.id && e.targetHandle === port.name)) issues.push({ node_id: node.id, port: port.name, code: "REQUIRED_INPUT", message_es: `Conecta ${port.name}.`, message_en: `Connect ${port.name}.` });
      }
      return issues;
    },
    async inferSchema(docId) {
      const graph = stored(docId).document.graph;
      return { nodes: Object.fromEntries(graph.nodes.map(node => [node.id, clone(mockSchema.nodes[node.id] ?? { status: "unknown" as const, columns: [], reason: { es: "El esquema se conocerá al ejecutar el nodo.", en: "The schema will be known after running the node." }, unknown_until: node.id })])) };
    },
    async listDocuments() {
      return [...documents.values()].map(({ document: d, versions }) => {
        const last = [...runs.values()].filter(r => r.manifest.pipeline_id === d.doc_id).at(-1)?.manifest;
        return clone({ doc_id: d.doc_id, name: d.name, project: d.project, version: d.head_version, updated_at: d.updated_at, last_origins: versions.slice(-5).reverse().map(v => v.entry.origin), ...(last ? { last_run: { run_id: last.run_id, status: last.status, duration_ms: last.duration_ms, con_nodos_demo: last.con_nodos_demo, failed_node: last.nodes.find(n => n.status === "error")?.node_id } } : {}), ...(d.remote_id === undefined ? {} : { legacy_remote_id: d.remote_id }) });
      });
    },
    async createDocument(req) {
      const docId = id("pl"), graph = clone(req.graph ?? { nodes: [], edges: [] });
      const document: OpenDocument = { doc_id: docId, name: req.name ?? "Pipeline sin título", project: null, base_version: 0, head_version: 0, revision: 0, graph, dirty: graph.nodes.length > 0 || graph.edges.length > 0, selected_node_ids: [], created_at: now(), updated_at: now() };
      documents.set(docId, { document, revs: new Map(entities(graph).map(key => [key, 0])), seen: new Set(), turns: new Map(), versions: [] });
      if (req.activate) { active = docId; emit({ type: "doc.activated", doc_id: docId, revision: 0 }); }
      return clone(document);
    },
    async getActiveDocument() { return active ? clone(stored(active).document) : null; },
    async openDocument(docId) { active = docId; const document = stored(docId).document; emit({ type: "doc.activated", doc_id: docId, revision: document.revision }); return clone(document); },
    async applyOps(docId, req) { return apply(docId, req, origin); },
    async updateMeta(docId, patch) { const document = stored(docId).document; Object.assign(document, clone(patch), { updated_at: now() }); emit({ type: "doc.meta", doc_id: docId, origin }); return clone(document); },
    async reportSelection(docId, nodeIds) { const document = stored(docId).document; document.selected_node_ids = nodeIds.filter(key => document.graph.nodes.some(n => n.id === key)); },
    async saveVersion(docId, baseVersion) { return save(docId, baseVersion, origin); },
    async listVersions(docId, offset, limit) { const items = stored(docId).versions.map(v => v.entry).reverse(); return clone({ items: items.slice(Math.max(0, offset), Math.max(0, offset) + Math.max(0, limit)), total: items.length }); },
    async getVersionDiff(docId, version, against) { const state = stored(docId); return diffGraphs(against === undefined ? state.versions.find(v => v.entry.version === version - 1)?.graph ?? { nodes: [], edges: [] } : versionState(state, against).graph, versionState(state, version).graph); },
    async restoreVersion(docId, version, baseVersion) {
      const state = stored(docId), conflict = conflictFor(state, baseVersion);
      if (conflict) return clone(conflict);
      const graph = clone(versionState(state, version).graph);
      const result = apply(docId, { base_revision: state.document.revision, mode: "atomic", ops: [{ op: "replace_graph", op_id: id("restore"), graph, reason: "restore" }] }, origin);
      if (!result.applied) throw new Error(result.conflict?.message_es);
      return save(docId, baseVersion, origin, version);
    },
    async reloadVersion(docId, version) {
      const state = stored(docId), graph = clone(versionState(state, version).graph);
      const result = apply(docId, { base_revision: state.document.revision, mode: "atomic", ops: [{ op: "replace_graph", op_id: id("reload"), graph, reason: "reload" }] }, origin);
      if (!result.applied) throw new Error(result.conflict?.message_es);
      state.document.base_version = version;
      emit({ type: "doc.replaced", doc_id: docId, revision: state.document.revision, origin });
      return clone(state.document);
    },
    async copyDocument(docId, name) { const source = stored(docId).document; const result = await api.createDocument({ name, graph: source.graph, activate: true }); return api.updateMeta(result.doc_id, { project: source.project }); },
    async importLegacy(req) {
      const nodes = req.nodes.map((raw, index) => {
        if (!raw || typeof raw !== "object") throw new Error("Nodo importado inválido.");
        const n = raw as Record<string, unknown>, data = n.data && typeof n.data === "object" ? n.data as Record<string, unknown> : n;
        const kind = String(n.kind ?? data.kind ?? n.type ?? "");
        if (!catalog.nodes.some(spec => spec.kind === kind)) throw new Error(`Tipo de nodo desconocido: ${kind}.`);
        const position = n.position as { x?: number; y?: number } | undefined;
        return { id: String(n.id ?? `node-${index}`), kind, params: clone((data.params ?? {}) as Record<string, unknown>), position: { x: position?.x ?? index * 240, y: position?.y ?? 0 }, ...(typeof data.label === "string" ? { label: data.label } : {}) };
      });
      const edges = req.edges.map((raw, index) => {
        if (!raw || typeof raw !== "object") throw new Error("Conexión importada inválida.");
        const e = raw as Record<string, unknown>;
        if (typeof e.source !== "string" || typeof e.target !== "string") throw new Error("Conexión importada inválida.");
        return { id: String(e.id ?? `edge-${index}`), source: e.source, target: e.target, sourceHandle: String(e.sourceHandle ?? "df"), targetHandle: String(e.targetHandle ?? "df") };
      });
      const document = await api.createDocument({ name: req.name, graph: { nodes, edges }, activate: true });
      stored(document.doc_id).document.remote_id = req.remote_id;
      await api.updateMeta(document.doc_id, { project: req.project ?? null });
      const result = await save(document.doc_id, 0, origin);
      if (result.kind === "saved") stored(document.doc_id).versions[0].entry.imported = true;
      return clone(stored(document.doc_id).document);
    },
    async listGallery() { return clone(mockTemplates); },
    async instantiateTemplate(templateId, useSample) {
      const template = mockTemplates.find(t => t.id === templateId);
      if (!template) throw new Error("La plantilla no existe.");
      if (useSample && template.sample_dataset) activeDataset = { filename: template.sample_dataset.filename, rows: template.sample_dataset.rows };
      return api.createDocument({ name: template.title.es, graph: { nodes: template.nodes, edges: template.edges }, activate: true });
    },
    async startRun(req) {
      const state = stored(req.doc_id), document = state.document;
      if (document.running_run_id) return { kind: "busy", run_id: document.running_run_id };
      const upstream = req.target_node_id ? ancestorsOf(document.graph, req.target_node_id).add(req.target_node_id) : undefined;
      const issues = (await api.validate(document.graph)).filter(issue => !upstream || !issue.node_id || upstream.has(issue.node_id));
      if (issues.length) return { kind: "invalid", issues };
      if (document.running_run_id) return { kind: "busy", run_id: document.running_run_id };
      const runId = id("run"), runNumber = [...runs.values()].filter(r => r.manifest.pipeline_id === req.doc_id).length + 1;
      // Reserve before hashing yields, so simultaneous starts cannot both succeed.
      document.running_run_id = runId;
      const graph = clone(document.graph);
      const manifest: RunManifest = { ...clone(mockManifests.ok), run_id: runId, run_number: runNumber, pipeline_id: req.doc_id, started_by: origin, version: document.dirty || !document.head_version ? null : document.head_version, draft: document.dirty || !document.head_version, base_version: document.base_version, graph_sha256: await graphHash(graph), seed: req.seed ?? 71, started_at: now(), status: "queued", nodes: graph.nodes.map(n => ({ node_id: n.id, kind: n.kind, label: n.label, status: "queued" })), effective_params: Object.fromEntries(graph.nodes.map(n => [n.id, clone(n.params)])), demo_nodes: graph.nodes.filter(n => catalog.nodes.find(s => s.kind === n.kind)?.maturity === "demo").map(n => n.id), beta_nodes: graph.nodes.filter(n => catalog.nodes.find(s => s.kind === n.kind)?.maturity === "beta").map(n => n.id), candidate_only: false, committed_revision: document.revision, ...req };
      // req.doc_id selects the document; it is not part of the manifest wire shape.
      delete (manifest as RunManifest & { doc_id?: string }).doc_id;
      delete manifest.finished_at; delete manifest.duration_ms;
      manifest.con_nodos_demo = manifest.demo_nodes.length > 0;
      runs.set(runId, { manifest, events: mockRunScenario.map(e => ({ ...clone(e), run_id: runId })), cursor: 0, last_seq: 0, subscribers: new Set() });
      document.running_run_id = runId;
      return { kind: "started", run_id: runId, run_number: runNumber };
    },
    async stopRun(runId) {
      const run = runState(runId);
      if (!["queued", "running"].includes(run.manifest.status)) return;
      for (const node of run.manifest.nodes) if (["queued", "waiting", "running"].includes(node.status)) node.status = "stopped";
      deliver(run, { type: "run", run_id: runId, seq: run.last_seq + 1, t_ms: run.cursor ? run.events[run.cursor - 1].t_ms : 0, status: "stopped" });
      run.cursor = run.events.length;
    },
    async getRun(runId) { return clone(runState(runId).manifest); },
    async listRuns(docId) { stored(docId); return clone([...runs.values()].filter(r => r.manifest.pipeline_id === docId).map(r => r.manifest).reverse()); },
    async getNodeOutput(runId, nodeId, port, offset = 0, limit = 5) {
      const node = runState(runId).manifest.nodes.find(n => n.node_id === nodeId);
      if (!node) throw new Error("El nodo no forma parte de la corrida.");
      if (port && !Object.values(node.refs ?? {}).some(ref => ref.port === port)) throw new Error("La salida solicitada no existe.");
      const preview = node.output_preview;
      if (!preview) throw new Error("Este nodo no tiene una salida tabular guardada.");
      return clone({ columns: preview.columns, rows: preview.rows.slice(Math.max(0, offset), Math.max(0, offset) + Math.max(0, limit)), total: preview.rows.length });
    },
    async getNodeResult(runId, nodeId) {
      const node = runState(runId).manifest.nodes.find(n => n.node_id === nodeId);
      if (!node) throw new Error("El nodo no forma parte de la corrida.");
      return clone({ status: "success" as const, ...(node.output_preview ? { columns: node.output_preview.columns } : {}) });
    },
    subscribeDocuments(onEvent) { listeners.add(onEvent); return () => { listeners.delete(onEvent); }; },
    subscribeRun(runId, onEvent) { const run = runState(runId); run.subscribers.add(onEvent); onEvent({ type: "snapshot", manifest: clone(run.manifest), last_seq: run.last_seq }); return () => { run.subscribers.delete(onEvent); }; },
    async uploadEmbeddings(file) {
      const text = await file.text(), lines = text.trim().split(/\r?\n/).filter(Boolean), first = lines[0]?.trim().split(/\s+/) ?? [];
      const header = first.length === 2 && first.every(v => /^\d+$/.test(v));
      const entries = (header ? lines.slice(1) : lines).map(line => line.trim().split(/\s+/));
      const dim = header ? Number(first[1]) : (entries[0]?.length ?? 1) - 1;
      if (dim < 1 || !entries.length || entries.some(row => row.length !== dim + 1 || row.slice(1).some(value => !Number.isFinite(Number(value))))) throw new Error("El archivo de embeddings no tiene dimensiones válidas.");
      if (header && Number(first[0]) !== entries.length) throw new Error("El número de tokens no coincide con la cabecera.");
      return { embedding_id: id("embedding"), sha256: await sha256(new Uint8Array(await file.arrayBuffer())), dim, tokens: entries.length, format: header ? "word2vec" : "glove" };
    },
    async listProjects() { return clone(mockOpenDocument.project ? [mockOpenDocument.project] : []); },
    async getActiveDataset() { return clone(activeDataset); },
    async previewNode(kind, params) {
      const example = catalog.nodes.find(n => n.kind === kind)?.example;
      if (!example) return null;
      const interpolate = (text: string) => text.replace(/\{([^}]+)\}/g, (match, key: string) => params[key] === undefined ? match : String(params[key]));
      return { before: interpolate(example.before.es), after: interpolate(example.after.es) };
    },
  };
  // A real open-document fixture lets surfaces render immediately, before edits.
  const initial = clone(mockOpenDocument);
  documents.set(initial.doc_id, { document: initial, revs: new Map(entities(initial.graph).map(key => [key, initial.revision])), seen: new Set(), turns: new Map(), versions: mockVersions.map(entry => ({ entry: clone(entry), graph: clone(initial.graph) })) });
  active = initial.doc_id;
  return Object.assign(api, {
    async simulateExternalSave(docId: string, actor: Origin) {
      const state = stored(docId), document = state.document;
      const op: GraphOp = document.graph.nodes.length ? { op: "rename_node", op_id: id("external"), node_id: document.graph.nodes[0].id, label: `Revisión externa ${document.head_version + 1}` } : { op: "add_node", op_id: id("external"), node: { id: id("externalNode"), kind: "dataSource", params: {}, position: { x: 0, y: 0 } } };
      const applied = apply(docId, { base_revision: document.revision, mode: "atomic", ops: [op] }, actor);
      if (!applied.applied) throw new Error(applied.conflict?.message_es);
      const result = await save(docId, document.head_version, actor);
      if (result.kind !== "saved") throw new Error("No se pudo simular la versión externa.");
      return result.entry;
    },
    async simulateQuoOps(docId: string, ops: GraphOp[], turnId: string) {
      const state = stored(docId);
      if (!state.turns.has(turnId)) state.turns.set(turnId, state.document.revision);
      return apply(docId, { base_revision: state.turns.get(turnId)!, ops, mode: "atomic", turn_id: turnId }, "quo");
    },
    async flushRun(runId: string) {
      const run = runState(runId);
      while (run.cursor < run.events.length) {
        const event = run.events[run.cursor++];
        deliver(run, event);
      }
    },
  });
}
