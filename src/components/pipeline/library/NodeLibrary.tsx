"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { CircleAlert, PanelLeftClose, Search } from "lucide-react";
import { FitsAfterBlock } from "@/components/pipeline/library/FitsAfterBlock";
import { LibraryRail } from "@/components/pipeline/library/LibraryRail";
import { LibraryRow } from "@/components/pipeline/library/LibraryRow";
import { MaturityLegend } from "@/components/pipeline/library/MaturityLegend";
import { STAGE_COLORS, STAGE_ORDER } from "@/components/pipeline/stages";
import { labelStyle } from "@/components/phy/ui";
import { useLocale, useT } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n";
import { pickL10n, specOf } from "@/lib/pipeline/catalogText";
import { autoWirePlan, compatiblePort } from "@/lib/pipeline/compat";
import type { CatalogResponse, Graph, GraphOp, NodeSpec, Position, Stage } from "@/lib/pipeline/contracts";
import { edgeIdFor } from "@/lib/pipeline/graphAdapter";
import { COLUMN_GAP, NODE_CARD_WIDTH, ROW_GAP, nodeCardHeight } from "@/lib/pipeline/layout";
import { newOpId } from "@/lib/pipeline/undo";
import { chrome } from "@/lib/ui/chrome";
import { isPipelineLocked, usePipelineStore, type CatalogState, type PipelineState, type UserOpsOutcome } from "@/stores/pipeline";

// ---------------------------------------------------------------- pure logic (no DOM)

/** D-230: no accents, no case. */
export function normalizeSearch(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

export type StageFilter = "all" | Stage;

/**
 * Catalogue nodes that match `query` (every word, in name, short description, long description, why, stage
 * name and category of the active language) and the stage chip. The catalogue order is kept.
 */
export function filterNodes(nodes: readonly NodeSpec[], query: string, stage: StageFilter, locale: Locale, translate: (path: string) => string): NodeSpec[] {
  const words = normalizeSearch(query).split(/\s+/).filter(Boolean);
  return nodes.filter(spec => {
    if (stage !== "all" && spec.stage !== stage) return false;
    if (words.length === 0) return true;
    const haystack = normalizeSearch([
      pickL10n(spec.label, locale), pickL10n(spec.summary, locale), pickL10n(spec.description, locale), pickL10n(spec.why, locale),
      translate(`pipeline.stages.${spec.stage}`), spec.category,
    ].join(" "));
    return words.every(word => haystack.includes(word));
  });
}

/** T-11.5-14-02: a dropped payload is only a kind if the catalogue has it; anything else is ignored. */
export function resolveDroppedKind(raw: string | null | undefined, catalog: CatalogResponse | undefined): string | null {
  if (!raw || !catalog) return null;
  const spec = catalog.nodes.find(n => n.kind === raw);
  return spec ? spec.kind : null;
}

const hasValue = (value: unknown) => !(value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0));

export interface AddPlan { ops: GraphOp[]; nodeId: string; position: Position; needsConfig: boolean }
export interface AddPlanOptions {
  /** The node (and output) the new one hangs from; it is placed to its right and wired. */
  anchor?: { nodeId: string; port?: string };
  /** Explicit point (a drop on the canvas); wins over any automatic placement. */
  position?: Position;
  newId?: () => string;
}

function uniqueId(kind: string, graph: Graph, make?: () => string): string {
  for (;;) {
    const id = make ? make() : `${kind}_${Math.random().toString(36).slice(2, 8)}`;
    if (!graph.nodes.some(n => n.id === id)) return id;
    if (make) return `${id}_${graph.nodes.length}`;
  }
}

/** First free spot at `(x, y)` or below it: slides down past any card it would cover. */
function freeSpot(x: number, y: number, spec: NodeSpec, graph: Graph, catalog: CatalogResponse): Position {
  const height = nodeCardHeight(spec);
  let top = y;
  for (let guard = 0; guard < 200; guard++) {
    const hit = graph.nodes.find(n => {
      const nHeight = nodeCardHeight(specOf(catalog, n.kind));
      return Math.abs(n.position.x - x) < NODE_CARD_WIDTH && top < n.position.y + nHeight && n.position.y < top + height;
    });
    if (!hit) break;
    top = hit.position.y + nodeCardHeight(specOf(catalog, hit.kind)) + ROW_GAP;
  }
  return { x, y: top };
}

/**
 * The ops for adding `spec` as ONE batch: `add_node` first, then every connection `autoWirePlan` decides.
 * Anchored: 48 px to the right of the anchor, dragged output wired first. Loose: to the right of the
 * rightmost card (or the top-left margin on an empty canvas). Parameters start with the catalogue defaults.
 */
