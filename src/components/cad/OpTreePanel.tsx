"use client";

// OpTreePanel (09-15, 09-UI-SPEC §S2.2; D-146, D-158, D-39, D-159, CAD-16; rediseño 09-28) —
// el árbol de operaciones del editor CAD, dirigido por el catálogo que declara el backend.
//
// CERO catálogo en el frontend: el menú «Añadir operación» se construye con `catalog`
// (`x-cad-catalog` de `GET /cad-generators/schema`) agrupado por `category_key` en el orden del
// backend, con un filtro de texto; la etiqueta de cada op es `t(label_key)` con fallback al `op`
// literal si la clave no existe en esta versión; un `kind` que el schema declare y Studio no
// conozca se pinta con icono `Box` y su etiqueta del schema, nunca oculto (degradación honesta).
//
// Anatomía de una fila (09-28, panel flotante sobre el visor): 44px, dos líneas. Arriba el número
// de paso (mono 10), la etiqueta traducida (Inter 13 medium) y el `Badge` geométrico; abajo el
// resumen mono 11 con valores y unidades. A la izquierda el dot de regeneración (8px, con etiqueta
// textual en `title`/`aria-label`) y un TILE de 26px con el icono de la categoría tintado por
// categoría (tokens, `color-mix`); a la derecha el chip `{k} param`, el ojo (habilitar/
// deshabilitar), la papelera y el asa de arrastre (drag HTML5 nativo dentro del mismo cuerpo).
// Seleccionada ⇒ fondo electric al 12 % y barra de 3px `--electric-bright`. `Supr` borra el
// seleccionado (sin confirmación: es deshacible). El paso que falló en OCCT muestra su mensaje
// ÍNTEGRO bajo la fila (texto React escapado, T-09-12); los posteriores quedan `deshabilitada`
// con tooltip «no ejecutado: el paso {n} falló». Modo libre ⇒ `opacity .55`, sin controles y
// `Notice warn`; `readOnly` (degradado) ⇒ sin añadir/arrastrar/borrar; `diffOverlay` (09-19:
// propuesta de QUO pendiente) ⇒ la lista editable se sustituye por `<OpTreeDiff/>` y el árbol
// queda en sólo lectura hasta aceptar o rechazar. Copy por `t` bajo `cad.tree.*` / `cad.ops.*` /
// `cad.categories.*` (D-162).
//
// Estado GEOMÉTRICO ≠ estado de regeneración (09-25, G4, CAD-19): el dot sigue diciendo si el
// paso se regeneró (`StepState` ok/stale/failed/running/disabled, §S2.2) y NO se recolorea;
// lo que el worker sabe del sólido tras el paso (`steps[].status`: `sketch` sin volumen aún,
// `empty` volumen 0, `noop` sin efecto, `invalid` OCCT `isValid` falso) va en un `Badge`
// adicional junto a la etiqueta (`sketch` dim · `empty`/`noop` warn · `invalid` err; `ok` no
// pinta nada) y las `deviations` del worker (`solido_invalido`/`solido_vacio`/
// `operacion_sin_efecto`) bajo la fila del paso al que pertenecen, traducidas por
// `cad.tree.deviation.*` con el `detalle` literal del worker como respaldo para una causa que
// esta versión no conozca (texto React escapado, T-09-15). Ambas props son opcionales.
//
// El contenedor (cabecera con título/insignias/plegado) lo pone `FloatingPanel` desde el editor;
// este componente pinta SÓLO el cuerpo (acciones, lista, leyenda), también en el harness SSR.

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Box,
  Combine,
  Eye,
  EyeOff,
  Grid3x3,
  GripVertical,
  Layers,
  MoreVertical,
  PenTool,
  Plus,
  Search,
  Spline,
  Target,
  Trash2,
  Wand2,
} from "lucide-react";
import type { CadCatalogEntry, CadDeviation, CadSchemaResponse } from "@/lib/cadGenerators";
import { stepsSummary, type CadDocument, type StepSummary } from "@/lib/cadDocument";
import { Badge, Notice, labelStyle } from "@/components/phy/ui";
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
  /** Dibujo libre con líneas (cuerpo nuevo desde un contorno cerrado). */
  onDraw?: () => void;
  onRemoveBody?: (name: string) => void;
  onSetResultBody?: (name: string) => void;
  /**
   * 09-19 (D-153): con una propuesta de QUO pendiente el editor pasa aquí `<OpTreeDiff/>`;
   * reemplaza la lista editable por el diff superpuesto y fuerza sólo lectura (sin añadir,
   * arrastrar ni borrar) hasta que se acepte o rechace.
   */
  diffOverlay?: ReactNode;
}

