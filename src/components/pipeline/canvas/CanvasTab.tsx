"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { NodeLibrary, performAdd, resolveDroppedKind, type AddHost } from "@/components/pipeline/library/NodeLibrary";
import { NODE_KIND_DRAG_TYPE } from "@/components/pipeline/library/LibraryRow";
import { PipelineFlow, keepSameIds, type AddStepRequest, type FlowMode } from "@/components/pipeline/canvas/PipelineFlow";
import { GhostSuggestion } from "@/components/pipeline/canvas/GhostSuggestion";
import { CanvasEmptyState } from "@/components/pipeline/canvas/CanvasEmptyState";
import { TypeLegend } from "@/components/pipeline/canvas/TypeLegend";
import { AddStepPicker, type PickerSource } from "@/components/pipeline/connect/AddStepPicker";
import { DeleteNodePopover } from "@/components/pipeline/dialogs/DeleteNodePopover";
import { NodeSheet } from "@/components/pipeline/sheet/NodeSheet";
import { PipelineQuoComposer, sendPipelineMessage } from "@/components/pipeline/quo/PipelineQuoComposer";
import { QuoTurnBanner } from "@/components/pipeline/quo/QuoTurnBanner";
import { useLocale, useT } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n";
import { pickL10n, specOf } from "@/lib/pipeline/catalogText";
import { descendantsOf } from "@/lib/pipeline/compat";
import type { CatalogResponse, Graph, GraphOp, Position } from "@/lib/pipeline/contracts";
import { inputSchemaOf } from "@/lib/pipeline/inputSchema";
import { resolveShortcut, type ShortcutAction, type ShortcutEvent, type ShortcutFocus } from "@/lib/pipeline/shortcuts";
import { newOpId } from "@/lib/pipeline/undo";
import { isPipelineLocked, usePipelineStore, type PipelineState, type UserOpsOutcome } from "@/stores/pipeline";

/** The sheet and callback harness share the canvas parameter-edit adapter. */
export function createParamsChangeHandler(applyUserOps: PipelineState["applyUserOps"], label: string) {
  return (nodeId: string, params: Record<string, unknown>): Promise<UserOpsOutcome> =>
    applyUserOps([{ op: "set_params", op_id: newOpId("params"), node_id: nodeId, params, replace: true }], label);
}

/** C-11: editing locks while a run is active; an old run is shown read-only. */
export function deriveFlowMode(state: Pick<PipelineState, "run" | "doc">): FlowMode {
  if (state.run.readOnlyRunId) return "readonly";
  return isPipelineLocked(state) ? "run" : "edit";
}

export interface CanvasKeyFocus { inComposer: boolean; inText: boolean }

/** S1 map over the canvas: the focus owner decides whether the key belongs to the surface or to a field. */
export function resolveCanvasShortcut(event: ShortcutEvent, focus: CanvasKeyFocus): ShortcutAction | null {
  const owner: ShortcutFocus = focus.inComposer ? "composer" : focus.inText ? "text" : "canvas";
  return resolveShortcut(event, owner);
}

/** Ctrl+D: the node is copied 24 px down-right with its parameters and NO connections (S3). */
export function duplicateNodeOps(graph: Graph, nodeId: string): GraphOp[] {
  const source = graph.nodes.find(node => node.id === nodeId);
  if (!source) return [];
  return [{
    op: "add_node",
    op_id: newOpId("add"),
    node: {
      id: newOpId("node"), kind: source.kind, params: structuredClone(source.params),
      position: { x: source.position.x + 24, y: source.position.y + 24 },
    },
  }];
}

/** Supr: one `remove_node` per selected node, in one batch (one undo entry). Unknown ids send nothing. */
export function removeNodeOps(graph: Graph, ids: readonly string[]): GraphOp[] {
  return ids
    .filter(id => graph.nodes.some(node => node.id === id))
    .map(id => ({ op: "remove_node" as const, op_id: newOpId("remove"), node_id: id }));
}

export interface DeleteTargets { names: string[]; edgeCount: number }

