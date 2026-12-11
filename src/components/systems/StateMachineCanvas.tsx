"use client";

// Máquina de estados navegable de la Pantalla 5 «Comportamiento» (fase 23, SYS-56, D-465..D-472).
//
// - Nodos = modos activos de `GET /behavior`; aristas = transiciones del spec («disparador [guarda]»).
//   La disposición es la de `layoutStateMachine` (BFS por capas, determinista: mismo spec → mismas
//   coordenadas). Las transiciones se pasan reindexadas (`String(i)`) para recuperar su disparador y su
//   guarda y para que xyflow tenga ids únicos aunque el spec repita alguno.
// - Las aristas hacia delante van en escalón; las que vuelven a una columna anterior (`back`) suben en
//   arco por encima; las de la misma columna se curvan por la derecha y los bucles sobre un modo se
//   dibujan como lazo sobre el nodo.
// - Marca del modo inicial (D-465), obligatorio en la campaña multipunto, inalcanzable, nº de requisitos
//   que aplican y punto del veredicto por modo (`multipointVerdictTone`; nunca sólo color: lleva texto).
// - La selección (clic o teclado) sube por `onSelectMode`; el lienzo es de sólo lectura (sin arrastrar
//   ni conectar).
// - Todo texto del spec o del servidor (ids, nombres, disparadores, guardas) se pinta como texto de
//   React, nunca como HTML (T-23-20).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  type Edge,
  type EdgeProps,
  type EdgeTypes,
  type Node,
  type NodeChange,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { CircleAlert } from "lucide-react";
import { useT } from "@/lib/i18n";
import { layoutStateMachine, multipointVerdictTone } from "@/lib/systemsModel";
import type { BehaviorModeView, BehaviorTransitionView } from "@/lib/systemsTypes";
import { TONES } from "./ui";

const MONO = "var(--quasar-font-mono)";
const NODE_W = 200;
const COL_GAP = 300;
const ROW_GAP = 150;
const DEFAULT_HEIGHT = 440;
const ACTIVE_STROKE = "var(--electric, #3AA0FF)";
const INACTIVE_STROKE = "var(--ink-dim, #78909C)";
const HIDDEN_HANDLE = { opacity: 0, width: 6, height: 6, minWidth: 0, minHeight: 0, border: "none" } as const;

const VERDICTS: readonly string[] = ["cumple", "no_cumple", "no_evaluable"];

/** Veredicto del modo si es uno de los tres conocidos (`veredicto_modo` llega sin tipar). */
export function modeVerdict(v: unknown): "cumple" | "no_cumple" | "no_evaluable" | null {
  return typeof v === "string" && VERDICTS.includes(v) ? (v as "cumple" | "no_cumple" | "no_evaluable") : null;
}

// ── Tipos públicos ───────────────────────────────────────────────────────────

export interface StateMachineCanvasProps {
  modes: BehaviorModeView[];
  transitions: BehaviorTransitionView[];
  selectedModeId: string | null;
  onSelectMode: (modeId: string) => void;
  /** Modos inalcanzables desde el inicial (`modos_inalcanzables`). */
  unreachableIds?: ReadonlySet<string>;
  height?: number;
}

// ── Datos de nodos y aristas (alias `type`: xyflow exige Record<string, unknown>) ──

type ModeNodeData = {
  modeId: string;
  nombre: string;
  inicial: boolean;
  mandatory: boolean;
  unreachable: boolean;
  reqCount: number;
  verdict: "cumple" | "no_cumple" | "no_evaluable" | null;
};

type ModeNodeType = Node<ModeNodeData, "sysMode">;

type EdgeShape = "forward" | "back" | "side" | "self";

type TransitionEdgeData = {
  trigger: string;
  guard: string;
  active: boolean;
  shape: EdgeShape;
  /** Posición entre las aristas del mismo par (desplaza la etiqueta y el arco). */
  parallel: number;
  related: boolean;
};