export function planAddNode(spec: NodeSpec, catalog: CatalogResponse, graph: Graph, opts: AddPlanOptions = {}): AddPlan {
  const nodeId = uniqueId(spec.kind, graph, opts.newId);
  const anchorNode = opts.anchor ? graph.nodes.find(n => n.id === opts.anchor?.nodeId) : undefined;
  let position: Position;
  if (opts.position) position = { ...opts.position };
  else if (anchorNode) position = freeSpot(anchorNode.position.x + NODE_CARD_WIDTH + COLUMN_GAP, anchorNode.position.y, spec, graph, catalog);
  else if (graph.nodes.length === 0) position = { x: COLUMN_GAP, y: COLUMN_GAP };
  else {
    const rightmost = graph.nodes.reduce((best, n) => (n.position.x > best.position.x ? n : best));
    position = freeSpot(rightmost.position.x + NODE_CARD_WIDTH + COLUMN_GAP, rightmost.position.y, spec, graph, catalog);
  }
  const params: Record<string, unknown> = {};
  for (const param of spec.params) if (hasValue(param.default)) params[param.name] = structuredClone(param.default);
  const ops: GraphOp[] = [{ op: "add_node", op_id: newOpId("add"), node: { id: nodeId, kind: spec.kind, params, position } }];
  if (anchorNode && opts.anchor) {
    let port = opts.anchor.port;
    if (port === undefined) {
      const anchorSpec = specOf(catalog, anchorNode.kind);
      port = anchorSpec?.outputs.find(out => compatiblePort(spec, out.type, "input"))?.name;
    }
    for (const wire of autoWirePlan(spec, catalog, graph, { nodeId: anchorNode.id, ...(port !== undefined ? { port } : {}) })) {
      ops.push({
        op: "connect", op_id: newOpId("wire"),
        edge: { id: edgeIdFor({ source: wire.source, sourceHandle: wire.sourceHandle, target: nodeId, targetHandle: wire.targetHandle }), source: wire.source, sourceHandle: wire.sourceHandle, target: nodeId, targetHandle: wire.targetHandle },
      });
    }
  }
  const needsConfig = spec.params.some(p => p.required && !hasValue(params[p.name]));
  return { ops, nodeId, position, needsConfig };
}

/** What `performAdd` needs from the store: lets tests spy on `applyUserOps`. */
export type AddHost = Pick<PipelineState, "catalog" | "graph" | "applyUserOps" | "select" | "openSheet">;
export interface AddResult { plan: AddPlan; outcome: UserOpsOutcome }

/**
 * Adds a catalogue node with a single `applyUserOps` call (one undo entry for node plus connections), then
 * selects it and opens the sheet on «Configurar» when a required field is empty, «Cómo funciona» otherwise.
 * Returns null for a kind the catalogue does not have: nothing is sent.
 */
export async function performAdd(host: AddHost, kind: string, opts: AddPlanOptions & { label: string }): Promise<AddResult | null> {
  const catalog = host.catalog.data;
  const spec = catalog ? specOf(catalog, kind) : undefined;
  if (!catalog || !spec) return null;
  const plan = planAddNode(spec, catalog, host.graph, opts);
  const outcome = await host.applyUserOps(plan.ops, opts.label);
  if (outcome.applied) {
    host.select([plan.nodeId]);
    host.openSheet({ mode: "node", tab: plan.needsConfig ? "config" : "how" });
  }
  return { plan, outcome };
}

// ---------------------------------------------------------------- view

export interface NodeLibraryViewProps {
  catalog: CatalogState;
  graph: Graph;
  selection: readonly string[];
  /** A run is in progress: rows are aria-disabled (C-11). */
  locked: boolean;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onRetry: () => void;
  onAskQuo: (query: string) => void;
  onOpenPicker?: () => void;
  onAdd: (kind: string) => void;
  onAddConnected: (kind: string, anchorNodeId: string, viaOutput: string) => void;
  onOpenSheet: (kind: string) => void;
  /** Initial UI state, for the uncontrolled search, chip and open row (and for tests). */
  defaultQuery?: string;
  defaultStage?: StageFilter;
  defaultOpenId?: string | null;
}

const SKELETONS = 6;
const SLASH_MARK = "\u0001";
const chipStages = STAGE_ORDER.filter(stage => stage !== "advanced");

