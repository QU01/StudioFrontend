"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";
import type { AddHost } from "@/components/pipeline/library/NodeLibrary";
import { IO_PORT_COLORS } from "@/components/pipeline/nodeTypes";
import { useLocale, useT, translate } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n";
import { pickL10n, specOf } from "@/lib/pipeline/catalogText";
import { explainIncompatible, type IncompatibleExplanation } from "@/lib/pipeline/compat";
import type { CatalogResponse, Graph, GraphOp, NodeSpec, PortType, Position } from "@/lib/pipeline/contracts";
import { edgeIdFor } from "@/lib/pipeline/graphAdapter";
import { planAddNode } from "@/components/pipeline/library/NodeLibrary";
import { newOpId } from "@/lib/pipeline/undo";
import { chrome } from "@/lib/ui/chrome";
import { usePipelineStore, type UserOpsOutcome } from "@/stores/pipeline";

export interface IncompatibleTarget { nodeId: string; port: string }
export interface IncompatibleSource { nodeId: string; port: string }
export interface MessageSegment { text: string; type?: PortType }

const DISMISS_MS = 8000;
const MARKERS = { target: "\u0001", expected: "\u0002", source: "\u0003", actual: "\u0004", hint: "\u0005" } as const;

/** The body sentence split so the two port types can keep their colour: plain text, never HTML. */
export function incompatibleSegments(explanation: IncompatibleExplanation, targetSpec: NodeSpec, sourceSpec: NodeSpec, locale: Locale): MessageSegment[] {
  const template = translate(locale, "pipeline.connect.incompatibleBody", {
    target: MARKERS.target, expected: MARKERS.expected, source: MARKERS.source, actual: MARKERS.actual, hint: MARKERS.hint,
  });
  const pieces: Record<string, MessageSegment> = {
    [MARKERS.target]: { text: pickL10n(targetSpec.label, locale) },
    [MARKERS.expected]: { text: translate(locale, `pipeline.portTypes.${explanation.expected}`), type: explanation.expected },
    [MARKERS.source]: { text: pickL10n(sourceSpec.label, locale) },
    [MARKERS.actual]: { text: translate(locale, `pipeline.portTypes.${explanation.actual}`), type: explanation.actual },
    [MARKERS.hint]: { text: translate(locale, `pipeline.portTypeHints.${explanation.actual}`) },
  };
  return template.split(/([\u0001-\u0005])/).filter(part => part !== "").map(part => pieces[part] ?? { text: part });
}

/** Where the connection could go instead: a free port of the graph or a catalogue node, named for the user. */
export function alternativeLabel(explanation: IncompatibleExplanation, catalog: CatalogResponse, graph: Graph, locale: Locale): string | null {
  const alternative = explanation.alternative;
  if (!alternative) return null;
  if (alternative.nodeId) {
    const node = graph.nodes.find(candidate => candidate.id === alternative.nodeId);
    const spec = node ? specOf(catalog, node.kind) : undefined;
    return node?.label?.trim() || (spec ? pickL10n(spec.label, locale) : alternative.nodeId);
  }
  const spec = alternative.kind ? specOf(catalog, alternative.kind) : undefined;
  return spec ? pickL10n(spec.label, locale) : null;
}

export interface IncompatibilityPlan {
  targetSpec: NodeSpec;
  sourceSpec: NodeSpec;
  explanation: IncompatibleExplanation;
  segments: MessageSegment[];
  alternativeLabel: string | null;
}

/** Everything the alert needs, or null when the nodes/specs are not in the open graph and catalogue. */
export function planIncompatibility(catalog: CatalogResponse, graph: Graph, target: IncompatibleTarget, source: IncompatibleSource, locale: Locale = "es"): IncompatibilityPlan | null {
  const targetNode = graph.nodes.find(node => node.id === target.nodeId);
  const sourceNode = graph.nodes.find(node => node.id === source.nodeId);
  if (!targetNode || !sourceNode) return null;
  const targetSpec = specOf(catalog, targetNode.kind);
  const sourceSpec = specOf(catalog, sourceNode.kind);
  if (!targetSpec || !sourceSpec) return null;
  const explanation = explainIncompatible({
    targetSpec, targetPort: target.port, sourceSpec, sourcePort: source.port,
    targetNodeId: target.nodeId, sourceNodeId: source.nodeId,
  }, catalog, graph);
  return {
    targetSpec, sourceSpec, explanation,
    segments: incompatibleSegments(explanation, targetSpec, sourceSpec, locale),
    alternativeLabel: alternativeLabel(explanation, catalog, graph, locale),
  };
}