/** What S12 names: the nodes about to go and the connections that go with them. */
export function deleteTargets(graph: Graph, catalog: CatalogResponse | undefined, ids: readonly string[], locale: Locale): DeleteTargets {
  const selected = new Set(ids);
  const names = graph.nodes.filter(node => selected.has(node.id)).map(node => {
    const spec = specOf(catalog, node.kind);
    return node.label?.trim() || (spec ? pickL10n(spec.label, locale) : node.kind);
  });
  const edgeCount = graph.edges.filter(edge => selected.has(edge.source) || selected.has(edge.target)).length;
  return { names, edgeCount };
}

/** A drop from the library: the payload is a kind only if the catalogue knows it (T-11.5-14-02). */
export function handleLibraryDrop(host: AddHost, raw: string | null | undefined, position: Position, label: string) {
  const kind = resolveDroppedKind(raw, host.catalog.data);
  if (!kind) return Promise.resolve(null);
  return performAdd(host, kind, { label, position });
}

export interface SelectionReporter {
  schedule(ids: readonly string[]): void;
  cancel(): void;
}

/** `reportSelection` with a 300 ms debounce: only the last selection of a burst reaches the backend. */
export function createSelectionReporter(report: (ids: string[]) => void, delay = 300): SelectionReporter {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: string[] = [];
  return {
    schedule(ids) {
      pending = [...ids];
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; report(pending); }, delay);
    },
    cancel() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}

export interface CanvasTabProps {
  /** Opens the Plantillas tab (the empty state's second way in). */
  onOpenTemplates?: () => void;
  /** Starts a run that stops at the node; the owner reports invalid graphs and failed requests. */
  onRunUpToHere: (nodeId: string) => void;
  /** Data of a node of the run, from the sheet's Datos tab. */
  onViewAllData: (runId: string, nodeId: string) => void;
  onPublish?: () => void;
}

const CENTERED_PICKER = 720;

/**
 * S4 — the Lienzo tab: library · canvas · sheet, with QUO's composer anchored at the bottom. Every surface
 * edits the ONE shared graph (D-219): React Flow is a controlled view and the keyboard, the drag from the
 * library and the sheet's parameters all go through `applyUserOps`.
 */
