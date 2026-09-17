"use client";

// OpTreePanel (09-15, 09-UI-SPEC §S2.2; D-146, D-158, D-39, D-159, CAD-16) — el árbol de
// operaciones del editor CAD, dirigido por el catálogo que declara el backend.
//
// CERO catálogo en el frontend: el dropdown «Añadir operación» se construye con `catalog`
// (`x-cad-catalog` de `GET /cad-generators/schema`) agrupado por `category_key` en el orden del
// backend; la etiqueta de cada op es `t(label_key)` con fallback al `op` literal si la clave no
// existe en esta versión; un `kind` que el schema declare y Studio no conozca se pinta con icono
// `Box` y su etiqueta del schema, nunca oculto (degradación honesta). Las filas (32px) llevan
// `GripVertical` (drag HTML5 nativo dentro del mismo cuerpo), dot de estado 8px con etiqueta
// textual (`title`), icono por categoría, `label` Data 13, resumen mono 11 y chip `{k} param`.
// `Supr` borra el seleccionado (sin confirmación: es deshacible), `Trash2` al hover. El paso que
// falló en OCCT muestra su mensaje ÍNTEGRO bajo la fila (texto React escapado, T-09-12); los
// posteriores quedan `deshabilitada` con tooltip «no ejecutado: el paso {n} falló». Modo libre ⇒
// `opacity .55`, sin controles y `Notice warn`; `readOnly` (degradado) ⇒ sin añadir/arrastrar/
// borrar; `diffOverlay` (09-19: propuesta de QUO pendiente) ⇒ la lista editable se sustituye
// por `<OpTreeDiff/>` y el árbol queda en sólo lectura hasta aceptar o rechazar. Copy por `t`
// bajo `cad.tree.*` / `cad.ops.*` / `cad.categories.*` (D-162).
//
// Estado GEOMÉTRICO ≠ estado de regeneración (09-25, G4, CAD-19): el dot sigue diciendo si el
// paso se regeneró (`StepState` ok/stale/failed/running/disabled, §S2.2) y NO se recolorea;
// lo que el worker sabe del sólido tras el paso (`steps[].status`: `sketch` sin volumen aún,
// `empty` volumen 0, `noop` sin efecto, `invalid` OCCT `isValid` falso) va en un `Badge`
// adicional tras el resumen (`sketch` dim · `empty`/`noop` warn · `invalid` err; `ok` no
// pinta nada) y las `deviations` del worker (`solido_invalido`/`solido_vacio`/
// `operacion_sin_efecto`) bajo la fila del paso al que pertenecen, traducidas por
// `cad.tree.deviation.*` con el `detalle` literal del worker como respaldo para una causa que
// esta versión no conozca (texto React escapado, T-09-15). Ambas props son opcionales.

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import {
  Box,
  Combine,
  Eye,
  EyeOff,
  Grid3x3,
  GripVertical,
  Layers,
  PenTool,
  Plus,
  Spline,
  Trash2,
  Wand2,
  type LucideIcon,
} from "lucide-react";
import type { CadCatalogEntry, CadDeviation, CadSchemaResponse } from "@/lib/cadGenerators";
import { stepsSummary, type CadDocument, type StepSummary } from "@/lib/cadDocument";
import { Badge, Notice, PanelHeader, labelStyle } from "@/components/phy/ui";
import { useT, type Translate } from "@/lib/i18n";

/** Estado de regeneración de un paso (dot del árbol, UI-SPEC §S2.2). */
export type StepState = "ok" | "stale" | "failed" | "running" | "disabled";

/** Estados geométricos del worker que merecen `Badge` (`ok` no pinta nada). */
type GeomStatus = "sketch" | "empty" | "noop" | "invalid";
const GEOM_TONES: Record<GeomStatus, "dim" | "warn" | "err"> = {
  sketch: "dim",
  empty: "warn",
  noop: "warn",
  invalid: "err",
};
function geomStatus(status: string | undefined): GeomStatus | null {
  return status !== undefined && status in GEOM_TONES ? (status as GeomStatus) : null;
}

/** Causas con copy propio (`cad.tree.deviation.*`); el resto cae al `detalle` del worker. */
const KNOWN_CAUSES: ReadonlySet<string> = new Set(["solido_invalido", "solido_vacio", "operacion_sin_efecto"]);

