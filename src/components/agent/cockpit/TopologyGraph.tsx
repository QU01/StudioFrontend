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

// ── Nodo de agente (reusa el lenguaje visual de PipelineNode: caja --surface-2,
// borde por token, dot de estado). El agente activo (running) lleva borde --electric. ──

interface AgentNodeData extends Record<string, unknown> {
  name: string;
  role: string;
  state: AgentDisplayState;
}

function AgentNode({ data }: NodeProps<Node<AgentNodeData>>) {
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
          }}
        >
          {data.name}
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
        {data.role}
      </div>
      <Handle type="source" position={Position.Bottom} style={{ opacity: 0, pointerEvents: "none" }} />
    </div>
  );
}

// ── Caja de grupo punteada: hace LEER la independencia estructural del verificador
// (D-78) — no es cosmética. Label mono "servicio independiente". ──
function GroupBoxNode({ data }: NodeProps<Node<{ label: string }>>) {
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
        {data.label}
      </div>
    </div>
  );
}

const nodeTypes: NodeTypes = {
  agent: AgentNode,
  groupbox: GroupBoxNode,
};

const edges: Edge[] = [
  {
    id: "quo-copilot",
    source: "quo",
    target: "design_copilot",
    animated: true,
    style: { stroke: "var(--electric)", strokeWidth: 1.5 },
  },
  // ADR 0005: segundo sub-agente (investigación con red acotada), misma arista de transfer.
  {
    id: "quo-researcher",
    source: "quo",
    target: "researcher",
    animated: true,
    style: { stroke: "var(--electric)", strokeWidth: 1.5 },
  },
];

/**
 * Grafo estático de topología multi-agente (@xyflow/react 12 — ya instalado, sin
 * lib nueva). quo (coordinador) → design_copilot (sub-agente) por arista de
 * transfer; verification_agent APARTE en grupo punteado ("servicio independiente").
 * Estados desde props (derivados del stream). Nodos no arrastrables, sin minimap.
 */
export function TopologyGraph({
  agentStates,
}: {
  agentStates: AgentStates;
  topology: AgentTopology | null;
}) {
  const st = (name: string): AgentDisplayState => agentStates[name] ?? "idle";

  const nodes: Node[] = useMemo(
    () => [
      {
        id: "quo",
        type: "agent",
        position: { x: 150, y: 12 },
        data: { name: "quo", role: "coordinador", state: st("quo") },
        draggable: false,
        selectable: false,
      },
      {
        id: "design_copilot",
        type: "agent",
        position: { x: 20, y: 108 },
        data: { name: "design_copilot", role: "sub-agente", state: st("design_copilot") },
        draggable: false,
        selectable: false,
      },
      {
        id: "researcher",
        type: "agent",
        position: { x: 280, y: 108 },
        data: { name: "researcher", role: "sub-agente · investigación", state: st("researcher") },
        draggable: false,
        selectable: false,
      },
      // Caja de grupo (se dibuja detrás por ir primera en orden respecto al agente)
      {
        id: "verifier-group",
        type: "groupbox",
        position: { x: 98, y: 214 },
        data: { label: "servicio independiente" },
        style: { width: 260, height: 108 },
        draggable: false,
        selectable: false,
      },
      {
        id: "verification_agent",
        type: "agent",
        position: { x: 120, y: 250 },
        data: { name: "verification_agent", role: "servicio · verificador", state: st("verification_agent") },
        draggable: false,
        selectable: false,
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [agentStates]
  );

  return (
    <div
      style={{
        height: 360,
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