type TransitionEdgeType = Edge<TransitionEdgeData, "sysTransition">;

// ── Nodo de modo ─────────────────────────────────────────────────────────────

function Badge({ label, tone }: { label: string; tone: keyof typeof TONES }) {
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

function ModeNode({ data, selected }: NodeProps<ModeNodeType>) {
  const t = useT();
  const tone = data.verdict ? TONES[multipointVerdictTone(data.verdict, false)] : null;
  return (
    <div
      style={{
        width: NODE_W,
        boxSizing: "border-box",
        padding: selected ? "9px 11px" : "10px 12px",
        borderRadius: 12,
        background: selected ? "rgba(58,160,255,0.14)" : "var(--surface-2)",
        border: selected
          ? "2px solid #3AA0FF"
          : data.inicial
            ? `1px solid ${TONES.info.text}`
            : data.unreachable
              ? `1px dashed ${TONES.warning.emphasis?.border ?? TONES.warning.text}`
              : "1px solid var(--sys-line, #2A3442)",
        boxShadow: selected ? "0 0 0 3px rgba(58,160,255,0.18)" : undefined,
        color: "var(--ink-primary)",
        display: "flex",
        flexDirection: "column",
        gap: 6,
        cursor: "pointer",
      }}
    >
      <Handle id="in" type="target" position={Position.Left} isConnectable={false} style={HIDDEN_HANDLE} />
      <Handle id="out" type="source" position={Position.Right} isConnectable={false} style={{ ...HIDDEN_HANDLE, top: "35%" }} />
      <Handle id="right-in" type="target" position={Position.Right} isConnectable={false} style={{ ...HIDDEN_HANDLE, top: "70%" }} />
      <Handle id="top-out" type="source" position={Position.Top} isConnectable={false} style={{ ...HIDDEN_HANDLE, left: "35%" }} />
      <Handle id="top-in" type="target" position={Position.Top} isConnectable={false} style={{ ...HIDDEN_HANDLE, left: "65%" }} />
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", minWidth: 0 }}>
        <span style={{ fontFamily: MONO, fontSize: 12, color: "var(--ink-muted)" }}>{data.modeId}</span>
        {data.inicial ? <Badge label={t("systems.behavior.initialBadge")} tone="info" /> : null}
        {data.mandatory ? <Badge label={t("systems.behavior.mandatoryBadge")} tone="neutral" /> : null}
        {data.unreachable ? <Badge label={t("systems.behavior.unreachableBadge")} tone="warning" /> : null}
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
          wordBreak: "break-word",
        }}
      >
        {data.nombre || data.modeId}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, lineHeight: "16px" }}>
        <span style={{ color: "var(--ink-muted)" }}>{t("systems.behavior.requirementsCount", { n: data.reqCount })}</span>
        {tone && data.verdict ? (
          <span
            style={{
              marginLeft: "auto",
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: "0 6px",
              borderRadius: 999,
              color: tone.text,
              background: tone.chipBg,
            }}
          >
            <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: 999, background: tone.text }} />
            {t(`systems.multipoint.verdict.${data.verdict}`)}
          </span>
        ) : null}
      </div>
    </div>
  );
}

// ── Arista de transición ─────────────────────────────────────────────────────

/** Punto de una Bézier cúbica en `u`. */
function bezierAt(u: number, p0: number, p1: number, p2: number, p3: number): number {
  const v = 1 - u;
  return v * v * v * p0 + 3 * v * v * u * p1 + 3 * v * u * u * p2 + u * u * u * p3;
}

