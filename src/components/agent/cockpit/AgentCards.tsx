"use client";

import { useState } from "react";
import { ArrowRight, ChevronDown, ChevronRight } from "lucide-react";
import {
  AGENT_STATE_COLOR,
  AGENT_STATE_LABEL,
  type AgentStates,
  type AgentDisplayState,
} from "../AgentPage";
import type { AgentKind, AgentTopology } from "@/lib/agent-api";

// Agentes conocidos de la topología (fallback cuando el endpoint 04-04 aún no
// responde — dependencia blanda). Sin lista de tools hasta que llegue el fetch.
const FALLBACK_AGENTS: Array<{ name: string; role: string; kind: AgentKind }> = [
  { name: "quo", role: "coordinador", kind: "coordinator" },
  { name: "design_copilot", role: "sub-agente", kind: "sub_agent" },
  { name: "researcher", role: "sub-agente · investigación", kind: "sub_agent" }, // ADR 0005
  { name: "verification_agent", role: "servicio · verificador", kind: "service" },
];

/** Copy del estado apagado por configuración (ADR 0005): la card no desaparece, lo dice. */
const COPY_DESACTIVADO = "desactivado por configuración";

// Copy VERBATIM — el MISMO que lleva la caja punteada del grafo (TopologyGraph,
// GroupBoxNode). Colapsada la topología, esta card es donde sobrevive el mensaje.
const COPY_SERVICIO_INDEPENDIENTE = "servicio independiente";

