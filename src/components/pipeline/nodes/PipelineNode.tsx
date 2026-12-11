"use client";
// @pipeline-ui-gate

import { createContext, memo, useContext, type CSSProperties, type ElementType } from "react";
import { Handle, Position, useStore as useFlowStore, type NodeProps } from "@xyflow/react";
import {
  AlignJustify, Atom, BarChart2, Binary, Book, BookOpen, Box, Brain, Circle, Layers, Table, Wind, CircleCheck, CircleDashed, CircleSlash, CircleX,
  Code, Code2, Columns2, Compass, Cuboid, Database, Download, Eraser, Eye, EyeOff, FileText, Filter, Group, Hash, Hourglass, LineChart,
  LoaderCircle, Network, Play, RefreshCw, Repeat, RotateCcw, Save, Scissors, Sigma, Square, Trash2, TriangleAlert, Type, Waves,
  type LucideIcon,
} from "lucide-react";
import { useNodeHalo } from "@/components/demo/NodeHalo";
import { MaturityBadge } from "@/components/pipeline/MaturityBadge";
import { STAGE_COLORS, STAGE_ICONS } from "@/components/pipeline/stages";
import { labelStyle } from "@/components/phy/ui";
import { useLocale, useT } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n";
import type { NodeResult } from "@/lib/api";
import { pickL10n, specOf } from "@/lib/pipeline/catalogText";
import { nodeHasOutput, nodeViewLabel } from "@/lib/pipeline/nodeView";
import type { CatalogResponse, Graph, L10n, Maturity, NodeSpec, NodeStatus, PortType, Progress, Stage } from "@/lib/pipeline/contracts";
import { progressPercent, type NodeRunState } from "@/lib/pipeline/runReducer";
import { chrome } from "@/lib/ui/chrome";
import { usePipelineStore } from "@/stores/pipeline";
import { IO_PORT_COLORS, type NodeKind, type DatasetInfo, type IOContract, type IOPortType } from "../nodeTypes";

/** Lucide names the catalogue may send. Anything else falls back to the icon of the node's stage. */
const ICON_MAP: Record<string, ElementType> = {
  Database, Filter, Columns2, Eraser, BarChart2, Scissors, Brain, LineChart,
  Code2, Code, RefreshCw, Play, Save, Group, Network, Hash, Binary,
  Type, Book, BookOpen, AlignJustify, Download, Atom, Sigma, Waves, Compass, Repeat, FileText,
  // cadGeometry (09-13): sin registrar, el icono caería al de la etapa.
  Cuboid,
  // Nodos de simulación (fase 32.6 del CFD).
  Box, Wind, Layers, Table,
};

export interface PipelineNodeData extends Record<string, unknown> {
  kind: NodeKind;
  params: Record<string, unknown>;
  datasetInfo?: DatasetInfo | null;
  /** Estado heredado del lienzo anterior; `runStatus` y el estado de corrida del store lo sustituyen. */
  status?: "idle" | "running" | "success" | "error";
  result?: NodeResult;
  agentAdded?: boolean;
  /** D-56: true cuando un nodo aguas arriba cambió y este quedó desactualizado (alias heredado de `stale`). */
  dirty?: boolean;
  onPreview?: (nodeId: string) => void;
  onDelete?: (nodeId: string) => void;
  /** Heredado: la tarjeta S3 ya no dibuja este botón (la ejecución parcial vive en la ficha y en la cabecera). */
  onRunFrom?: (nodeId: string) => void;
  // ── S3 (11.5-15): todos opcionales, el lienzo antiguo no necesita rellenarlos ──
  /** Nombre del nodo en el grafo; gana sobre el del catálogo. */
  label?: string;
  stage?: Stage;
  maturity?: Maturity;
  runStatus?: NodeStatus | "idle";
  /** Id (o nombre) del nodo del que depende mientras está en espera. */
  waitingOn?: string;
  /** Id (o nombre) del nodo cuyo fallo lo dejó sin ejecutar. */
  skippedBecause?: string;
  progress?: Progress;
  summary?: string | L10n;
  durationMs?: number;
  /** Mensaje corto (≤ 32 caracteres); el completo va en `errorMessage` y en el tooltip. */
  errorShort?: string;
  errorMessage?: string;
  cached?: boolean;
  stale?: boolean;
  touchedByQuo?: boolean;
  incompatibleTarget?: boolean;
  /** Estado de corrida de este nodo cuando el adaptador ya lo trae; si no, se lee del store. */
  run?: NodeRunState;
}