/** Trazado y punto de la etiqueta según la forma de la arista. */
function transitionPath(
  shape: EdgeShape,
  parallel: number,
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  sourcePosition: Position,
  targetPosition: Position,
): [string, number, number] {
  if (shape === "forward") {
    const [path, lx, ly] = getSmoothStepPath({ sourceX: sx, sourceY: sy, sourcePosition, targetX: tx, targetY: ty, targetPosition });
    return [path, lx, ly + parallel * 24];
  }
  let c1x: number;
  let c1y: number;
  let c2x: number;
  let c2y: number;
  if (shape === "self") {
    const h = 64 + parallel * 26;
    [c1x, c1y, c2x, c2y] = [sx - 36, sy - h, tx + 36, ty - h];
  } else if (shape === "side") {
    const w = 60 + Math.abs(sy - ty) * 0.25 + parallel * 26;
    [c1x, c1y, c2x, c2y] = [sx + w, sy, tx + w, ty];
  } else {
    const h = 70 + Math.abs(sx - tx) * 0.12 + parallel * 30;
    [c1x, c1y, c2x, c2y] = [sx, Math.min(sy, ty) - h, tx, Math.min(sy, ty) - h];
  }
  const path = `M ${sx},${sy} C ${c1x},${c1y} ${c2x},${c2y} ${tx},${ty}`;
  return [path, bezierAt(0.5, sx, c1x, c2x, tx), bezierAt(0.5, sy, c1y, c2y, ty)];
}