function StateDot({ state }: { state: AgentDisplayState }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      {/* E6 — el dot activo lleva `animate-status-pulse`, que es la utilidad de la casa
          (globals.css) y la que el UI-SPEC nombra para los dots de estado. Estaba con
          `animate-pulse`, que es la de Tailwind por defecto: otra curva, otra duración
          y otro ritmo que el dot de D-88 del navbar y que el de la pill de D-128 — el
          MISMO estado latiendo distinto en dos sitios de la misma pantalla. Es el único
          loop que E6 permite, y por eso tiene que ser el mismo en todas partes. */}
      <span
        style={{
          width: 8,
          height: 8,
          borderRadius: "50%",
          background: AGENT_STATE_COLOR[state],
        }}
        className={state === "running" ? "animate-status-pulse" : undefined}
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

/**
 * Card de un agente. Al clicarla, el stream se mira POR ESE AGENTE (D-126) — es una
 * lente de lectura: cambia lo que se ve y nada más. No le habla al agente, no enruta
 * y no toca el WS. Un segundo camino de entrada al verificador es justo lo que D-78
 * diseñó para que no existiera.
 */
function AgentCard({
  name,
  role,
  state,
  tools,
  dynamicTools,
  esVerificador,
  desactivado,
  transferActivo,
  seleccionada,
  onSeleccionar,
}: {
  name: string;
  role: string;
  state: AgentDisplayState;
  tools: string[] | null;
  dynamicTools: string[];
  esVerificador: boolean;
  desactivado: boolean;
  transferActivo: boolean;
  seleccionada: boolean;
  onSeleccionar: () => void;
}) {
  const [open, setOpen] = useState(false);

  // Borde de SELECCIÓN vs borde de ESTADO: son cosas distintas y no pueden confundirse.
  // `ejecutando` ya se lee en el dot con pulse + su label; la selección es electric al
  // 45%. El punteado del verificador gana sobre el color de fondo pero no sobre la
  // selección: filtrar por él es legítimo (leer no es hablar).
  const borde = seleccionada
    ? "1px solid color-mix(in oklch, var(--electric) 45%, transparent)"
    : esVerificador
      ? "1px dashed rgba(255,255,255,0.18)"
      : "1px solid rgba(255,255,255,0.06)";

  return (
    <div
      style={{
        borderRadius: "var(--radius-lg)",
        background: "var(--surface-2)",
        border: borde,
        padding: "12px",
      }}
    >
      {/* La cabecera ES el control de selección. Va como <button> propio y no como
          card-entera-clicable porque dentro vive el toggle de tools (D-83): un <button>
          dentro de otro <button> es HTML inválido y React lo rechaza al hidratar. Así
          el teclado, aria-pressed y el foco visible salen gratis y correctos. */}
      <button
        type="button"
        onClick={onSeleccionar}
        aria-pressed={seleccionada}
        aria-label={`Ver el stream de ${name}`}
        className="hitl-focusable"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          width: "100%",
          background: "transparent",
          border: "none",
          padding: 0,
          cursor: "pointer",
          textAlign: "left",
        }}
      >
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
              marginTop: 4,
            }}
          >
            {role}
          </div>
        </div>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          {/* Transfer activo coordinador→sub-agente: lo que el grafo decía con su arista
              animada, ahora en la card (UI-SPEC §3, expandido). Se deriva de que el
              sub-agente esté ejecutando — la única arista de la topología es esa, así
              que un sub-agente corriendo ES el coordinador habiéndole delegado. */}
          {transferActivo && <ArrowRight size={12} style={{ color: "var(--ink-dim)" }} />}
          <StateDot state={state} />
        </span>
      </button>

      {/* El verificador conserva su tratamiento de "servicio independiente" (D-78): la
          card absorbe lo que la caja punteada del grafo comunicaba, para que el mensaje
          no dependa de expandir la topología. */}
      {/* ADR 0005: un agente apagado por configuración se muestra y se explica, no se
          esconde — esconderlo haría creer que la capacidad no existe. */}
      {desactivado && (
        <div
          style={{
            marginTop: 8,
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "11px",
            color: "var(--warning)",
            textTransform: "uppercase",
            letterSpacing: "0.08em",
          }}
        >
          {COPY_DESACTIVADO}
        </div>
      )}
      {/* ADR 0005 (D-165): tools MCP externas registradas — con badge para distinguirlas
          de las de plataforma (cada llamada pide aprobación salvo servidores read-only). */}
      {dynamicTools.length > 0 && (
        <div style={{ marginTop: 8, display: "flex", flexWrap: "wrap", gap: 4 }}>
          {dynamicTools.map((t) => (
            <span
              key={t}
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "10px",
                padding: "2px 6px",
                borderRadius: "var(--radius-sm)",
                border: "1px solid color-mix(in oklch, var(--cyan) 40%, transparent)",
                color: "var(--cyan)",
              }}
            >
              MCP · {t}
            </span>
          ))}
        </div>
      )}
      {esVerificador && (
        <div
          style={{
            marginTop: 8,
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "11px",
            color: "var(--ink-dim)",
            textTransform: "uppercase",
            letterSpacing: "0.08em",
          }}
        >
          {COPY_SERVICIO_INDEPENDIENTE}
        </div>
      )}

      {/* Lista colapsable de tools permitidas (allow-list D-83) */}
      {tools && tools.length > 0 ? (
        <>
          {/* E8 — foco visible: el toggle de la allow-list de tools (D-83) es un
              colapsable más y no llevaba el anillo de la casa. */}
          <button
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="hitl-focusable"
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              marginTop: 12,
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
                    paddingLeft: 16,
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
            marginTop: 12,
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

/** Un agente tal y como el cockpit lo muestra, ya normalizado. */
export interface AgenteVisible {
  name: string;
  role: string;
  tools: string[] | null;
  /** Se conserva del dato real: el ROL decide el tratamiento (D-78), no el nombre. */
  kind: AgentKind;
  /** ADR 0005: apagado por configuración (researcher sin bandera). */
  enabled: boolean;
  /** ADR 0005 (D-165): tools MCP dinámicas del agente. */
  dynamicTools: string[];
}

/**
 * Los agentes que el cockpit muestra: la lista REAL de la topología y, mientras el
 * endpoint 04-04 no responde, el conjunto conocido (dependencia blanda).
 *
 * Se exporta porque la línea de resumen de la sección colapsada (D-127) tiene que
 * contar EXACTAMENTE los mismos agentes que pintan las cards. Con la derivación
 * copiada a mano en los dos sitios, el resumen podría decir "3 agentes" mientras las
 * cards enseñan otra cosa — la misma clase de fallo que 05.1-13 evitó exportando
 * TERMINAL_RUN_STATUSES en vez de duplicar la condición en cada consumidor.
 */
export function agentesVisibles(topology: AgentTopology | null): AgenteVisible[] {
  if (!topology) {
    return FALLBACK_AGENTS.map((a) => ({ name: a.name, role: a.role, tools: null, kind: a.kind, enabled: true, dynamicTools: [] }));
  }
  return topology.agents.map((a) => ({
    name: a.name,
    role:
      a.kind === "coordinator"
        ? "coordinador"
        : a.kind === "service"
          ? "servicio"
          : a.name === "researcher"
            ? "sub-agente · investigación"
            : "sub-agente",
    tools: a.tools,
    kind: a.kind,
    enabled: a.enabled !== false,
    dynamicTools: Array.isArray(a.dynamic_tools) ? a.dynamic_tools : [],
  }));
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
  agenteSeleccionado = null,
  onSeleccionarAgente,
}: {
  agentStates: AgentStates;
  topology: AgentTopology | null;
  /** Agente por el que se está mirando el stream (D-126). `null` = sin filtro. */
  agenteSeleccionado?: string | null;
  /** Alterna el filtro. El segundo click sobre la misma card lo limpia. */
  onSeleccionarAgente?: (name: string | null) => void;
}) {
  const list = agentesVisibles(topology);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {list.map((a) => {
        const state = agentStates[a.name] ?? "idle";
        return (
          <AgentCard
            key={a.name}
            name={a.name}
            role={a.role}
            state={state}
            tools={a.tools}
            dynamicTools={a.dynamicTools}
            esVerificador={a.kind === "service"}
            desactivado={!a.enabled}
            // El coordinador delegó: la única arista de la topología es
            // coordinador→sub-agente, así que un sub-agente ejecutando ES ese
            // transfer estando activo. Se deriva del estado real, no se inventa.
            transferActivo={a.kind === "sub_agent" && state === "running"}
            seleccionada={agenteSeleccionado === a.name}
            onSeleccionar={() =>
              onSeleccionarAgente?.(agenteSeleccionado === a.name ? null : a.name)
            }
          />
        );
      })}
    </div>
  );
}

export default AgentCards;
