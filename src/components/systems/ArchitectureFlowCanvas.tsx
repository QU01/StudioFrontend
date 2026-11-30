"use client";

// Diagrama de flujo funcional de la arquitectura 2.0 (fase 21, SYS-50, D-435, D-437, D-438).
//
// - Comparte `expandedIds` y `selectedFunctionId` con `AllocationMatrix` en la misma pantalla: plegar,
//   expandir o seleccionar aquí se refleja allí y al revés (D-435, D-438).
// - Nodos = funciones visibles de `visibleFunctionsForTree`; aristas = `canonicalFunctionFlows` con el
//   mismo `expandedIds` (una arista por par origen → destino con todos sus flujos como etiquetas). Las
//   que vienen de una rama plegada (`rolledUp`) van discontinuas y no se pueden borrar desde aquí.
// - Disposición por capas en TypeScript puro (Kahn con rotura de ciclos, acotada por el número de
//   funciones visibles, T-21-21): las fuentes a la izquierda, los sumideros a la derecha; dentro de cada
//   columna se respeta el orden DFS del árbol, así que plegar una rama no recoloca las demás al azar.
// - En edición, arrastrar de una función a otra abre un formulario en línea (nombre obligatorio, tipo y
//   unidad opcionales) antes de crear el flujo (D-437). Nunca se crea un flujo de una función a sí misma.
// - Todo texto de la spec (ids, nombres, etiquetas, unidades) se pinta como texto de React (T-21-19).

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getSmoothStepPath,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeProps,
  type EdgeTypes,
  type Node,
  type NodeChange,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { ArrowDownRight, ArrowUpRight, ChevronDown, ChevronRight, X } from "lucide-react";
import { useT, type Translate } from "@/lib/i18n";
import { canonicalFunctionFlows, visibleFunctionsForTree } from "@/lib/systemsModel";
import type { SystemFunctionJson, TipoFlujo } from "@/lib/systemsTypes";
import { FOCUS_RING, SysButton, TONES } from "./ui";

const MONO = "var(--quasar-font-mono)";
const NODE_W = 232;
const COL_W = 320;
const ROW_H = 112;
const DEPTH_INDENT = 20;
const DEFAULT_HEIGHT = 480;

const TIPOS_FLUJO: readonly TipoFlujo[] = [
  "material",
  "energia",
  "informacion",
  "mecanico",
  "termico",
  "electrico",
  "otro",
];

const normFlowName = (nombre: string) => nombre.trim().toLowerCase();
const flowKey = (source: string, target: string, nombre: string) =>
  `${source}\u0000${target}\u0000${normFlowName(nombre)}`;

// ── Tipos públicos ───────────────────────────────────────────────────────────

export interface NewFunctionFlow {
  sourceId: string;
  targetId: string;
  nombre: string;
  flujo: TipoFlujo | null;
  unidad: string | null;
}

export interface FunctionFlowRef {
  sourceId: string;
  targetId: string;
  nombre: string;
}

export interface ArchitectureFlowCanvasProps {
  functions: SystemFunctionJson[];
  expandedIds: Set<string>;
  onToggleExpand: (funcId: string) => void;
  selectedFunctionId: string | null;
  onSelectFunction: (funcId: string | null) => void;
  coveredFunctionIds: Set<string>;
  uncoveredLeafFunctionIds: Set<string>;
  editable?: boolean;
  onCreateFlow?: (flow: NewFunctionFlow) => void;
  onDeleteFlow?: (flow: FunctionFlowRef) => void;
  height?: number;
}

// ── Datos de nodos y aristas (alias `type`: xyflow exige Record<string, unknown>) ──

type CoverageState = "covered" | "uncovered" | "none";

type FunctionNodeData = {
  fnId: string;
  nombre: string;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
  coverage: CoverageState;
  boundaryIn: number;
  boundaryOut: number;
};

type FunctionFlowNodeType = Node<FunctionNodeData, "sysFunction">;

type FlowLabel = {
  nombre: string;
  flujo: TipoFlujo | null;
  unidad: string | null;
  rolledUp: boolean;
};

type FunctionFlowEdgeData = {
  sourceId: string;
  targetId: string;
  flows: FlowLabel[];
  rolledUp: boolean;
};

