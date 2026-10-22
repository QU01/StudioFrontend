"use client";

import { useEffect, useMemo, useRef } from "react";
import type { Node } from "@xyflow/react";
import { CircleHelp } from "lucide-react";
import { Notice } from "@/components/phy/ui";
import { MaturityBadge } from "@/components/pipeline/MaturityBadge";
import { ConfigPanel } from "@/components/pipeline/ConfigPanel";
import type { PipelineNodeData } from "@/components/pipeline/nodes/PipelineNode";
import type { NodeKind } from "@/components/pipeline/nodeTypes";
import { STAGE_COLORS, STAGE_ICONS } from "@/components/pipeline/stages";
import { DataTab, type DataTabRun } from "@/components/pipeline/sheet/DataTab";
import { HowItWorksTab, outputFacts } from "@/components/pipeline/sheet/HowItWorksTab";
import { Segmented } from "@/components/shell/Segmented";
import { translate, useLocale, useT } from "@/lib/i18n";
import { pickL10n, specOf } from "@/lib/pipeline/catalogText";
import type { GraphNode, NodeSchema, NodeSpec } from "@/lib/pipeline/contracts";
import { chrome } from "@/lib/ui/chrome";
import { usePipelineStore } from "@/stores/pipeline";

export type NodeSheetTab = "how" | "config" | "data";

/** Everything the sheet paints, resolved from the store (or handed in by the harness). */
export interface NodeSheetModel {
  mode: "node" | "preview";
  tab: NodeSheetTab;
  spec: NodeSpec;
  /** Present in node mode; absent in preview (the step is not on the canvas yet). */
  node?: GraphNode;
  focusField?: string;
  labels: Record<string, string>;
  run?: DataTabRun;
  schema?: NodeSchema;
}

export interface NodeSheetProps {
  onAddPreviewToCanvas: (kind: string) => void;
  onAskQuo: (text: string) => void;
  onRunUpToHere: (nodeId: string) => void;
  onViewRun: (runId: string) => void;
  onViewAllData: (runId: string, nodeId: string) => void;
  configPanelProps: Omit<React.ComponentProps<typeof ConfigPanel>, "node">;
  /** Inferred schema of the node's output, when the surface already has it (columns unknown until run otherwise). */
  schema?: NodeSchema;
  /** Opening a step's preview from the «suele ir antes/después» chips. */
  onOpenPreviewKind?: (kind: string) => void;
  onOpenTemplate?: (template: string) => void;
}

export interface NodeSheetViewProps extends NodeSheetProps {
  model: NodeSheetModel | null;
  onTabChange?: (tab: NodeSheetTab) => void;
}

function configNodeOf(model: NodeSheetModel): Node<PipelineNodeData> | null {
  if (!model.node) return null;
  const data: PipelineNodeData = {
    kind: model.node.kind as NodeKind,
    params: model.node.params,
    ...(model.node.label === undefined ? {} : { label: model.node.label }),
  };
  return { id: model.node.id, type: "pipeline", position: model.node.position, data };
}

