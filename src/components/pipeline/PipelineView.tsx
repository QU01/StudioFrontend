"use client";

// @pipeline-ui-gate

import { useEffect, useRef, useState } from "react";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { toast } from "sonner";
import { PublishModal } from "@/components/designers/PublishModal";
import { useT } from "@/lib/i18n";
import { fetchProfile } from "@/lib/api";
import type { PipelineApi } from "@/lib/pipeline/api";
import { createHttpPipelineApi, type HttpPipelineApi } from "@/lib/pipeline/http";
import { startIndexSync } from "@/lib/pipeline/indexSync";
import { importLegacy, listLegacyPipelines, type LegacyPipelineRow } from "@/lib/pipeline/legacy";
import { resolveShortcut, type ShortcutEvent, type ShortcutFocus } from "@/lib/pipeline/shortcuts";
import { mergeIssues, validateGraph } from "@/lib/pipeline/validation";
import { setPipelineApi, usePipelineStore } from "@/stores/pipeline";
import { AutoMLPanel } from "./AutoMLPanel";
import { DataPreviewModal, type DataPreviewSource } from "./DataPreviewModal";
import { CanvasTab } from "./canvas/CanvasTab";
import { PipelineFlow } from "./canvas/PipelineFlow";
import { ConflictDialog } from "./dialogs/ConflictDialog";
import { PipelinesHeader } from "./header/PipelinesHeader";
import { PipelinesHome } from "./home/PipelinesHome";
import { sendPipelineMessage } from "./quo/PipelineQuoComposer";
import { RunsTab } from "./run/RunsTab";
import { VersionsTab } from "./versions/VersionsTab";
import type { NodeKind } from "./nodeTypes";

type PipelineStore = typeof usePipelineStore;
export interface PipelineModuleOptions {
  /** A mock may be installed before mounting; production always creates the HTTP adapter. */
  api?: PipelineApi;
  store?: PipelineStore;
  createApi?: () => PipelineApi;
  installApi?: (api: PipelineApi) => void;
  startSync?: (api: HttpPipelineApi) => () => void;
  listLegacy?: typeof listLegacyPipelines;
  importLegacy?: typeof importLegacy;
  onLegacy?: (rows: LegacyPipelineRow[]) => void;
  onError?: (error: unknown) => void;
}

let httpApi: HttpPipelineApi | undefined;
const productionApi = () => httpApi ??= createHttpPipelineApi();

/** The mounted module and its harness use this same lifecycle. Switching tabs never reopens a draft. */
export function startPipelineModule(options: PipelineModuleOptions = {}) {
  const store = options.store ?? usePipelineStore;
  const api = options.api ?? (options.createApi ?? productionApi)();
  const pending = store.getState().pendingOpen;
  if (store.getState().api !== api) {
    (options.installApi ?? (store === usePipelineStore ? setPipelineApi : store.getState().setApi))(api);
    if (store.getState().api !== api) store.getState().setApi(api);
    if (pending) store.getState().requestOpen(pending.tab, pending.docId);
  } else if (options.installApi) options.installApi(api);
  let disposed = false;
  const reportError = (error: unknown) => { if (!disposed) options.onError?.(error); };
  const stopSync = options.startSync
    ? options.startSync(api as HttpPipelineApi)
    : "getIndexOutbox" in api ? startIndexSync(api as HttpPipelineApi) : () => {};
  // Before adoption the store has no channel. Afterwards its own subscription applies patches.
  const stopDocuments = api.subscribeDocuments(event => {
    if (!disposed && !store.getState().doc) store.getState().applyDocEvent(event);
  });
  let opening: Promise<void> = Promise.resolve();
  const consumePending = () => {
    opening = opening.then(async () => {
      if (disposed) return;
      const request = store.getState().consumePendingOpen();
      if (!request) return;
      if (request.docId && request.docId !== store.getState().doc?.doc_id) await store.getState().openDocument(request.docId);
      if (!disposed) store.getState().setTab(request.tab);
    }).catch(reportError);
    return opening;
  };
  const ready = (async () => {
    await Promise.all([
      store.getState().loadCatalog(),
      (options.listLegacy ?? listLegacyPipelines)().then(rows => { if (!disposed) options.onLegacy?.(rows); }).catch(reportError),
    ]);
    if (disposed) return;
    if (store.getState().pendingOpen) await consumePending();
    else {
      const document = await store.getState().openDocument();
      if (!disposed && !document) store.getState().setTab("templates");
    }
  })();
  return {
    ready,
    consumePending,
    async openLegacy(row: LegacyPipelineRow) {
      const document = await (options.importLegacy ?? importLegacy)(api, row);
      if (disposed) return;
      await store.getState().openDocument(document.doc_id);
      if (!disposed) store.getState().setTab("canvas");
    },
    dispose() { disposed = true; stopDocuments(); stopSync(); },
  };
}

export interface PipelineViewProps { activeView?: string }

