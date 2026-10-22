"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocale, useT, type Locale } from "@/lib/i18n";
import { pickL10n } from "@/lib/pipeline/catalogText";
import type { CatalogResponse, Graph, RunManifest } from "@/lib/pipeline/contracts";
import { isRunActive, runCounters, type RunState } from "@/lib/pipeline/runReducer";
import { chrome } from "@/lib/ui/chrome";
import { usePipelineStore } from "@/stores/pipeline";
import { RunLogDrawer, type RunLogLine, type RunProblem } from "./RunLogDrawer";
import { RunPanel, type RunPanelProps } from "./RunPanel";

export interface RunsTabProps {
  /** The canvas in run mode (the one 11.5-41 injects); this tab only frames it. */
  canvas: ReactNode;
  onViewOnCanvas: (nodeId: string) => void;
  onAskQuo: (text: string) => void;
  onFixAction: (nodeId: string, code: string) => void;
  /** Opens a node's content (chart, table, 3D…) from the run on screen. */
  onViewNode?: (nodeId: string) => void;
}

export interface RunsTabViewProps extends RunsTabProps {
  run: RunState;
  runs: readonly RunManifest[];
  labels: Readonly<Record<string, string>>;
  nowMs: number;
  startRun: RunPanelProps["startRun"];
  onSelectRun: (runId: string) => void;
  /** Selects the node on the canvas without opening its sheet: here the right panel is always the run. */
  onSelectNode: (nodeId: string) => void;
  onViewResult: (nodeId: string) => void;
  onBackToLatest: () => void;
  defaultDrawerCollapsed?: boolean;
}

const chip = "pointer-events-auto flex items-center gap-2 rounded-full border border-[var(--border)] px-3 py-1 text-xs text-[var(--ink-primary)]";
const chipBackground = `color-mix(in srgb, ${chrome.aside} 92%, transparent)`;

/** S8: canvas in run mode + floating chips + log drawer on the left, «Corrida #N» panel on the right. */
export function RunsTabView({ canvas, run, runs, labels, nowMs, startRun, onSelectRun, onSelectNode, onViewResult, onViewNode, onBackToLatest, onViewOnCanvas, onAskQuo, onFixAction, defaultDrawerCollapsed = false }: RunsTabViewProps) {
  const t = useT();
  const [collapsed, setCollapsed] = useState(defaultDrawerCollapsed);
  const manifest = run.manifest ?? runs.find(r => r.run_id === run.runId);
  const readOnly = run.readOnlyRunId !== undefined;
  const shown = readOnly ? runs.find(r => r.run_id === run.readOnlyRunId) ?? manifest : undefined;
  const nameOf = (id: string) => labels[id] ?? run.labels?.[id] ?? manifest?.nodes.find(n => n.node_id === id)?.label ?? id;
  const counters = runCounters(run);
  const locked = isRunActive(run);
  const logs: RunLogLine[] = run.logs.map(line => (line.label || !line.node_id ? line : { ...line, label: nameOf(line.node_id) }));
  const problems: RunProblem[] = Object.entries(run.nodes).flatMap(([nodeId, state]) => (state.error ? [{ nodeId, label: nameOf(nodeId), error: state.error }] : []));
  return (
    <div className="flex h-full min-h-0 w-full">
      <div className="flex min-w-0 flex-1 flex-col">
        <main aria-label={t("pipeline.canvas.ariaRunning")} className="relative min-h-0 flex-1">
          {canvas}
          <div className="pointer-events-none absolute left-4 top-4 flex flex-wrap items-center gap-2">
            {locked && <span className={chip} style={{ background: chipBackground }}>{t("pipeline.canvas.lockedChip")}</span>}
            {counters.branchesContinue && <span className={chip} role="status" style={{ background: chipBackground }}>{t("pipeline.canvas.branchesContinue")}</span>}
            {readOnly && (
              <span className={chip} style={{ background: chipBackground }}>
                {t("pipeline.canvas.readOnlyRun", { number: shown?.run_number ?? "—", version: shown ? shown.version ?? shown.base_version : "—" })}
                <button type="button" onClick={onBackToLatest} className="h-6 rounded-full border border-[var(--border)] px-2 text-xs text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-[var(--electric)]">{t("pipeline.canvas.backToLatest")}</button>
              </span>
            )}
          </div>
        </main>
        <RunLogDrawer logs={logs} problems={problems} collapsed={collapsed} onToggle={() => setCollapsed(value => !value)} onViewOnCanvas={onViewOnCanvas} />
      </div>
      <RunPanel run={run} runs={runs} labels={labels} nowMs={nowMs} startRun={startRun} onSelectRun={onSelectRun} onSelectNode={onSelectNode}
        onViewOnCanvas={onViewOnCanvas} onViewResult={onViewResult} onAskQuo={onAskQuo} onFixAction={onFixAction}
        {...(onViewNode ? { onViewNode } : {})} />
    </div>
  );
}

/** Display name of every graph node: its own label, else the catalogue name in the active language, else the kind. */
export function nodeLabels(graph: Graph, catalog: CatalogResponse | undefined, locale: Locale): Record<string, string> {
  const kinds = new Map((catalog?.nodes ?? []).map(spec => [spec.kind, spec]));
  return Object.fromEntries(graph.nodes.map(node => [node.id, node.label?.trim() || pickL10n(kinds.get(node.kind)?.label, locale) || node.kind]));
}

/** Connected tab: persisted runs come from the API, live state from the run store (reduceRunEvent). */
export function RunsTab(props: RunsTabProps) {
  const { locale } = useLocale();
  const run = usePipelineStore(s => s.run);
  const docId = usePipelineStore(s => s.doc?.doc_id);
  const graph = usePipelineStore(s => s.graph);
  const catalog = usePipelineStore(s => s.catalog.data);
  const api = usePipelineStore(s => s.api);
  const [runs, setRuns] = useState<RunManifest[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const active = isRunActive(run);

  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);

  // Persisted runs (D-217): reload when the document changes, a run starts or one reaches a terminal state.
  useEffect(() => {
    if (!docId) return;
    let cancelled = false;
    void api.listRuns(docId).then(list => { if (!cancelled) setRuns(list); }).catch(() => { if (!cancelled) setRuns([]); });
    return () => { cancelled = true; };
  }, [api, docId, run.runId, run.status]);

  // Entering the tab with nothing selected shows the latest persisted run (never an invented one).
  const latestId = runs[0]?.run_id;
  useEffect(() => {
    if (run.runId === undefined && latestId !== undefined) void usePipelineStore.getState().showRun(latestId);
  }, [run.runId, latestId]);

  const labels = useMemo(() => nodeLabels(graph, catalog, locale), [graph, catalog, locale]);

  const store = usePipelineStore.getState;
  return (
    <RunsTabView {...props} run={run} runs={runs} labels={labels} nowMs={nowMs}
      startRun={opts => store().startRun(opts)}
      onSelectRun={runId => { void store().showRun(runId); }}
      onSelectNode={nodeId => store().select([nodeId])}
      onViewResult={nodeId => { const s = store(); s.select([nodeId]); s.setTab("canvas"); s.openSheet({ mode: "node", tab: "data" }); }}
      onBackToLatest={() => { if (latestId) void store().showRun(latestId); }} />
  );
}
