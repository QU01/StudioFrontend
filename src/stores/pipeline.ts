import { create } from "zustand";
import type {
  CatalogResponse, ConflictPayload, DocEvent, Graph, GraphOp, OpConflict, OpenDocument, OpResult, Origin, PipelineTurnTarget,
  NodeSchema, SkippedOp, StartRunRequest, ValidationIssue,
} from "../lib/pipeline/contracts";
import { createMockPipelineApi, type PipelineApi, type SaveResult, type StartRunResult } from "../lib/pipeline/api";
import { applyOpsToGraph, touchedEntities } from "../lib/pipeline/graphAdapter";
import {
  initialRunState, isRunActive, isTerminalRun, queuedRunState, reduceRunEvent, type NodeRunState, type RunState, type RunSubscriptionEvent,
} from "../lib/pipeline/runReducer";
import {
  collectExpectRevs, mergeQuoTurn, newOpId, popRedo, popUndo, pushEntry, replayRequest, takeEntry, type UndoEntry, type UndoStacks,
} from "../lib/pipeline/undo";

export type { UndoEntry, NodeRunState, RunState };

export type SaveStateName = "new" | "dirty" | "saving" | "saved" | "error" | "conflict";
export interface SaveInfo { state: SaveStateName; version: number; savedAt?: number; conflict?: ConflictPayload; error?: string }
export type PipelineTab = "canvas" | "runs" | "versions" | "templates";
export interface PendingOpen { tab: PipelineTab; docId?: string }
export interface SheetState { mode: "node" | "preview"; kind?: string; tab: "how" | "config" | "data"; focusField?: string }
export interface QuoTurnState { turnId: string; nodeIds: string[]; edgeIds: string[]; changes: number; editing: boolean; summaryVisible: boolean }
/** Aviso para la superficie: se traduce con `useT(key, vars)`; el store no conoce idiomas. */
export interface PipelineNotice { key: string; vars?: Record<string, string | number> }
export interface CatalogState { status: "idle" | "loading" | "ready" | "error"; data?: CatalogResponse; error?: string }
export type ConflictChoice = "reload" | "saveOnTop" | "saveCopy" | "keep";

export type UserOpsOutcome =
  | { applied: true; revision: number; persisted: boolean; skipped?: SkippedOp[] }
  | { applied: false; reason: "no_doc" | "locked" }
  | { applied: false; reason: "conflict"; conflict: OpConflict }
  | { applied: false; reason: "error"; message: string };

export type StoreStartRunResult = StartRunResult | { kind: "no_doc" };

export interface PipelineState {
  api: PipelineApi;
  catalog: CatalogState;
  doc: OpenDocument | null;
  graph: Graph;
  revision: number;
  save: SaveInfo;
  tab: PipelineTab;
  pendingOpen: PendingOpen | null;
  selection: string[];
  sheet: SheetState | null;
  /** Pila de deshacer / rehacer (C-7). Las acciones se llaman `performUndo` y `performRedo`. */
  undo: UndoEntry[];
  redo: UndoEntry[];
  quoTurn: QuoTurnState | null;
  issues: { client: ValidationIssue[]; server: ValidationIssue[] };
  /** Columnas de la tabla de entrada de cada nodo, inferidas por el servidor sin ejecutar. */
  schema: Record<string, NodeSchema>;
  run: RunState;
  ghostHidden: Set<string>;
  notice: PipelineNotice | null;

