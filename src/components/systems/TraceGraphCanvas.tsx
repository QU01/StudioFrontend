"use client";

// Grafo de traza tipado y dirigido de la Pantalla 6 «Trazabilidad» (fase 24, SYS-60, D-482, D-484, D-485).
//
// - Nodos = elementos de la traza (sección, id, nombre) y, en el modo hilo, los grupos de ramas largas
//   (D-485) con su rol y el número de elementos escondidos; un grupo se abre o se cierra por sí solo con
//   un clic o con su botón de la lista de teclado. Aristas = relaciones tipadas de `GET /trace`.
// - Las posiciones son las de `layoutTraceGraph` (capas de izquierda a derecha: la necesidad a la
//   izquierda, lo que deriva de ella, lo satisface y lo verifica a la derecha). El componente no tiene
//   lógica de disposición propia; un grupo entra en el layout como pseudoextremo colgado de su padre.
// - Cada arista lleva la punta en su destino (`MarkerType.ArrowClosed`) y una etiqueta con el tipo; el
//   origen va en el estilo de línea (continua = explícita, discontinua = implícita, doble = las dos) y se
//   repite en su etiqueta accesible: ni el tipo ni el origen dependen del color (D-484).
// - Resaltado: lo que diga `selectionHighlights` (selección compartida con la matriz) y, opcional, un
//   camino de impacto (`impactPathHighlights`, 24-14) con sus pasos numerados y el incierto marcado; el
//   resto se atenúa.
// - Por encima de `TRACE_GRAPH_MAX_NODES` nodos enseña un aviso en vez del lienzo (T-24-55): la matriz
//   sigue siendo la entrada y un requisito seleccionado enseña su hilo.
// - Alternativa de teclado: la lista de nodos (y grupos) como botones y la de relaciones, como la lista
//   de modos de «Comportamiento». El lienzo es de sólo lectura y no reparte foco (sin arrastrar ni conectar).
// - Todo texto del spec o del servidor se pinta como texto de React, nunca como HTML (T-24-53).

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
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
  getBezierPath,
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
import { useT } from "@/lib/i18n";
import {
  layoutTraceGraph,
  relationKey,
  traceKey,
  type ImpactPathHighlight,
  type ThreadGroup,
  type TraceHighlights,
} from "@/lib/systemsModel";
import type { RelationOrigin, TraceEndpoint, TraceNode, TraceRelation } from "@/lib/systemsTypes";
import { FOCUS_RING, TONES } from "./ui";

/** Nodos (elementos más grupos) por encima de los cuales no se dibuja el lienzo. */
export const TRACE_GRAPH_MAX_NODES = 400;

const MONO = "var(--quasar-font-mono)";
const NODE_W = 210;
const COL_GAP = 300;
const ROW_GAP = 96;
const DEFAULT_HEIGHT = 520;
const EMPH_STROKE = "#3AA0FF";
const BASE_STROKE = "#90A4AE";
const DIM_OPACITY = 0.3;
const HIDDEN_HANDLE = { opacity: 0, width: 6, height: 6, minWidth: 0, minHeight: 0, border: "none" } as const;
/** Sección que el servidor nunca emite: los grupos del hilo entran así en el layout. */
const GROUP_SECTION = "\u0000grupo";

/** Secciones con etiqueta corta en `systems.trace.section`; otra sección se enseña tal cual llega. */
const SECTION_SHORT: ReadonlySet<string> = new Set([
  "product_tree",
  "needs",
  "requirements",
  "interfaces",
  "budgets",
  "verifications",
  "decisions",
  "risks",
  "qois_sistema",
  "hooks",
  "stakeholders",
  "mission",
  "moes",
  "scenarios",
  "validations",
  "functions",
  "logical_elements",
  "allocations_arch",
  "ports",
  "external_components",
  "integration_steps",
  "modes",
  "mode_transitions",
  "derivados",
]);

type Translate = ReturnType<typeof useT>;