/** Kept inside the flow provider; framing waits for the newly mounted canvas viewport. */
function FocusPipelineNode({ request }: { request: { nodeId: string; serial: number } | null }) {
  const { fitView, viewportInitialized } = useReactFlow();
  useEffect(() => {
    if (request && viewportInitialized) void fitView({ nodes: [{ id: request.nodeId }], duration: 300, padding: 0.4 });
  }, [request, viewportInitialized, fitView]);
  return null;
}

/** Shared by the header and module shortcuts, including the server's 422 after local validation. */
export function createPipelineActions(store: PipelineStore, openProblems: () => void, onError: (error: unknown) => void = () => {}) {
  const actions = {
    undo: () => store.getState().performUndo(),
    redo: () => store.getState().performRedo(),
    save: () => store.getState().saveVersion(),
    async run() {
      await store.getState().settle();
      const state = store.getState();
      if (!state.doc) return;
      const client = state.catalog.data ? validateGraph(state.graph, state.catalog.data) : state.issues.client;
      state.setIssues({ client });
      if (mergeIssues(client, state.issues.server).length) { openProblems(); return; }
      try {
        if ((await state.startRun()).kind === "invalid") openProblems();
      } catch (error) { onError(error); }
    },
    async runTo(nodeId: string) {
      try {
        if ((await store.getState().startRun({ target_node_id: nodeId })).kind === "invalid") openProblems();
      } catch (error) { onError(error); }
    },
  };
  return actions;
}

export function pipelineShortcutFocus(element: Element | null): ShortcutFocus {
  if (element?.closest('[data-action="message"], [data-pipeline-composer]')) return "composer";
  return element?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]') ? "text" : "canvas";
}

/** Returns true only for global module actions; the canvas owns add/delete/duplicate/escape. */
export function handlePipelineShortcut(event: ShortcutEvent & { defaultPrevented?: boolean; preventDefault(): void }, focus: ShortcutFocus, actions: ReturnType<typeof createPipelineActions>, active = true): boolean {
  if (!active || event.defaultPrevented) return false;
  const action = resolveShortcut(event, focus);
  if (action !== "undo" && action !== "redo" && action !== "save" && action !== "run") return false;
  event.preventDefault();
  void actions[action]();
  return true;
}

/** Client feedback is immediate; server validation coalesces each burst and ignores stale responses. */
export function startPipelineValidation(store: PipelineStore = usePipelineStore, onError: (error: unknown) => void = () => {}) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  let disposed = false;
  const schedule = () => {
    const token = ++generation;
    clearTimeout(timer);
    const state = store.getState();
    const { graph, api, doc } = state;
    state.setIssues({ client: state.catalog.data ? validateGraph(graph, state.catalog.data) : [], server: [] });
    if (!doc) return;
    timer = setTimeout(() => {
      void api.validate(graph).then(server => {
        if (!disposed && token === generation && store.getState().doc?.doc_id === doc.doc_id && store.getState().graph === graph && store.getState().api === api) store.getState().setIssues({ server });
      }).catch(error => { if (!disposed && token === generation) onError(error); });
    }, 200);
  };
  const unsubscribe = store.subscribe((next, previous) => {
    if (next.graph !== previous.graph || next.doc?.doc_id !== previous.doc?.doc_id || next.catalog.data !== previous.catalog.data || next.api !== previous.api) schedule();
  });
  schedule();
  return () => { disposed = true; generation++; clearTimeout(timer); unsubscribe(); };
}