export function CanvasTab({ onOpenTemplates, onRunUpToHere, onViewAllData }: CanvasTabProps) {
  const t = useT();
  const { locale } = useLocale();
  const graph = usePipelineStore(s => s.graph);
  const catalog = usePipelineStore(s => s.catalog.data);
  const selection = usePipelineStore(s => s.selection);
  const sheet = usePipelineStore(s => s.sheet);
  const run = usePipelineStore(s => s.run);
  const schema = usePipelineStore(s => s.schema);
  const doc = usePipelineStore(s => s.doc);
  const applyUserOps = usePipelineStore(s => s.applyUserOps);
  const openSheet = usePipelineStore(s => s.openSheet);
  const showRun = usePipelineStore(s => s.showRun);
  const setTab = usePipelineStore(s => s.setTab);
  const refreshSchema = usePipelineStore(s => s.refreshSchema);

  const mode = deriveFlowMode({ run, doc });
  const locked = mode !== "edit";

  const [collapsed, setCollapsed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [picker, setPicker] = useState<{ source?: PickerSource; position: Position } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTargets | null>(null);
  const [selectedEdges, setSelectedEdges] = useState<string[]>([]);
  const updateSelectedEdges = useCallback((ids: string[]) => setSelectedEdges(current => keepSameIds(current, ids)), []);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLDivElement | null>(null);

  const reporter = useMemo(() => createSelectionReporter(ids => {
    const state = usePipelineStore.getState();
    if (state.doc) void state.api.reportSelection(state.doc.doc_id, ids).catch(() => undefined);
  }), []);

  /** Selection is reported with the debounce, and the sheet follows it (S6). */
  const selectNodes = useCallback((ids: readonly string[]) => {
    usePipelineStore.setState({ selection: [...ids] });
    reporter.schedule(ids);
  }, [reporter]);

  useEffect(() => {
    if (selection.length === 1 && sheet?.mode !== "node") openSheet({ mode: "node", tab: "how" });
    else if (selection.length === 0 && sheet?.mode === "node") openSheet(null);
  }, [selection, sheet, openSheet]);

  const askQuo = useCallback((text: string) => { void sendPipelineMessage(text, () => undefined); }, []);

  const centerPicker = useCallback((): Position => {
    const rect = containerRef.current?.getBoundingClientRect();
    const width = typeof window === "undefined" ? 1440 : window.innerWidth;
    const left = rect?.left ?? 0;
    return { x: Math.max(8, (width - CENTERED_PICKER) / 2 - left), y: 96 };
  }, []);

  const openFreePicker = useCallback(() => setPicker({ position: centerPicker() }), [centerPicker]);

  const requestAddStep = useCallback((request: AddStepRequest) => {
    const rect = containerRef.current?.getBoundingClientRect();
    const position = request.screen && rect
      ? { x: Math.max(8, request.screen.x - rect.left), y: Math.max(8, request.screen.y - rect.top) }
      : centerPicker();
    const source = request.nodeId && request.port && request.type
      ? { nodeId: request.nodeId, port: request.port, type: request.type }
      : undefined;
    setPicker(source ? { source, position } : { position });
  }, [centerPicker]);

  const duplicate = useCallback((nodeId: string) => {
    const ops = duplicateNodeOps(graph, nodeId);
    if (ops.length === 0) return;
    void (async () => {
      await applyUserOps(ops, t("pipeline.node.duplicate"));
      const first = ops[0] as Extract<GraphOp, { op: "add_node" }>;
      selectNodes([first.node.id]);
    })();
  }, [graph, applyUserOps, selectNodes, t]);

  const requestDelete = useCallback(() => {
    if (locked) return;
    if (selection.length > 0) {
      setDeleteTarget(deleteTargets(graph, catalog, selection, locale));
      return;
    }
    const ids = selectedEdges.filter(id => graph.edges.some(edge => edge.id === id));
    if (ids.length === 0) return;
    void applyUserOps(ids.map(id => ({ op: "disconnect" as const, op_id: newOpId("disconnect"), edge_id: id })), t("pipeline.canvas.deleteEdge"));
    setSelectedEdges([]);
  }, [locked, selection, selectedEdges, graph, catalog, locale, applyUserOps, t]);

  const confirmDelete = useCallback(() => {
    const ids = [...selection];
    setDeleteTarget(null);
    const ops = removeNodeOps(graph, ids);
    if (ops.length === 0) return;
    void (async () => {
      await applyUserOps(ops, t("pipeline.node.delete"));
      selectNodes([]);
    })();
  }, [selection, graph, applyUserOps, selectNodes, t]);

  const onKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    const focus: CanvasKeyFocus = {
      inComposer: Boolean(target && composerRef.current?.contains(target)),
      inText: Boolean(target?.closest?.("input, textarea, select, [contenteditable='true']")),
    };
    const action = resolveCanvasShortcut(event, focus);
    if (!action) return;
    if (action === "addStep") {
      if (locked) return;
      event.preventDefault();
      openFreePicker();
    } else if (action === "delete") {
      if (locked) return;
      event.preventDefault();
      requestDelete();
    } else if (action === "duplicate") {
      if (locked || selection.length !== 1) return;
      event.preventDefault();
      duplicate(selection[0]);
    } else if (action === "escape" && picker) {
      event.preventDefault();
      setPicker(null);
    }
  }, [locked, openFreePicker, requestDelete, duplicate, selection, picker]);

  const onDragStartCapture = useCallback(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1440) setDragging(true);
  }, []);

  const onDrop = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const rect = containerRef.current?.getBoundingClientRect();
    const raw = event.dataTransfer.getData(NODE_KIND_DRAG_TYPE);
    if (!raw) return;
    const position = rect
      ? { x: Math.max(0, event.clientX - rect.left), y: Math.max(0, event.clientY - rect.top) }
      : { x: 0, y: 0 };
    void handleLibraryDrop(usePipelineStore.getState(), raw, position, t("pipeline.library.addStep"));
  }, [t]);

  const selectedNode = selection.length === 1 ? graph.nodes.find(node => node.id === selection[0]) : undefined;
  const selectedSpec = catalog && selectedNode ? specOf(catalog, selectedNode.kind) : undefined;

  const configOpen = sheet?.mode === "node" && sheet.tab === "config";
  useEffect(() => {
    if (configOpen) void refreshSchema();
  }, [configOpen, selectedNode?.id, graph, doc?.doc_id, refreshSchema]);

  const inputSchema = useMemo(
    () => (selectedNode ? inputSchemaOf(graph, selectedNode.id, schema[selectedNode.id], run.nodes) : undefined),
    [graph, selectedNode, schema, run.nodes],
  );

  const nodeSheet = useMemo(() => ({
    onAddPreviewToCanvas: (kind: string) => {
      void (async () => {
        await performAdd(usePipelineStore.getState(), kind, { label: t("pipeline.library.addStep") });
        openSheet(null);
      })();
    },
    onAskQuo: askQuo,
    onRunUpToHere,
    onViewRun: (runId: string) => { void showRun(runId); setTab("runs"); },
    onViewAllData,
    onOpenPreviewKind: (kind: string) => openSheet({ mode: "preview", kind, tab: "how" }),
    ...(onOpenTemplates ? { onOpenTemplate: onOpenTemplates } : {}),
    configPanelProps: {
      columnNames: [],
      numericColumns: [],
      datasetInfo: null,
      onParamsChange: createParamsChangeHandler(applyUserOps, t("pipeline.sheet.tabConfig")),
      ...(selectedSpec && sheet?.mode !== "preview" ? { spec: selectedSpec } : {}),
      ...(sheet?.focusField ? { focusField: sheet.focusField } : {}),
      running: locked,
      ...(selectedNode ? { dependentsCount: descendantsOf(graph, selectedNode.id).size } : {}),
      ...(inputSchema ? { schema: inputSchema } : {}),
      ...(selectedNode ? { onRunUpToHere: () => onRunUpToHere(selectedNode.id) } : {}),
    },
  }), [askQuo, onRunUpToHere, showRun, setTab, onViewAllData, onOpenTemplates, applyUserOps, selectedSpec, sheet, locked, selectedNode, graph, inputSchema, openSheet, t]);

  const empty = graph.nodes.length === 0;
  const shownRunId = run.runId;
  const viewNodeContent = useCallback((nodeId: string) => {
    if (shownRunId) onViewAllData(shownRunId, nodeId);
  }, [shownRunId, onViewAllData]);

  return (
    <div ref={containerRef} data-canvas-tab className="flex h-full min-h-0 w-full"
      onKeyDown={onKeyDown}
      onDragStartCapture={onDragStartCapture}
      onDragEndCapture={() => setDragging(false)}
      onDragOver={event => event.preventDefault()}
      onDrop={onDrop}>
      <NodeLibrary collapsed={collapsed || dragging} onToggleCollapsed={() => setCollapsed(value => !value)}
        onAskQuo={askQuo} onOpenPicker={openFreePicker} />

      <main aria-label={t("pipeline.canvas.aria")} className="relative flex min-h-0 min-w-0 flex-1 flex-col" style={{ background: "var(--surface-1)" }}>
        <div className="relative min-h-0 flex-1">
          <PipelineFlow mode={mode} onSelect={selectNodes} onRequestAddStep={requestAddStep} onAskQuo={askQuo}
            onDuplicateNode={duplicate} onDeleteNodes={requestDelete} onOpenHowItWorks={() => { if (selectedNode) openSheet({ mode: "node", tab: "how" }); }}
            onEdgeSelectionChange={updateSelectedEdges} onViewNode={viewNodeContent}>
            <GhostSuggestion />
          </PipelineFlow>

          {empty && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center [&>*]:pointer-events-auto">
              <CanvasEmptyState onAddFirst={openFreePicker} />
            </div>
          )}

          {picker && (
            <AddStepPicker open source={picker.source} position={picker.position} onClose={() => setPicker(null)}
              onAdded={nodeId => selectNodes([nodeId])} onAskQuo={askQuo} />
          )}
        </div>

        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex flex-col items-center px-4">
          <div className="pointer-events-auto max-w-full self-start"><TypeLegend /></div>
          <div ref={composerRef} className="pointer-events-auto w-full">
            <QuoTurnBanner />
            <PipelineQuoComposer />
          </div>
        </div>

        <DeleteNodePopover names={deleteTarget?.names ?? []} edgeCount={deleteTarget?.edgeCount ?? 0}
          open={deleteTarget !== null} onConfirm={confirmDelete} onCancel={() => setDeleteTarget(null)}
          anchor={containerRef.current} />
      </main>

      <NodeSheet {...nodeSheet} />
    </div>
  );
}