/** Token de color por categoría (tile del icono y eyebrow del menú). Cero hex (RQ-G-5). */
const CATEGORY_TOKENS: Record<string, string> = {
  workplane: "var(--ink-muted)",
  sketch: "var(--electric)",
  solid: "var(--success)",
  modify: "var(--warning)",
  boolean: "var(--electric-bright)",
  pattern: "var(--ink-primary)",
  advanced: "var(--electric-dim)",
};

/** Icono de categoría como elemento (sin crear componentes en render: regla static-components). */
function CategoryIcon({ category, size }: { category: string | null; size: number }) {
  switch (category) {
    case "workplane":
      return <Layers size={size} aria-hidden="true" />;
    case "sketch":
      return <PenTool size={size} aria-hidden="true" />;
    case "modify":
      return <Wand2 size={size} aria-hidden="true" />;
    case "boolean":
      return <Combine size={size} aria-hidden="true" />;
    case "pattern":
      return <Grid3x3 size={size} aria-hidden="true" />;
    case "advanced":
      return <Spline size={size} aria-hidden="true" />;
    default:
      return <Box size={size} aria-hidden="true" />;
  }
}

function tokenFor(category: string | null): string {
  return (category && CATEGORY_TOKENS[category]) || "var(--ink-dim)";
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

/** Badge geométrico compacto (18px, mono 10.5) para caber en la segunda línea de la fila. */
function GeomBadge({ tone, children }: { tone: "dim" | "warn" | "err"; children: ReactNode }) {
  const palette = {
    dim: { color: "var(--ink-muted)", bg: "var(--surface-2)", border: "rgba(255,255,255,0.10)" },
    warn: { color: "var(--warning)", bg: "rgba(245,158,11,0.12)", border: "rgba(245,158,11,0.35)" },
    err: { color: "var(--error)", bg: "rgba(239,68,68,0.12)", border: "rgba(239,68,68,0.35)" },
  }[tone];
  return (
    <span
      className="inline-flex items-center rounded-full px-1.5"
      style={{ height: "18px", fontFamily: "var(--quasar-font-mono)", fontSize: "10.5px", color: palette.color, background: palette.bg, border: `1px solid ${palette.border}`, whiteSpace: "nowrap" }}
    >
      {children}
    </span>
  );
}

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

/** Tile de categoría: icono tintado sobre su color al 16 % (`color-mix`, tokens). */
export function CategoryTile({ category, size = 26 }: { category: string | null; size?: number }) {
  const token = tokenFor(category);
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-md"
      style={{ width: `${size}px`, height: `${size}px`, background: `color-mix(in oklch, ${token} 16%, transparent)`, color: token }}
    >
      <CategoryIcon category={category} size={Math.round(size * 0.58)} />
    </span>
  );
}

const iconButtonClass =
  "flex h-6 w-6 shrink-0 items-center justify-center rounded transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]";

const actionButtonClass =
  "inline-flex h-[30px] items-center gap-2 rounded-lg px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50";

const primaryActionStyle: CSSProperties = {
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "12px",
  fontWeight: 600,
  background: "rgba(58,160,255,0.10)",
  color: "var(--electric-bright)",
  border: "1px solid rgba(58,160,255,0.45)",
  cursor: "pointer",
};
const ghostActionStyle: CSSProperties = {
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "12px",
  background: "transparent",
  color: "var(--ink-muted)",
  border: "1px solid var(--surface-3)",
  cursor: "pointer",
};

