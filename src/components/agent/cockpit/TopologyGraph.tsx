"use client";

import { useMemo } from "react";
import {
  ReactFlow,
  Handle,
  Position,
  type Node,
  type Edge,
  type NodeTypes,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  AGENT_STATE_COLOR,
  type AgentStates,
  type AgentDisplayState,
} from "../AgentPage";
import type { AgentTopology } from "@/lib/agent-api";
import { useT } from "@/lib/i18n";
import { agentMeta } from "../agentMeta";

// ── Nodo de agente (reusa el lenguaje visual de PipelineNode: caja --surface-2,
// borde por token, dot de estado). El agente activo (running) lleva borde --electric. ──

interface AgentNodeData extends Record<string, unknown> {
  name: string;
  state: AgentDisplayState;
}

function AgentNode({ data }: NodeProps<Node<AgentNodeData>>) {
  const t = useT();
  const running = data.state === "running";
  return (
    <div
      style={{
        minWidth: 150,
        padding: "10px 12px",
        borderRadius: "var(--radius-lg)",
        background: "var(--surface-2)",
        border: running ? "1px solid var(--electric)" : "1px solid rgba(255,255,255,0.06)",
        boxShadow: running ? "var(--glow-electric)" : "none",
      }}
    >
      <Handle type="target" position={Position.Top} style={{ opacity: 0, pointerEvents: "none" }} />
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: "50%",
            flexShrink: 0,
            background: AGENT_STATE_COLOR[data.state],
          }}
          className={running ? "animate-pulse" : undefined}
        />
        <span
          style={{
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
            fontWeight: 600,
            color: "var(--ink-primary)",
            whiteSpace: "nowrap",
          }}
          title={data.name}
        >
          {agentMeta(data.name, t).label}
        </span>
      </div>
      <div
        style={{
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "11px",
          color: "var(--ink-dim)",
          marginTop: 4,
          textTransform: "uppercase",
          letterSpacing: "0.08em",
        }}
      >
        {agentMeta(data.name, t).role}
      </div>
      <Handle type="source" position={Position.Bottom} style={{ opacity: 0, pointerEvents: "none" }} />
    </div>
  );
}

// ── Caja de grupo punteada: hace LEER la independencia estructural del verificador
// (D-78) — no es cosmética. Label mono «servicio independiente». ──
function GroupBoxNode() {
  const t = useT();
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        borderRadius: "var(--radius-lg)",
        border: "1px dashed rgba(255,255,255,0.18)",
        background: "color-mix(in oklch, var(--surface-2) 40%, transparent)",
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 6,
          left: 10,
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "11px",
          color: "var(--ink-dim)",
          textTransform: "uppercase",
          letterSpacing: "0.08em",
        }}
      >
        {t("cards.cockpit.agentCards.independentService")}
      </div>
    </div>
  );
}

const nodeTypes: NodeTypes = {
  agent: AgentNode,
  groupbox: GroupBoxNode,
};

// Agentes conocidos mientras la topología no responde (dependencia blanda 04-04).
const FALLBACK: Array<{ name: string; kind: "coordinator" | "sub_agent" | "service" }> = [
  { name: "quo", kind: "coordinator" },
  { name: "design_copilot", kind: "sub_agent" },
  { name: "researcher", kind: "sub_agent" },
  { name: "verification_agent", kind: "service" },
];

// Rejilla de sub-agentes bajo el coordinador: con la fase 16 hay hasta 22 tipos, así que la
// disposición ya no puede ser a mano. Columnas fijas; las filas crecen y el grafo con ellas.
const COLS = 3;
const COL_W = 170;
const ROW_H = 84;

function layout(agentes: Array<{ name: string; kind: string }>, st: (n: string) => AgentDisplayState) {
  const coord = agentes.filter((a) => a.kind === "coordinator");
  const subs = agentes.filter((a) => a.kind === "sub_agent");
  const servicios = agentes.filter((a) => a.kind === "service");
  const cols = Math.max(1, Math.min(COLS, subs.length));
  const ancho = cols * COL_W;
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  coord.forEach((a, i) => {
    nodes.push({
      id: a.name, type: "agent", position: { x: ancho / 2 - 75 + i * COL_W, y: 12 },
      data: { name: a.name, state: st(a.name) }, draggable: false, selectable: false,
    });
  });
  const padre = coord[0]?.name;
  subs.forEach((a, i) => {
    const fila = Math.floor(i / cols);
    const col = i % cols;
    nodes.push({
      id: a.name, type: "agent", position: { x: col * COL_W, y: 108 + fila * ROW_H },
      data: { name: a.name, state: st(a.name) }, draggable: false, selectable: false,
    });
    if (padre) {
      const activo = st(a.name) === "running";
      edges.push({
        id: `${padre}-${a.name}`, source: padre, target: a.name, animated: activo,
        style: { stroke: activo ? "var(--electric)" : "rgba(255,255,255,0.14)", strokeWidth: activo ? 1.5 : 1 },
      });
    }
  });
  const filas = Math.max(1, Math.ceil(subs.length / cols));
  const yServicio = 108 + filas * ROW_H + 22;
  servicios.forEach((a, i) => {
    // Caja de grupo (se dibuja detrás por ir primera en orden respecto al agente).
    nodes.push({
      id: `${a.name}-group`, type: "groupbox", position: { x: ancho / 2 - 130 + i * 280, y: yServicio },
      data: {}, style: { width: 260, height: 108 }, draggable: false, selectable: false,
    });
    nodes.push({
      id: a.name, type: "agent", position: { x: ancho / 2 - 108 + i * 280, y: yServicio + 36 },
      data: { name: a.name, state: st(a.name) }, draggable: false, selectable: false,
    });
  });
  const alto = Math.min(640, Math.max(300, yServicio + 140));
  return { nodes, edges, alto };
}

/**
 * Grafo de topología multi-agente (@xyflow/react 12). El coordinador arriba, los sub-agentes
 * que la topología declare (dinámicos, fase 16) en rejilla con su arista de delegación —
 * animada sólo mientras el sub-agente ejecuta— y el verificador APARTE en grupo punteado
 * ("servicio independiente", D-78). Nodos no arrastrables, sin minimap.
 */
export function TopologyGraph({
  agentStates,
  topology,
}: {
  agentStates: AgentStates;
  topology: AgentTopology | null;
}) {
  const { nodes, edges, alto } = useMemo(() => {
    const st = (name: string): AgentDisplayState => agentStates[name] ?? "idle";
    return layout(topology?.agents ?? FALLBACK, st);
  }, [agentStates, topology]);

  return (
    <div
      style={{
        height: alto,
        borderRadius: "var(--radius-lg)",
        background: "var(--surface-1)",
        border: "1px solid rgba(255,255,255,0.06)",
        overflow: "hidden",
      }}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.15 }}
        proOptions={{ hideAttribution: true }}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        panOnDrag={false}
        panOnScroll={false}
        zoomOnScroll={false}
        zoomOnPinch={false}
        zoomOnDoubleClick={false}
        preventScrolling={false}
      />
    </div>
  );
}

export default TopologyGraph;