/** S2 · the guided «Añadir paso» library. Pure view over catalogue, graph and selection. */
export function NodeLibraryView({
  catalog, graph, selection, locked, collapsed, onToggleCollapsed, onRetry, onAskQuo, onOpenPicker, onAdd, onAddConnected, onOpenSheet,
  defaultQuery = "", defaultStage = "all", defaultOpenId = null,
}: NodeLibraryViewProps) {
  const t = useT();
  const { locale } = useLocale();
  const searchId = useId();
  const [query, setQuery] = useState(defaultQuery);
  const [stage, setStage] = useState<StageFilter>(defaultStage);
  const [openId, setOpenId] = useState<string | null>(defaultOpenId);
  const toggle = useCallback((id: string) => setOpenId(current => (current === id ? null : id)), []);

  const rail = (className?: string) => <LibraryRail onExpand={onToggleCollapsed} onAddStep={onOpenPicker ?? (() => undefined)} className={className} />;
  if (collapsed) return rail();

  const loading = catalog.status === "idle" || catalog.status === "loading";
  const nodes = catalog.status === "ready" && catalog.data ? catalog.data : null;
  const matches = nodes ? filterNodes(nodes.nodes, query, stage, locale, key => t(key)) : [];
  const [hintBefore, hintAfter] = t("pipeline.library.slashHint", { key: SLASH_MARK }).split(SLASH_MARK);
  const selectedNodeId = selection.length === 1 ? selection[0] : null;

  return (
    <>
      <aside aria-label={t("pipeline.library.aria")}
        className="flex w-[280px] shrink-0 flex-col border-r border-[var(--border)] max-[1279px]:hidden"
        style={{ background: chrome.aside }}>
        <header className="flex flex-col gap-3 p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 flex-col gap-1">
              <h2 className="m-0 text-base font-semibold text-[var(--ink-primary)]">{t("pipeline.library.title")}</h2>
              <p className="m-0 text-xs text-[var(--ink-dim)]">
                {hintBefore}
                <kbd className="rounded border px-1 font-mono text-xs text-[var(--ink-muted)]" style={{ borderColor: "rgba(255,255,255,0.16)" }}>{"/"}</kbd>
                {hintAfter}
              </p>
            </div>
            <button type="button" aria-label={t("pipeline.library.collapse")} title={t("pipeline.library.collapse")} onClick={onToggleCollapsed}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] text-[var(--ink-muted)] hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]">
              <PanelLeftClose size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="relative">
            <label htmlFor={searchId} className="sr-only">{t("pipeline.library.searchLabel")}</label>
            <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-3 text-[var(--ink-dim)]" />
            <input id={searchId} type="search" value={query} onChange={event => setQuery(event.target.value)} autoComplete="off"
              placeholder={t("pipeline.library.searchPlaceholder")}
              className="h-10 w-full rounded-xl border border-[var(--border)] pl-9 pr-3 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-dim)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
              style={{ background: chrome.composer }} />
          </div>
          <div role="group" aria-label={t("pipeline.library.filterAria")} className="flex flex-wrap gap-2">
            {(["all", ...chipStages] as StageFilter[]).map(id => {
              const active = stage === id;
              return (
                <button key={id} type="button" aria-pressed={active} onClick={() => setStage(id)}
                  className="inline-flex h-8 items-center gap-1 rounded-full border px-3 text-xs focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
                  style={{
                    background: active ? "var(--surface-2)" : "transparent", borderColor: active ? "rgba(255,255,255,0.16)" : "var(--border)",
                    color: active ? "var(--ink-primary)" : "var(--ink-muted)",
                  }}>
                  {id !== "all" && <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: STAGE_COLORS[id] }} />}
                  {t(`pipeline.stages.${id}`)}
                </button>
              );
            })}
          </div>
        </header>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4" aria-busy={loading}>
          {loading && Array.from({ length: SKELETONS }, (_, index) => (
            <div key={index} data-skeleton="true" aria-hidden="true" className="h-[52px] shrink-0 animate-pulse rounded-xl bg-[var(--surface-2)]" />
          ))}
          {catalog.status === "error" && (
            <div role="alert" className="flex flex-col gap-2 rounded-xl border p-3" style={{ background: chrome.pill.err.bg, borderColor: chrome.pill.err.border }}>
              <p className="m-0 flex items-center gap-2 text-sm font-semibold" style={{ color: chrome.pill.err.text }}>
                <CircleAlert size={16} aria-hidden="true" />
                {t("pipeline.library.loadError")}
              </p>
              <p className="m-0 text-xs text-[var(--ink-muted)]">{t("pipeline.library.loadErrorHint")}</p>
              <button type="button" onClick={onRetry}
                className="inline-flex h-8 items-center self-start rounded-lg border px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
                style={{ background: "var(--surface-3)", borderColor: "rgba(255,255,255,0.10)", color: "var(--ink-primary)" }}>{t("pipeline.library.retry")}</button>
            </div>
          )}
          {nodes && (
            <>
              <FitsAfterBlock catalog={nodes} graph={graph} selectedNodeId={selectedNodeId} expandedId={openId} onToggle={toggle}
                onAdd={onAdd} onAddConnected={onAddConnected} onOpenSheet={onOpenSheet} disabled={locked} />
              {matches.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-12 text-center text-sm text-[var(--ink-muted)]">
                  {stage === "all" ? (
                    <>
                      <p className="m-0">{t("pipeline.library.noResults")}</p>
                      <button type="button" onClick={() => onAskQuo(query)}
                        className="text-xs text-[var(--electric-bright)] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]">{t("pipeline.library.askQuoLink")}</button>
                    </>
                  ) : (
                    <>
                      <p className="m-0">{t("pipeline.library.noResultsStage", { stage: t(`pipeline.stages.${stage}`) })}</p>
                      <button type="button" onClick={() => setStage("all")}
                        className="text-xs text-[var(--electric-bright)] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]">{t("pipeline.library.allStages")}</button>
                    </>
                  )}
                </div>
              ) : (
                STAGE_ORDER.map(group => {
                  const inGroup = matches.filter(spec => spec.stage === group);
                  if (inGroup.length === 0) return null;
                  return (
                    <section key={group} data-stage-group={group} className="flex flex-col gap-2">
                      <h3 className="m-0 flex items-center gap-2" style={labelStyle}>
                        <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: STAGE_COLORS[group] }} />
                        {t(`pipeline.stages.${group}`)}
                        <span className="font-mono">{inGroup.length}</span>
                      </h3>
                      <div className="flex flex-col gap-2">
                        {inGroup.map(spec => {
                          const id = `group:${spec.kind}`;
                          return <LibraryRow key={id} spec={spec} expanded={openId === id} disabled={locked}
                            onToggle={() => toggle(id)} onAdd={() => onAdd(spec.kind)} onOpenSheet={() => onOpenSheet(spec.kind)} />;
                        })}
                      </div>
                    </section>
                  );
                })
              )}
            </>
          )}
        </div>

        <footer className="border-t border-[var(--border)] p-3">
          <MaturityLegend />
        </footer>
      </aside>
      {rail("hidden max-[1279px]:flex")}
    </>
  );
}

