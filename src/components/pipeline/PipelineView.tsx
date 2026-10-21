"use client";

// @pipeline-ui-gate

import { useEffect, useRef, useState } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import { toast } from "sonner";
import { PublishModal } from "@/components/designers/PublishModal";
import { useT } from "@/lib/i18n";
import { fetchProfile } from "@/lib/api";
import type { PipelineApi } from "@/lib/pipeline/api";
import { createHttpPipelineApi, type HttpPipelineApi } from "@/lib/pipeline/http";
import { startIndexSync } from "@/lib/pipeline/indexSync";
import { importLegacy, listLegacyPipelines, type LegacyPipelineRow } from "@/lib/pipeline/legacy";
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

  useEffect(() => {
    const module = startPipelineModule({ onLegacy: setLegacy, onError: () => toast.error(t("pipeline.runPanel.backendDown")) });
    lifecycle.current = module;
    void module.ready.catch(() => toast.error(t("pipeline.runPanel.backendDown")));
    return () => { module.dispose(); lifecycle.current = null; };
  }, [t]);

  useEffect(() => {
    if (pending && activeView === "pipeline") void lifecycle.current?.consumePending();
  }, [pending, activeView]);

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
  };
  const previewNode = preview ? graph.nodes.find(node => node.id === preview.nodeId) : undefined;
  const selectedTab = doc ? tab : "templates";
  return <section className="relative flex h-full min-h-0 flex-col" data-pipeline-module data-active={activeView === "pipeline"}>
    <PipelinesHeader onOpenOther={() => usePipelineStore.getState().setTab("templates")} onAutoML={() => setAutoML(true)} onPublish={() => setPublish(true)} onFocusNode={nodeId => viewNode(nodeId)} />
    <div className="min-h-0 flex-1" data-pipeline-tab={selectedTab}>
      {selectedTab === "templates" && <PipelinesHome legacyItems={legacy.map(row => ({ remote_id: row.id, name: row.name, updated_at: row.updated_at ?? "" }))} onOpenLegacy={item => {
        const row = legacy.find(candidate => candidate.id === item.remote_id);
        if (row) void lifecycle.current?.openLegacy(row).then(() => setLegacy(rows => rows.filter(candidate => candidate.id !== row.id))).catch(() => toast.error(t("pipeline.gallery.mineError")));
      }} />}
      {selectedTab === "canvas" && <ReactFlowProvider><CanvasTab onOpenTemplates={() => usePipelineStore.getState().setTab("templates")} onViewAllData={(runId, nodeId) => setPreview({ runId, nodeId })} /></ReactFlowProvider>}
      {selectedTab === "runs" && <ReactFlowProvider><RunsTab canvas={<PipelineFlow mode={run.readOnlyRunId ? "readonly" : "run"} />} onViewOnCanvas={nodeId => viewNode(nodeId)} onFixAction={nodeId => viewNode(nodeId)} onAskQuo={text => { void sendPipelineMessage(text, () => undefined); }} /></ReactFlowProvider>}
      {selectedTab === "versions" && <VersionsTab />}
    </div>
    <ConflictDialog />
    <AutoMLPanel isOpen={autoML} onClose={() => setAutoML(false)} columnNames={columns} />
    <PublishModal isOpen={publish} onClose={() => setPublish(false)} />
    {preview && previewNode && <DataPreviewModal source={preview} api={api} nodeKind={previewNode.kind as NodeKind} nodeLabel={previewNode.label} result={{ status: "success" }} onClose={() => setPreview(null)} />}
  </section>;
}