/** PIPELINES is composition over one shared document, used equally by the canvas and agent patches. */
export function PipelineView({ activeView = "pipeline" }: PipelineViewProps) {
  const t = useT();
  const doc = usePipelineStore(s => s.doc);
  const tab = usePipelineStore(s => s.tab);
  const graph = usePipelineStore(s => s.graph);
  const run = usePipelineStore(s => s.run);
  const pending = usePipelineStore(s => s.pendingOpen);
  const api = usePipelineStore(s => s.api);
  const notice = usePipelineStore(s => s.notice);
  const lifecycle = useRef<ReturnType<typeof startPipelineModule> | null>(null);
  const [legacy, setLegacy] = useState<LegacyPipelineRow[]>([]);
  const [autoML, setAutoML] = useState(false);
  const [publish, setPublish] = useState(false);
  const [columns, setColumns] = useState<string[]>([]);
  const [preview, setPreview] = useState<DataPreviewSource | null>(null);
  const [problemsRequest, setProblemsRequest] = useState(0);
  const [latestRunId, setLatestRunId] = useState<string | undefined>();
  const [focusRequest, setFocusRequest] = useState<{ nodeId: string; serial: number } | null>(null);

  useEffect(() => {
    const module = startPipelineModule({ onLegacy: setLegacy, onError: () => toast.error(t("pipeline.errors.backendDown")) });
    lifecycle.current = module;
    void module.ready.catch(() => toast.error(t("pipeline.errors.backendDown")));
    return () => { module.dispose(); lifecycle.current = null; };
  }, [t]);

  useEffect(() => {
    if (pending && activeView === "pipeline") void lifecycle.current?.consumePending();
  }, [pending, activeView]);

  useEffect(() => startPipelineValidation(usePipelineStore, () => toast.error(t("pipeline.errors.backendDown"))), [api, t]);

  const actions = createPipelineActions(usePipelineStore, () => setProblemsRequest(value => value + 1), error => {
    toast.error(t(error && typeof error === "object" && "code" in error && error.code === "session_expired" ? "pipeline.errors.sessionExpired" : "pipeline.errors.backendDown"));
  });
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      handlePipelineShortcut(event, pipelineShortcutFocus(document.activeElement), actions, activeView === "pipeline");
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });

  useEffect(() => {
    let alive = true;
    setLatestRunId(undefined);
    if (doc) void api.listRuns(doc.doc_id).then(runs => { if (alive) setLatestRunId(runs[0]?.run_id); }).catch(() => {});
    return () => { alive = false; };
  }, [api, doc?.doc_id, run.runId, run.status]);

  useEffect(() => {
    if (!notice) return;
    toast.info(t(notice.key, notice.vars));
    usePipelineStore.getState().clearNotice();
  }, [notice, t]);

  useEffect(() => {
    if (!autoML) return;
    let alive = true;
    void fetchProfile().then(profile => { if (alive) setColumns(profile.columns.map(column => column.name)); }).catch(() => { if (alive) setColumns([]); });
    return () => { alive = false; };
  }, [autoML]);

  const viewNode = (nodeId: string, tab: "config" | "data" = "config") => {
    const store = usePipelineStore.getState();
    store.setTab("canvas"); store.select([nodeId]); store.openSheet({ mode: "node", tab });
    setFocusRequest(previous => ({ nodeId, serial: (previous?.serial ?? 0) + 1 }));
  };
  /** «Ver …» of a node in the runs tab: its content in the run on screen (the latest one or a past one). */
  const viewNodeContent = (nodeId: string) => {
    if (run.runId) setPreview({ runId: run.runId, nodeId });
  };
  const previewNode = preview ? graph.nodes.find(node => node.id === preview.nodeId) : undefined;
  const selectedTab = doc ? tab : "templates";
  return <section className="relative flex h-full min-h-0 flex-col" data-pipeline-module data-active={activeView === "pipeline"}>
    <PipelinesHeader onSave={() => { void actions.save(); }} onRun={() => { void actions.run(); }} problemsRequest={problemsRequest} onOpenOther={() => usePipelineStore.getState().setTab("templates")} onAutoML={() => setAutoML(true)} onPublish={() => setPublish(true)} onFocusNode={nodeId => {
      usePipelineStore.getState().setTab("canvas");
      setFocusRequest(previous => ({ nodeId, serial: (previous?.serial ?? 0) + 1 }));
    }} />
    <div className={selectedTab === "templates" ? "min-h-0 flex-1 overflow-y-auto" : "min-h-0 flex-1"} data-pipeline-tab={selectedTab}>
      {selectedTab === "templates" && <PipelinesHome legacyItems={legacy.map(row => ({ remote_id: row.id, name: row.name, updated_at: row.updated_at ?? "" }))} onOpenLegacy={item => {
        const row = legacy.find(candidate => candidate.id === item.remote_id);
        if (row) void lifecycle.current?.openLegacy(row).then(() => setLegacy(rows => rows.filter(candidate => candidate.id !== row.id))).catch(() => toast.error(t("pipeline.gallery.mineError")));
      }} />}
      {selectedTab === "canvas" && <ReactFlowProvider><CanvasTab onOpenTemplates={() => usePipelineStore.getState().setTab("templates")} onRunUpToHere={nodeId => { void actions.runTo(nodeId); }} onViewAllData={(runId, nodeId) => setPreview({ runId, nodeId })} /><FocusPipelineNode request={focusRequest} /></ReactFlowProvider>}
      {selectedTab === "runs" && <ReactFlowProvider><RunsTab canvas={<PipelineFlow mode={run.readOnlyRunId ? "readonly" : "run"} onViewNode={viewNodeContent} />} onViewNode={viewNodeContent} onViewOnCanvas={nodeId => viewNode(nodeId)} onFixAction={nodeId => viewNode(nodeId)} onAskQuo={text => { void sendPipelineMessage(text, () => undefined); }} /></ReactFlowProvider>}
      {selectedTab === "versions" && <VersionsTab />}
    </div>
    <ConflictDialog />
    <AutoMLPanel isOpen={autoML} onClose={() => setAutoML(false)} columnNames={columns} />
    <PublishModal isOpen={publish} onClose={() => setPublish(false)} runId={latestRunId ?? run.runId} />
    {preview && previewNode && <DataPreviewModal source={preview} api={api} nodeKind={previewNode.kind as NodeKind} nodeLabel={previewNode.label} result={{ status: "success" }} onClose={() => setPreview(null)} />}
  </section>;
}