type FunctionFlowEdgeType = Edge<FunctionFlowEdgeData, "sysFlow">;

// Callbacks del lienzo para los tipos de nodo y arista, que viven a nivel de módulo.
interface CanvasContextValue {
  t: Translate;
  editable: boolean;
  onToggleExpand: (funcId: string) => void;
  onDeleteFlow?: (flow: FunctionFlowRef) => void;
}

const CanvasContext = createContext<CanvasContextValue | null>(null);

function useCanvasContext(): CanvasContextValue {
  const ctx = useContext(CanvasContext);
  if (!ctx) throw new Error("ArchitectureFlowCanvas: nodo o arista fuera del lienzo");
  return ctx;
}

// ── Nodo de función ──────────────────────────────────────────────────────────

const COVERAGE_TONE: Record<CoverageState, { color: string; bg: string } | null> = {
  covered: { color: TONES.success.text, bg: TONES.success.chipBg },
  uncovered: { color: TONES.error.text, bg: TONES.error.chipBg },
  none: null,
};

function FunctionFlowNode({ data, selected }: NodeProps<FunctionFlowNodeType>) {
  const { t, onToggleExpand } = useCanvasContext();
  const tone = COVERAGE_TONE[data.coverage];
  const toggleLabel = t(data.expanded ? "systems.arch.canvas.collapse" : "systems.arch.canvas.expand", {
    name: data.nombre,
  });
  const border = selected
    ? "2px solid #3AA0FF"
    : data.coverage === "uncovered"
      ? `1px solid ${TONES.error.emphasis?.border ?? TONES.error.text}`
      : "1px solid var(--sys-line, #2A3442)";
  return (
    <div
      style={{
        width: NODE_W,
        boxSizing: "border-box",
        padding: selected ? "9px 11px" : "10px 12px",
        borderRadius: 12,
        background: selected ? "rgba(58,160,255,0.14)" : "var(--surface-2)",
        border,
        borderStyle: data.expanded && !selected ? "dashed" : undefined,
        color: "var(--ink-primary)",
        display: "flex",
        flexDirection: "column",
        gap: 6,
        boxShadow: selected ? "0 0 0 3px rgba(58,160,255,0.18)" : undefined,
      }}
    >
      <Handle type="target" position={Position.Left} />
      <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
        {data.hasChildren ? (
          <button
            type="button"
            className={`nodrag nopan ${FOCUS_RING}`}
            aria-label={toggleLabel}
            aria-expanded={data.expanded}
            title={toggleLabel}
            onClick={(e) => {
              e.stopPropagation();
              onToggleExpand(data.fnId);
            }}
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              width: 22,
              height: 22,
              flexShrink: 0,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 6,
              border: "1px solid var(--sys-control-border, #2C3746)",
              background: "var(--surface-3)",
              color: "var(--ink-primary)",
              cursor: "pointer",
              padding: 0,
            }}
          >
            {data.expanded ? (
              <ChevronDown size={14} aria-hidden="true" />
            ) : (
              <ChevronRight size={14} aria-hidden="true" />
            )}
          </button>
        ) : null}
        <span style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)", flexShrink: 0 }}>{data.fnId}</span>
        {tone ? (
          <span
            title={t(data.coverage === "covered" ? "systems.arch.canvas.covered" : "systems.arch.coverage.functionUncovered")}
            style={{
              marginLeft: "auto",
              flexShrink: 0,
              fontSize: 11,
              lineHeight: "16px",
              padding: "0 6px",
              borderRadius: 999,
              color: tone.color,
              background: tone.bg,
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
            }}
          >
            <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: 999, background: tone.color }} />
            {t(data.coverage === "covered" ? "systems.arch.canvas.covered" : "systems.arch.canvas.uncovered")}
          </span>
        ) : null}
      </div>
      <div
        style={{
          fontSize: 14,
          lineHeight: 1.35,
          fontWeight: 600,
          overflow: "hidden",
          textOverflow: "ellipsis",
          display: "-webkit-box",
          WebkitLineClamp: 2,
          WebkitBoxOrient: "vertical",
        }}
        title={data.nombre}
      >
        {data.nombre}
      </div>
      {data.boundaryIn > 0 || data.boundaryOut > 0 ? (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {data.boundaryIn > 0 ? (
            <BoundaryBadge
              icon="in"
              n={data.boundaryIn}
              label={t("systems.arch.canvas.boundaryIn", { n: data.boundaryIn })}
            />
          ) : null}
          {data.boundaryOut > 0 ? (
            <BoundaryBadge
              icon="out"
              n={data.boundaryOut}
              label={t("systems.arch.canvas.boundaryOut", { n: data.boundaryOut })}
            />
          ) : null}
        </div>
      ) : null}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