export interface AlternativePlan { ops: GraphOp[]; targetNodeId?: string; targetKind?: string; port: string }

/**
 * The operations of «Conectar a «alternativa»»: connect to a free port of the open graph, or add the catalogue
 * node first and wire it. It never includes the refused connection.
 */
export function planAlternativeOps(catalog: CatalogResponse, graph: Graph, explanation: IncompatibleExplanation, source: IncompatibleSource, position?: Position): AlternativePlan | null {
  const alternative = explanation.alternative;
  if (!alternative) return null;
  if (alternative.nodeId) {
    const edge = {
      id: edgeIdFor({ source: source.nodeId, sourceHandle: source.port, target: alternative.nodeId, targetHandle: alternative.port }),
      source: source.nodeId, sourceHandle: source.port, target: alternative.nodeId, targetHandle: alternative.port,
    };
    return { ops: [{ op: "connect", op_id: newOpId("connect"), edge }], targetNodeId: alternative.nodeId, port: alternative.port };
  }
  const spec = alternative.kind ? specOf(catalog, alternative.kind) : undefined;
  if (!spec) return null;
  const plan = planAddNode(spec, catalog, graph, { anchor: { nodeId: source.nodeId, port: source.port }, ...(position ? { position } : {}) });
  return { ops: plan.ops, targetNodeId: plan.nodeId, targetKind: spec.kind, port: alternative.port };
}

/** One `applyUserOps` call for the alternative, then selects whatever it connected to. */
export async function performAlternative(host: AddHost, explanation: IncompatibleExplanation, source: IncompatibleSource, opts: { label: string; position?: Position }): Promise<{ plan: AlternativePlan; outcome: UserOpsOutcome } | null> {
  const catalog = host.catalog.data;
  if (!catalog) return null;
  const plan = planAlternativeOps(catalog, host.graph, explanation, source, opts.position);
  if (!plan) return null;
  const outcome = await host.applyUserOps(plan.ops, opts.label);
  if (outcome.applied && plan.targetNodeId) host.select([plan.targetNodeId]);
  return { plan, outcome };
}

/** Replacing keeps the new connection and retires the occupied edge in the same op. */
export function buildReplaceConnect(connection: { source: string; sourceHandle: string; target: string; targetHandle: string }, replaceEdgeId: string): GraphOp {
  return { op: "connect", op_id: newOpId("connect"), edge: { id: edgeIdFor(connection), ...connection }, replace_edge_id: replaceEdgeId };
}

function useDismiss(onClose: () => void, ref: RefObject<HTMLDivElement | null>, enabled = true) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = useCallback(() => {
    if (timer.current !== null) { clearTimeout(timer.current); timer.current = null; }
  }, []);
  const start = useCallback(() => {
    stop();
    timer.current = setTimeout(onClose, DISMISS_MS);
  }, [stop, onClose]);
  useEffect(() => {
    if (!enabled) return;
    start();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    const onDown = (event: PointerEvent) => {
      if (ref.current && event.target instanceof Node && !ref.current.contains(event.target)) onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      stop();
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [enabled, onClose, ref, start, stop]);
  return { pause: stop, resume: start };
}

export interface IncompatibleConnectionAlertViewProps {
  segments: MessageSegment[];
  alternativeLabel: string | null;
  onConnectAlternative: () => void;
  onAskQuo: () => void;
  onClose: () => void;
  position?: Position;
}

/** S5 · «Estas piezas no encajan»: 480 px at most, error-bordered card, next to the target node. */
export function IncompatibleConnectionAlertView({ segments, alternativeLabel, onConnectAlternative, onAskQuo, onClose, position }: IncompatibleConnectionAlertViewProps) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const { pause, resume } = useDismiss(onClose, ref);
  return (
    <div ref={ref} role="alert" data-alert="incompatible"
      onFocusCapture={pause}
      onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) resume(); }}
      style={{
        position: position ? "absolute" : "relative", ...(position ? { left: position.x, top: position.y } : {}),
        maxWidth: 480, padding: 16, borderRadius: 14, background: "var(--surface-2)",
        border: `1px solid ${chrome.pill.err.border}`, boxShadow: chrome.composerShadow,
      }}>
      <p className="m-0 text-sm font-semibold" style={{ color: chrome.pill.err.text }}>{t("pipeline.connect.incompatibleTitle")}</p>
      <p className="m-0 mt-2 text-sm text-[var(--ink-muted)]">
        {segments.map((segment, index) => segment.type
          ? <span key={index} className="font-semibold" style={{ color: IO_PORT_COLORS[segment.type] }}>{segment.text}</span>
          : <span key={index}>{segment.text}</span>)}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {alternativeLabel && (
          <button type="button" onClick={onConnectAlternative}
            className="inline-flex h-8 items-center justify-center rounded-lg border px-3 text-sm font-semibold text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
            style={{ background: "var(--surface-3)", borderColor: "rgba(255,255,255,0.10)" }}>
            {t("pipeline.connect.connectTo", { alternative: alternativeLabel })}
          </button>
        )}
        <button type="button" onClick={onAskQuo}
          className="inline-flex h-8 items-center rounded-lg px-2 text-xs text-[var(--cyan)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]">
          {t("pipeline.connect.askWhy")}
        </button>
      </div>
    </div>
  );
}