/** Etiqueta corta de una sección (texto plano). */
export function traceSectionLabel(t: Translate, seccion: string): string {
  return SECTION_SHORT.has(seccion) ? t(`systems.trace.section.${seccion}`) : seccion;
}

/** «FUN F-1» para un extremo, con el nombre si se conoce. */
export function traceEndpointLabel(t: Translate, e: TraceEndpoint, nombre?: string | null): string {
  const base = `${traceSectionLabel(t, e.seccion)} ${e.id}`;
  return nombre ? `${base} · ${nombre}` : base;
}

/** Frase de una relación en su dirección: «FUN F-1 satisface REQ R-1». */
export function traceRelationSentence(
  t: Translate,
  r: { tipo: string; source: TraceEndpoint; target: TraceEndpoint },
): string {
  return t("systems.trace.graph.relationSentence", {
    from: traceEndpointLabel(t, r.source),
    type: t(`systems.trace.relationType.${r.tipo}`),
    to: traceEndpointLabel(t, r.target),
  });
}

// ── Tipos públicos ───────────────────────────────────────────────────────────

export interface TraceGraphCanvasProps {
  /** Nodos a dibujar (ya filtrados por el panel). */
  nodes: TraceNode[];
  /** Relaciones a dibujar (ya filtradas por tipo); una con un extremo que no está en `nodes` no se dibuja. */
  relations: TraceRelation[];
  /** Grupos del hilo (D-485), abiertos o cerrados; cuelgan de su `padre`. */
  groups?: ThreadGroup[];
  /** Resaltado de `selectionHighlights`, el mismo que recibe la matriz. */
  highlights: TraceHighlights;
  /** Nodo y relación seleccionados (para `aria-pressed` en la lista de teclado). */
  selectedNodeKey?: string | null;
  selectedRelationKey?: string | null;
  /** Camino de impacto opcional (24-14): nodos y relaciones en orden con el paso incierto. */
  path?: ImpactPathHighlight | null;
  onSelectNode: (seccion: string, id: string) => void;
  onSelectRelation: (relation: TraceRelation) => void;
  onToggleGroup?: (groupKey: string) => void;
  height?: number;
}

// ── Datos de nodos y aristas (alias `type`: xyflow exige Record<string, unknown>) ──

type Emphasis = "selected" | "normal" | "dim";

type ElementNodeData = {
  kind: "element";
  section: string;
  elementId: string;
  nombre: string;
  retirado: boolean;
  emphasis: Emphasis;
  pathStep: number | null;
  uncertain: boolean;
};

type GroupNodeData = {
  kind: "group";
  groupKey: string;
  roleLabel: string;
  ocultos: number;
  expandido: boolean;
  dim: boolean;
};

type TraceNodeType = Node<ElementNodeData, "traceElement"> | Node<GroupNodeData, "traceGroup">;

type RelationEdgeData = {
  typeLabel: string;
  origin: RelationOrigin;
  originLabel: string;
  emphasis: Emphasis;
  onSelect: () => void;
};

type RelationEdgeType = Edge<RelationEdgeData, "traceRelation">;
type GroupLinkEdgeType = Edge<{ dim: boolean }, "traceGroupLink">;
type TraceEdgeType = RelationEdgeType | GroupLinkEdgeType;

// ── Nodos ────────────────────────────────────────────────────────────────────

function SmallBadge({ label, tone }: { label: string; tone: keyof typeof TONES }) {
  return (
    <span
      style={{
        flexShrink: 0,
        fontSize: 11,
        lineHeight: "16px",
        padding: "0 6px",
        borderRadius: 999,
        color: TONES[tone].text,
        background: TONES[tone].chipBg,
      }}
    >
      {label}
    </span>
  );
}

function NodeHandles() {
  // El origen de una relación queda a la derecha de su destino: sale por la izquierda y entra por la derecha.
  return (
    <>
      <Handle id="src" type="source" position={Position.Left} isConnectable={false} style={HIDDEN_HANDLE} />
      <Handle id="tgt" type="target" position={Position.Right} isConnectable={false} style={HIDDEN_HANDLE} />
    </>
  );
}