function BoundaryBadge({ icon, n, label }: { icon: "in" | "out"; n: number; label: string }) {
  const Icon = icon === "in" ? ArrowDownRight : ArrowUpRight;
  return (
    <span
      title={label}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 3,
        fontSize: 11,
        lineHeight: "16px",
        padding: "0 6px",
        borderRadius: 999,
        color: TONES.info.text,
        background: TONES.info.chipBg,
      }}
    >
      <Icon size={11} aria-hidden="true" />
      <span aria-hidden="true">{n}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

// ── Arista de flujo ──────────────────────────────────────────────────────────

function FunctionFlowEdge({
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  data,
}: EdgeProps<FunctionFlowEdgeType>) {
  const { t, editable, onDeleteFlow } = useCanvasContext();
  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });
  const rolledUp = data?.rolledUp === true;
  const flows = data?.flows ?? [];
  return (
    <>
      <BaseEdge
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: rolledUp ? "var(--ink-dim, #78909C)" : "var(--electric, #3AA0FF)",
          strokeWidth: 1.5,
          strokeDasharray: rolledUp ? "5 4" : undefined,
        }}
      />
      {flows.length > 0 ? (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan"
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: "all",
              display: "flex",
              flexDirection: "column",
              gap: 2,
              padding: "3px 6px",
              borderRadius: 8,
              background: "var(--surface-1, #0D1219)",
              border: `1px ${rolledUp ? "dashed" : "solid"} var(--sys-line, #2A3442)`,
              maxWidth: 220,
            }}
          >
            {flows.map((flow) => {
              const canDelete = editable && Boolean(onDeleteFlow) && !flow.rolledUp && data !== undefined;
              return (
                <div
                  key={normFlowName(flow.nombre)}
                  title={flow.rolledUp ? t("systems.arch.canvas.rolledUp") : undefined}
                  style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11, lineHeight: "16px" }}
                >
                  <span
                    style={{
                      color: "var(--ink-primary)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      minWidth: 0,
                    }}
                  >
                    {flow.nombre}
                  </span>
                  {flow.flujo ? (
                    <span
                      style={{
                        flexShrink: 0,
                        padding: "0 4px",
                        borderRadius: 4,
                        color: TONES.neutral.text,
                        background: TONES.neutral.chipBg,
                      }}
                    >
                      {t(`systems.arch.flow.types.${flow.flujo}`)}
                    </span>
                  ) : null}
                  {flow.unidad ? (
                    <span style={{ flexShrink: 0, fontFamily: MONO, color: "var(--ink-muted)" }}>{flow.unidad}</span>
                  ) : null}
                  {canDelete && data ? (
                    <button
                      type="button"
                      className={FOCUS_RING}
                      aria-label={t("systems.arch.canvas.deleteFlow", { name: flow.nombre })}
                      title={t("systems.arch.canvas.deleteFlow", { name: flow.nombre })}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteFlow?.({ sourceId: data.sourceId, targetId: data.targetId, nombre: flow.nombre });
                      }}
                      style={{
                        flexShrink: 0,
                        width: 18,
                        height: 18,
                        padding: 0,
                        borderRadius: 999,
                        border: "1px solid rgba(255,255,255,0.16)",
                        background: "transparent",
                        color: "var(--ink-muted)",
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <X size={10} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}

// Tipos a nivel de módulo: nunca dentro del render (evita recrear nodos en xyflow).
const NODE_TYPES: NodeTypes = { sysFunction: FunctionFlowNode };
const EDGE_TYPES: EdgeTypes = { sysFlow: FunctionFlowEdge };

// ── Disposición por capas (pura) ─────────────────────────────────────────────

interface LayoutInput {
  ids: string[];
  depthById: Map<string, number>;
  parentById: Map<string, string | null>;
  flows: Array<{ source: string; target: string }>;
}

/**
 * Columna de cada función visible: Kahn sobre los flujos internos visibles (peso 1) y la relación
 * padre → hija visible (peso 0, la hija nunca queda a la izquierda de su padre expandido). Cuando un
 * ciclo atasca la cola se libera el primer nodo pendiente en orden DFS con la columna que ya tenga.
 * Cada nodo se procesa una vez: el bucle está acotado por `ids.length` (T-21-21).
 */
function layeredPositions(input: LayoutInput): Map<string, { x: number; y: number }> {
  const { ids, depthById, parentById, flows } = input;
  const order = new Map(ids.map((id, i) => [id, i]));
  const out = new Map<string, Array<{ to: string; w: number }>>();
  const indeg = new Map<string, number>(ids.map((id) => [id, 0]));
  const seenEdge = new Set<string>();
  const addEdge = (from: string, to: string, w: number) => {
    if (from === to || !order.has(from) || !order.has(to)) return;
    const k = `${from}\u0000${to}\u0000${w}`;
    if (seenEdge.has(k)) return;
    seenEdge.add(k);
    const list = out.get(from) ?? [];
    list.push({ to, w });
    out.set(from, list);
    indeg.set(to, (indeg.get(to) ?? 0) + 1);
  };
  for (const id of ids) {
    const p = parentById.get(id);
    if (p) addEdge(p, id, 0);
  }
  for (const f of flows) addEdge(f.source, f.target, 1);

  const rank = new Map<string, number>(ids.map((id) => [id, 0]));
  const done = new Set<string>();
  const ready = ids.filter((id) => (indeg.get(id) ?? 0) === 0);
  for (let step = 0; step < ids.length; step++) {
    let next: string | undefined;
    if (ready.length > 0) {
      // El primero en orden DFS entre los listos: disposición estable.
      let best = 0;
      for (let i = 1; i < ready.length; i++) {
        if ((order.get(ready[i]) ?? 0) < (order.get(ready[best]) ?? 0)) best = i;
      }
      next = ready.splice(best, 1)[0];
    } else {
      next = ids.find((id) => !done.has(id));
    }
    if (next === undefined) break;
    if (done.has(next)) continue;
    done.add(next);
    const r = rank.get(next) ?? 0;
    for (const { to, w } of out.get(next) ?? []) {
      if (done.has(to)) continue;
      rank.set(to, Math.max(rank.get(to) ?? 0, r + w));
      const d = (indeg.get(to) ?? 0) - 1;
      indeg.set(to, d);
      if (d === 0) ready.push(to);
    }
  }

  const byColumn = new Map<number, string[]>();
  for (const id of ids) {
    const r = rank.get(id) ?? 0;
    const col = byColumn.get(r) ?? [];
    col.push(id);
    byColumn.set(r, col);
  }
  const pos = new Map<string, { x: number; y: number }>();
  for (const [r, col] of byColumn) {
    col.forEach((id, i) => {
      pos.set(id, { x: r * COL_W + (depthById.get(id) ?? 0) * DEPTH_INDENT, y: i * ROW_H });
    });
  }
  return pos;
}

// ── Formulario en línea de flujo nuevo (D-437) ───────────────────────────────

function NewFlowForm({
  sourceName,
  targetName,
  isDuplicate,
  onConfirm,
  onCancel,
}: {
  sourceName: string;
  targetName: string;
  isDuplicate: (nombre: string) => boolean;
  onConfirm: (values: { nombre: string; flujo: TipoFlujo | null; unidad: string | null }) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [nombre, setNombre] = useState("");
  const [flujo, setFlujo] = useState<TipoFlujo | "">("");
  const [unidad, setUnidad] = useState("");
  const [error, setError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const name = nombre.trim();
    if (name === "") {
      setError(t("systems.arch.flow.nameRequired"));
      return;
    }
    if (isDuplicate(name)) {
      setError(t("systems.arch.flow.duplicate", { source: sourceName, target: targetName }));
      return;
    }
    onConfirm({ nombre: name, flujo: flujo === "" ? null : flujo, unidad: unidad.trim() === "" ? null : unidad.trim() });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onCancel();
    }
  };

  const fieldStyle: CSSProperties = {
    height: 32,
    borderRadius: 8,
    border: "1px solid var(--sys-control-border, #2C3746)",
    background: "var(--surface-3)",
    color: "var(--ink-primary)",
    padding: "0 8px",
    fontSize: 13,
    width: "100%",
    boxSizing: "border-box",
  };
  const labelStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "var(--ink-muted)" };

  return (
    <form
      role="dialog"
      aria-label={t("systems.arch.flow.title")}
      onSubmit={submit}
      onKeyDown={onKeyDown}
      className="nodrag nopan nowheel"
      style={{
        position: "absolute",
        top: 12,
        right: 12,
        zIndex: 10,
        width: 300,
        maxWidth: "calc(100% - 24px)",
        display: "flex",
        flexDirection: "column",
        gap: 10,
        padding: 14,
        borderRadius: 12,
        background: "var(--surface-2)",
        border: "1px solid rgba(58,160,255,0.45)",
        boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
        color: "var(--ink-primary)",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <strong style={{ fontSize: 14 }}>{t("systems.arch.flow.title")}</strong>
        <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
          {t("systems.arch.flow.route", { source: sourceName, target: targetName })}
        </span>
      </div>
      <label style={labelStyle}>
        {t("systems.arch.flow.name")}
        <input
          ref={nameRef}
          required
          value={nombre}
          onChange={(e) => {
            setNombre(e.target.value);
            if (error) setError(null);
          }}
          placeholder={t("systems.arch.flow.namePlaceholder")}
          aria-invalid={error ? true : undefined}
          className={FOCUS_RING}
          style={fieldStyle}
        />
      </label>
      <div style={{ display: "flex", gap: 8 }}>
        <label style={{ ...labelStyle, flex: 1 }}>
          {t("systems.arch.flow.type")}
          <select
            value={flujo}
            onChange={(e) => setFlujo(e.target.value as TipoFlujo | "")}
            className={FOCUS_RING}
            style={fieldStyle}
          >
            <option value="">{t("systems.arch.flow.typeNone")}</option>
            {TIPOS_FLUJO.map((tipo) => (
              <option key={tipo} value={tipo}>
                {t(`systems.arch.flow.types.${tipo}`)}
              </option>
            ))}
          </select>
        </label>
        <label style={{ ...labelStyle, width: 96 }}>
          {t("systems.arch.flow.unit")}
          <input
            value={unidad}
            onChange={(e) => setUnidad(e.target.value)}
            placeholder={t("systems.arch.flow.unitPlaceholder")}
            className={FOCUS_RING}
            style={{ ...fieldStyle, fontFamily: MONO }}
          />
        </label>
      </div>
      {error ? (
        <p role="alert" style={{ margin: 0, fontSize: 12, color: TONES.error.text }}>
          {error}
        </p>
      ) : null}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <SysButton variant="ghost" size="compact" onClick={onCancel}>
          {t("systems.arch.flow.cancel")}
        </SysButton>
        <SysButton variant="primary" size="compact" type="submit">
          {t("systems.arch.flow.confirm")}
        </SysButton>
      </div>
    </form>
  );
}

// ── Reencuadre al cambiar el conjunto visible ────────────────────────────────

function RefitOnChange({ signature }: { signature: string }) {
  const { fitView } = useReactFlow();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    void fitView({ padding: 0.2, duration: 200 });
  }, [signature, fitView]);
  return null;
}

// ── Lienzo ───────────────────────────────────────────────────────────────────

type PendingFlow = { sourceId: string; targetId: string };

function ArchitectureFlowCanvasInner({
  functions,
  expandedIds,
  onToggleExpand,
  selectedFunctionId,
  onSelectFunction,
  coveredFunctionIds,
  uncoveredLeafFunctionIds,
  editable = false,
  onCreateFlow,
  onDeleteFlow,
  height = DEFAULT_HEIGHT,
}: ArchitectureFlowCanvasProps) {
  const t = useT();
  const [pending, setPending] = useState<PendingFlow | null>(null);
  const [dragged, setDragged] = useState<Record<string, { x: number; y: number }>>({});
  const [measured, setMeasured] = useState<Record<string, { width: number; height: number }>>({});

  const rows = useMemo(() => visibleFunctionsForTree(functions, expandedIds), [functions, expandedIds]);
  const folded = useMemo(() => canonicalFunctionFlows(functions, expandedIds), [functions, expandedIds]);

  const nameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const f of functions ?? []) if (!m.has(f.id)) m.set(f.id, f.nombre);
    return m;
  }, [functions]);

  const layout = useMemo(() => {
    const ids = rows.map((r) => r.fn.id);
    const visible = new Set(ids);
    const depthById = new Map(rows.map((r) => [r.fn.id, r.depth]));
    const parentById = new Map<string, string | null>(
      rows.map((r) => {
        const p = r.fn.parent_id ?? null;
        return [r.fn.id, p !== null && visible.has(p) && r.depth > 0 ? p : null];
      }),
    );
    return layeredPositions({
      ids,
      depthById,
      parentById,
      flows: folded.flujos.map((f) => ({ source: f.source_id, target: f.target_id })),
    });
  }, [rows, folded]);

  const nodes = useMemo<FunctionFlowNodeType[]>(() => {
    const boundaryIn = new Map<string, number>();
    const boundaryOut = new Map<string, number>();
    for (const b of folded.flujos_frontera) {
      const m = b.direccion === "entrada" ? boundaryIn : boundaryOut;
      m.set(b.function_id, (m.get(b.function_id) ?? 0) + 1);
    }
    return rows.map((r) => {
      const id = r.fn.id;
      const coverage: CoverageState = uncoveredLeafFunctionIds.has(id)
        ? "uncovered"
        : coveredFunctionIds.has(id)
          ? "covered"
          : "none";
      return {
        id,
        type: "sysFunction" as const,
        position: dragged[id] ?? layout.get(id) ?? { x: 0, y: 0 },
        ...(measured[id] ? { measured: measured[id] } : null),
        selected: id === selectedFunctionId,
        data: {
          fnId: id,
          nombre: r.fn.nombre,
          depth: r.depth,
          hasChildren: r.hasChildren,
          expanded: r.expanded,
          coverage,
          boundaryIn: boundaryIn.get(id) ?? 0,
          boundaryOut: boundaryOut.get(id) ?? 0,
        },
      };
    });
  }, [rows, folded, layout, dragged, measured, selectedFunctionId, coveredFunctionIds, uncoveredLeafFunctionIds]);

  const edges = useMemo<FunctionFlowEdgeType[]>(() => {
    const byPair = new Map<string, FunctionFlowEdgeType>();
    for (const f of folded.flujos) {
      const pair = `${f.source_id}\u0000${f.target_id}`;
      const label: FlowLabel = { nombre: f.nombre, flujo: f.flujo, unidad: f.unidad, rolledUp: f.rolledUp };
      const prev = byPair.get(pair);
      if (prev && prev.data) {
        prev.data.flows.push(label);
        prev.data.rolledUp = prev.data.rolledUp || f.rolledUp;
        continue;
      }
      byPair.set(pair, {
        id: `flow\u0000${pair}`,
        source: f.source_id,
        target: f.target_id,
        type: "sysFlow" as const,
        markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18 },
        data: { sourceId: f.source_id, targetId: f.target_id, flows: [label], rolledUp: f.rolledUp },
      });
    }
    return [...byPair.values()];
  }, [folded]);

  // Flujos ya declarados (sin plegar) para detectar duplicados antes de crear.
  const declaredFlowKeys = useMemo(
    () => new Set(canonicalFunctionFlows(functions).flujos.map((f) => flowKey(f.source_id, f.target_id, f.nombre))),
    [functions],
  );

  const onNodesChange = useCallback(
    (changes: NodeChange<FunctionFlowNodeType>[]) => {
      // xyflow vuelve a adoptar cada nodo nuevo con el `measured` que traiga el objeto: sin guardarlo
      // aquí, cada clic de selección ocultaría los nodos un fotograma y desmontaría las aristas.
      const sizes = changes.filter(
        (c): c is Extract<NodeChange<FunctionFlowNodeType>, { type: "dimensions" }> =>
          c.type === "dimensions" && c.dimensions !== undefined,
      );
      if (sizes.length > 0) {
        setMeasured((prev) => {
          let next: typeof prev | null = null;
          for (const s of sizes) {
            if (!s.dimensions) continue;
            const old = prev[s.id];
            if (old && old.width === s.dimensions.width && old.height === s.dimensions.height) continue;
            next ??= { ...prev };
            next[s.id] = { width: s.dimensions.width, height: s.dimensions.height };
          }
          return next ?? prev;
        });
      }
      if (!editable) return;
      const moves = changes.filter(
        (c): c is Extract<NodeChange<FunctionFlowNodeType>, { type: "position" }> =>
          c.type === "position" && c.position !== undefined,
      );
      if (moves.length === 0) return;
      setDragged((prev) => {
        const next = { ...prev };
        for (const m of moves) if (m.position) next[m.id] = { x: m.position.x, y: m.position.y };
        return next;
      });
    },
    [editable],
  );

  const isValidConnection = useCallback(
    (c: Connection | Edge) => Boolean(c.source && c.target && c.source !== c.target),
    [],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      if (!editable || !onCreateFlow) return;
      if (!c.source || !c.target || c.source === c.target) return;
      setPending({ sourceId: c.source, targetId: c.target });
    },
    [editable, onCreateFlow],
  );

  const ctx = useMemo<CanvasContextValue>(
    () => ({ t, editable, onToggleExpand, onDeleteFlow: editable ? onDeleteFlow : undefined }),
    [t, editable, onToggleExpand, onDeleteFlow],
  );

  const signature = useMemo(() => rows.map((r) => r.fn.id).join("\u0000"), [rows]);

  if (rows.length === 0) {
    return (
      <div
        style={{
          padding: 24,
          borderRadius: 12,
          border: "1px dashed var(--sys-line, #2A3442)",
          color: "var(--ink-muted)",
          fontSize: 14,
          lineHeight: 1.5,
        }}
      >
        {t("systems.arch.canvas.empty")}
      </div>
    );
  }

  return (
    <CanvasContext.Provider value={ctx}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {editable && onCreateFlow ? (
          <p style={{ margin: 0, fontSize: 12, lineHeight: 1.4, color: "var(--ink-muted)" }}>
            {t("systems.arch.canvas.hint")}
          </p>
        ) : null}
        <div
          style={{
            position: "relative",
            height,
            borderRadius: 12,
            border: "1px solid var(--sys-line, #2A3442)",
            overflow: "hidden",
            background: "var(--surface-1, #0D1219)",
          }}
        >
          <ReactFlow<FunctionFlowNodeType, FunctionFlowEdgeType>
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            onNodesChange={onNodesChange}
            onNodeClick={(_, n) => onSelectFunction(n.id)}
            onPaneClick={() => onSelectFunction(null)}
            isValidConnection={isValidConnection}
            onConnect={editable ? onConnect : undefined}
            nodesConnectable={Boolean(editable && onCreateFlow)}
            nodesDraggable={Boolean(editable)}
            edgesFocusable={false}
            deleteKeyCode={null}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            minZoom={0.2}
            maxZoom={1.75}
            proOptions={{ hideAttribution: true }}
            colorMode="dark"
          >
            <Background variant={BackgroundVariant.Dots} color="var(--surface-3)" gap={20} size={1.5} />
            <RefitOnChange signature={signature} />
          </ReactFlow>
          {pending && onCreateFlow ? (
            <NewFlowForm
              key={`${pending.sourceId}\u0000${pending.targetId}`}
              sourceName={nameById.get(pending.sourceId) ?? pending.sourceId}
              targetName={nameById.get(pending.targetId) ?? pending.targetId}
              isDuplicate={(nombre) => declaredFlowKeys.has(flowKey(pending.sourceId, pending.targetId, nombre))}
              onCancel={() => setPending(null)}
              onConfirm={(values) => {
                onCreateFlow({ sourceId: pending.sourceId, targetId: pending.targetId, ...values });
                setPending(null);
              }}
            />
          ) : null}
        </div>
      </div>
    </CanvasContext.Provider>
  );
}

/** Diagrama de flujo funcional (lectura y edición) que comparte plegado y selección con la matriz. */
export function ArchitectureFlowCanvas(props: ArchitectureFlowCanvasProps) {
  return (
    <ReactFlowProvider>
      <ArchitectureFlowCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