export interface IncompatibleConnectionAlertProps {
  target: IncompatibleTarget;
  source: IncompatibleSource;
  onConnectAlternative: () => void;
  onAskQuo: (text: string) => void;
  onClose: () => void;
  position?: Position;
}

/** Connected alert over the open pipeline; the surface supplies the alternative callback (11.5-37). */
export function IncompatibleConnectionAlert({ target, source, onConnectAlternative, onAskQuo, onClose, position }: IncompatibleConnectionAlertProps) {
  const { locale } = useLocale();
  const catalog = usePipelineStore(s => s.catalog.data);
  const graph = usePipelineStore(s => s.graph);
  const plan = catalog ? planIncompatibility(catalog, graph, target, source, locale) : null;
  if (!plan) return null;
  const message = plan.segments.map(segment => segment.text).join("");
  return (
    <IncompatibleConnectionAlertView segments={plan.segments} alternativeLabel={plan.alternativeLabel}
      onConnectAlternative={onConnectAlternative} onAskQuo={() => onAskQuo(message)} onClose={onClose} position={position} />
  );
}

export interface CycleNoticeProps { onClose?: () => void; position?: Position }

/** «Esta conexión crearía un ciclo.» — a warning band, never the dropped connection. */
export function CycleNotice({ onClose, position }: CycleNoticeProps) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => onClose?.(), [onClose]);
  useDismiss(close, ref);
  return (
    <div ref={ref} role="status"
      className="text-xs"
      style={{
        position: position ? "absolute" : "relative", ...(position ? { left: position.x, top: position.y } : {}),
        background: chrome.pill.warn.bg, border: `1px solid ${chrome.pill.warn.border}`, color: chrome.pill.warn.text,
        borderRadius: 12, padding: "8px 12px",
      }}>
      {t("pipeline.connect.cycle")}
    </div>
  );
}

export interface ReplaceConnectionPopoverProps {
  onReplace: () => void;
  onKeep: () => void;
  position?: Position;
}

/** «Esta entrada ya está conectada. ¿Reemplazar?» — «Mantener la actual» is the safe default and takes focus. */
export function ReplaceConnectionPopover({ onReplace, onKeep, position }: ReplaceConnectionPopoverProps) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(onKeep, ref);
  return (
    <div ref={ref} role="dialog" aria-label={t("pipeline.connect.replaceTitle")}
      style={{
        position: position ? "absolute" : "relative", ...(position ? { left: position.x, top: position.y } : {}),
        maxWidth: 320, padding: 12, borderRadius: 12, background: chrome.composer,
        border: "1px solid rgba(255,255,255,0.10)", boxShadow: chrome.composerShadow,
      }}>
      <p className="m-0 text-sm text-[var(--ink-primary)]">{t("pipeline.connect.replaceTitle")}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={onReplace}
          className="inline-flex h-8 items-center justify-center rounded-lg border px-3 text-sm font-semibold text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
          style={{ background: "var(--surface-3)", borderColor: "rgba(255,255,255,0.10)" }}>
          {t("pipeline.connect.replaceConfirm")}
        </button>
        <button type="button" onClick={onKeep} autoFocus
          className="inline-flex h-8 items-center justify-center rounded-lg px-3 text-sm text-[var(--ink-muted)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]">
          {t("pipeline.connect.replaceKeep")}
        </button>
      </div>
    </div>
  );
}
