"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { MaturityBadge } from "@/components/pipeline/MaturityBadge";
import { IO_PORT_COLORS } from "@/components/pipeline/nodeTypes";
import { performAdd, normalizeSearch, type AddHost, type AddResult } from "@/components/pipeline/library/NodeLibrary";
import { STAGE_COLORS, STAGE_ICONS } from "@/components/pipeline/stages";
import { StepPreviewView, resolveExample, useNodePreview, wireNotes } from "@/components/pipeline/connect/StepPreview";
import type { PreviewExample } from "@/components/pipeline/connect/StepPreview";
import { labelStyle } from "@/components/phy/ui";
import { useLocale, useT } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n";
import { pickL10n } from "@/lib/pipeline/catalogText";
import { compatibleTargets } from "@/lib/pipeline/compat";
import type { CatalogResponse, Graph, NodeSpec, PortType, Position } from "@/lib/pipeline/contracts";
import { chrome } from "@/lib/ui/chrome";
import { usePipelineStore } from "@/stores/pipeline";

export interface PickerSource { nodeId: string; port: string; type: PortType }
export interface PickerGroups {
  mode: "connected" | "free";
  fits: NodeSpec[];
  also: NodeSpec[];
  hidden: NodeSpec[];
  suggested: NodeSpec[];
  all: NodeSpec[];
}

/** The two picker modes: only compatible targets from a port, or suggested/all steps without a source. */
export function pickerGroups(type: PortType | null, catalog: CatalogResponse, source?: { kind: string; port: string }): PickerGroups {
  if (type === null || !source) {
    return {
      mode: "free", fits: [], also: [], hidden: [],
      suggested: catalog.nodes.filter(node => node.inputs.length === 0),
      all: catalog.nodes.filter(node => node.inputs.length > 0),
    };
  }
  const { fits, also, hidden } = compatibleTargets(type, catalog, { sourceKind: source.kind, viaOutput: source.port });
  return { mode: "connected", fits, also, hidden, suggested: [], all: [] };
}

/** D-230: accent- and case-insensitive, every word must appear in the catalogue copy of the active language. */
export function filterPickerNodes(nodes: readonly NodeSpec[], query: string, locale: Locale): NodeSpec[] {
  const words = normalizeSearch(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...nodes];
  return nodes.filter(spec => {
    const haystack = normalizeSearch([
      pickL10n(spec.label, locale), pickL10n(spec.summary, locale), pickL10n(spec.description, locale),
      pickL10n(spec.why, locale), spec.category,
    ].join(" "));
    return words.every(word => haystack.includes(word));
  });
}

/** Confirming adds the node with its connections in ONE `applyUserOps` call (one undo entry). */
export function confirmPick(host: AddHost, kind: string, opts: { label: string; anchor?: { nodeId: string; port: string }; position?: Position }): Promise<AddResult | null> {
  return performAdd(host, kind, opts);
}

/** Keeps the floating picker inside the canvas: the drop point plus the 24 px offset and the 720 px panel. */
export function clampPicker(point: Position, viewport?: { width: number; height: number }): Position {
  if (!viewport) return point;
  return { x: Math.max(8, Math.min(point.x, viewport.width - 736)), y: Math.max(8, Math.min(point.y, viewport.height - 520)) };
}

type Section = "fits" | "also" | "hidden" | "suggested" | "all";
interface PickerRow { spec: NodeSpec; section: Section; disabled: boolean; recommended: boolean }

export interface AddStepPickerViewProps {
  open: boolean;
  catalog: CatalogResponse;
  graph: Graph;
  /** The port the connection was dragged from; absent when opened with `/` or «Añadir paso». */
  source?: PickerSource | undefined;
  /** Drop point in screen coordinates (already clamped by the owner). */
  position: Position;
  onClose: () => void;
  onConfirm: (kind: string) => void;
  onAskQuo: (text: string) => void;
  /** Reports the active option so the owner can ask the backend for its example. */
  onActiveChange?: (spec: NodeSpec) => void;
  /** Resolved by the owner; when absent the catalogue example is used. */
  activeExample?: PreviewExample | null;
  defaultQuery?: string;
  defaultShowAll?: boolean;
}