const legendStyle: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "10.5px",
  color: "var(--ink-dim)",
};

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
  onDraw,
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

  // Menú «Añadir operación»: agrupado por categoría en el orden del catálogo, con filtro.
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);
  // El menú se monta en un PORTAL con posición fija: el cuerpo del panel flotante tiene scroll
  // propio y recortaba el desplegable cuando el árbol era corto (observación del fundador, 09-28).
  const popRef = useRef<HTMLDivElement>(null);
  const [menuPos, setMenuPos] = useState<{ left: number; top: number; maxH: number } | null>(null);
  const openMenu = () => {
    const anchor = menuRef.current?.getBoundingClientRect();
    if (anchor && typeof window !== "undefined") {
      const top = anchor.bottom + 4;
      setMenuPos({ left: anchor.left, top, maxH: Math.max(200, window.innerHeight - top - 16) });
    } else setMenuPos(null);
    setMenuOpen(true);
  };
  const groups = useMemo(() => {
    const order: string[] = [];
    const map = new Map<string, { label: CadCatalogEntry; ops: CadCatalogEntry[] }>();
    const q = query.trim().toLowerCase();
    for (const entry of catalog) {
      if (q) {
        const label = opLabel(t, entry.label_key, entry.op).toLowerCase();
        if (!label.includes(q) && !entry.op.toLowerCase().includes(q)) continue;
      }
      const key = entry.category_key ?? `cad.categories.${entry.category}`;
      if (!map.has(key)) {
        order.push(key);
        map.set(key, { label: entry, ops: [] });
      }
      map.get(key)!.ops.push(entry);
    }
    return order.map((k) => map.get(k)!);
  }, [catalog, query, t]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || popRef.current?.contains(target)) return;
      setMenuOpen(false);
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
  const insertionPoint = useCallback((): { body: string; after: string | null; n: number | null } => {
    const selected = doc.selectedStepId ? rows.find((r) => r.step_id === doc.selectedStepId) : null;
    if (selected) return { body: selected.body, after: selected.step_id, n: selected.n };
    const last = doc.tree.bodies[doc.tree.bodies.length - 1];
    const lastStep = last.steps[last.steps.length - 1];
    return { body: last.name, after: lastStep?.step_id ?? null, n: lastStep ? (nById.get(lastStep.step_id) ?? null) : null };
  }, [doc.selectedStepId, doc.tree.bodies, rows, nById]);

  const pickOp = (op: string) => {
    const { body, after } = insertionPoint();
    setMenuOpen(false);
    setQuery("");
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
  const insertion = insertionPoint();

  if (diffOverlay) {
    return (
      <div className="flex flex-col gap-4 p-4">
        <div className="flex items-center gap-2 flex-wrap">
          <Badge tone="dim">{t("cad.tree.steps", { n: rows.length })}</Badge>
          <Badge tone="warn">{t("cad.diff.badge")}</Badge>
        </div>
        {diffOverlay}
      </div>
    );
  }

  return (
    <div className="flex flex-col" onKeyDown={onKeyDown}>
      {freeMode ? (
        <div className="px-3 pt-3">
          <Notice tone="warn">{t("cad.tree.freeModeNotice")}</Notice>
        </div>
      ) : null}

      {!freeMode ? (
        <div ref={menuRef} className="relative flex items-center gap-2 px-3 py-2.5">
          <button
            type="button"
            onClick={() => (menuOpen ? setMenuOpen(false) : openMenu())}
            disabled={!editable || catalog.length === 0}
            title={!editable ? t("cad.tree.readOnlyTitle") : catalog.length === 0 ? t("cad.tree.catalogEmpty") : undefined}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className={actionButtonClass}
            style={primaryActionStyle}
          >
            <Plus size={14} aria-hidden="true" />
            {t("cad.tree.addOpShort")}
          </button>
          <button
            type="button"
            onClick={onAddBody}
            disabled={!editable}
            title={!editable ? t("cad.tree.readOnlyTitle") : undefined}
            className={actionButtonClass}
            style={ghostActionStyle}
          >
            <Plus size={14} aria-hidden="true" />
            {t("cad.tree.addBodyShort")}
          </button>
          {onDraw ? (
            <button
              type="button"
              onClick={onDraw}
              disabled={!editable}
              title={!editable ? t("cad.tree.readOnlyTitle") : t("cad.sketch.drawTitle")}
              className={actionButtonClass}
              style={ghostActionStyle}
            >
              <PenTool size={14} aria-hidden="true" />
              {t("cad.sketch.draw")}
            </button>
          ) : null}
          {menuOpen && typeof document !== "undefined" ? createPortal(
            <div
              ref={popRef}
              role="menu"
              aria-label={t("cad.tree.addOp")}
              className="z-50 flex w-72 flex-col overflow-hidden rounded-xl"
              style={{
                position: menuPos ? "fixed" : "absolute",
                left: menuPos ? `${menuPos.left}px` : "12px",
                top: menuPos ? `${menuPos.top}px` : "100%",
                maxHeight: menuPos ? `${menuPos.maxH}px` : undefined,
                background: "var(--surface-2)",
                border: "1px solid rgba(255,255,255,0.12)",
                boxShadow: "0 16px 40px rgba(0,0,0,0.5)",
              }}
            >
              <label className="flex h-10 items-center gap-2 px-3" style={{ borderBottom: "1px solid rgba(255,255,255,0.08)", color: "var(--ink-dim)" }}>
                <Search size={14} aria-hidden="true" />
                <input
                  type="text"
                  value={query}
                  autoFocus
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("cad.tree.searchOp")}
                  aria-label={t("cad.tree.searchOp")}
                  className="min-w-0 flex-1 bg-transparent outline-none"
                  style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "13px", color: "var(--ink-primary)", border: "none" }}
                />
              </label>
              <div className="flex min-h-0 flex-1 flex-col overflow-auto py-1" style={{ maxHeight: "420px" }}>
                {groups.map((g) => (
                  <div key={g.label.category_key ?? g.label.category} className="flex flex-col px-1.5 pb-1 pt-1.5">
                    <span className="px-2.5 pb-1 pt-1" style={{ ...labelStyle, fontSize: "10px", color: tokenFor(g.label.category) }}>
                      {categoryLabel(t, g.label)}
                    </span>
                    {g.ops.map((entry) => (
                      <button
                        key={entry.op}
                        type="button"
                        role="menuitem"
                        onClick={() => pickOp(entry.op)}
                        className="flex h-[34px] w-full items-center gap-2.5 rounded-md px-2.5 text-left transition-colors hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ring)]"
                        style={{ background: "transparent", border: "none", cursor: "pointer" }}
                      >
                        <CategoryTile category={entry.category} size={22} />
                        <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "13px", color: "var(--ink-primary)" }}>
                          {opLabel(t, entry.label_key, entry.op)}
                        </span>
                        <span className="ml-auto" style={{ ...labelStyle, textTransform: "none", letterSpacing: 0, fontSize: "10.5px" }}>
                          {entry.op}
                        </span>
                      </button>
                    ))}
                  </div>
                ))}
                {groups.length === 0 ? (
                  <span className="px-4 py-3" style={{ ...labelStyle, textTransform: "none", letterSpacing: 0 }}>
                    {t("cad.tree.searchEmpty")}
                  </span>
                ) : null}
              </div>
              <div className="px-3 py-2" style={{ ...legendStyle, borderTop: "1px solid rgba(255,255,255,0.08)" }}>
                {insertion.n !== null
                  ? t("cad.tree.insertAfter", { n: insertion.n, body: insertion.body })
                  : t("cad.tree.insertAtEnd", { body: insertion.body })}
              </div>
            </div>,
            document.body,
          ) : null}
        </div>
      ) : null}

      <div
        role="tree"
        aria-label={t("cad.tree.title")}
        className="flex flex-col px-1.5 pb-2"
        style={freeMode ? { opacity: 0.55 } : undefined}
      >
        {doc.tree.bodies.map((body) => {
          const bodyRows = byBody.get(body.name) ?? [];
          const isResult = doc.tree.result_body === body.name;
          return (
            <div key={body.name} role="group" aria-label={t("cad.tree.body", { name: body.name })} className="flex flex-col">
              <div className="mt-1 flex h-[30px] items-center gap-2 overflow-hidden pl-3.5 pr-2">
                <span className="min-w-0 truncate" title={body.name} style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "11px", color: "var(--ink-muted)", letterSpacing: "0.02em" }}>
                  {body.name}
                </span>
                {isResult ? <Badge tone="ok">{t("cad.tree.resultBadge")}</Badge> : null}
                <span className="flex-1" />
                {!isResult && editable && onSetResultBody ? (
                  <button
                    type="button"
                    onClick={() => onSetResultBody(body.name)}
                    aria-label={t("cad.tree.useAsResult", { name: body.name })}
                    title={t("cad.tree.useAsResult", { name: body.name })}
                    className={`${iconButtonClass} hover:bg-[var(--surface-3)]`}
                    style={{ color: "var(--ink-dim)", background: "transparent", border: "none" }}
                  >
                    <Target size={14} aria-hidden="true" />
                  </button>
                ) : null}
                {canRemoveBody ? (
                  <button
                    type="button"
                    onClick={() => onRemoveBody?.(body.name)}
                    aria-label={t("cad.tree.removeBody", { name: body.name })}
                    title={t("cad.tree.removeBody", { name: body.name })}
                    className={`${iconButtonClass} hover:bg-[var(--surface-3)]`}
                    style={{ color: "var(--ink-dim)", background: "transparent", border: "none" }}
                  >
                    <MoreVertical size={14} aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              <div className="flex flex-col gap-0.5">
                {bodyRows.map((row) => {
                  const state: StepState = stepStates[row.step_id] ?? (row.enabled ? "stale" : "disabled");
                  const selected = doc.selectedStepId === row.step_id;
                  const known = row.category !== null;
                  const label = opLabel(t, row.label_key, row.op);
                  const error = stepErrors[row.step_id];
                  const title = stateTitle(row, state);
                  const unknownTitle = known ? undefined : t("cad.tree.unknownKind", { kind: row.op });
                  const geom = geomStatus(stepStatus?.[row.step_id]);
                  const deviations = stepDeviations?.[row.step_id] ?? [];
                  const isDrop = dropTarget === row.step_id;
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
                        title={unknownTitle ?? (label !== row.op ? row.op : undefined)}
                        className="group relative flex h-11 items-center gap-2.5 overflow-hidden rounded-lg pr-2 transition-colors hover:bg-[var(--surface-2)]"
                        style={{
                          paddingLeft: "14px",
                          background: selected ? "rgba(58,160,255,0.12)" : isDrop ? "rgba(105,185,255,0.06)" : undefined,
                          boxShadow: isDrop ? "inset 0 2px 0 var(--electric-bright)" : undefined,
                          opacity: state === "disabled" && !row.enabled ? 0.55 : 1,
                          cursor: editable ? "grab" : "pointer",
                        }}
                      >
                        {selected ? (
                          <span
                            aria-hidden="true"
                            className="absolute left-0 rounded-full"
                            style={{ top: "8px", bottom: "8px", width: "3px", background: "var(--electric-bright)" }}
                          />
                        ) : null}
                        <StateDot state={state} title={title} />
                        <CategoryTile category={row.category} />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelect(row.step_id);
                          }}
                          className="flex min-w-0 flex-1 flex-col items-stretch gap-px text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                          style={{ background: "transparent", border: "none", padding: 0, cursor: "inherit" }}
                        >
                          <span className="flex min-w-0 items-center gap-1.5 overflow-hidden">
                            <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "10px", color: "var(--ink-dim)" }}>{row.n}</span>
                            <span
                              className="truncate"
                              style={{
                                fontFamily: "var(--quasar-font-sans)",
                                fontSize: "13px",
                                fontWeight: 500,
                                color: state === "failed" ? "var(--error)" : "var(--ink-primary)",
                              }}
                            >
                              {label}
                            </span>
                          </span>
                          <span className="flex min-w-0 items-center gap-1.5 overflow-hidden">
                            {row.summary ? (
                              <span className="truncate" style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "11px", color: "var(--ink-dim)" }}>
                                {row.summary}
                              </span>
                            ) : null}
                            {geom ? (
                              <span className="shrink-0" title={t(`cad.tree.statusHint.${geom}`)}>
                                <GeomBadge tone={GEOM_TONES[geom]}>{t(`cad.tree.status.${geom}`)}</GeomBadge>
                              </span>
                            ) : null}
                          </span>
                        </button>
                        {row.promoted > 0 ? (
                          <span
                            className="inline-flex shrink-0 items-center rounded-full px-2"
                            style={{
                              height: "20px",
                              fontFamily: "var(--quasar-font-mono)",
                              fontSize: "11px",
                              color: "var(--electric)",
                              background: "rgba(58,160,255,0.14)",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {t("cad.tree.paramChip", { k: row.promoted })}
                          </span>
                        ) : null}
                        {editable ? (
                          <span
                            className="absolute inset-y-0 right-0 flex items-center gap-0.5 pl-6 pr-2 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100"
                            style={{ background: "linear-gradient(90deg, transparent, var(--surface-2) 30%)" }}
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggle(row.step_id);
                              }}
                              aria-label={row.enabled ? t("cad.tree.disable", { id: row.step_id }) : t("cad.tree.enable", { id: row.step_id })}
                              title={row.enabled ? t("cad.tree.disable", { id: row.step_id }) : t("cad.tree.enable", { id: row.step_id })}
                              className={`${iconButtonClass} hover:bg-[var(--surface-3)]`}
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
                              className={`${iconButtonClass} hover:bg-[var(--surface-3)]`}
                              style={{ color: "var(--ink-dim)", background: "transparent", border: "none" }}
                            >
                              <Trash2 size={14} aria-hidden="true" />
                            </button>
                            <GripVertical size={14} aria-hidden="true" style={{ color: "var(--ink-dim)", flexShrink: 0 }} />
                          </span>
                        ) : null}
                      </div>
                      {error ? (
                        <div
                          role="alert"
                          className="mx-2 mb-1 rounded-lg px-2.5 py-2"
                          style={{
                            marginLeft: "46px",
                            fontFamily: "var(--quasar-font-mono)",
                            fontSize: "12px",
                            lineHeight: 1.5,
                            color: "var(--error)",
                            background: "rgba(239,68,68,0.10)",
                            border: "1px solid rgba(239,68,68,0.35)",
                            whiteSpace: "pre-wrap",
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
                              paddingLeft: "46px",
                              paddingRight: "8px",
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
      {nById.size === 0 ? (
        <div className="px-3 pb-3">
          <Notice tone="info">{t("cad.viewer.empty")}</Notice>
        </div>
      ) : null}

      {/* Leyenda de estados (dots sin `aria-label`: son decorativos, el estado real va en cada fila). */}
      <div className="flex items-center gap-3 overflow-hidden px-4 py-2.5" style={{ ...legendStyle, borderTop: "1px solid rgba(255,255,255,0.08)" }}>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block h-2 w-2 rounded-full" style={{ background: DOT_COLORS.ok }} />
          {t("cad.tree.legendOk")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block h-2 w-2 rounded-full" style={{ background: DOT_COLORS.stale }} />
          {t("cad.tree.legendStale")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block h-2 w-2 rounded-full" style={{ background: DOT_COLORS.failed }} />
          {t("cad.tree.legendFailed")}
        </span>
        <span className="ml-auto min-w-0 truncate">{t("cad.tree.legendHint")}</span>
      </div>
    </div>
  );
}

export default OpTreePanel;
