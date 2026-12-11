"use client";

// Diagrama de bloques interno de una baseline 2.0 (fase 22, SYS-54, D-456, D-457).
//
// - Muestra los hijos directos del nodo de alcance (`scopeNodeId`, el seleccionado en el árbol de
//   producto). Si el seleccionado es una hoja, el alcance es su padre y la hoja queda resaltada, para
//   que el lienzo nunca quede vacío por elegir un componente.
// - Cada conjunto se expande o se pliega en su sitio sin plegar las ramas hermanas (D-456). El
//   conjunto de expandidos vive aquí y se vacía al cambiar el alcance con estado con clave (sin
//   `setState` en un efecto).
// - Bloques y líneas salen de `resolveIbdGraph` (puro y acotado). Una hoja o un conjunto expandido
//   muestra sus puertos, cada uno con su asa; un conjunto plegado no muestra puertos y sus líneas
//   llegan a las asas del borde `__boundary_in__` / `__boundary_out__` (`IBD_BOUNDARY_IN` /
//   `IBD_BOUNDARY_OUT`). Esas dos asas existen en todos los bloques, porque una interfaz sin puerto
//   (migrada, D-448) también llega por ellas; sólo se ven en un conjunto plegado o cuando se usan.
// - Una línea cuyo extremo real está dentro de un conjunto plegado lleva la marca «Destino interno»
//   con el componente y el puerto reales en su ayuda (D-457); al expandir, llega al puerto real.
// - Antes de dárselas a xyflow, las asas de cada línea se comprueban contra las que de verdad pinta el
//   bloque: si no existe (un puerto de entrada usado como origen, un puerto de otro nodo), la línea va
//   al asa del borde en vez de desaparecer. La marca de interno y los extremos reales no cambian.
// - Disposición por capas en TypeScript puro (Kahn con rotura de ciclos acotada por el número de
//   bloques visibles, T-22-28), igual que `ArchitectureFlowCanvas`.
// - Seleccionar una línea (o su etiqueta) selecciona la interfaz, que comparte con el catálogo.
// - Todo texto de la spec (ids, nombres, puertos, unidades) se pinta como texto de React (T-22-27).

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  ConnectionMode,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getSmoothStepPath,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type EdgeTypes,
  type Node,
  type NodeChange,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { ArrowLeftRight, ChevronDown, ChevronRight, CornerDownRight, Link2 } from "lucide-react";
import { useT, type Translate } from "@/lib/i18n";
import { IBD_BOUNDARY_IN, IBD_BOUNDARY_OUT, resolveIbdGraph } from "@/lib/systemsModel";
import type { ClaseComponenteExterno, PortDirection, SystemSpecJson, TipoFlujo } from "@/lib/systemsTypes";
import { FOCUS_RING, TONES } from "./ui";

const MONO = "var(--quasar-font-mono)";
const NODE_W = 248;
const COL_W = 360;
const DEPTH_INDENT = 20;
const HEADER_H = 68;
const PORT_ROW_H = 24;
const PORTS_PAD = 8;
const ROW_GAP = 28;
const DEFAULT_HEIGHT = 480;
const EMPTY_IDS: ReadonlySet<string> = new Set<string>();

// ── Tipos públicos ───────────────────────────────────────────────────────────

export interface InternalBlockDiagramProps {
  spec: SystemSpecJson;
  /** Nodo cuyo interior se muestra (el seleccionado en el árbol); `null` = la raíz. */
  scopeNodeId: string | null;
  selectedInterfaceId: string | null;
  onSelectInterface: (id: string | null) => void;
  /** Pulsar un bloque. Opcional: el diagrama no cambia de alcance por sí mismo. */
  onSelectNode?: (nodeId: string) => void;
  height?: number;
}

// ── Datos de nodos y aristas (alias `type`: xyflow exige Record<string, unknown>) ──

type PortView = {
  id: string;
  nombre: string;
  direccion: PortDirection;
  flujo: TipoFlujo | null;
  unidad: string | null;
};

type BlockNodeData = {
  blockId: string;
  nombre: string;
  depth: number;
  isAssembly: boolean;
  isExpanded: boolean;
  isExternal: boolean;
  externalKind: ClaseComponenteExterno | null;
  ports: PortView[];
  collapsedInternalLinksCount: number;
  usesBoundaryIn: boolean;
  usesBoundaryOut: boolean;
};

type BlockFlowNode = Node<BlockNodeData, "sysBlock">;