export interface OpTreePanelProps {
  doc: CadDocument;
  catalog: CadCatalogEntry[];
  schema: CadSchemaResponse | null;
  stepStates: Record<string, StepState>;
  /** Mensaje ÍNTEGRO del worker por paso fallido (ya formateado por el editor). */
  stepErrors: Record<string, string>;
  /** 09-25 (G4): `step_id → status` geométrico del worker (`CadStepStatus`); ausente ⇒ sin badges. */
  stepStatus?: Record<string, string>;
  /** 09-25 (G4): deviations del worker agrupadas por `step_id`; ausente ⇒ sin líneas. */
  stepDeviations?: Record<string, CadDeviation[]>;
  readOnly: boolean;
  freeMode: boolean;
  onAdd: (op: string, afterStepId: string | null, bodyName: string) => void;
  onMove: (stepId: string, newIndex: number) => void;
  onRemove: (stepId: string) => void;
  onToggle: (stepId: string) => void;
  onSelect: (stepId: string) => void;
  onAddBody: () => void;
  onRemoveBody?: (name: string) => void;
  onSetResultBody?: (name: string) => void;
  /**
   * 09-19 (D-153): con una propuesta de QUO pendiente el editor pasa aquí `<OpTreeDiff/>`;
   * reemplaza la lista editable por el diff superpuesto y fuerza sólo lectura (sin añadir,
   * arrastrar ni borrar) hasta que se acepte o rechace.
   */
  diffOverlay?: ReactNode;
}

/** Icono por categoría del schema; lo desconocido cae a `Box` (nunca oculto). */
const CATEGORY_ICONS: Record<string, LucideIcon> = {
  workplane: Layers,
  sketch: PenTool,
  solid: Box,
  modify: Wand2,
  boolean: Combine,
  pattern: Grid3x3,
  advanced: Spline,
};

function iconFor(category: string | null): LucideIcon {
  return (category && CATEGORY_ICONS[category]) || Box;
}

/** `t(key)` devuelve la propia clave cuando falta: entonces se pinta el `op` literal (D-162). */
export function opLabel(t: Translate, labelKey: string | undefined, op: string): string {
  if (!labelKey) return op;
  const s = t(labelKey);
  return s === labelKey ? op : s;
}

function categoryLabel(t: Translate, entry: CadCatalogEntry): string {
  const key = entry.category_key ?? `cad.categories.${entry.category}`;
  const s = t(key);
  return s === key ? entry.category : s;
}

const DOT_COLORS: Record<StepState, string> = {
  ok: "var(--success)",
  stale: "var(--warning)",
  failed: "var(--error)",
  running: "var(--electric)",
  disabled: "var(--ink-dim)",
};

function StateDot({ state, title }: { state: StepState; title: string }) {
  const color = DOT_COLORS[state];
  return (
    <span
      role="img"
      aria-label={title}
      title={title}
      className={`inline-block h-2 w-2 shrink-0 rounded-full${state === "running" ? " animate-pulse" : ""}`}
      style={
        state === "disabled"
          ? { border: `1px solid ${color}`, background: "transparent" }
          : { background: color }
      }
    />
  );
}

const rowButtonStyle: React.CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "13px",
  color: "var(--ink-primary)",
  background: "transparent",
  border: "none",
  padding: 0,
  textAlign: "left",
};

const iconButtonClass =
  "flex h-6 w-6 shrink-0 items-center justify-center rounded transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]";