function ElementNode({ data }: NodeProps<Node<ElementNodeData, "traceElement">>) {
  const t = useT();
  const selected = data.emphasis === "selected";
  return (
    <div
      style={{
        width: NODE_W,
        boxSizing: "border-box",
        padding: selected ? "7px 9px" : "8px 10px",
        borderRadius: 12,
        background: selected ? "rgba(58,160,255,0.14)" : "var(--surface-2)",
        border: selected
          ? `2px solid ${EMPH_STROKE}`
          : data.retirado
            ? "1px dashed var(--ink-dim, #78909C)"
            : "1px solid var(--sys-line, #2A3442)",
        boxShadow: selected ? "0 0 0 3px rgba(58,160,255,0.18)" : undefined,
        opacity: data.emphasis === "dim" ? DIM_OPACITY : 1,
        color: "var(--ink-primary)",
        display: "flex",
        flexDirection: "column",
        gap: 4,
        cursor: "pointer",
      }}
    >
      <NodeHandles />
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", minWidth: 0 }}>
        {data.pathStep !== null ? (
          <SmallBadge label={t("systems.trace.graph.pathStep", { n: data.pathStep })} tone="info" />
        ) : null}
        <span style={{ fontSize: 11, fontWeight: 600, color: "var(--ink-muted)" }}>{traceSectionLabel(t, data.section)}</span>
        <span style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>
          {data.elementId}
        </span>
        {data.retirado ? <SmallBadge label={t("systems.trace.graph.retired")} tone="neutral" /> : null}
        {data.uncertain ? <SmallBadge label={t("systems.trace.graph.uncertain")} tone="warning" /> : null}
      </div>
      <div
        style={{
          fontSize: 13,
          lineHeight: 1.35,
          fontWeight: 600,
          overflow: "hidden",
          textOverflow: "ellipsis",
          display: "-webkit-box",
          WebkitLineClamp: 2,
          WebkitBoxOrient: "vertical",
          wordBreak: "break-word",
        }}
      >
        {data.nombre || data.elementId}
      </div>
    </div>
  );
}

function GroupNode({ data }: NodeProps<Node<GroupNodeData, "traceGroup">>) {
  const t = useT();
  return (
    <div
      style={{
        width: NODE_W,
        boxSizing: "border-box",
        padding: "8px 10px",
        borderRadius: 12,
        background: "var(--surface-1, #0D1219)",
        border: "1px dashed var(--sys-control-border, #2C3746)",
        opacity: data.dim ? DIM_OPACITY : 1,
        color: "var(--ink-primary)",
        display: "flex",
        flexDirection: "column",
        gap: 2,
        cursor: "pointer",
        fontSize: 12,
      }}
    >
      <NodeHandles />
      <span style={{ fontWeight: 600 }}>{data.roleLabel}</span>
      <span style={{ color: "var(--sys-link, #5CB4FF)" }}>
        {data.expandido
          ? t("systems.trace.graph.groupHide", { n: data.ocultos })
          : t("systems.trace.graph.groupShow", { n: data.ocultos })}
      </span>
    </div>
  );
}

// ── Aristas ──────────────────────────────────────────────────────────────────