/** S5 · «Añadir un paso conectado»: 720 px, list 344 + preview 376, one electric call to action. */
export function AddStepPickerView({
  open, catalog, graph, source, position, onClose, onConfirm, onAskQuo, onActiveChange,
  activeExample, defaultQuery = "", defaultShowAll = false,
}: AddStepPickerViewProps) {
  const t = useT();
  const { locale } = useLocale();
  const baseId = useId();
  const [query, setQuery] = useState(defaultQuery);
  const [showAll, setShowAll] = useState(defaultShowAll);
  const [activeKind, setActiveKind] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  const anchorNode = source ? graph.nodes.find(n => n.id === source.nodeId) : undefined;
  const type = source?.type ?? null;
  const groups = useMemo(() => pickerGroups(type, catalog, source && anchorNode ? { kind: anchorNode.kind, port: source.port } : undefined), [type, catalog, source, anchorNode]);
  const typeLabel = type ? t(`pipeline.portTypes.${type}`) : "";

  const rows: PickerRow[] = useMemo(() => {
    if (groups.mode === "free") {
      return [
        ...filterPickerNodes(groups.suggested, query, locale).map(spec => ({ spec, section: "suggested" as const, disabled: false, recommended: false })),
        ...filterPickerNodes(groups.all, query, locale).map(spec => ({ spec, section: "all" as const, disabled: false, recommended: false })),
      ];
    }
    const fits = filterPickerNodes(groups.fits, query, locale)
      .map(spec => ({ spec, section: "fits" as const, disabled: false, recommended: groups.fits[0]?.kind === spec.kind }));
    const also = filterPickerNodes(groups.also, query, locale).map(spec => ({ spec, section: "also" as const, disabled: false, recommended: false }));
    const hidden = showAll
      ? filterPickerNodes(groups.hidden, query, locale).map(spec => ({ spec, section: "hidden" as const, disabled: true, recommended: false }))
      : [];
    return [...fits, ...also, ...hidden];
  }, [groups, query, locale, showAll]);

  const compatibleCount = groups.fits.length + groups.also.length;
  const activeRow = rows.find(row => row.spec.kind === activeKind && !row.disabled) ?? rows.find(row => !row.disabled);
  const activeSpec = activeRow?.spec;
  const activeKindNow = activeKind ?? activeSpec?.kind ?? null;

  useEffect(() => {
    if (!onActiveChange || !activeKindNow) return;
    const spec = rows.find(row => row.spec.kind === activeKindNow)?.spec;
    if (spec) onActiveChange(spec);
    // `rows` is rebuilt from props; the kind is the stable identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKindNow, onActiveChange]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    const onDown = (event: PointerEvent) => {
      if (panel.current && event.target instanceof Node && !panel.current.contains(event.target)) onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const enabled = rows.filter(row => !row.disabled);
  const move = (delta: number) => {
    if (enabled.length === 0) return;
    const index = activeSpec ? enabled.findIndex(row => row.spec.kind === activeSpec.kind) : -1;
    const next = enabled[(index + delta + enabled.length) % enabled.length];
    setActiveKind(next.spec.kind);
  };
  const optionId = (kind: string) => `${baseId}-${kind}`;

  const emptyCompatible = groups.mode === "connected" && compatibleCount === 0;
  const emptyFilter = !emptyCompatible && rows.length === 0;
  const hiddenLabel = type ? (groups.hidden.length === 1 ? t("pipeline.connect.hiddenOne", { type: typeLabel }) : t("pipeline.connect.hiddenOther", { count: groups.hidden.length, type: typeLabel })) : "";

  const question = source
    ? t("pipeline.connect.question", { type: typeLabel })
    : t("pipeline.connect.questionFree");

  let previousSection: Section | null = null;

  return (
    <div ref={panel} data-picker="true" style={{ position: "absolute", left: position.x, top: position.y, zIndex: 40 }}>
      <span aria-hidden="true" style={{
        position: "absolute", left: -8, top: -8, width: 16, height: 16, borderRadius: "50%",
        border: `2px solid ${type ? IO_PORT_COLORS[type] : "var(--electric)"}`, background: "transparent",
      }} />
      <div role="dialog" aria-label={source ? t("pipeline.connect.pickerAria", { type: typeLabel }) : t("pipeline.connect.pickerAriaFree")}
        className="flex overflow-hidden"
        style={{ position: "absolute", left: 24, top: 24, width: 720, maxWidth: "calc(100vw - 32px)", borderRadius: 14, background: chrome.composer, border: "1px solid rgba(255,255,255,0.10)", boxShadow: "0 24px 64px rgba(0,0,0,0.55)" }}>
        {/* list 344 */}
        <div className="flex w-[344px] shrink-0 flex-col gap-3 p-4">
          <p className="m-0 text-xs text-[var(--ink-muted)]">{question}</p>
          <div className="relative">
            <label htmlFor={`${baseId}-filter`} className="sr-only">{t("pipeline.connect.filterLabel")}</label>
            <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-3 text-[var(--ink-dim)]" />
            <input id={`${baseId}-filter`} type="search" value={query} autoComplete="off" autoFocus
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.key === "ArrowDown") { event.preventDefault(); move(1); }
                else if (event.key === "ArrowUp") { event.preventDefault(); move(-1); }
                else if (event.key === "Enter" && activeSpec) { event.preventDefault(); onConfirm(activeSpec.kind); }
              }}
              placeholder={t("pipeline.connect.filterPlaceholder")}
              className="h-10 w-full rounded-xl border pl-9 pr-3 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-dim)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
              style={{ background: "var(--surface-1)", borderColor: "color-mix(in srgb, var(--electric) 60%, transparent)" }} />
          </div>

          {emptyCompatible ? (
            <div className="flex flex-col items-start gap-2 py-6">
              <p className="m-0 text-sm text-[var(--ink-muted)]">{t("pipeline.connect.noneCompatible", { type: typeLabel })}</p>
              <button type="button" onClick={() => onAskQuo(t("pipeline.connect.noneCompatible", { type: typeLabel }))}
                className="text-xs text-[var(--cyan)] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]">
                {t("pipeline.connect.askQuoWhatToDo")}
              </button>
            </div>
          ) : emptyFilter ? (
            <p className="m-0 py-6 text-sm text-[var(--ink-muted)]">{t("pipeline.connect.noFilterMatch", { query })}</p>
          ) : (
            <div role="listbox" aria-label={t("pipeline.connect.listAria")} aria-activedescendant={activeSpec ? optionId(activeSpec.kind) : undefined}
              className="flex max-h-[420px] min-h-0 flex-col gap-1 overflow-y-auto">
              {rows.map(row => {
                const Icon = STAGE_ICONS[row.spec.stage];
                const active = activeSpec?.kind === row.spec.kind;
                const header = row.section !== previousSection
                  ? <h3 key={`${row.section}-header`} className="m-0 mt-2 flex items-center gap-2" style={labelStyle}>
                      {row.section === "fits" ? t("pipeline.connect.sectionFits") : row.section === "also" ? t("pipeline.connect.sectionAlso") : row.section === "suggested" ? t("pipeline.connect.sectionSuggested") : row.section === "all" ? t("pipeline.connect.sectionAll") : t("pipeline.connect.showAll")}
                    </h3>
                  : null;
                previousSection = row.section;
                return (
                  <div key={`${row.section}-${row.spec.kind}`}>
                    {header}
                    <div role="option" id={optionId(row.spec.kind)} aria-selected={active} aria-disabled={row.disabled || undefined}
                      title={row.disabled ? t("pipeline.connect.noneCompatible", { type: typeLabel }) : undefined}
                      onClick={() => { if (!row.disabled) setActiveKind(row.spec.kind); }}
                      onDoubleClick={() => { if (!row.disabled) onConfirm(row.spec.kind); }}
                      className="flex cursor-pointer items-start gap-3 p-3"
                      style={{
                        borderRadius: 12, border: `1px solid ${active ? "color-mix(in srgb, var(--electric) 60%, transparent)" : "transparent"}`,
                        background: active ? "var(--surface-2)" : "transparent", opacity: row.disabled ? 0.5 : 1,
                      }}>
                      <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                        style={{ background: `color-mix(in oklch, ${STAGE_COLORS[row.spec.stage]} 14%, transparent)`, color: STAGE_COLORS[row.spec.stage] }}>
                        <Icon size={16} />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-[var(--ink-primary)]">{pickL10n(row.spec.label, locale)}</span>
                          {row.recommended && (
                            <span className="inline-flex shrink-0 items-center rounded-full px-2 text-xs"
                              style={{ background: "color-mix(in srgb, var(--cyan) 14%, transparent)", color: "var(--cyan)" }}>
                              {t("pipeline.connect.recommended")}
                            </span>
                          )}
                          <MaturityBadge maturity={row.spec.maturity} variant="compact" />
                        </span>
                        <span className="truncate text-xs text-[var(--ink-muted)]">{pickL10n(row.spec.summary, locale)}</span>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="mt-auto flex flex-wrap items-center gap-2 text-xs text-[var(--ink-muted)]">
            {groups.mode === "connected" && groups.hidden.length > 0 && (
              <>
                <span>{hiddenLabel}</span>
                <button type="button" onClick={() => setShowAll(current => !current)}
                  className="text-[var(--electric-bright)] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]">
                  {t("pipeline.connect.showAll")}
                </button>
              </>
            )}
            <span className="ml-auto">{t("pipeline.connect.keysHint")}</span>
          </div>
        </div>

        {/* preview 376 */}
        <div className="flex w-[376px] shrink-0 flex-col justify-between border-l" style={{ borderColor: chrome.composerLine }}>
          {activeSpec ? (
            <StepPreviewView spec={activeSpec} example={activeExample !== undefined ? activeExample : resolveExample(activeSpec, null, locale)}
              wire={wireNotes(activeSpec, catalog, graph, source, locale)} />
          ) : <div />}
          <div className="flex items-center gap-2 px-6 pb-6">
            <button type="button" data-cta="electric" disabled={!activeSpec} onClick={() => { if (activeSpec) onConfirm(activeSpec.kind); }}
              className="inline-flex h-10 flex-1 items-center justify-center rounded-xl px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)] disabled:opacity-60"
              style={{ background: "var(--electric)", color: "var(--surface-0)" }}>
              {t("pipeline.connect.addAndConnect")}
            </button>
            <button type="button" onClick={onClose}
              className="inline-flex h-10 items-center justify-center rounded-xl border px-4 text-sm font-semibold text-[var(--ink-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
              style={{ background: "var(--surface-3)", borderColor: "rgba(255,255,255,0.10)" }}>
              {t("pipeline.connect.cancel")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export interface AddStepPickerProps {
  open: boolean;
  source?: PickerSource | undefined;
  position: Position;
  onClose: () => void;
  onAdded?: (nodeId: string) => void;
  onAskQuo?: (text: string) => void;
}

function firstOption(catalog: CatalogResponse, source: PickerSource | undefined, graph: Graph): NodeSpec | undefined {
  const anchor = source ? graph.nodes.find(n => n.id === source.nodeId) : undefined;
  const groups = pickerGroups(source?.type ?? null, catalog, source && anchor ? { kind: anchor.kind, port: source.port } : undefined);
  return groups.mode === "connected" ? (groups.fits[0] ?? groups.also[0]) : (groups.suggested[0] ?? groups.all[0]);
}

/** Connected picker over the open pipeline: catalogue, graph, backend preview and the single add-and-connect call. */
export function AddStepPicker({ open, source, position, onClose, onAdded, onAskQuo }: AddStepPickerProps) {
  const t = useT();
  const { locale } = useLocale();
  const catalog = usePipelineStore(s => s.catalog.data);
  const graph = usePipelineStore(s => s.graph);
  const api = usePipelineStore(s => s.api);
  const [active, setActive] = useState<NodeSpec | null>(null);
  const activeSpec = active ?? (catalog ? firstOption(catalog, source, graph) : undefined);
  const preview = useNodePreview(api, activeSpec, activeSpec ? Object.fromEntries(activeSpec.params.map(param => [param.name, param.default])) : undefined);
  const example = activeSpec ? resolveExample(activeSpec, preview, locale) : null;

  if (!open || !catalog) return null;
  const clamped = typeof window === "undefined" ? position : clampPicker(position, { width: window.innerWidth, height: window.innerHeight });

  const confirm = (kind: string) => {
    const spec = catalog.nodes.find(node => node.kind === kind);
    const name = spec ? pickL10n(spec.label, locale) : kind;
    void (async () => {
      const result = await confirmPick(usePipelineStore.getState(), kind, {
        label: `${t("pipeline.library.addStep")}: ${name}`,
        ...(source ? { anchor: { nodeId: source.nodeId, port: source.port } } : {}),
        position,
      });
      if (result?.outcome.applied) onAdded?.(result.plan.nodeId);
      onClose();
    })();
  };

  return (
    <AddStepPickerView open catalog={catalog} graph={graph} source={source} position={clamped}
      onClose={onClose} onConfirm={confirm} onAskQuo={onAskQuo ?? (() => undefined)}
      onActiveChange={setActive} activeExample={example} />
  );
}