export function OpTreePanel({
  doc,
  catalog,
  schema,
  stepStates,
  stepErrors,
  stepStatus,
  stepDeviations,
  readOnly,
  freeMode,
  onAdd,
  onMove,
  onRemove,
  onToggle,
  onSelect,
  onAddBody,
  onRemoveBody,
  onSetResultBody,
  diffOverlay,
}: OpTreePanelProps) {
  const t = useT();
  const editable = !readOnly && !freeMode && !diffOverlay;
  const rows = useMemo(() => stepsSummary(doc, schema), [doc, schema]);
  const byBody = useMemo(() => {
    const map = new Map<string, StepSummary[]>();
    for (const b of doc.tree.bodies) map.set(b.name, []);
    for (const r of rows) map.get(r.body)?.push(r);
    return map;
  }, [rows, doc.tree.bodies]);
  const nById = useMemo(() => new Map(rows.map((r) => [r.step_id, r.n])), [rows]);

  // Paso fallido (para el tooltip «no ejecutado: el paso {n} falló» de los posteriores).
  const failedN = useMemo(() => {
    const failed = rows.find((r) => stepStates[r.step_id] === "failed");
    return failed ? failed.n : null;
  }, [rows, stepStates]);

  // Dropdown «Añadir operación»: agrupado por categoría en el orden del catálogo.
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => {
    const order: string[] = [];
    const map = new Map<string, { label: CadCatalogEntry; ops: CadCatalogEntry[] }>();
    for (const entry of catalog) {
      const key = entry.category_key ?? `cad.categories.${entry.category}`;
      if (!map.has(key)) {
        order.push(key);
        map.set(key, { label: entry, ops: [] });
      }
      map.get(key)!.ops.push(entry);
    }
    return order.map((k) => map.get(k)!);
  }, [catalog]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  /** Cuerpo y paso tras el que se inserta: el seleccionado, o el final del último cuerpo. */
  const insertionPoint = useCallback((): { body: string; after: string | null } => {
    const selected = doc.selectedStepId ? rows.find((r) => r.step_id === doc.selectedStepId) : null;
    if (selected) return { body: selected.body, after: selected.step_id };
    const last = doc.tree.bodies[doc.tree.bodies.length - 1];
    return { body: last.name, after: last.steps[last.steps.length - 1]?.step_id ?? null };
  }, [doc.selectedStepId, doc.tree.bodies, rows]);

  const pickOp = (op: string) => {
    const { body, after } = insertionPoint();
    setMenuOpen(false);
    onAdd(op, after, body);
  };

  // `Supr` borra el paso seleccionado cuando el foco está en el árbol (no en un input).
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!editable || !doc.selectedStepId) return;
    const target = e.target as HTMLElement;
    if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable) return;
    if (e.key === "Delete") {
      e.preventDefault();
      onRemove(doc.selectedStepId);
    }
  };

  // Drag HTML5 nativo dentro del mismo cuerpo.
  const dragging = useRef<{ stepId: string; body: string } | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const onDragStart = (row: StepSummary) => (e: DragEvent<HTMLDivElement>) => {
    dragging.current = { stepId: row.step_id, body: row.body };
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", row.step_id);
  };
  const onDragOver = (row: StepSummary) => (e: DragEvent<HTMLDivElement>) => {
    const d = dragging.current;
    if (!d || d.body !== row.body || d.stepId === row.step_id) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dropTarget !== row.step_id) setDropTarget(row.step_id);
  };
  const onDrop = (row: StepSummary) => (e: DragEvent<HTMLDivElement>) => {
    const d = dragging.current;
    dragging.current = null;
    setDropTarget(null);
    if (!d || d.body !== row.body || d.stepId === row.step_id) return;
    e.preventDefault();
    onMove(d.stepId, row.index);
  };
  const onDragEnd = () => {
    dragging.current = null;
    setDropTarget(null);
  };

  const stateTitle = (row: StepSummary, state: StepState): string => {
    switch (state) {
      case "ok":
        return t("cad.tree.stateOk");
      case "stale":
        return t("cad.tree.stateStale");
      case "failed":
        return t("cad.tree.stateFailed");
      case "running":
        return t("cad.tree.stateRunning");
      default:
        return row.enabled && failedN !== null && row.n > failedN
          ? t("cad.tree.notRun", { n: failedN })
          : t("cad.tree.stateDisabled");
    }
  };

  const canRemoveBody = doc.tree.bodies.length > 1 && editable && !!onRemoveBody;

  if (diffOverlay) {
    return (
      <div className="flex flex-col gap-4">
        <PanelHeader title={t("cad.tree.title")}>
          <Badge tone="dim">{t("cad.tree.steps", { n: rows.length })}</Badge>
          <Badge tone="warn">{t("cad.diff.badge")}</Badge>
        </PanelHeader>
        {diffOverlay}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4" onKeyDown={onKeyDown}>
      <PanelHeader title={t("cad.tree.title")}>
        <Badge tone="dim">{t("cad.tree.steps", { n: rows.length })}</Badge>
      </PanelHeader>

      {freeMode ? <Notice tone="warn">{t("cad.tree.freeModeNotice")}</Notice> : null}

      {!freeMode ? (
        <div ref={menuRef} className="relative flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            disabled={!editable || catalog.length === 0}
            title={!editable ? t("cad.tree.readOnlyTitle") : catalog.length === 0 ? t("cad.tree.catalogEmpty") : undefined}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className="flex h-8 items-center gap-2 rounded-lg px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              background: "transparent",
              color: "var(--ink-muted)",
              border: "1px solid var(--surface-3)",
            }}
          >
            <Plus size={14} aria-hidden="true" />
            {t("cad.tree.addOp")}
          </button>
          <button
            type="button"
            onClick={onAddBody}
            disabled={!editable}
            title={!editable ? t("cad.tree.readOnlyTitle") : undefined}
            className="flex h-8 items-center gap-2 rounded-lg px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              background: "transparent",
              color: "var(--ink-dim)",
              border: "1px solid var(--surface-3)",
            }}
          >
            <Plus size={14} aria-hidden="true" />
            {t("cad.tree.addBody")}
          </button>
          {menuOpen ? (
            <div
              role="menu"
              aria-label={t("cad.tree.addOp")}
              className="absolute left-0 z-20 flex max-h-80 min-w-56 flex-col overflow-auto rounded-lg py-1"
              style={{
                top: "100%",
                marginTop: "4px",
                background: "var(--surface-2)",
                border: "1px solid rgba(255,255,255,0.10)",
              }}
            >
              {groups.map((g) => {
                const Icon = iconFor(g.label.category);
                return (
                  <div key={g.label.category_key ?? g.label.category} className="flex flex-col">
                    <span className="px-3 pt-2 pb-1" style={labelStyle}>
                      {categoryLabel(t, g.label)}
                    </span>
                    {g.ops.map((entry) => (
                      <button
                        key={entry.op}
                        type="button"
                        role="menuitem"
                        onClick={() => pickOp(entry.op)}
                        className="flex w-full items-center gap-2 px-3 py-1.5 text-left transition-colors hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ring)]"
                        style={{
                          fontFamily: "var(--quasar-font-mono)",
                          fontSize: "13px",
                          color: "var(--ink-primary)",
                          background: "transparent",
                        }}
                      >
                        <Icon size={14} aria-hidden="true" style={{ color: "var(--ink-dim)" }} />
                        <span>{opLabel(t, entry.label_key, entry.op)}</span>
                        {opLabel(t, entry.label_key, entry.op) !== entry.op ? (
                          <span style={{ ...labelStyle, textTransform: "none", letterSpacing: 0 }}>{entry.op}</span>
                        ) : null}
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      <div
        role="tree"
        aria-label={t("cad.tree.title")}
        className="flex flex-col gap-3"
        style={freeMode ? { opacity: 0.55 } : undefined}
      >
        {doc.tree.bodies.map((body) => {
          const bodyRows = byBody.get(body.name) ?? [];
          const isResult = doc.tree.result_body === body.name;
          return (
            <div key={body.name} role="group" aria-label={t("cad.tree.body", { name: body.name })} className="flex flex-col gap-1">
              <div className="flex h-8 items-center gap-2">
                <span style={labelStyle}>{t("cad.tree.body", { name: body.name })}</span>
                {isResult ? <Badge tone="dim">{t("cad.tree.resultBadge")}</Badge> : null}
                {!isResult && editable && onSetResultBody ? (
                  <button
                    type="button"
                    onClick={() => onSetResultBody(body.name)}
                    className="rounded px-2 py-0.5 transition-colors hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                    style={{ ...labelStyle, textTransform: "none", letterSpacing: 0, background: "transparent", border: "none" }}
                  >
                    {t("cad.tree.useAsResult", { name: body.name })}
                  </button>
                ) : null}
                <span className="flex-1" />
                {canRemoveBody ? (
                  <button
                    type="button"
                    onClick={() => onRemoveBody?.(body.name)}
                    aria-label={t("cad.tree.removeBody", { name: body.name })}
                    title={t("cad.tree.removeBody", { name: body.name })}
                    className={`${iconButtonClass} hover:bg-[var(--surface-3)]`}
                    style={{ color: "var(--ink-dim)", background: "transparent", border: "none" }}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              <div className="flex flex-col gap-1" style={{ paddingLeft: "16px" }}>
                {bodyRows.map((row) => {
                  const state: StepState = stepStates[row.step_id] ?? (row.enabled ? "stale" : "disabled");
                  const selected = doc.selectedStepId === row.step_id;
                  const known = row.category !== null;
                  const Icon = iconFor(row.category);
                  const label = opLabel(t, row.label_key, row.op);
                  const error = stepErrors[row.step_id];
                  const title = stateTitle(row, state);
                  const unknownTitle = known ? undefined : t("cad.tree.unknownKind", { kind: row.op });
                  const geom = geomStatus(stepStatus?.[row.step_id]);
                  const deviations = stepDeviations?.[row.step_id] ?? [];
                  return (
                    <div key={row.step_id} className="flex flex-col gap-1">
                      <div
                        role="treeitem"
                        aria-selected={selected}
                        aria-level={2}
                        draggable={editable}
                        onDragStart={editable ? onDragStart(row) : undefined}
                        onDragOver={editable ? onDragOver(row) : undefined}
                        onDrop={editable ? onDrop(row) : undefined}
                        onDragEnd={editable ? onDragEnd : undefined}
                        onClick={() => onSelect(row.step_id)}
                        title={unknownTitle}
                        className="group flex h-8 items-center gap-1 rounded-md pr-1 transition-colors hover:bg-[var(--surface-2)]"
                        style={{
                          paddingLeft: "4px",
                          border: `1px solid ${selected ? "var(--electric)" : dropTarget === row.step_id ? "var(--ink-dim)" : "transparent"}`,
                          background: selected ? "rgba(58,160,255,0.08)" : undefined,
                          opacity: state === "disabled" && !row.enabled ? 0.55 : 1,
                          cursor: editable ? "grab" : "pointer",
                        }}
                      >
                        <GripVertical
                          size={14}
                          aria-hidden="true"
                          style={{ color: "var(--ink-dim)", visibility: editable ? "visible" : "hidden" }}
                        />
                        <StateDot state={state} title={title} />
                        <Icon size={14} aria-hidden="true" style={{ color: "var(--ink-dim)", marginLeft: "4px" }} />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelect(row.step_id);
                          }}
                          className="flex min-w-0 flex-1 items-baseline gap-2 truncate focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                          style={rowButtonStyle}
                        >
                          <span className="truncate">{label}</span>
                          {label !== row.op ? (
                            <span style={{ ...labelStyle, textTransform: "none", letterSpacing: 0 }}>{row.op}</span>
                          ) : null}
                          {row.summary ? (
                            <span className="truncate" style={{ ...labelStyle, textTransform: "none", letterSpacing: 0 }}>
                              {row.summary}
                            </span>
                          ) : null}
                        </button>
                        {geom ? (
                          <span className="shrink-0" title={t(`cad.tree.statusHint.${geom}`)}>
                            <Badge tone={GEOM_TONES[geom]}>{t(`cad.tree.status.${geom}`)}</Badge>
                          </span>
                        ) : null}
                        {row.promoted > 0 ? <Badge tone="dim">{t("cad.tree.paramChip", { k: row.promoted })}</Badge> : null}
                        {editable ? (
                          <>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggle(row.step_id);
                              }}
                              aria-label={row.enabled ? t("cad.tree.disable", { id: row.step_id }) : t("cad.tree.enable", { id: row.step_id })}
                              title={row.enabled ? t("cad.tree.disable", { id: row.step_id }) : t("cad.tree.enable", { id: row.step_id })}
                              className={`${iconButtonClass} opacity-0 hover:bg-[var(--surface-3)] focus-visible:opacity-100 group-hover:opacity-100`}
                              style={{ color: "var(--ink-dim)", background: "transparent", border: "none" }}
                            >
                              {row.enabled ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRemove(row.step_id);
                              }}
                              aria-label={t("cad.tree.remove", { id: row.step_id })}
                              title={t("cad.tree.remove", { id: row.step_id })}
                              className={`${iconButtonClass} opacity-0 hover:bg-[var(--surface-3)] focus-visible:opacity-100 group-hover:opacity-100`}
                              style={{ color: "var(--ink-dim)", background: "transparent", border: "none" }}
                            >
                              <Trash2 size={14} aria-hidden="true" />
                            </button>
                          </>
                        ) : null}
                      </div>
                      {error ? (
                        <div
                          role="alert"
                          style={{
                            fontFamily: "var(--quasar-font-mono)",
                            fontSize: "13px",
                            color: "var(--error)",
                            whiteSpace: "pre-wrap",
                            paddingLeft: "28px",
                          }}
                        >
                          {error}
                        </div>
                      ) : null}
                      {deviations.map((dev, i) => {
                        const causa = typeof dev.causa === "string" ? dev.causa : "";
                        const text = KNOWN_CAUSES.has(causa)
                          ? t(`cad.tree.deviation.${causa}`)
                          : typeof dev.detalle === "string" && dev.detalle
                            ? dev.detalle
                            : causa;
                        if (!text) return null;
                        return (
                          <div
                            key={`${row.step_id}-dev-${i}`}
                            style={{
                              fontFamily: "var(--quasar-font-mono)",
                              fontSize: "11px",
                              color: causa === "solido_invalido" ? "var(--error)" : "var(--warning)",
                              whiteSpace: "pre-wrap",
                              paddingLeft: "28px",
                            }}
                          >
                            {text}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      {nById.size === 0 ? <Notice tone="info">{t("cad.viewer.empty")}</Notice> : null}
    </div>
  );
}

export default OpTreePanel;