/** R-8 · the 320 px sheet: header, tabs (Cómo funciona / Configurar / Datos) and the QUO footer. */
export function NodeSheetView({
  model, onTabChange, onAddPreviewToCanvas, onAskQuo, onRunUpToHere, onViewRun, onViewAllData,
  configPanelProps, schema, onOpenPreviewKind, onOpenTemplate,
}: NodeSheetViewProps) {
  const t = useT();
  const { locale } = useLocale();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const focusField = model?.focusField;
  useEffect(() => {
    if (!focusField || !panelRef.current) return;
    const target = panelRef.current.querySelector<HTMLElement>(`[name="${focusField}"], [data-field="${focusField}"]`);
    target?.focus();
  }, [focusField, model?.tab]);

  if (!model) {
    return (
      <aside aria-label={t("pipeline.sheet.aria")} className="flex h-full w-[320px] shrink-0 flex-col items-center justify-center gap-2 border-l p-12 text-center"
        style={{ background: chrome.aside, borderColor: "var(--border)" }}>
        <CircleHelp size={32} aria-hidden="true" className="text-[var(--ink-dim)]" />
        <span className="text-sm font-semibold text-[var(--ink-primary)]">{t("pipeline.sheet.emptyTitle")}</span>
        <span className="text-xs text-[var(--ink-muted)]">{t("pipeline.sheet.emptyBody")}</span>
      </aside>
    );
  }

  const { spec, node } = model;
  const Icon = STAGE_ICONS[spec.stage];
  const stageColor = STAGE_COLORS[spec.stage];
  const name = node?.label?.trim() || pickL10n(spec.label, locale);
  const facts = outputFacts(model.run?.entry?.outputPreview, schema ?? model.schema, locale);
  const askText = translate(locale, "pipeline.node.askQuoExplainMessage", { node: name });

  return (
    <aside aria-label={t("pipeline.sheet.aria")} className="flex h-full w-[320px] shrink-0 flex-col gap-4 overflow-y-auto border-l p-4"
      style={{ background: chrome.aside, borderColor: "var(--border)" }}>
      <header className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{ background: `color-mix(in srgb, ${stageColor} 14%, transparent)`, color: stageColor }}>
            <Icon size={20} />
          </span>
          <h2 className="m-0 min-w-0 flex-1 truncate text-base font-semibold text-[var(--ink-primary)]">{name}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs text-[var(--ink-muted)]" style={{ borderColor: "rgba(255,255,255,0.16)" }}>
            <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: stageColor }} />
            {t(`pipeline.stages.${spec.stage}`)}
          </span>
          <MaturityBadge maturity={spec.maturity} variant="pill" showStable />
          {node && <span className="text-xs text-[var(--ink-dim)]" style={{ fontFamily: "var(--quasar-font-mono)" }}>{node.id}</span>}
        </div>
      </header>

      {model.mode === "preview" ? (
        <div className="flex flex-col gap-2">
          <Notice tone="info"><span className="text-sm">{t("pipeline.sheet.previewNotice")}</span></Notice>
          <button type="button" onClick={() => onAddPreviewToCanvas(spec.kind)}
            className="inline-flex h-10 w-full items-center justify-center rounded-xl border px-4 text-sm font-semibold text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
            style={{ background: "var(--surface-3)", borderColor: "rgba(255,255,255,0.10)" }}>
            {t("pipeline.library.addToCanvas")}
          </button>
        </div>
      ) : (
        <Segmented ariaLabel={t("pipeline.sheet.tabsAria")} size={36} mode="tabs" value={model.tab}
          onChange={id => onTabChange?.(id as NodeSheetTab)}
          options={[
            { id: "how", label: t("pipeline.sheet.tabHow") },
            { id: "config", label: t("pipeline.sheet.tabConfig") },
            { id: "data", label: t("pipeline.sheet.tabData") },
          ]} />
      )}

      <div ref={panelRef} className="flex-1 shrink-0">
        {model.mode === "preview" || model.tab === "how" ? (
          <HowItWorksTab spec={spec} params={node?.params} facts={facts} labels={model.labels}
            onOpenPreview={onOpenPreviewKind} onOpenTemplate={onOpenTemplate} />
        ) : model.tab === "config" ? (
          <ConfigPanel node={configNodeOf(model)} {...configPanelProps} />
        ) : node ? (
          <DataTab nodeId={node.id} spec={spec} run={model.run} onRunUpToHere={onRunUpToHere}
            onViewRun={onViewRun} onViewAllData={onViewAllData} />
        ) : null}
      </div>

      <button type="button" onClick={() => onAskQuo(askText)}
        className="inline-flex h-10 w-full shrink-0 items-center justify-center rounded-xl border text-sm font-semibold text-[var(--cyan)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
        style={{ borderColor: "color-mix(in srgb, var(--cyan) 45%, transparent)", background: "transparent" }}>
        {t("pipeline.sheet.askQuo")}
      </button>
    </aside>
  );
}

/** Connected sheet: resolves the selected node (or the previewed kind) and the last persisted run. */
export function NodeSheet(props: NodeSheetProps) {
  const sheet = usePipelineStore(s => s.sheet);
  const graph = usePipelineStore(s => s.graph);
  const catalog = usePipelineStore(s => s.catalog.data);
  const selection = usePipelineStore(s => s.selection);
  const run = usePipelineStore(s => s.run);
  const openSheet = usePipelineStore(s => s.openSheet);
  const { locale } = useLocale();

  const labels = useMemo<Record<string, string>>(
    () => Object.fromEntries((catalog?.nodes ?? []).map(node => [node.kind, pickL10n(node.label, locale)])),
    [catalog, locale],
  );

  const selected = sheet?.mode === "node" ? graph.nodes.find(node => node.id === selection[0]) : undefined;
  const kind = sheet?.mode === "preview" ? sheet.kind : selected?.kind;
  const spec = kind ? specOf(catalog, kind) : undefined;

  const model: NodeSheetModel | null = sheet && spec ? {
    mode: sheet.mode,
    tab: sheet.tab,
    spec,
    ...(selected ? { node: selected } : {}),
    ...(sheet.focusField ? { focusField: sheet.focusField } : {}),
    labels,
    ...(selected && run.runId ? {
      run: {
        runId: run.runId,
        ...(run.manifest?.run_number === undefined ? {} : { runNumber: run.manifest.run_number }),
        ...(run.manifest?.started_at === undefined ? {} : { startedAt: run.manifest.started_at }),
        ...(run.nodes[selected.id] === undefined ? {} : { entry: run.nodes[selected.id] }),
        ...(run.metrics[selected.id] === undefined ? {} : { metrics: run.metrics[selected.id] }),
      },
    } : {}),
    ...(props.schema ? { schema: props.schema } : {}),
  } : null;

  return <NodeSheetView {...props} model={model}
    onTabChange={tab => { if (sheet) openSheet({ ...sheet, tab }); }} />;
}