type StateName = "notRun" | "missing" | "queued" | "waiting" | "running" | "success" | "cached" | "error" | "skipped" | "stopped";
type Tone = "muted" | "warn" | "info" | "ok" | "err";

const NEUTRAL_BORDER = "rgba(255,255,255,0.10)";
const WARNING_60 = "color-mix(in srgb, var(--warning) 60%, transparent)";
const ERROR_60 = "color-mix(in srgb, var(--error) 60%, transparent)";
export const SHORT_ERROR_MAX = 32;

/** S3: la tarjeta enseña un mensaje corto (≤ 32 caracteres); el completo queda en el tooltip y en la corrida. */
export function shortError(message: string): string {
  const text = message.replace(/\s+/g, " ").trim();
  return text.length <= SHORT_ERROR_MAX ? text : `${text.slice(0, SHORT_ERROR_MAX - 1).trimEnd()}…`;
}

export function formatDuration(ms: number, locale: Locale): string {
  if (!Number.isFinite(ms) || ms < 0) return "";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(ms / 1000)} s`;
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

const percentText = (pct: number, locale: Locale) => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(pct / 100);

interface ResolvedPort { name: string; type: IOPortType; required: boolean; description: string }

function resolvePorts(spec: NodeSpec | undefined, data: PipelineNodeData, locale: Locale): { inputs: ResolvedPort[]; outputs: ResolvedPort[] } {
  // Sin ficha del catálogo no hay puertos que pintar: la tarjeta enseña el estado de carga.
  if (!spec) return { inputs: [], outputs: [] };
  // customPython declara sus puertos en params.io_contract: manda sobre los del catálogo.
  const dynamic = data.kind === "customPython" ? (data.params?.io_contract as IOContract | undefined) : undefined;
  if (dynamic && Array.isArray(dynamic.inputs) && Array.isArray(dynamic.outputs)) {
    const map = (ports: IOContract["inputs"]): ResolvedPort[] =>
      ports.map(p => ({ name: p.name, type: p.type, required: false, description: p.description ?? "" }));
    return { inputs: map(dynamic.inputs), outputs: map(dynamic.outputs) };
  }
  const map = (ports: NodeSpec["inputs"]): ResolvedPort[] =>
    ports.map(p => ({ name: p.name, type: p.type as PortType, required: p.required, description: pickL10n(p.description, locale) }));
  return { inputs: map(spec.inputs), outputs: map(spec.outputs) };
}

const isEmptyValue = (value: unknown) => value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);

/** Campos obligatorios sin valor: misma regla que `validateGraph` (parámetro ausente o vacío). */
function missingFields(spec: NodeSpec | undefined, params: Record<string, unknown> | undefined, locale: Locale): string[] {
  if (!spec) return [];
  return spec.params
    .filter(p => p.required && isEmptyValue(Object.hasOwn(params ?? {}, p.name) ? (params as Record<string, unknown>)[p.name] : undefined))
    .map(p => pickL10n(p.label, locale) || p.name);
}

const LEGACY_STATUS: Record<string, NodeStatus | "idle"> = { idle: "idle", running: "running", success: "success", error: "error" };

/** Abre el contenido de un nodo de la corrida mostrada; lo pone el lienzo (edición, corrida o sólo lectura). */
export const NodeViewContext = createContext<((nodeId: string) => void) | null>(null);

export interface PipelineNodeViewProps {
  id: string;
  data: PipelineNodeData;
  selected: boolean;
  /** Ficha del catálogo; si falta se busca en `catalog` y, sin catálogo, la tarjeta enseña el estado de carga. */
  spec?: NodeSpec;
  catalog?: CatalogResponse | null;
  /** Para resolver ids de `waitingOn` / `skippedBecause` a nombres. */
  graph?: Graph | null;
  run?: NodeRunState;
  quoTouched?: boolean;
  /** Entradas (por nombre de puerto) que ya tienen una conexión. */
  connectedInputs?: ReadonlySet<string>;
  halo?: boolean;
  /** Pestaña «Ver …» sobre la tarjeta; sin ella la tarjeta no ofrece ver su contenido. */
  onView?: () => void;
  /** Hay una corrida en pantalla: un nodo sin salida enseña «Sin resultado» en vez de no enseñar nada. */
  runShown?: boolean;
}

/** Ancho 220 (UI-SPEC S3: 200–240). */
const CARD_WIDTH = 220;

function PortHandle({ port, side, incompatible, label, hint }: {
  port: ResolvedPort; side: "input" | "output"; incompatible: boolean; label: string; hint: string;
}) {
  const color = IO_PORT_COLORS[port.type] ?? IO_PORT_COLORS.Any;
  const style: CSSProperties = {
    width: 10, height: 10, background: color, border: "2px solid var(--surface-2)",
    ...(side === "input" ? { left: -5 } : { right: -5 }),
    ...(incompatible && side === "input" ? { boxShadow: `0 0 0 3px ${ERROR_60}` } : {}),
  };
  return (
    <Handle id={port.name} type={side === "input" ? "target" : "source"} position={side === "input" ? Position.Left : Position.Right}
      aria-label={label} title={hint} style={style} />
  );
}

/**
 * Vista pura de la tarjeta (S3): recibe todo por props para que el arnés SSR pueda pintar cada estado
 * (zustand en servidor lee el estado inicial, no el que se le inyecta). `PipelineNode` es el envoltorio con el store.
 */
export function PipelineNodeView({ id, data, selected, spec: specProp, catalog, graph, run: runProp, quoTouched = false, connectedInputs, halo = false, onView, runShown = false }: PipelineNodeViewProps) {
  const { locale } = useLocale();
  const t = useT();
  const spec = specProp ?? specOf(catalog, data.kind);
  const run = data.run ?? runProp;

  const nameOfSpec = (s: NodeSpec | undefined, kind: string) => (s ? pickL10n(s.label, locale) : "") || kind;
  const name = data.label?.trim() || nameOfSpec(spec, data.kind);
  const nameOfRef = (ref: string) => {
    const node = graph?.nodes.find(n => n.id === ref);
    return node ? node.label?.trim() || nameOfSpec(specOf(catalog, node.kind), node.kind) : ref;
  };

  const stage: Stage | undefined = spec?.stage ?? data.stage;
  const stageColor = stage ? STAGE_COLORS[stage] : STAGE_COLORS.advanced;
  const Icon = (spec ? ICON_MAP[spec.icon] : undefined) ?? (stage ? STAGE_ICONS[stage] : STAGE_ICONS.advanced);
  const maturity = spec?.maturity ?? data.maturity;

  // ── estado efectivo ──
  let runStatus: NodeStatus | "idle" = data.runStatus ?? run?.status ?? LEGACY_STATUS[data.status ?? "idle"] ?? "idle";
  if (runStatus === "success" && (data.cached || run?.cachedFrom)) runStatus = "cached";
  const stale = Boolean(data.stale ?? data.dirty);
  const missing = runStatus === "idle" ? missingFields(spec, data.params, locale) : [];
  const state: StateName = runStatus === "idle" ? (missing.length > 0 ? "missing" : "notRun") : runStatus === "queued" ? "queued" : runStatus;
  const touched = Boolean(data.touchedByQuo || quoTouched || data.agentAdded);
  const incompatible = Boolean(data.incompatibleTarget);

  const progress = data.progress ?? run?.progress;
  const pct = progressPercent(progress);
  const durationMs = data.durationMs ?? run?.durationMs;
  const summaryRaw = data.summary ?? run?.summary;
  const legacyRows = data.result?.rows;
  const summary = typeof summaryRaw === "string" ? summaryRaw
    : summaryRaw ? pickL10n(summaryRaw, locale)
    : legacyRows != null ? `${legacyRows.toLocaleString(locale)} × ${(data.result?.cols ?? 0).toLocaleString(locale)}` : "";
  const fullError = data.errorMessage ?? (run?.error ? (locale === "es" ? run.error.message_es : run.error.message_en) || run.error.message_en || run.error.message_es : "") ?? "";
  const errorText = data.errorShort ? shortError(data.errorShort) : fullError ? shortError(fullError) : data.result?.error ? shortError(String(data.result.error)) : "";
  const errorTitle = fullError || (data.result?.error ? String(data.result.error) : data.errorShort ?? "");

  // ── pie ──
  let FooterIcon: LucideIcon = CircleDashed;
  let iconName = "CircleDashed";
  let text = t("pipeline.node.notRun");
  let tone: Tone = "muted";
  let title: string | undefined;
  switch (state) {
    case "missing":
      FooterIcon = TriangleAlert; iconName = "TriangleAlert"; tone = "warn";
      text = missing.length === 1 ? t("pipeline.node.missingOne", { field: missing[0] }) : t("pipeline.node.missingOther", { count: missing.length });
      title = missing.join(", ");
      break;
    case "queued": FooterIcon = Circle; iconName = "Circle"; text = t("pipeline.node.queued"); break;
    case "waiting":
      FooterIcon = Hourglass; iconName = "Hourglass";
      text = t("pipeline.node.waiting", { node: nameOfRef(data.waitingOn ?? run?.waitingOn ?? "") });
      break;
    case "running": {
      FooterIcon = LoaderCircle; iconName = "LoaderCircle"; tone = "info";
      const phase = progress?.phase ? pickL10n(progress.phase, locale) : "";
      const unit = progress?.unit ? pickL10n(progress.unit, locale) : "";
      text = pct === null ? t("pipeline.node.running")
        : phase ? t("pipeline.node.phaseProgress", { phase, percent: percentText(pct, locale) })
        : unit && progress ? t("pipeline.node.progress", { unit, current: progress.current, total: progress.total, percent: percentText(pct, locale) })
        : t("pipeline.node.phaseProgress", { phase: t("pipeline.node.running"), percent: percentText(pct, locale) });
      break;
    }
    case "success": FooterIcon = CircleCheck; iconName = "CircleCheck"; tone = "ok"; text = summary || t("pipeline.run.logOk"); break;
    case "cached": FooterIcon = RotateCcw; iconName = "RotateCcw"; text = t("pipeline.node.cached"); break;
    case "error":
      FooterIcon = CircleX; iconName = "CircleX"; tone = "err";
      text = errorText || t("pipeline.run.logError"); title = errorTitle || undefined;
      break;
    case "skipped":
      FooterIcon = CircleSlash; iconName = "CircleSlash";
      text = t("pipeline.node.skipped", { node: nameOfRef(data.skippedBecause ?? run?.skippedBecause ?? "") });
      break;
    case "stopped": FooterIcon = Square; iconName = "Square"; text = t("pipeline.node.stopped"); break;
    default: break;
  }
  const toneColor: Record<Tone, string> = { muted: "var(--ink-muted)", warn: "var(--warning)", info: "var(--electric-bright)", ok: chrome.pill.ok.text, err: chrome.pill.err.text };

  // ── aspecto ──
  const dashedWait = state === "waiting";
  const border = incompatible ? `1px solid ${ERROR_60}`
    : selected ? "1px solid var(--electric)"
    : stale ? "1px dashed var(--warning)"
    : state === "error" ? "1px solid var(--error)"
    : state === "running" ? "1px solid var(--electric)"
    : state === "success" ? `1px solid ${chrome.pill.ok.border}`
    : state === "missing" ? `1px solid ${WARNING_60}`
    : dashedWait ? "1px dashed rgba(255,255,255,0.16)"
    : `1px solid ${NEUTRAL_BORDER}`;
  const shadow = selected
    ? "0 0 0 3px color-mix(in srgb, var(--electric) 22%, transparent), 0 12px 28px rgba(0,0,0,0.45)"
    : "0 6px 18px rgba(0,0,0,0.35)";

  const { inputs, outputs } = resolvePorts(spec, data, locale);
  const rows = Math.max(inputs.length, outputs.length);
  const portLabel = (type: IOPortType) => t(`pipeline.portTypes.${type}`);
  const hasOnlyLegacyButtons = Boolean(data.onDelete || (data.onPreview && state === "success"));

  const renderPort = (port: ResolvedPort | undefined, side: "input" | "output") => {
    if (!port) return <span />;
    const typeLabel = portLabel(port.type);
    const unconnected = side === "input" && port.required && connectedInputs !== undefined && !connectedInputs.has(port.name);
    const ariaLabel = t(side === "input" ? "pipeline.node.inputPort" : "pipeline.node.outputPort", { port: port.name, type: typeLabel });
    const hint = [ariaLabel, port.description].filter(Boolean).join(" — ");
    const requiredHint = unconnected ? t("pipeline.problems.requiredInput", { port: typeLabel }) : "";
    const color = unconnected ? "var(--warning)" : port.type === "DataFrame" ? "var(--ink-muted)" : IO_PORT_COLORS[port.type] ?? IO_PORT_COLORS.Any;
    return (
      <span style={{ display: "flex", alignItems: "center", minWidth: 0, justifyContent: side === "input" ? "flex-start" : "flex-end", flex: "1 1 0" }}>
        <PortHandle port={port} side={side} incompatible={incompatible} label={ariaLabel} hint={requiredHint ? `${hint} — ${requiredHint}` : hint} />
        <span title={requiredHint || hint} style={{ color, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{typeLabel}</span>
        {requiredHint && <span className="sr-only">{requiredHint}</span>}
      </span>
    );
  };

  const rootStyle: CSSProperties = {
    position: "relative", width: CARD_WIDTH, minWidth: 200, maxWidth: 240, borderRadius: 12,
    background: dashedWait ? "var(--surface-1)" : "var(--surface-2)",
    border, boxShadow: shadow, transition: "box-shadow 0.2s ease",
    ...(state === "skipped" ? { opacity: 0.55 } : {}),
  };
  const classes = [touched ? "quo-touched" : "", halo ? "node-halo" : ""].filter(Boolean).join(" ");
  const chip: CSSProperties = { ...labelStyle, display: "inline-flex", alignItems: "center", gap: 4, borderRadius: 999, padding: "2px 8px" };
  const viewable = nodeHasOutput(runStatus);
  const viewTab: CSSProperties = {
    height: 28, display: "inline-flex", alignItems: "center", gap: 6, padding: "0 12px", borderRadius: "8px 8px 0 0",
    borderBottom: 0, fontSize: 12, fontWeight: 600, whiteSpace: "nowrap",
  };

  return (
    <div
      role="group"
      aria-label={name}
      aria-busy={state === "running" ? true : undefined}
      className={classes || undefined}
      data-node-id={id}
      data-state={state}
      data-incompatible={incompatible ? "true" : undefined}
      style={rootStyle}
    >
      <style>{`
        .quo-touched { outline: 2px solid var(--cyan); outline-offset: 2px; }
        @media (prefers-reduced-motion: no-preference) {
          .quo-touched { animation: quoNodePulse 1.2s ease-in-out 3; }
          @keyframes quoNodePulse {
            0%, 100% { box-shadow: 0 0 0 rgba(0,240,255,0); }
            40% { box-shadow: 0 0 22px rgba(0,240,255,0.45), 0 0 40px rgba(0,240,255,0.15); }
          }
        }
      `}</style>

      {onView && (viewable || runShown) && (
        <div data-node-view style={{ position: "absolute", left: 12, bottom: "100%", zIndex: 2 }}>
          {viewable ? (
            <button type="button" className="nodrag nopan hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--electric)]"
              aria-label={t("pipeline.node.viewAria", { node: name })} title={t("pipeline.node.viewAria", { node: name })}
              onClick={event => { event.stopPropagation(); onView(); }}
              style={{ ...viewTab, border: `1px solid ${NEUTRAL_BORDER}`, background: "var(--surface-3)", color: "var(--electric-bright)", cursor: "pointer" }}>
              <Eye size={14} aria-hidden="true" />
              {t(`pipeline.node.${nodeViewLabel(data.kind)}`)}
            </button>
          ) : (
            <button type="button" disabled title={t("pipeline.node.viewNoneHint")}
              style={{ ...viewTab, border: "1px dashed rgba(255,255,255,0.16)", background: "transparent", color: "var(--ink-muted)" }}>
              <EyeOff size={14} aria-hidden="true" />
              {t("pipeline.node.viewNone")}
            </button>
          )}
        </div>
      )}

      {stale && (
        <span title={t("pipeline.node.staleHint")} style={{ ...chip, position: "absolute", top: -10, right: 12, zIndex: 2, background: "var(--surface-0)", border: "1px solid var(--warning)", color: "var(--warning)" }}>
          <RefreshCw size={12} aria-hidden="true" data-icon="RefreshCw" />
          {t("pipeline.node.stale")}
        </span>
      )}

      {/* Cabecera 44 px: tesela de etapa, nombre, insignias. */}
      <div data-node-header style={{ height: 44, display: "flex", alignItems: "center", gap: 8, padding: "0 12px", borderBottom: `1px solid ${NEUTRAL_BORDER}` }}>
        <span aria-hidden="true" style={{ width: 24, height: 24, flexShrink: 0, borderRadius: 6, display: "inline-flex", alignItems: "center", justifyContent: "center", background: `color-mix(in srgb, ${stageColor} 14%, transparent)`, color: stageColor }}>
          <Icon size={14} />
        </span>
        {/* The name is the card's one focusable control: pressed means selected. The click bubbles to React Flow, which owns the selection. */}
        <button type="button" aria-pressed={selected} title={name}
          style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textAlign: "left", background: "transparent", border: 0, padding: 0, cursor: "inherit", fontSize: 14, fontWeight: 600, color: dashedWait ? "var(--ink-muted)" : "var(--ink-primary)" }}>
          {name}
        </button>
        {maturity && <MaturityBadge maturity={maturity} variant="compact" />}
        {touched && (
          <span title={t("pipeline.node.quoTagHint")} style={{ ...chip, background: "color-mix(in srgb, var(--cyan) 12%, transparent)", border: "1px solid color-mix(in srgb, var(--cyan) 40%, transparent)", color: "var(--cyan)" }}>{t("pipeline.node.quoTag")}</span>
        )}
        {hasOnlyLegacyButtons && (
          <span style={{ display: "inline-flex", gap: 4 }}>
            {data.onPreview && state === "success" && (
              <button type="button" aria-label={t("pipeline.run.viewResult", { node: name })} title={t("pipeline.run.viewResult", { node: name })}
                onClick={event => { event.stopPropagation(); data.onPreview?.(id); }}
                className="nodrag inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-3)]">
                <Eye size={14} aria-hidden="true" />
              </button>
            )}
            {data.onDelete && (
              <button type="button" aria-label={t("pipeline.node.delete")} title={t("pipeline.node.delete")}
                onClick={event => { event.stopPropagation(); data.onDelete?.(id); }}
                className="nodrag inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-3)]">
                <Trash2 size={14} aria-hidden="true" />
              </button>
            )}
          </span>
        )}
      </div>

      {/* Filas de puerto 24 px: entradas a la izquierda, salidas a la derecha, etiquetadas por tipo. */}
      {!spec && (
        <div role="status" data-port-row style={{ height: 24, display: "flex", alignItems: "center", padding: "0 14px", fontSize: 12, color: "var(--ink-muted)" }}>
          {t("common.loading")}
        </div>
      )}
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} data-port-row style={{ position: "relative", height: 24, display: "flex", alignItems: "center", gap: 8, padding: "0 14px" }}>
          {renderPort(inputs[index], "input")}
          {renderPort(outputs[index], "output")}
        </div>
      ))}

      {/* Pie de estado: icono 12 + texto, duración a la derecha. */}
      <div data-node-footer style={{ padding: "8px 12px", borderTop: `1px solid ${NEUTRAL_BORDER}`, display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, color: toneColor[tone], minWidth: 0 }}>
          <FooterIcon size={12} aria-hidden="true" data-icon={iconName} className={state === "running" ? "shrink-0 motion-safe:animate-spin" : "shrink-0"} />
          <span title={title} style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{text}</span>
          {durationMs != null && formatDuration(durationMs, locale) && (
            <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: 12, color: "var(--ink-muted)", flexShrink: 0 }}>{formatDuration(durationMs, locale)}</span>
          )}
        </div>
        {state === "running" && pct !== null && (
          <div role="progressbar" aria-label={text} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
            style={{ height: 4, borderRadius: 999, background: NEUTRAL_BORDER, overflow: "hidden" }}>
            <div style={{ width: `${pct}%`, height: "100%", background: "var(--electric)" }} />
          </div>
        )}
      </div>
    </div>
  );
}

function PipelineNodeInner({ id, data, selected }: NodeProps) {
  const nodeData = data as PipelineNodeData;
  const catalog = usePipelineStore(s => s.catalog.data);
  const run = usePipelineStore(s => s.run.nodes[id]);
  const quoTouched = usePipelineStore(s => s.quoTurn?.nodeIds.includes(id) ?? false);
  const graph = usePipelineStore(s => s.graph);
  const isHalo = useNodeHalo(id);
  const openView = useContext(NodeViewContext);
  const runShown = usePipelineStore(s => s.run.runId !== undefined);
  // Primitiva estable: las entradas con una arista, por nombre de puerto, para marcar las obligatorias sin conectar.
  const connectedKey = useFlowStore(s => s.edges.filter(e => e.target === id).map(e => e.targetHandle ?? "").sort().join("\u0000"));
  // Sólo se avisa de «sin conectar» cuando el grafo del store conoce este nodo; el lienzo antiguo lleva su propio estado.
  const known = graph.nodes.some(n => n.id === id);
  const connectedInputs = known ? new Set(connectedKey === "" ? [] : connectedKey.split("\u0000")) : undefined;
  return (
    <PipelineNodeView id={id} data={nodeData} selected={Boolean(selected)} catalog={catalog} graph={graph} run={run}
      quoTouched={quoTouched} connectedInputs={connectedInputs} halo={isHalo}
      onView={openView ? () => openView(id) : undefined} runShown={runShown} />
  );
}

export const PipelineNode = memo(PipelineNodeInner);