type InterfaceEdgeData = {
  ifaceId: string;
  nombre: string;
  flujo: TipoFlujo | null;
  internalFrom: boolean;
  internalTo: boolean;
  realFromName: string;
  realFromPort: string | null;
  realToName: string;
  realToPort: string | null;
  /** Posición entre las líneas paralelas del mismo par de bloques (separa etiquetas). */
  lane: number;
};

type InterfaceFlowEdge = Edge<InterfaceEdgeData, "sysInterface">;

interface DiagramContextValue {
  t: Translate;
  onToggleExpand: (blockId: string) => void;
  onSelectInterface: (id: string | null) => void;
}

const DiagramContext = createContext<DiagramContextValue | null>(null);

function useDiagramContext(): DiagramContextValue {
  const ctx = useContext(DiagramContext);
  if (!ctx) throw new Error("InternalBlockDiagram: nodo o arista fuera del lienzo");
  return ctx;
}

const flowLabel = (t: Translate, flujo: TipoFlujo | null) => (flujo ? t(`systems.interfaces.flows.${flujo}`) : null);

// ── Bloque ───────────────────────────────────────────────────────────────────

function boundaryHandleStyle(visible: boolean, collapsedAssembly: boolean): CSSProperties {
  if (!visible) return { top: HEADER_H / 2, width: 6, height: 6, opacity: 0, pointerEvents: "none" };
  return {
    top: HEADER_H / 2,
    width: collapsedAssembly ? 12 : 8,
    height: collapsedAssembly ? 12 : 8,
    borderRadius: collapsedAssembly ? 3 : 999,
    background: collapsedAssembly ? TONES.info.text : "var(--ink-dim, #78909C)",
    border: "1px solid var(--surface-1, #0D1219)",
  };
}

function portHandleStyle(flujo: TipoFlujo | null): CSSProperties {
  return {
    width: 8,
    height: 8,
    background: flujo ? TONES.info.text : "var(--ink-dim, #78909C)",
    border: "1px solid var(--surface-1, #0D1219)",
  };
}