  setApi(api: PipelineApi): void;
  loadCatalog(): Promise<void>;
  /** Abre `docId`; sin id adopta el documento activo del servidor, salvo que ya haya uno abierto (idempotente). */
  openDocument(docId?: string): Promise<OpenDocument | null>;
  createDocument(req?: { name?: string; graph?: Graph }): Promise<OpenDocument>;
  applyUserOps(ops: GraphOp[], label: string, opts?: { field?: string; nodeId?: string }): Promise<UserOpsOutcome>;
  performUndo(): Promise<boolean>;
  performRedo(): Promise<boolean>;
  applyDocEvent(event: DocEvent): void;
  dismissQuoTurn(): void;
  endQuoTurn(turnId?: string): void;
  undoQuoTurn(turnId?: string): Promise<boolean>;
  /** Crea una versión (Ctrl+S). Se llama `saveVersion` porque `save` es el estado de guardado. */
  saveVersion(): Promise<void>;
  setConflictChoice(choice: ConflictChoice, opts?: { label?: string; copyName?: string }): Promise<void>;
  setTab(tab: PipelineTab): void;
  requestOpen(tab: PipelineTab, docId?: string): void;
  consumePendingOpen(): PendingOpen | null;
  select(ids: readonly string[]): void;
  openSheet(sheet: SheetState | null): void;
  setIssues(patch: Partial<PipelineState["issues"]>): void;
  refreshSchema(): Promise<void>;
  startRun(opts?: Omit<StartRunRequest, "doc_id">): Promise<StoreStartRunResult>;
  stopRun(): Promise<void>;
  applyRunEvent(event: RunSubscriptionEvent): void;
  showRun(runId: string): Promise<void>;
  setTransportError(error: RunState["transportError"]): void;
  hideGhost(kind: string): void;
  clearNotice(): void;
  /** Síncrona: copia de {doc_id, revision} del documento abierto en este instante (QUO captura el destino al enviar). */
  getAgentTarget(): PipelineTurnTarget | null;
  /** Espera a que terminen las peticiones en vuelo (útil antes de guardar, deshacer o en pruebas). */
  settle(): Promise<void>;
}

/** C-11: con una corrida en curso sólo se puede mover. */
export const isPipelineLocked = (s: Pick<PipelineState, "run" | "doc">) => isRunActive(s.run) || Boolean(s.doc?.running_run_id);

const isAgent = (origin: Origin | undefined): origin is "quo" | `mcp:${string}` => origin === "quo" || Boolean(origin?.startsWith("mcp:"));
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const OWN_OPS_KEPT = 2000;

function saveFromDoc(doc: OpenDocument): SaveInfo {
  if (doc.head_version === 0) return { state: "new", version: 0 };
  const savedAt = Date.parse(doc.updated_at);
  return doc.dirty
    ? { state: "dirty", version: doc.base_version }
    : { state: "saved", version: doc.base_version, ...(Number.isNaN(savedAt) ? {} : { savedAt }) };
}

/**
 * Un store por instancia de API. El de la aplicación es `usePipelineStore`; las pruebas crean varios para
 * simular pestañas distintas sobre el mismo servidor. No importa React: se usa igual fuera de componentes.
 */