// ---------------------------------------------------------------- connected component

export interface NodeLibraryProps {
  /** Notified after a node was added loose (`position` is where it landed). The ops are already applied. */
  onAddToCanvas?: (kind: string, position?: Position) => void;
  /** Notified after a node was added connected to `anchorNodeId`. */
  onAddConnected?: (kind: string, anchorNodeId: string) => void;
  /** Writes the search into the canvas composer (S2 empty state). */
  onAskQuo: (query: string) => void;
  /** Opens the add-step picker (S5) from the collapsed rail. */
  onOpenPicker?: () => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

/** S2 connected to the pipeline store: catalogue, open graph, selection and the run lock come from there. */
export function NodeLibrary({ onAddToCanvas, onAddConnected, onAskQuo, onOpenPicker, collapsed, onToggleCollapsed }: NodeLibraryProps) {
  const t = useT();
  const { locale } = useLocale();
  const catalog = usePipelineStore(s => s.catalog);
  const graph = usePipelineStore(s => s.graph);
  const selection = usePipelineStore(s => s.selection);
  const locked = usePipelineStore(isPipelineLocked);
  const loadCatalog = usePipelineStore(s => s.loadCatalog);
  useEffect(() => { if (catalog.status === "idle") void loadCatalog(); }, [catalog.status, loadCatalog]);

  const label = useCallback((kind: string) => {
    const spec = specOf(usePipelineStore.getState().catalog.data, kind);
    return `${t("pipeline.library.addStep")}: ${spec ? pickL10n(spec.label, locale) : kind}`;
  }, [t, locale]);

  const add = useCallback(async (kind: string) => {
    const result = await performAdd(usePipelineStore.getState(), kind, { label: label(kind) });
    if (result?.outcome.applied) onAddToCanvas?.(kind, result.plan.position);
  }, [label, onAddToCanvas]);

  const addConnected = useCallback(async (kind: string, anchorNodeId: string, viaOutput: string) => {
    const result = await performAdd(usePipelineStore.getState(), kind, { label: label(kind), anchor: { nodeId: anchorNodeId, port: viaOutput } });
    if (result?.outcome.applied) onAddConnected?.(kind, anchorNodeId);
  }, [label, onAddConnected]);

  const openSheet = useCallback((kind: string) => usePipelineStore.getState().openSheet({ mode: "preview", kind, tab: "how" }), []);
  const retry = useCallback(() => { void usePipelineStore.getState().loadCatalog(); }, []);

  return (
    <NodeLibraryView catalog={catalog} graph={graph} selection={selection} locked={locked} collapsed={collapsed}
      onToggleCollapsed={onToggleCollapsed} onRetry={retry} onAskQuo={onAskQuo} onOpenPicker={onOpenPicker}
      onAdd={kind => { void add(kind); }} onAddConnected={(kind, anchor, via) => { void addConnected(kind, anchor, via); }} onOpenSheet={openSheet} />
  );
}