function BlockNode({ data, selected }: NodeProps<BlockFlowNode>) {
  const { t, onToggleExpand } = useDiagramContext();
  const collapsedAssembly = data.isAssembly && !data.isExpanded;
  const toggleLabel = t(data.isExpanded ? "systems.interfaces.collapseNamed" : "systems.interfaces.expandNamed", {
    name: data.nombre,
  });
  return (
    <div
      style={{
        position: "relative",
        width: NODE_W,
        boxSizing: "border-box",
        borderRadius: 12,
        background: selected ? "rgba(58,160,255,0.14)" : "var(--surface-2)",
        border: selected ? "2px solid #3AA0FF" : "1px solid var(--sys-line, #2A3442)",
        borderStyle: data.isExpanded && !selected ? "dashed" : undefined,
        color: "var(--ink-primary)",
        boxShadow: selected ? "0 0 0 3px rgba(58,160,255,0.18)" : undefined,
      }}
    >
      {/* Asas del borde (D-457): siempre presentes; visibles en un conjunto plegado o si se usan. */}
      <Handle
        id={IBD_BOUNDARY_IN}
        type="target"
        position={Position.Left}
        isConnectable={false}
        style={boundaryHandleStyle(collapsedAssembly || data.usesBoundaryIn, collapsedAssembly)}
      />
      <Handle
        id={IBD_BOUNDARY_OUT}
        type="source"
        position={Position.Right}
        isConnectable={false}
        style={boundaryHandleStyle(collapsedAssembly || data.usesBoundaryOut, collapsedAssembly)}
      />
      <div
        style={{
          minHeight: HEADER_H,
          boxSizing: "border-box",
          padding: "10px 12px",
          display: "flex",
          flexDirection: "column",
          gap: 6,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          {data.isAssembly ? (
            <button
              type="button"
              className={`nodrag nopan ${FOCUS_RING}`}
              aria-label={toggleLabel}
              aria-expanded={data.isExpanded}
              title={toggleLabel}
              onClick={(e) => {
                e.stopPropagation();
                onToggleExpand(data.blockId);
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
              {data.isExpanded ? (
                <ChevronDown size={14} aria-hidden="true" />
              ) : (
                <ChevronRight size={14} aria-hidden="true" />
              )}
            </button>
          ) : null}
          <span
            style={{
              fontFamily: MONO,
              fontSize: 12,
              color: "var(--ink-muted)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              minWidth: 0,
            }}
            title={data.blockId}
          >
            {data.blockId}
          </span>
          <span style={{ marginLeft: "auto", display: "inline-flex", gap: 4, flexShrink: 0 }}>
            {data.isExternal && data.externalKind ? (
              <span
                title={t("systems.interfaces.externalBadge")}
                style={{
                  fontSize: 11,
                  lineHeight: "16px",
                  padding: "0 6px",
                  borderRadius: 999,
                  color: TONES.neutral.text,
                  background: TONES.neutral.chipBg,
                  whiteSpace: "nowrap",
                }}
              >
                {t(`systems.external.classes.${data.externalKind}`)}
              </span>
            ) : null}
            {data.collapsedInternalLinksCount > 0 ? (
              <span
                title={t("systems.interfaces.internalLinks", { n: data.collapsedInternalLinksCount })}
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
                <Link2 size={11} aria-hidden="true" />
                <span aria-hidden="true">{data.collapsedInternalLinksCount}</span>
                <span className="sr-only">
                  {t("systems.interfaces.internalLinks", { n: data.collapsedInternalLinksCount })}
                </span>
              </span>
            ) : null}
          </span>
        </div>
        <div
          style={{
            fontSize: 14,
            lineHeight: 1.35,
            fontWeight: 600,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
          title={data.nombre}
        >
          {data.nombre}
        </div>
      </div>
      {data.ports.length > 0 ? (
        <div style={{ borderTop: "1px solid var(--sys-line, #2A3442)", padding: `${PORTS_PAD / 2}px 0` }}>
          {data.ports.map((port) => (
            <PortRow key={port.id} t={t} port={port} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function PortRow({ t, port }: { t: Translate; port: PortView }) {
  const isInput = port.direccion === "entrada";
  const flow = flowLabel(t, port.flujo);
  return (
    // Fila a todo el ancho y posicionada: su asa queda en el borde del bloque, a la altura del puerto.
    <div
      title={`${port.id} · ${port.nombre}`}
      style={{
        position: "relative",
        height: PORT_ROW_H,
        boxSizing: "border-box",
        padding: "0 14px",
        display: "flex",
        alignItems: "center",
        justifyContent: isInput ? "flex-start" : "flex-end",
        gap: 6,
        fontSize: 12,
      }}
    >
      <Handle
        id={port.id}
        type={isInput ? "target" : "source"}
        position={isInput ? Position.Left : Position.Right}
        isConnectable={false}
        style={portHandleStyle(port.flujo)}
      />
      {port.direccion === "bidireccional" ? (
        <ArrowLeftRight size={11} aria-hidden="true" style={{ flexShrink: 0, color: "var(--ink-muted)" }} />
      ) : null}
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>
        {port.nombre}
      </span>
      {flow ? (
        <span
          style={{
            flexShrink: 0,
            fontSize: 11,
            lineHeight: "16px",
            padding: "0 4px",
            borderRadius: 4,
            color: TONES.neutral.text,
            background: TONES.neutral.chipBg,
          }}
        >
          {flow}
        </span>
      ) : null}
      {port.unidad ? (
        <span style={{ flexShrink: 0, fontFamily: MONO, fontSize: 11, color: "var(--ink-muted)" }}>{port.unidad}</span>
      ) : null}
    </div>
  );
}

// ── Línea de interfaz ────────────────────────────────────────────────────────

function InterfaceEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  selected,
  data,
}: EdgeProps<InterfaceFlowEdge>) {
  const { t, onSelectInterface } = useDiagramContext();
  const lane = data?.lane ?? 0;
  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    offset: 20 + lane * 10,
  });
  const internal = data !== undefined && (data.internalFrom || data.internalTo);
  const endText = (node: string, port: string | null) =>
    t("systems.interfaces.realEnd", { node, port: port ?? t("systems.interfaces.noPort") });
  const internalTitle =
    data && internal
      ? [
          data.internalFrom ? endText(data.realFromName, data.realFromPort) : null,
          data.internalTo ? endText(data.realToName, data.realToPort) : null,
        ]
          .filter((x): x is string => x !== null)
          .map((x) => `${t("systems.interfaces.internalDestination")}: ${x}`)
          .join(" · ")
      : undefined;
  const flow = data ? flowLabel(t, data.flujo) : null;
  return (
    <>
      <BaseEdge
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: selected ? TONES.info.text : "var(--electric, #3AA0FF)",
          strokeOpacity: selected ? 1 : 0.75,
          strokeWidth: selected ? 2.5 : 1.5,
          strokeDasharray: internal ? "5 4" : undefined,
        }}
      />
      {data ? (
        <EdgeLabelRenderer>
          <button
            type="button"
            className={`nodrag nopan ${FOCUS_RING}`}
            aria-pressed={selected === true}
            title={internalTitle ?? `${data.ifaceId} · ${data.nombre}`}
            onClick={(e) => {
              e.stopPropagation();
              onSelectInterface(id);
            }}
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY + lane * 26}px)`,
              pointerEvents: "all",
              display: "flex",
              alignItems: "center",
              gap: 4,
              padding: "2px 6px",
              borderRadius: 8,
              background: selected ? "rgba(58,160,255,0.22)" : "var(--surface-1, #0D1219)",
              border: `1px ${internal ? "dashed" : "solid"} ${selected ? "#3AA0FF" : "var(--sys-line, #2A3442)"}`,
              color: "var(--ink-primary)",
              fontSize: 11,
              lineHeight: "16px",
              maxWidth: 240,
              cursor: "pointer",
            }}
          >
            <span style={{ fontFamily: MONO, color: "var(--ink-muted)", flexShrink: 0 }}>{data.ifaceId}</span>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>
              {data.nombre}
            </span>
            {flow ? (
              <span
                style={{
                  flexShrink: 0,
                  padding: "0 4px",
                  borderRadius: 4,
                  color: TONES.neutral.text,
                  background: TONES.neutral.chipBg,
                }}
              >
                {flow}
              </span>
            ) : null}
            {internal ? (
              <span
                style={{
                  flexShrink: 0,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 2,
                  padding: "0 4px",
                  borderRadius: 4,
                  color: TONES.info.text,
                  background: TONES.info.chipBg,
                }}
              >
                <CornerDownRight size={11} aria-hidden="true" />
                {t("systems.interfaces.internalDestination")}
              </span>
            ) : null}
          </button>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}

// Tipos a nivel de módulo: nunca dentro del render (evita recrear nodos en xyflow).
const NODE_TYPES: NodeTypes = { sysBlock: BlockNode };
const EDGE_TYPES: EdgeTypes = { sysInterface: InterfaceEdge };

// ── Disposición por capas (pura) ─────────────────────────────────────────────

interface LayoutInput {
  ids: string[];
  depthById: Map<string, number>;
  parentById: Map<string, string | null>;
  heightById: Map<string, number>;
  flows: Array<{ source: string; target: string }>;
}

/**
 * Columna de cada bloque visible: Kahn sobre las interfaces visibles (peso 1) y la relación conjunto
 * expandido → hijo visible (peso 0, el hijo nunca queda a la izquierda de su conjunto). Cuando un ciclo
 * atasca la cola se libera el primer bloque pendiente en orden previo con la columna que ya tenga. Cada
 * bloque se procesa una vez: el bucle está acotado por `ids.length` (T-22-28). Dentro de una columna
 * los bloques se apilan con su altura (medida o estimada por el número de puertos).
 */
function layeredPositions(input: LayoutInput): Map<string, { x: number; y: number }> {
  const { ids, depthById, parentById, heightById, flows } = input;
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
      // El primero en orden previo entre los listos: disposición estable.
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
    let y = 0;
    for (const id of col) {
      pos.set(id, { x: r * COL_W + (depthById.get(id) ?? 0) * DEPTH_INDENT, y });
      y += (heightById.get(id) ?? HEADER_H) + ROW_GAP;
    }
  }
  return pos;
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

type Expansion = { scope: string | null; ids: ReadonlySet<string> };

function InternalBlockDiagramInner({
  spec,
  scopeNodeId,
  selectedInterfaceId,
  onSelectInterface,
  onSelectNode,
  height = DEFAULT_HEIGHT,
}: InternalBlockDiagramProps) {
  const t = useT();
  const [expansion, setExpansion] = useState<Expansion>({ scope: null, ids: EMPTY_IDS });
  const [measured, setMeasured] = useState<Record<string, { width: number; height: number }>>({});

  const nameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const n of spec.product_tree ?? []) {
      if (n && typeof n.id === "string" && !m.has(n.id)) m.set(n.id, n.nombre || n.id);
    }
    return m;
  }, [spec]);

  // Alcance efectivo: el nodo pedido si tiene hijos; si es una hoja, su padre con la hoja resaltada.
  const { scope, highlightId } = useMemo(() => {
    const tree = spec.product_tree ?? [];
    const node = scopeNodeId !== null ? tree.find((n) => n?.id === scopeNodeId) : undefined;
    if (!node) return { scope: null as string | null, highlightId: null as string | null };
    const hasChildren = tree.some((n) => n?.parent_id === node.id && n.id !== node.id);
    if (hasChildren) return { scope: node.id, highlightId: null };
    const parent =
      typeof node.parent_id === "string" && node.parent_id !== node.id && nameById.has(node.parent_id)
        ? node.parent_id
        : null;
    return { scope: parent, highlightId: node.id };
  }, [spec, scopeNodeId, nameById]);

  // Expandidos del alcance actual: al cambiar de alcance vuelven a estar vacíos (D-456).
  const expandedIds = expansion.scope === scope ? expansion.ids : EMPTY_IDS;
  const onToggleExpand = useCallback(
    (blockId: string) => {
      setExpansion((prev) => {
        const next = new Set(prev.scope === scope ? prev.ids : EMPTY_IDS);
        if (next.has(blockId)) next.delete(blockId);
        else next.add(blockId);
        return { scope, ids: next };
      });
    },
    [scope],
  );

  const graph = useMemo(() => resolveIbdGraph(spec, scope, expandedIds), [spec, scope, expandedIds]);

  // Asas que pinta cada bloque, para no dar a xyflow una línea hacia un asa inexistente.
  const handlesById = useMemo(() => {
    const m = new Map<string, { sources: Set<string>; targets: Set<string> }>();
    for (const b of graph.blocks) {
      const sources = new Set<string>([IBD_BOUNDARY_OUT]);
      const targets = new Set<string>([IBD_BOUNDARY_IN]);
      for (const p of b.visiblePorts) {
        if (p.direccion === "entrada") targets.add(p.id);
        else sources.add(p.id);
      }
      m.set(b.id, { sources, targets });
    }
    return m;
  }, [graph]);

  const edges = useMemo<InterfaceFlowEdge[]>(() => {
    const lanes = new Map<string, number>();
    return graph.edges.map((e) => {
      const src = handlesById.get(e.source);
      const tgt = handlesById.get(e.target);
      const sourceHandle = src?.sources.has(e.sourceHandle) ? e.sourceHandle : IBD_BOUNDARY_OUT;
      // Modo de conexión flexible: un puerto bidireccional (asa de salida) también vale como destino.
      const targetHandle =
        tgt && (tgt.targets.has(e.targetHandle) || tgt.sources.has(e.targetHandle)) ? e.targetHandle : IBD_BOUNDARY_IN;
      const pair = e.source < e.target ? `${e.source}\u0000${e.target}` : `${e.target}\u0000${e.source}`;
      const lane = lanes.get(pair) ?? 0;
      lanes.set(pair, lane + 1);
      return {
        id: e.id,
        source: e.source,
        sourceHandle,
        target: e.target,
        targetHandle,
        type: "sysInterface" as const,
        selected: e.id === selectedInterfaceId,
        markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
        data: {
          ifaceId: e.id,
          nombre: typeof e.iface.nombre === "string" && e.iface.nombre !== "" ? e.iface.nombre : e.id,
          flujo: e.flujo,
          internalFrom: e.internalFrom,
          internalTo: e.internalTo,
          realFromName: nameById.get(e.realFromNode) ?? e.realFromNode,
          realFromPort: e.realFromPort,
          realToName: nameById.get(e.realToNode) ?? e.realToNode,
          realToPort: e.realToPort,
          lane,
        },
      };
    });
  }, [graph, handlesById, nameById, selectedInterfaceId]);

  const layout = useMemo(() => {
    const ids = graph.blocks.map((b) => b.id);
    const heightById = new Map<string, number>(
      graph.blocks.map((b) => [
        b.id,
        measured[b.id]?.height ??
          HEADER_H + (b.visiblePorts.length > 0 ? b.visiblePorts.length * PORT_ROW_H + PORTS_PAD : 0),
      ]),
    );
    return layeredPositions({
      ids,
      depthById: new Map(graph.blocks.map((b) => [b.id, b.depth])),
      parentById: new Map(graph.blocks.map((b) => [b.id, b.parentBlockId])),
      heightById,
      flows: graph.edges.map((e) => ({ source: e.source, target: e.target })),
    });
  }, [graph, measured]);

  const nodes = useMemo<BlockFlowNode[]>(() => {
    const usedIn = new Set<string>();
    const usedOut = new Set<string>();
    for (const e of edges) {
      if (e.sourceHandle === IBD_BOUNDARY_OUT) usedOut.add(e.source);
      if (e.targetHandle === IBD_BOUNDARY_IN) usedIn.add(e.target);
    }
    return graph.blocks.map((b) => ({
      id: b.id,
      type: "sysBlock" as const,
      position: layout.get(b.id) ?? { x: 0, y: 0 },
      ...(measured[b.id] ? { measured: measured[b.id] } : null),
      selected: b.id === highlightId,
      data: {
        blockId: b.id,
        nombre: typeof b.node.nombre === "string" && b.node.nombre !== "" ? b.node.nombre : b.id,
        depth: b.depth,
        isAssembly: b.isAssembly,
        isExpanded: b.isExpanded,
        isExternal: b.isExternal,
        externalKind: b.external?.kind ?? null,
        ports: b.visiblePorts.map((p) => ({
          id: p.id,
          nombre: typeof p.nombre === "string" && p.nombre !== "" ? p.nombre : p.id,
          direccion: p.direccion,
          flujo: p.flujo ?? null,
          unidad: p.unidad ?? null,
        })),
        collapsedInternalLinksCount: b.collapsedInternalLinksCount,
        usesBoundaryIn: usedIn.has(b.id),
        usesBoundaryOut: usedOut.has(b.id),
      },
    }));
  }, [graph, edges, layout, measured, highlightId]);

  const onNodesChange = useCallback((changes: NodeChange<BlockFlowNode>[]) => {
    // xyflow vuelve a adoptar cada nodo nuevo con el `measured` que traiga el objeto: sin guardarlo
    // aquí, cada cambio de selección ocultaría los nodos un fotograma y desmontaría las líneas.
    const sizes = changes.filter(
      (c): c is Extract<NodeChange<BlockFlowNode>, { type: "dimensions" }> =>
        c.type === "dimensions" && c.dimensions !== undefined,
    );
    if (sizes.length === 0) return;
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
  }, []);

  const ctx = useMemo<DiagramContextValue>(
    () => ({ t, onToggleExpand, onSelectInterface }),
    [t, onToggleExpand, onSelectInterface],
  );

  const signature = useMemo(() => graph.blocks.map((b) => b.id).join("\u0000"), [graph]);
  const scopeName = graph.scopeId !== null ? (nameById.get(graph.scopeId) ?? graph.scopeId) : null;

  return (
    <DiagramContext.Provider value={ctx}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: "var(--ink-primary)" }}>
            {t("systems.interfaces.ibdTitle")}
          </h3>
          {scopeName !== null ? (
            <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
              {t("systems.interfaces.scope", { name: scopeName })}
            </span>
          ) : null}
          {graph.outOfScopeInterfaceIds.length > 0 ? (
            <span
              title={graph.outOfScopeInterfaceIds.join(", ")}
              style={{ fontSize: 12, color: "var(--ink-muted)", marginLeft: "auto" }}
            >
              {t("systems.interfaces.outOfScope", { n: graph.outOfScopeInterfaceIds.length })}
            </span>
          ) : null}
        </div>
        {graph.blocks.length === 0 ? (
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
            {t("systems.interfaces.noInterfaces")}
          </div>
        ) : (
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
            <ReactFlow<BlockFlowNode, InterfaceFlowEdge>
              nodes={nodes}
              edges={edges}
              nodeTypes={NODE_TYPES}
              edgeTypes={EDGE_TYPES}
              onNodesChange={onNodesChange}
              onNodeClick={onSelectNode ? (_, n) => onSelectNode(n.id) : undefined}
              onEdgeClick={(_, e) => onSelectInterface(e.id)}
              onPaneClick={() => onSelectInterface(null)}
              connectionMode={ConnectionMode.Loose}
              nodesConnectable={false}
              nodesDraggable={false}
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
          </div>
        )}
      </div>
    </DiagramContext.Provider>
  );
}

/** Diagrama de bloques interno (sólo lectura) que comparte la interfaz seleccionada con el catálogo. */
export function InternalBlockDiagram(props: InternalBlockDiagramProps) {
  return (
    <ReactFlowProvider>
      <InternalBlockDiagramInner {...props} />
    </ReactFlowProvider>
  );
}