export function createPipelineStore(initialApi: PipelineApi = createMockPipelineApi()) {
  let unsubscribeDocs: (() => void) | null = null;
  let unsubscribeRun: (() => void) | null = null;
  /** op_id de las operaciones que este store aplicó de forma optimista: su eco no se vuelve a aplicar. */
  const ownOpIds = new Set<string>();
  const inflight = new Set<Promise<unknown>>();
  let adopting = 0;
  let resyncing: Promise<void> | null = null;
  let schemaRequest = 0;

  const baseState = (api: PipelineApi) => ({
    api,
    catalog: { status: "idle" } as CatalogState,
    doc: null as OpenDocument | null,
    graph: { nodes: [], edges: [] } as Graph,
    revision: 0,
    save: { state: "new", version: 0 } as SaveInfo,
    selection: [] as string[],
    sheet: null as SheetState | null,
    undo: [] as UndoEntry[],
    redo: [] as UndoEntry[],
    quoTurn: null as QuoTurnState | null,
    issues: { client: [], server: [] } as PipelineState["issues"],
    schema: {} as PipelineState["schema"],
    run: initialRunState(),
    ghostHidden: new Set<string>(),
    notice: null as PipelineNotice | null,
  });

  return create<PipelineState>()((set, get) => {
    const track = <T,>(promise: Promise<T>): Promise<T> => {
      const tracked: Promise<T> = promise.finally(() => { inflight.delete(tracked); });
      inflight.add(tracked);
      return tracked;
    };
    const remember = (ops: readonly GraphOp[]) => {
      for (const op of ops) ownOpIds.add(op.op_id);
      while (ownOpIds.size > OWN_OPS_KEPT) ownOpIds.delete(ownOpIds.values().next().value as string);
    };
    const stacksOf = (): UndoStacks => ({ undo: get().undo, redo: get().redo });
    const setStacks = (stacks: UndoStacks) => set({ undo: stacks.undo, redo: stacks.redo });
    const commitGraph = (graph: Graph, revision: number) =>
      set(s => ({ graph, revision, doc: s.doc ? { ...s.doc, graph, revision } : s.doc }));
    /** Un cambio sin guardar sólo cambia el estado «guardado»; nuevo, error, guardando y conflicto se mantienen. */
    const markDirty = () => {
      const s = get();
      if (s.save.state === "saved") set({ save: { ...s.save, state: "dirty" } });
    };
    /** El que edita gana: su nodo deja de resaltarse como tocado por QUO. */
    const dropHighlight = (graph: Graph, ops: readonly GraphOp[]) => {
      const turn = get().quoTurn;
      if (!turn) return;
      const touched = touchedEntities(ops, graph);
      const removedNodes = ops.filter(op => op.op === "remove_node").map(op => (op as { node_id: string }).node_id);
      const gone = new Set([...touched.nodeIds, ...removedNodes]);
      const edgesGone = new Set(touched.edgeIds);
      if (![...turn.nodeIds, ...turn.edgeIds].some(id => gone.has(id) || edgesGone.has(id))) return;
      set({ quoTurn: { ...turn, nodeIds: turn.nodeIds.filter(id => !gone.has(id)), edgeIds: turn.edgeIds.filter(id => !edgesGone.has(id)) } });
    };
    const ensureSubscribed = () => {
      if (!unsubscribeDocs) unsubscribeDocs = get().api.subscribeDocuments(event => get().applyDocEvent(event));
    };
    const followRun = (runId: string) => {
      unsubscribeRun?.();
      unsubscribeRun = get().api.subscribeRun(runId, event => get().applyRunEvent(event));
    };

    /** Sustituye el estado por el del servidor sin tocar las pilas de deshacer (rechazos y huecos de revisión). */
    const applySnapshot = (doc: OpenDocument) =>
      set(s => ({ doc, graph: doc.graph, revision: doc.revision, selection: s.selection.filter(id => doc.graph.nodes.some(n => n.id === id)) }));

    function adopt(doc: OpenDocument) {
      unsubscribeRun?.();
      unsubscribeRun = null;
      const touched = doc.touched_by_turn;
      set({
        doc, graph: doc.graph, revision: doc.revision, save: saveFromDoc(doc),
        selection: [...doc.selected_node_ids], sheet: null, undo: [], redo: [],
        quoTurn: touched ? { turnId: touched.turn_id, nodeIds: [...touched.node_ids], edgeIds: [...touched.edge_ids], changes: touched.node_ids.length + touched.edge_ids.length, editing: false, summaryVisible: false } : null,
        issues: { client: [], server: [] }, schema: {}, run: initialRunState(), ghostHidden: new Set(), notice: null,
      });
      ensureSubscribed();
      if (doc.running_run_id) followRun(doc.running_run_id);
    }

    function resync(): Promise<void> {
      if (resyncing) return resyncing;
      const docId = get().doc?.doc_id;
      if (!docId) return Promise.resolve();
      const waitFor = [...inflight];
      const run = (async () => {
        await Promise.allSettled(waitFor);
        adopting++;
        try {
          const api = get().api;
          let doc = await api.getActiveDocument();
          if (!doc || doc.doc_id !== docId) doc = await api.openDocument(docId);
          if (get().doc?.doc_id === docId) applySnapshot(doc);
        } catch {
          // El siguiente evento volverá a detectar el hueco y reintentará.
        } finally {
          adopting--;
          resyncing = null;
        }
      })();
      resyncing = run;
      track(run).catch(() => undefined);
      return run;
    }

    /** Aplica operaciones ya confirmadas por el servidor, exactamente una vez por revisión. */
    function applyConfirmed(revision: number, ops: readonly GraphOp[], highlight = true): boolean {
      const s = get();
      if (revision <= s.revision) return true;
      if (revision > s.revision + 1) { void resync(); return false; }
      const graph = applyOpsToGraph(s.graph, ops);
      commitGraph(graph, revision);
      if (ops.length) { markDirty(); if (highlight) dropHighlight(graph, ops); }
      return true;
    }

    function recordAgentTurn(event: DocEvent, ops: readonly GraphOp[]) {
      const s = get();
      const origin = event.origin as "quo" | `mcp:${string}`;
      const turnId = event.turn_id ?? `${origin}:${event.revision ?? Date.now()}`;
      const inverse = event.inverse ?? [];
      if (inverse.length) {
        const entry: UndoEntry = {
          id: newOpId("undo"), label: origin === "quo" ? "QUO" : origin, ...(origin === "quo" ? { labelKey: "pipeline.quo.undoEntry" } : {}),
          origin: "quo", forward: [...ops], inverse: [...inverse], expectRevs: collectExpectRevs(inverse), turnId, at: Date.now(),
        };
        setStacks(mergeQuoTurn(stacksOf(), entry));
      }
      const touched = touchedEntities(ops, get().graph);
      const prev = s.quoTurn?.turnId === turnId ? s.quoTurn : null;
      set({
        quoTurn: {
          turnId, editing: true, summaryVisible: false, changes: (prev?.changes ?? 0) + ops.length,
          nodeIds: [...new Set([...(prev?.nodeIds ?? []), ...touched.nodeIds])],
          edgeIds: [...new Set([...(prev?.edgeIds ?? []), ...touched.edgeIds])],
        },
      });
    }

    function handlePatched(event: DocEvent) {
      const s = get();
      const ops = event.ops ?? [];
      if (event.revision === undefined) { void resync(); return; }
      const own = ops.some(op => ownOpIds.has(op.op_id));
      if (own) {
        // Eco de lo que ya aplicamos de forma optimista: sólo se concilia la revisión.
        if (event.revision > s.revision + 1) void resync();
        else if (event.revision > s.revision) commitGraph(s.graph, event.revision);
        return;
      }
      if (event.revision <= s.revision) return;
      const byAgent = isAgent(event.origin) && ops.length > 0;
      if (!applyConfirmed(event.revision, ops, !byAgent)) return;
      if (byAgent) recordAgentTurn(event, ops);
    }

    async function refreshMeta(docId: string) {
      try {
        const fresh = await get().api.getActiveDocument();
        if (fresh && fresh.doc_id === docId && get().doc?.doc_id === docId) {
          set(s => ({ doc: s.doc ? { ...s.doc, name: fresh.name, project: fresh.project, updated_at: fresh.updated_at } : s.doc }));
        }
      } catch {
        // Los metadatos se refrescan en el siguiente evento.
      }
    }

    /** Aplica ya en local, envía y concilia. Si el servidor rechaza, el lienzo vuelve al estado real. */
    async function sendOptimistic(ops: GraphOp[]): Promise<{ result: OpResult } | { error: unknown }> {
      const s = get();
      const docId = s.doc!.doc_id;
      remember(ops);
      const graph = applyOpsToGraph(s.graph, ops);
      commitGraph(graph, s.revision);
      markDirty();
      dropHighlight(graph, ops);
      try {
        const result = await track(s.api.applyOps(docId, { base_revision: s.revision, ops, mode: "atomic" }));
        return { result };
      } catch (error) {
        return { error };
      }
    }

    async function reconcile(docId: string, ops: GraphOp[], sent: { result: OpResult } | { error: unknown }): Promise<UserOpsOutcome | "stale"> {
      if (get().doc?.doc_id !== docId) return "stale";
      if ("error" in sent) {
        void resync();
        return { applied: false, reason: "error", message: messageOf(sent.error) };
      }
      const { result } = sent;
      if (result.applied) {
        if (result.revision > get().revision + 1) void resync();
        else if (result.revision > get().revision) commitGraph(get().graph, result.revision);
        return { applied: true, revision: result.revision, persisted: true, ...(result.skipped?.length ? { skipped: result.skipped } : {}) };
      }
      const conflict = result.conflict!;
      // El servidor bloquea la edición durante una corrida; mover es sólo vista y se queda en local.
      if (conflict.reason === "running" && ops.every(op => op.op === "move_nodes")) return { applied: true, revision: get().revision, persisted: false };
      if (conflict.document) applySnapshot(conflict.document);
      else void resync();
      return { applied: false, reason: "conflict", conflict };
    }

    async function replayUser(entry: UndoEntry, direction: "undo" | "redo", before: UndoStacks): Promise<boolean> {
      const docId = get().doc!.doc_id;
      const { ops } = replayRequest(entry, direction);
      const sent = await sendOptimistic(ops);
      const outcome = await reconcile(docId, ops, sent);
      if (outcome === "stale") return false;
      if (outcome.applied && outcome.persisted) return true;
      if (outcome.applied === false) setStacks(before);
      return false;
    }

    async function undoAgentTurn(entry: UndoEntry, before: UndoStacks): Promise<boolean> {
      const s = get();
      const docId = s.doc!.doc_id;
      setStacks(takeEntry(before, entry.id).stacks);
      const { ops, mode } = replayRequest(entry, "undo");
      let result: OpResult;
      try {
        result = await track(s.api.applyOps(docId, { base_revision: s.revision, ops, mode }));
      } catch {
        if (get().doc?.doc_id === docId) { setStacks(before); void resync(); }
        return false;
      }
      if (get().doc?.doc_id !== docId) return false;
      if (!result.applied) {
        setStacks(before);
        if (result.conflict?.document) applySnapshot(result.conflict.document);
        return false;
      }
      applyConfirmed(result.revision, result.ops);
      const turn = get().quoTurn;
      if (turn && turn.turnId === entry.turnId) set({ quoTurn: null });
      if (result.skipped?.length) {
        // Gana lo que el usuario editó después: esa parte no se deshizo y el turno ya no se puede rehacer limpio.
        set({ notice: { key: "pipeline.quo.undoPartial", vars: { count: result.skipped.length } } });
      } else {
        set(st => ({ redo: [...st.redo, entry] }));
      }
      return true;
    }

    function handleSaveResult(result: SaveResult, docId: string, startedAt: number) {
      const s = get();
      if (s.doc?.doc_id !== docId) return;
      if (result.kind === "conflict") {
        set({ save: { state: "conflict", version: s.doc.base_version, conflict: result.payload } });
        return;
      }
      const version = result.kind === "saved" ? result.entry.version : result.version;
      const edited = s.revision > startedAt && result.kind === "saved";
      set({
        doc: { ...s.doc, base_version: version, head_version: version, dirty: edited },
        save: { state: edited ? "dirty" : "saved", version, savedAt: Date.now() },
        notice: result.kind === "saved" ? { key: "pipeline.save.savedToast", vars: { version } } : { key: "pipeline.save.noChanges", vars: { version } },
      });
    }

    return {
      ...baseState(initialApi),
      tab: "canvas",
      pendingOpen: null,

      setApi(api) {
        unsubscribeDocs?.();
        unsubscribeRun?.();
        unsubscribeDocs = null;
        unsubscribeRun = null;
        ownOpIds.clear();
        set({ ...baseState(api), tab: "canvas", pendingOpen: null });
      },

      async loadCatalog() {
        const current = get().catalog;
        if (current.status === "loading" || current.status === "ready") return;
        set({ catalog: { status: "loading" } });
        try {
          const data = await get().api.getCatalog();
          set({ catalog: { status: "ready", data } });
        } catch (error) {
          set({ catalog: { status: "error", error: messageOf(error) } });
        }
      },

      async openDocument(docId) {
        // Sin id y con un documento ya abierto no se recarga: volver a montar la vista no puede perder el borrador (C-19).
        if (docId === undefined && get().doc) return get().doc;
        adopting++;
        try {
          const api = get().api;
          const doc = docId ? await api.openDocument(docId) : await api.getActiveDocument();
          if (!doc) return null;
          adopt(doc);
          return doc;
        } finally {
          adopting--;
        }
      },

      async createDocument(req = {}) {
        adopting++;
        try {
          const doc = await get().api.createDocument({ ...req, activate: true });
          adopt(doc);
          return doc;
        } finally {
          adopting--;
        }
      },

      async applyUserOps(ops, label, opts) {
        const s = get();
        if (!s.doc) return { applied: false, reason: "no_doc" };
        if (isPipelineLocked(s) && ops.some(op => op.op !== "move_nodes")) return { applied: false, reason: "locked" };
        if (!ops.length) return { applied: true, revision: s.revision, persisted: false };
        const docId = s.doc.doc_id;
        const at = Date.now();
        const first = ops[0];
        const nodeId = opts?.nodeId ?? (ops.length === 1 && (first.op === "set_params" || first.op === "rename_node") ? first.node_id : undefined);
        const sent = await sendOptimistic(ops);
        const outcome = await reconcile(docId, ops, sent);
        if (outcome === "stale") return { applied: false, reason: "no_doc" };
        if (outcome.applied && outcome.persisted && "result" in sent && sent.result.ops.length) {
          const entry: UndoEntry = {
            id: newOpId("undo"), label, origin: "user", forward: sent.result.ops, inverse: sent.result.inverse,
            expectRevs: collectExpectRevs(sent.result.inverse), ...(opts?.field ? { field: opts.field } : {}), ...(nodeId ? { nodeId } : {}), at,
          };
          setStacks(pushEntry(stacksOf(), entry, at));
        }
        return outcome;
      },

      async performUndo() {
        await get().settle();
        const s = get();
        if (!s.doc || isPipelineLocked(s)) return false;
        const before = stacksOf();
        const { stacks, entry } = popUndo(before);
        if (!entry) return false;
        if (entry.origin === "quo") return undoAgentTurn(entry, before);
        setStacks(stacks);
        return replayUser(entry, "undo", before);
      },

      async performRedo() {
        await get().settle();
        const s = get();
        if (!s.doc || isPipelineLocked(s)) return false;
        const before = stacksOf();
        const { stacks, entry } = popRedo(before);
        if (!entry) return false;
        setStacks(stacks);
        return replayUser(entry, "redo", before);
      },

      applyDocEvent(event) {
        const s = get();
        if (event.type === "doc.activated") {
          // Otro documento pasó a ser el activo (p. ej. QUO creó uno): se ofrece abrirlo, nunca se reemplaza el borrador.
          if (adopting === 0 && event.doc_id !== s.doc?.doc_id) get().requestOpen("canvas", event.doc_id);
          return;
        }
        if (!s.doc || event.doc_id !== s.doc.doc_id) return;
        switch (event.type) {
          case "doc.patched": handlePatched(event); break;
          case "doc.replaced": if (event.revision === undefined || event.revision > s.revision) void resync(); break;
          case "doc.saved":
            // Otra sesión guardó: sólo se anota la cabeza. La versión base no se mueve hasta que el usuario recargue o resuelva el 409.
            if (s.save.state !== "saving" && event.version !== undefined) set({ doc: { ...s.doc, head_version: Math.max(s.doc.head_version, event.version) } });
            break;
          case "doc.meta": void track(refreshMeta(s.doc.doc_id)); break;
          case "index.pending": break;
        }
      },

      dismissQuoTurn() { set({ quoTurn: null }); },

      endQuoTurn(turnId) {
        const turn = get().quoTurn;
        if (turn && (turnId === undefined || turn.turnId === turnId)) set({ quoTurn: { ...turn, editing: false, summaryVisible: true } });
      },

      async undoQuoTurn(turnId) {
        await get().settle();
        const s = get();
        if (!s.doc || isPipelineLocked(s)) return false;
        const target = turnId ?? s.quoTurn?.turnId;
        const before = stacksOf();
        const entry = [...before.undo].reverse().find(e => e.origin === "quo" && (target === undefined || e.turnId === target));
        if (!entry) return false;
        return undoAgentTurn(entry, before);
      },

      async saveVersion() {
        const s0 = get();
        if (!s0.doc || s0.save.state === "saving") return;
        const docId = s0.doc.doc_id;
        set({ save: { ...s0.save, state: "saving", error: undefined } });
        await get().settle();
        const doc = get().doc;
        if (!doc || doc.doc_id !== docId) return;
        const startedAt = get().revision;
        try {
          const result = await get().api.saveVersion(docId, doc.base_version);
          handleSaveResult(result, docId, startedAt);
        } catch (error) {
          if (get().doc?.doc_id === docId) set(s => ({ save: { ...s.save, state: "error", error: messageOf(error) } }));
        }
      },

      async setConflictChoice(choice, opts) {
        const s = get();
        const conflict = s.save.conflict;
        if (!s.doc || !conflict || choice === "keep") return;
        const docId = s.doc.doc_id;
        const api = s.api;
        await get().settle();
        const startedAt = get().revision;
        try {
          if (choice === "saveOnTop") {
            set(st => ({ save: { ...st.save, state: "saving" } }));
            handleSaveResult(await api.saveVersion(docId, conflict.current_version), docId, startedAt);
          } else if (choice === "reload") {
            const before = get().graph;
            const doc = await api.reloadVersion(docId, conflict.current_version);
            if (get().doc?.doc_id !== docId) return;
            const reason = "reload" as const;
            const entry: UndoEntry = {
              id: newOpId("undo"), label: opts?.label ?? "reload", origin: "user", expectRevs: {}, at: Date.now(),
              forward: [{ op: "replace_graph", op_id: newOpId("reload"), graph: doc.graph, reason }],
              inverse: [{ op: "replace_graph", op_id: newOpId("reload"), graph: before, reason }],
            };
            set({ doc, graph: doc.graph, revision: doc.revision, save: saveFromDoc({ ...doc, dirty: false }) });
            setStacks(pushEntry(stacksOf(), entry, entry.at));
          } else {
            // Copia: el grafo actual pasa a ser un pipeline nuevo con su versión 1 y el lienzo se abre sobre él.
            adopting++;
            try {
              const copy = await api.copyDocument(docId, opts?.copyName ?? `${s.doc.name} (copy)`);
              const saved = await api.saveVersion(copy.doc_id, copy.base_version);
              const opened = await api.openDocument(copy.doc_id);
              adopt(opened);
              if (saved.kind === "saved") set({ notice: { key: "pipeline.save.savedToast", vars: { version: saved.entry.version } } });
            } finally {
              adopting--;
            }
          }
        } catch (error) {
          if (get().doc?.doc_id === docId) set(st => ({ save: { ...st.save, state: "error", error: messageOf(error) } }));
        }
      },

      setTab(tab) { set({ tab }); },
      requestOpen(tab, docId) { set({ pendingOpen: { tab, ...(docId === undefined ? {} : { docId }) } }); },
      consumePendingOpen() {
        const pending = get().pendingOpen;
        if (pending) set({ pendingOpen: null });
        return pending;
      },

      select(ids) {
        const selection = [...ids];
        set({ selection });
        const doc = get().doc;
        if (doc) get().api.reportSelection(doc.doc_id, selection).catch(() => undefined);
      },
      openSheet(sheet) { set({ sheet }); },
      setIssues(patch) { set(s => ({ issues: { ...s.issues, ...patch } })); },

      async refreshSchema() {
        const request = ++schemaRequest;
        await get().settle();
        const { doc, api } = get();
        if (!doc) return;
        try {
          const { nodes } = await api.inferSchema(doc.doc_id);
          if (request === schemaRequest && get().doc?.doc_id === doc.doc_id) set({ schema: nodes });
        } catch {
          return;
        }
      },

      async startRun(opts = {}) {
        await get().settle();
        const s = get();
        if (!s.doc) return { kind: "no_doc" };
        if (isRunActive(s.run)) return { kind: "busy", run_id: s.run.runId! };
        const docId = s.doc.doc_id;
        const result = await s.api.startRun({ doc_id: docId, ...opts });
        if (get().doc?.doc_id !== docId) return result;
        if (result.kind === "invalid") {
          set(st => ({ issues: { ...st.issues, server: result.issues } }));
        } else {
          const runId = result.run_id;
          set(st => ({
            run: result.kind === "started" ? queuedRunState(runId, st.graph, Date.now()) : st.run,
            tab: "runs", doc: st.doc ? { ...st.doc, running_run_id: runId } : st.doc,
            issues: opts.target_node_id ? st.issues : { ...st.issues, server: [] },
          }));
          followRun(runId);
        }
        return result;
      },

      async stopRun() {
        const run = get().run;
        if (!isRunActive(run) || run.stopping) return;
        set({ run: { ...run, stopping: true } });
        try {
          await get().api.stopRun(run.runId!);
        } catch {
          set(s => ({ run: { ...s.run, stopping: false, transportError: "connection_lost" } }));
        }
      },

      applyRunEvent(event) {
        const prev = get().run;
        const next = reduceRunEvent(prev, event);
        if (next === prev) return;
        set({ run: next });
        if (isTerminalRun(next.status) && !isTerminalRun(prev.status) && next.runId) {
          const runId = next.runId;
          set(s => ({ doc: s.doc && s.doc.running_run_id === runId ? { ...s.doc, running_run_id: undefined } : s.doc }));
          if (event.type !== "snapshot") {
            track(get().api.getRun(runId).then(manifest => {
              if (get().run.runId === runId) set(s => ({ run: { ...s.run, manifest } }));
            })).catch(() => undefined);
          }
        }
      },

      async showRun(runId) {
        const s = get();
        if (!s.doc) return;
        const [manifest, runs] = await Promise.all([s.api.getRun(runId), s.api.listRuns(s.doc.doc_id)]);
        const isLatest = runs[0]?.run_id === runId;
        const seeded = reduceRunEvent(initialRunState(), { type: "snapshot", manifest, last_seq: -1 });
        set({ run: { ...seeded, ...(isLatest || !isTerminalRun(manifest.status) ? {} : { readOnlyRunId: runId }) } });
        if (!isTerminalRun(manifest.status)) followRun(runId);
      },

      setTransportError(error) { set(s => ({ run: { ...s.run, transportError: error } })); },
      hideGhost(kind) { set(s => ({ ghostHidden: new Set([...s.ghostHidden, kind]) })); },
      clearNotice() { set({ notice: null }); },

      getAgentTarget() {
        const s = get();
        return s.doc ? { doc_id: s.doc.doc_id, revision: s.revision } : null;
      },

      async settle() {
        while (inflight.size) await Promise.allSettled([...inflight]);
      },
    };
  });
}

/** Store de la aplicación. Sobrevive al montaje y desmontaje de PipelineView (C-19). */
export const usePipelineStore = createPipelineStore();

/** Atajo fuera de React (handlers, atajos de teclado, QUO). */
export function pipelineStore(): PipelineState {
  return usePipelineStore.getState();
}

/** Inyecta la API real (11.5-41); por defecto el store usa el mock en memoria. */
export function setPipelineApi(api: PipelineApi): void {
  usePipelineStore.getState().setApi(api);
}

/** Destino que QUO debe capturar al enviar un mensaje (copia síncrona del documento abierto). */
export function getAgentTarget(): PipelineTurnTarget | null {
  return usePipelineStore.getState().getAgentTarget();
}
