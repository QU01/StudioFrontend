"use client";

import { useEffect, useState } from "react";
import { MaturityBadge } from "@/components/pipeline/MaturityBadge";
import { STAGE_COLORS } from "@/components/pipeline/stages";
import { IO_PORT_COLORS } from "@/components/pipeline/nodeTypes";
import { labelStyle } from "@/components/phy/ui";
import { translate, useLocale, useT } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n";
import type { PipelineApi } from "@/lib/pipeline/api";
import { pickL10n, specOf } from "@/lib/pipeline/catalogText";
import { autoWirePlan } from "@/lib/pipeline/compat";
import type { CatalogResponse, Graph, NodeSpec, PortSpec, PortType, Position } from "@/lib/pipeline/contracts";
import { chrome } from "@/lib/ui/chrome";
import { usePipelineStore } from "@/stores/pipeline";

/** A backend-computed preview of a node over the active dataset (AG-1). */
export interface NodePreview { before: string; after: string }

/** What the example block shows and, above all, what it is allowed to claim. */
export interface PreviewExample { label: "illustrative" | "yourData"; before: string; after: string }

const hasValue = (value: unknown) => !(value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0));

/** T-11.5-17-01: «con tus datos» only when the backend computed the example; otherwise the fixed catalogue example. */
export function resolveExample(spec: NodeSpec, preview: NodePreview | null | undefined, locale: Locale): PreviewExample | null {
  if (preview && preview.before.trim() !== "" && preview.after.trim() !== "") {
    return { label: "yourData", before: preview.before, after: preview.after };
  }
  if (!spec.example) return null;
  return { label: "illustrative", before: pickL10n(spec.example.before, locale), after: pickL10n(spec.example.after, locale) };
}

/**
 * The auto-wire note of the preview: what `autoWirePlan` will connect on its own when the node is added from
 * `source`, and which required fields the user will still have to choose. Plain strings, rendered as text.
 */
export function wireNotes(spec: NodeSpec, catalog: CatalogResponse, graph: Graph, source: { nodeId: string; port: string } | undefined, locale: Locale): string[] {
  const notes: string[] = [];
  if (source && graph.nodes.some(n => n.id === source.nodeId)) {
    const primary = autoWirePlan(spec, catalog, graph, { nodeId: source.nodeId, port: source.port }).find(wire => wire.primary);
    if (primary) {
      const sourceNode = graph.nodes.find(n => n.id === primary.source);
      const sourceSpec = sourceNode ? specOf(catalog, sourceNode.kind) : undefined;
      const inputType = spec.inputs.find(port => port.name === primary.targetHandle)?.type ?? "Any";
      const outputType = sourceSpec?.outputs.find(port => port.name === primary.sourceHandle)?.type ?? "Any";
      notes.push(translate(locale, "pipeline.connect.previewWire", {
        input: translate(locale, `pipeline.portTypes.${inputType}`),
        output: translate(locale, `pipeline.portTypes.${outputType}`),
        node: sourceNode?.label?.trim() || (sourceSpec ? pickL10n(sourceSpec.label, locale) : primary.source),
      }));
    }
  }
  const missing = spec.params.find(param => param.required && !hasValue(param.default));
  if (missing) notes.push(translate(locale, "pipeline.connect.previewChoose", { field: pickL10n(missing.label, locale) }));
  return notes;
}

/** Calls `api.previewNode` only when the adapter implements it; a failure or a null answer falls back to the catalogue. */
export function useNodePreview(api: PipelineApi, spec: NodeSpec | undefined, params: Record<string, unknown> | undefined): NodePreview | null {
  const [preview, setPreview] = useState<NodePreview | null>(null);
  const key = JSON.stringify(params ?? {});
  const kind = spec?.kind ?? "";
  useEffect(() => {
    setPreview(null);
    if (!spec || typeof api.previewNode !== "function") return;
    const payload = JSON.parse(key) as Record<string, unknown>;
    let live = true;
    api.previewNode(kind, payload).then(result => { if (live) setPreview(result); }).catch(() => { if (live) setPreview(null); });
    return () => { live = false; };
  }, [api, kind, key, spec]);
  return preview;
}