function RelationEdge({
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  data,
}: EdgeProps<RelationEdgeType>) {
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition });
  const emphasis = data?.emphasis ?? "normal";
  const stroke = emphasis === "selected" ? EMPH_STROKE : BASE_STROKE;
  const opacity = emphasis === "dim" ? DIM_OPACITY : 1;
  const width = emphasis === "selected" ? 2.25 : 1.5;
  const origin = data?.origin ?? "explicita";
  return (
    <>
      {origin === "ambas" ? (
        <>
          {/* Doble línea: trazo ancho del color y uno estrecho del fondo encima. */}
          <BaseEdge path={path} markerEnd={markerEnd} style={{ stroke, strokeWidth: width + 2.5, opacity }} />
          <path d={path} fill="none" style={{ stroke: "var(--surface-1, #0D1219)", strokeWidth: 1.2, opacity, pointerEvents: "none" }} />
        </>
      ) : (
        <BaseEdge
          path={path}
          markerEnd={markerEnd}
          style={{ stroke, strokeWidth: width, opacity, strokeDasharray: origin === "implicita" ? "6 4" : undefined }}
        />
      )}
      <EdgeLabelRenderer>
        <div
          className="nodrag nopan"
          onClick={data?.onSelect}
          title={data ? `${data.typeLabel} · ${data.originLabel}` : undefined}
          style={{
            position: "absolute",
            transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            pointerEvents: "all",
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            padding: "1px 6px",
            borderRadius: 8,
            background: "var(--surface-1, #0D1219)",
            border: `1px ${origin === "implicita" ? "dashed" : origin === "ambas" ? "double" : "solid"} ${
              emphasis === "selected" ? EMPH_STROKE : "var(--sys-line, #2A3442)"
            }`,
            borderWidth: origin === "ambas" ? 3 : 1,
            opacity,
            fontSize: 11,
            lineHeight: "15px",
            color: "var(--ink-primary)",
            whiteSpace: "nowrap",
          }}
        >
          {data?.typeLabel}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

function GroupLinkEdge({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data }: EdgeProps<GroupLinkEdgeType>) {
  const [path] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition });
  return (
    <BaseEdge path={path} style={{ stroke: BASE_STROKE, strokeWidth: 1, strokeDasharray: "2 4", opacity: data?.dim ? DIM_OPACITY : 0.8 }} />
  );
}

// Tipos a nivel de módulo: nunca dentro del render (evita recrear nodos en xyflow).
const NODE_TYPES: NodeTypes = { traceElement: ElementNode, traceGroup: GroupNode };
const EDGE_TYPES: EdgeTypes = { traceRelation: RelationEdge, traceGroupLink: GroupLinkEdge };

// ── Reencuadre al cambiar el conjunto de nodos ───────────────────────────────

function RefitOnChange({ signature }: { signature: string }) {
  const { fitView } = useReactFlow();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    void fitView({ padding: 0.15, duration: 200 });
  }, [signature, fitView]);
  return null;
}

// ── Lista de teclado ─────────────────────────────────────────────────────────

const LIST_BUTTON: CSSProperties = {
  minHeight: 28,
  padding: "2px 10px",
  borderRadius: 999,
  color: "var(--ink-primary)",
  fontSize: 12,
  cursor: "pointer",
  textAlign: "left",
};

function listButtonStyle(active: boolean): CSSProperties {
  return {
    ...LIST_BUTTON,
    border: active ? `1px solid ${EMPH_STROKE}` : "1px solid var(--sys-control-border, #2C3746)",
    background: active ? "rgba(58,160,255,0.14)" : "var(--surface-2)",
  };
}

// ── Lienzo ───────────────────────────────────────────────────────────────────

