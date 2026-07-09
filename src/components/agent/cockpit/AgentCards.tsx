"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import {
  AGENT_STATE_COLOR,
  AGENT_STATE_LABEL,
  type AgentStates,
  type AgentDisplayState,
} from "../AgentPage";
import type { AgentTopology, AgentTopologyEntry } from "@/lib/agent-api";

// Agentes conocidos de la topología (fallback cuando el endpoint 04-04 aún no
// responde — dependencia blanda). Sin lista de tools hasta que llegue el fetch.
const FALLBACK_AGENTS: Array<{ name: string; role: string }> = [
  { name: "quo", role: "coordinador" },
  { name: "design_copilot", role: "sub-agente" },
  { name: "verification_agent", role: "servicio · verificador" },
];

function StateDot({ state }: { state: AgentDisplayState }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <span
        style={{
          width: 8,
          height: 8,
          borderRadius: "50%",
          background: AGENT_STATE_COLOR[state],
        }}
        className={state === "running" ? "animate-pulse" : undefined}
      />
      <span
        style={{
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "12px",
          color: AGENT_STATE_COLOR[state],
          letterSpacing: "0.04em",
        }}
      >
        {AGENT_STATE_LABEL[state]}
      </span>
    </span>
  );
}

function AgentCard({
  name,
  role,
  state,
  tools,
}: {
  name: string;
  role: string;
  state: AgentDisplayState;
  tools: string[] | null;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div
      style={{
        borderRadius: "var(--radius-lg)",
        background: "var(--surface-2)",
        border: "1px solid rgba(255,255,255,0.06)",
        padding: "12px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "16px",
              fontWeight: 600,
              color: "var(--ink-primary)",
              lineHeight: 1.15,
            }}
          >
            {name}
          </div>
          <div
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "11px",
              color: "var(--ink-dim)",
              textTransform: "uppercase",
              letterSpacing: "0.08em",
              marginTop: 2,
            }}
          >
            {role}
          </div>
        </div>
        <StateDot state={state} />
      </div>

      {/* Lista colapsable de tools permitidas (allow-list D-83) */}
      {tools && tools.length > 0 ? (
        <>
          <button
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              marginTop: 10,
              background: "transparent",
              border: "none",
              cursor: "pointer",
              padding: 0,
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              color: "var(--ink-muted)",
            }}
          >
            {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            {tools.length} tools permitidas
          </button>
          {open && (
            <ul style={{ margin: "8px 0 0", padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 4 }}>
              {tools.map((t) => (
                <li
                  key={t}
                  style={{
                    fontFamily: "var(--quasar-font-mono)",
                    fontSize: "12px",
                    color: "var(--ink-muted)",
                    paddingLeft: 18,
                  }}
                >
                  {t}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <div
          style={{
            marginTop: 10,
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "12px",
            color: "var(--ink-dim)",
          }}
        >
          tools no disponibles
        </div>
      )}
    </div>
  );
}

/**
 * Cards por agente: nombre, dot+label de estado textual (nunca sólo color) y
 * lista colapsable de tools permitidas desde GET /api/agent/topology (D-83).
 * Dependencia blanda 04-04: si `topology` es null (endpoint aún no responde), la
 * card se muestra sin lista de tools, sin crash.
 */
export function AgentCards({
  agentStates,
  topology,
}: {
  agentStates: AgentStates;
  topology: AgentTopology | null;
}) {
  const byName = new Map<string, AgentTopologyEntry>();
  if (topology) for (const a of topology.agents) byName.set(a.name, a);

  // Preferir la lista real de topología; caer al conjunto conocido si aún no llega.
  const list = topology
    ? topology.agents.map((a) => ({
        name: a.name,
        role: a.kind === "coordinator" ? "coordinador" : a.kind === "service" ? "servicio" : "sub-agente",
        tools: a.tools,
      }))
    : FALLBACK_AGENTS.map((a) => ({ name: a.name, role: a.role, tools: null as string[] | null }));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {list.map((a) => (
        <AgentCard
          key={a.name}
          name={a.name}
          role={a.role}
          state={agentStates[a.name] ?? "idle"}
          tools={a.tools}
        />
      ))}
    </div>
  );
}

export default AgentCards;