function PortWell({ title, ports }: { title: string; ports: PortSpec[] }) {
  const t = useT();
  const { locale } = useLocale();
  if (ports.length === 0) {
    return (
      <div className="flex flex-col gap-1 rounded-xl border p-3" style={{ background: chrome.composer, borderColor: chrome.composerLine }}>
        <span style={labelStyle}>{title}</span>
        <span className="text-xs text-[var(--ink-muted)]">{t("pipeline.sheet.nothingIn")}</span>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1 rounded-xl border p-3" style={{ background: chrome.composer, borderColor: chrome.composerLine }}>
      <span style={labelStyle}>{title}</span>
      {ports.map(port => (
        <span key={port.name} className="flex items-center gap-2" title={pickL10n(port.description, locale)}>
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: IO_PORT_COLORS[port.type] }} />
          <span className="truncate text-xs font-semibold text-[var(--ink-primary)]">{t(`pipeline.portTypes.${port.type}`)}</span>
        </span>
      ))}
    </div>
  );
}

export interface StepPreviewViewProps {
  spec: NodeSpec;
  /** Already resolved (backend or catalogue): the block never invents a claim. */
  example: PreviewExample | null;
  /** Localised auto-wire notes from `wireNotes`. */
  wire?: string[];
}

/** S5 · the preview column: chips, what it does, ENTRA/SALE, auto-wire note and the before/after example. */
export function StepPreviewView({ spec, example, wire = [] }: StepPreviewViewProps) {
  const t = useT();
  const { locale } = useLocale();
  const demo = spec.maturity === "demo";
  return (
    <section aria-live="polite"
      className="flex w-full max-w-[376px] flex-col gap-4" style={{ background: chrome.aside, padding: 24 }}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs text-[var(--ink-muted)]" style={{ borderColor: "rgba(255,255,255,0.16)" }}>
          <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: STAGE_COLORS[spec.stage] }} />
          {t(`pipeline.stages.${spec.stage}`)}
        </span>
        <MaturityBadge maturity={spec.maturity} variant="pill" showStable />
      </div>
      <h3 className="m-0 text-base font-semibold text-[var(--ink-primary)]">{pickL10n(spec.label, locale)}</h3>
      <p className="m-0 text-sm text-[var(--ink-muted)]">{pickL10n(spec.description, locale)}</p>
      <div className="flex flex-col gap-2">
        <PortWell title={t("pipeline.sheet.enters")} ports={spec.inputs} />
        <PortWell title={t("pipeline.sheet.exits")} ports={spec.outputs} />
      </div>
      {wire.length > 0 && (
        <div className="flex flex-col gap-1 rounded-xl border p-3"
          style={{ background: "color-mix(in srgb, var(--cyan) 7%, transparent)", borderColor: "color-mix(in srgb, var(--cyan) 22%, transparent)" }}>
          {wire.map(note => <p key={note} className="m-0 text-xs text-[var(--ink-primary)]">{note}</p>)}
        </div>
      )}
      {demo && (
        <div className="rounded-xl border p-3 text-xs" style={{ background: chrome.pill.warn.bg, borderColor: chrome.pill.warn.border, color: chrome.pill.warn.text }}>
          {t("pipeline.maturity.demoHint")}
        </div>
      )}
      {example && (
        <div className="flex flex-col gap-2 rounded-xl border p-3" style={{ background: "var(--surface-1)", borderColor: "var(--border)" }}>
          <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>
            {example.label === "yourData" ? t("pipeline.connect.exampleYourData") : t("pipeline.connect.exampleIllustrative")}
          </span>
          <span style={labelStyle}>{t("pipeline.connect.before")}</span>
          <pre className="m-0 whitespace-pre-wrap font-mono text-xs text-[var(--ink-primary)]">{example.before}</pre>
          <span style={labelStyle}>{t("pipeline.connect.after")}</span>
          <pre className="m-0 whitespace-pre-wrap font-mono text-xs text-[var(--ink-primary)]">{example.after}</pre>
        </div>
      )}
    </section>
  );
}

export interface StepPreviewProps {
  spec: NodeSpec;
  /** The node and output the user dragged from, for the auto-wire note. */
  source?: { nodeId: string; port: string; type: PortType } | undefined;
  params?: Record<string, unknown> | undefined;
  /** Where the example sits, kept for the surface that composes the preview (S5 picker). */
  position?: Position;
}

/** Connected preview: resolves the backend example (if any) and the auto-wire note from the open graph. */
export function StepPreview({ spec, source, params }: StepPreviewProps) {
  const { locale } = useLocale();
  const api = usePipelineStore(s => s.api);
  const catalog = usePipelineStore(s => s.catalog.data);
  const graph = usePipelineStore(s => s.graph);
  const preview = useNodePreview(api, spec, params);
  const example = resolveExample(spec, preview, locale);
  const wire = catalog ? wireNotes(spec, catalog, graph, source, locale) : [];
  return <StepPreviewView spec={spec} example={example} wire={wire} />;
}