function TraceGraphCanvasInner({
  nodes: traceNodes,
  relations,
  groups = [],
  highlights,
  selectedNodeKey = null,
  selectedRelationKey = null,
  path = null,
  onSelectNode,
  onSelectRelation,
  onToggleGroup,
  height = DEFAULT_HEIGHT,
}: TraceGraphCanvasProps) {
  const t = useT();
  const [measured, setMeasured] = useState<Record<string, { width: number; height: number }>>({});
  const tooMany = traceNodes.length + groups.length > TRACE_GRAPH_MAX_NODES;

  // Nodos únicos por (sección, id) y relaciones con los dos extremos presentes.
  const nodeByKey = useMemo(() => {
    const m = new Map<string, TraceNode>();
    for (const n of traceNodes) {
      const k = traceKey(n.seccion, n.id);
      if (!m.has(k)) m.set(k, n);
    }
    return m;
  }, [traceNodes]);

  const drawnRelations = useMemo(() => {
    const seen = new Set<string>();
    const out: { relation: TraceRelation; key: string }[] = [];
    for (const r of relations) {
      const key = relationKey(r);
      if (seen.has(key)) continue;
      if (!nodeByKey.has(traceKey(r.source.seccion, r.source.id)) || !nodeByKey.has(traceKey(r.target.seccion, r.target.id))) continue;
      seen.add(key);
      out.push({ relation: r, key });
    }
    return out;
  }, [relations, nodeByKey]);

  const layout = useMemo(() => {
    if (tooMany) return null;
    const endpoints: TraceEndpoint[] = [...nodeByKey.values()].map((n) => ({ seccion: n.seccion, id: n.id }));
    const rels: { source: TraceEndpoint; target: TraceEndpoint }[] = drawnRelations.map(({ relation }) => relation);
    for (const g of groups) {
      const ep = { seccion: GROUP_SECTION, id: g.key };
      endpoints.push(ep);
      rels.push({ source: ep, target: g.padre });
    }
    return layoutTraceGraph(endpoints, rels, { colGap: COL_GAP, rowGap: ROW_GAP });
  }, [tooMany, nodeByKey, drawnRelations, groups]);

  // Ids de xyflow por índice (las claves de traza son JSON con comillas); mapas de vuelta.
  const idOfKey = useMemo(() => {
    const m = new Map<string, string>();
    layout?.nodes.forEach((n, i) => m.set(n.key, `n${i}`));
    return m;
  }, [layout]);

  const pathSteps = useMemo(() => {
    const steps = new Map<string, number>();
    path?.nodes.forEach((k, i) => {
      if (!steps.has(k)) steps.set(k, i);
    });
    return steps;
  }, [path]);
  const pathUncertain = useMemo(() => new Set(path?.uncertain.map((u) => u.node) ?? []), [path]);
  const pathRelations = useMemo(() => new Set(path?.relations ?? []), [path]);

  const active = highlights.nodes.size > 0 || highlights.relations.size > 0 || (path !== null && path.nodes.length > 0);
  const nodeEmphasis = useCallback(
    (key: string): Emphasis => (highlights.nodes.has(key) || pathSteps.has(key) ? "selected" : active ? "dim" : "normal"),
    [highlights, pathSteps, active],
  );
  const relationEmphasis = useCallback(
    (key: string): Emphasis => (highlights.relations.has(key) || pathRelations.has(key) ? "selected" : active ? "dim" : "normal"),
    [highlights, pathRelations, active],
  );

  const groupByKey = useMemo(() => new Map(groups.map((g) => [g.key, g])), [groups]);

  const flowNodes = useMemo<TraceNodeType[]>(() => {
    if (!layout) return [];
    const out: TraceNodeType[] = [];
    layout.nodes.forEach((p, i) => {
      const id = `n${i}`;
      const base = {
        id,
        position: { x: p.x, y: p.y },
        ...(measured[id] ? { measured: measured[id] } : null),
        draggable: false,
        connectable: false,
        selectable: false,
      };
      if (p.seccion === GROUP_SECTION) {
        const g = groupByKey.get(p.id);
        if (!g) return;
        out.push({
          ...base,
          type: "traceGroup" as const,
          data: {
            kind: "group",
            groupKey: g.key,
            roleLabel: t(`systems.trace.role.${g.rol}`),
            ocultos: g.ocultos,
            expandido: g.expandido,
            dim: active && !highlights.nodes.has(traceKey(g.padre.seccion, g.padre.id)),
          },
        });
        return;
      }
      const n = nodeByKey.get(p.key);
      if (!n) return;
      const step = pathSteps.get(p.key);
      out.push({
        ...base,
        type: "traceElement" as const,
        data: {
          kind: "element",
          section: n.seccion,
          elementId: n.id,
          nombre: n.nombre,
          retirado: n.retirado,
          emphasis: nodeEmphasis(p.key),
          pathStep: step === undefined ? null : step,
          uncertain: pathUncertain.has(p.key),
        },
      });
    });
    return out;
  }, [layout, measured, groupByKey, nodeByKey, pathSteps, pathUncertain, nodeEmphasis, active, highlights, t]);

  const flowEdges = useMemo<TraceEdgeType[]>(() => {
    if (!layout) return [];
    const out: TraceEdgeType[] = [];
    drawnRelations.forEach(({ relation, key }, i) => {
      const source = idOfKey.get(traceKey(relation.source.seccion, relation.source.id));
      const target = idOfKey.get(traceKey(relation.target.seccion, relation.target.id));
      if (!source || !target) return;
      const emphasis = relationEmphasis(key);
      const typeLabel = t(`systems.trace.relationType.${relation.tipo}`);
      const originLabel = t(`systems.trace.origin.${relation.origen}`);
      out.push({
        id: `e${i}`,
        source,
        target,
        sourceHandle: "src",
        targetHandle: "tgt",
        type: "traceRelation" as const,
        selectable: false,
        focusable: false,
        ariaLabel: t("systems.trace.graph.edgeAria", { relation: traceRelationSentence(t, relation), origin: originLabel }),
        markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: emphasis === "selected" ? EMPH_STROKE : BASE_STROKE },
        data: { typeLabel, origin: relation.origen, originLabel, emphasis, onSelect: () => onSelectRelation(relation) },
      });
    });
    for (const g of groups) {
      const source = idOfKey.get(traceKey(GROUP_SECTION, g.key));
      const target = idOfKey.get(traceKey(g.padre.seccion, g.padre.id));
      if (!source || !target) continue;
      out.push({
        id: `g${source}`,
        source,
        target,
        sourceHandle: "src",
        targetHandle: "tgt",
        type: "traceGroupLink" as const,
        selectable: false,
        focusable: false,
        data: { dim: active && !highlights.nodes.has(traceKey(g.padre.seccion, g.padre.id)) },
      });
    }
    return out;
  }, [layout, drawnRelations, idOfKey, relationEmphasis, groups, active, highlights, onSelectRelation, t]);

  const keyOfId = useMemo(() => {
    const m = new Map<string, string>();
    layout?.nodes.forEach((n, i) => m.set(`n${i}`, n.key));
    return m;
  }, [layout]);

  const onNodeClick = useCallback(
    (_: unknown, node: TraceNodeType) => {
      if (node.data.kind === "group") {
        onToggleGroup?.(node.data.groupKey);
        return;
      }
      const key = keyOfId.get(node.id);
      const n = key ? nodeByKey.get(key) : undefined;
      if (n) onSelectNode(n.seccion, n.id);
    },
    [keyOfId, nodeByKey, onSelectNode, onToggleGroup],
  );

  const onEdgeClick = useCallback(
    (_: unknown, edge: TraceEdgeType) => {
      if (edge.type === "traceRelation") edge.data?.onSelect();
    },
    [],
  );

  const onNodesChange = useCallback((changes: NodeChange<TraceNodeType>[]) => {
    // Sólo se guardan las medidas (como en StateMachineCanvas): sin ellas, cada cambio de resaltado
    // ocultaría los nodos un fotograma. La selección va sólo por `onNodeClick` (un único canal).
    const sizes = changes.filter(
      (c): c is Extract<NodeChange<TraceNodeType>, { type: "dimensions" }> => c.type === "dimensions" && c.dimensions !== undefined,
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

  const signature = useMemo(() => (layout ? layout.nodes.map((n) => n.key).join("\u0000") : ""), [layout]);

  if (tooMany) {
    return (
      <div
        role="note"
        style={{
          padding: 16,
          borderRadius: 12,
          border: `1px solid ${TONES.warning.emphasis?.border ?? TONES.warning.text}`,
          background: TONES.warning.emphasis?.bg,
          color: TONES.warning.emphasis?.text ?? TONES.warning.text,
          fontSize: 13,
          lineHeight: 1.5,
        }}
      >
        {t("systems.trace.graph.tooMany", { n: traceNodes.length + groups.length, max: TRACE_GRAPH_MAX_NODES })}
      </div>
    );
  }

  if (traceNodes.length === 0) {
    return <p style={{ margin: 0, fontSize: 13, color: "var(--ink-muted)" }}>{t("systems.trace.graph.empty")}</p>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div
        role="figure"
        aria-label={t("systems.trace.graph.region", { nodes: traceNodes.length, relations: drawnRelations.length })}
        style={{
          position: "relative",
          height,
          borderRadius: 12,
          border: "1px solid var(--sys-line, #2A3442)",
          overflow: "hidden",
          background: "var(--surface-1, #0D1219)",
        }}
      >
        <ReactFlow<TraceNodeType, TraceEdgeType>
          nodes={flowNodes}
          edges={flowEdges}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          onNodesChange={onNodesChange}
          onNodeClick={onNodeClick}
          onEdgeClick={onEdgeClick}
          nodesConnectable={false}
          nodesDraggable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          deleteKeyCode={null}
          multiSelectionKeyCode={null}
          selectionKeyCode={null}
          fitView
          fitViewOptions={{ padding: 0.15 }}
          minZoom={0.1}
          maxZoom={1.75}
          proOptions={{ hideAttribution: true }}
          colorMode="dark"
        >
          <Background variant={BackgroundVariant.Dots} color="var(--surface-3)" gap={20} size={1.5} />
          <RefitOnChange signature={signature} />
        </ReactFlow>
      </div>

      {/* Alternativa de teclado al lienzo: nodos, grupos y relaciones como botones. */}
      <div role="group" aria-label={t("systems.trace.graph.nodeList")} style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {[...nodeByKey.entries()].map(([key, n]) => (
          <button
            key={key}
            type="button"
            aria-pressed={selectedNodeKey === key}
            onClick={() => onSelectNode(n.seccion, n.id)}
            className={FOCUS_RING}
            style={listButtonStyle(highlights.nodes.has(key))}
          >
            {traceEndpointLabel(t, n, n.nombre)}
          </button>
        ))}
        {groups.map((g) => (
          <button
            key={g.key}
            type="button"
            aria-expanded={g.expandido}
            onClick={() => onToggleGroup?.(g.key)}
            className={FOCUS_RING}
            style={{ ...listButtonStyle(false), borderStyle: "dashed" }}
          >
            {t("systems.trace.graph.groupButton", {
              parent: traceEndpointLabel(t, g.padre),
              role: t(`systems.trace.role.${g.rol}`),
              action: g.expandido
                ? t("systems.trace.graph.groupHide", { n: g.ocultos })
                : t("systems.trace.graph.groupShow", { n: g.ocultos }),
            })}
          </button>
        ))}
      </div>
      {drawnRelations.length > 0 ? (
        <details>
          <summary className={FOCUS_RING} style={{ cursor: "pointer", fontSize: 12, color: "var(--ink-muted)" }}>
            {t("systems.trace.graph.relationList", { n: drawnRelations.length })}
          </summary>
          <div role="group" aria-label={t("systems.trace.graph.relationListLabel")} style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
            {drawnRelations.map(({ relation, key }) => (
              <button
                key={key}
                type="button"
                aria-pressed={selectedRelationKey === key}
                onClick={() => onSelectRelation(relation)}
                className={FOCUS_RING}
                style={listButtonStyle(highlights.relations.has(key))}
              >
                {t("systems.trace.graph.edgeAria", {
                  relation: traceRelationSentence(t, relation),
                  origin: t(`systems.trace.origin.${relation.origen}`),
                })}
              </button>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}

/** Grafo de traza de sólo lectura (Pantalla 6) con selección compartida y grupos del hilo. */
export function TraceGraphCanvas(props: TraceGraphCanvasProps) {
  return (
    <ReactFlowProvider>
      <TraceGraphCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