function TransitionEdge({
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  data,
}: EdgeProps<TransitionEdgeType>) {
  const t = useT();
  const shape = data?.shape ?? "forward";
  const [edgePath, labelX, labelY] = transitionPath(
    shape,
    data?.parallel ?? 0,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  );
  const active = data?.active !== false;
  const trigger = (data?.trigger ?? "").trim();
  const guard = (data?.guard ?? "").trim();
  const missingTrigger = active && trigger === "";
  return (
    <>
      <BaseEdge
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: active ? ACTIVE_STROKE : INACTIVE_STROKE,
          strokeWidth: data?.related ? 2.25 : 1.5,
          strokeDasharray: active ? undefined : "5 4",
        }}
      />
      {trigger !== "" || guard !== "" || missingTrigger ? (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan"
            title={missingTrigger ? t("systems.form.modes.triggerHint") : undefined}
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: "all",
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: "2px 6px",
              borderRadius: 8,
              background: "var(--surface-1, #0D1219)",
              border: `1px ${active ? "solid" : "dashed"} ${
                missingTrigger ? (TONES.warning.emphasis?.border ?? TONES.warning.text) : "var(--sys-line, #2A3442)"
              }`,
              maxWidth: 220,
              fontSize: 11,
              lineHeight: "16px",
            }}
          >
            {missingTrigger ? (
              <>
                <CircleAlert size={12} color={TONES.warning.text} aria-hidden="true" />
                <span className="sr-only">{t("systems.form.modes.triggerHint")}</span>
              </>
            ) : null}
            {trigger !== "" ? (
              <span
                style={{ color: "var(--ink-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}
              >
                {trigger}
              </span>
            ) : null}
            {guard !== "" ? (
              <span
                style={{ fontFamily: MONO, color: "var(--ink-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}
              >
                {`[${guard}]`}
              </span>
            ) : null}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}

// Tipos a nivel de módulo: nunca dentro del render (evita recrear nodos en xyflow).
const NODE_TYPES: NodeTypes = { sysMode: ModeNode };
const EDGE_TYPES: EdgeTypes = { sysTransition: TransitionEdge };

// ── Reencuadre al cambiar el conjunto de modos ───────────────────────────────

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

function StateMachineCanvasInner({
  modes,
  transitions,
  selectedModeId,
  onSelectMode,
  unreachableIds,
  height = DEFAULT_HEIGHT,
}: StateMachineCanvasProps) {
  const [measured, setMeasured] = useState<Record<string, { width: number; height: number }>>({});

  const layout = useMemo(
    () =>
      layoutStateMachine(
        modes,
        transitions.map((tr, i) => ({ id: String(i), from_mode: tr.from_mode, to_mode: tr.to_mode })),
        { colGap: COL_GAP, rowGap: ROW_GAP },
      ),
    [modes, transitions],
  );

  const modeById = useMemo(() => {
    const m = new Map<string, BehaviorModeView>();
    for (const mode of modes) if (!m.has(mode.id)) m.set(mode.id, mode);
    return m;
  }, [modes]);

  const nodes = useMemo<ModeNodeType[]>(
    () =>
      layout.nodes.map((n) => {
        const mode = modeById.get(n.id);
        return {
          id: n.id,
          type: "sysMode" as const,
          position: { x: n.x, y: n.y },
          ...(measured[n.id] ? { measured: measured[n.id] } : null),
          selected: n.id === selectedModeId,
          draggable: false,
          connectable: false,
          data: {
            modeId: n.id,
            nombre: mode?.nombre ?? "",
            inicial: n.inicial,
            mandatory: mode?.obligatorio_campana === true,
            unreachable: unreachableIds?.has(n.id) === true,
            reqCount: mode?.requisitos_aplicables?.length ?? 0,
            verdict: modeVerdict(mode?.veredicto_modo),
          },
        };
      }),
    [layout, modeById, measured, selectedModeId, unreachableIds],
  );

  const edges = useMemo<TransitionEdgeType[]>(() => {
    const layerOf = new Map(layout.nodes.map((n) => [n.id, n.layer]));
    const pairCount = new Map<string, number>();
    return layout.edges.map((e) => {
      const tr = transitions[Number(e.id)];
      const shape: EdgeShape = e.self ? "self" : !e.back ? "forward" : layerOf.get(e.from) === layerOf.get(e.to) ? "side" : "back";
      const pair = `${e.from}\u0000${e.to}`;
      const parallel = pairCount.get(pair) ?? 0;
      pairCount.set(pair, parallel + 1);
      const active = tr?.activa !== false;
      const handles =
        shape === "forward"
          ? { sourceHandle: "out", targetHandle: "in" }
          : shape === "side"
            ? { sourceHandle: "out", targetHandle: "right-in" }
            : { sourceHandle: "top-out", targetHandle: "top-in" };
      return {
        id: `tr-${e.id}`,
        source: e.from,
        target: e.to,
        ...handles,
        type: "sysTransition" as const,
        selectable: false,
        focusable: false,
        markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: active ? "#3AA0FF" : "#78909C" },
        data: {
          trigger: typeof tr?.trigger === "string" ? tr.trigger : "",
          guard: typeof tr?.guard === "string" ? tr.guard : "",
          active,
          shape,
          parallel,
          related: selectedModeId !== null && (e.from === selectedModeId || e.to === selectedModeId),
        },
      };
    });
  }, [layout, transitions, selectedModeId]);

  const onNodesChange = useCallback(
    (changes: NodeChange<ModeNodeType>[]) => {
      // xyflow vuelve a adoptar cada nodo con el `measured` que traiga: sin guardarlo, cada selección
      // ocultaría los nodos un fotograma y desmontaría las aristas (como en ArchitectureFlowCanvas).
      const sizes = changes.filter(
        (c): c is Extract<NodeChange<ModeNodeType>, { type: "dimensions" }> => c.type === "dimensions" && c.dimensions !== undefined,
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
      // Selección por clic o por teclado (Intro/Espacio sobre el nodo enfocado).
      for (const c of changes) {
        if (c.type === "select" && c.selected) {
          onSelectMode(c.id);
          break;
        }
      }
    },
    [onSelectMode],
  );

  const signature = useMemo(() => layout.nodes.map((n) => n.id).join("\u0000"), [layout]);

  return (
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
      <ReactFlow<ModeNodeType, TransitionEdgeType>
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        onNodesChange={onNodesChange}
        nodesConnectable={false}
        nodesDraggable={false}
        edgesFocusable={false}
        deleteKeyCode={null}
        multiSelectionKeyCode={null}
        selectionKeyCode={null}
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
  );
}

/** Máquina de estados de sólo lectura (Pantalla 5) con selección de modo. */
export function StateMachineCanvas(props: StateMachineCanvasProps) {
  return (
    <ReactFlowProvider>
      <StateMachineCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
