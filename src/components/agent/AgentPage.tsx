"use client";

import { useCallback, useEffect, useState, KeyboardEvent } from "react";
import { Send, Loader2 } from "lucide-react";
import { fetchAgentTopology, type AgentTopology, type AgentVerdict } from "@/lib/agent-api";
import { useAgentStream } from "@/stores/agentStream";
import { TopologyGraph } from "./cockpit/TopologyGraph";
import { AgentCards } from "./cockpit/AgentCards";
import { OperationsStream } from "./cockpit/OperationsStream";
import { SessionPicker } from "./SessionPicker";
import { ProviderIndicator } from "./ProviderIndicator";

// ── Estado compartido del cockpit ───────────────────────────────────────────────
// El WS y su reductor viven en `stores/agentStream` — UNA sola conexión para toda
// la app (AG-10 real, 05.1-03). AgentPage sólo LEE ese estado y lo pasa a sus
// subcomponentes (TopologyGraph, AgentCards, OperationsStream) vía props. La
// topología, en cambio, es un fetch propio de la vista (no viaja por el WS).

/** Estado visible de un agente (mapa exacto del UI-SPEC — nunca sólo por color). */
export type AgentDisplayState = "idle" | "running" | "awaiting" | "blocked";

export const AGENT_STATE_LABEL: Record<AgentDisplayState, string> = {
  idle: "idle",
  running: "ejecutando",
  awaiting: "esperando confirmación",
  blocked: "bloqueado",
};

// idle → --ink-dim · ejecutando → --electric · esperando/bloqueado → --warning
export const AGENT_STATE_COLOR: Record<AgentDisplayState, string> = {
  idle: "var(--ink-dim)",
  running: "var(--electric)",
  awaiting: "var(--warning)",
  blocked: "var(--warning)",
};

export type AgentStates = Record<string, AgentDisplayState>;

/** Entradas normalizadas del stream de operaciones (orden de llegada). */
export type StreamEntry =
  | { kind: "text"; id: string; agent: string; content: string }
  | {
      kind: "tool";
      id: string;
      agent: string;
      tool: string;
      input: Record<string, unknown>;
      output: string;
      status: "running" | "done" | "error";
      ts: number;
    }
  | { kind: "transfer"; id: string; from: string; to: string; ts: number }
  | { kind: "error"; id: string; tool?: string; message: string; ts: number }
  // Plan parseado editable (D-89): tool_confirmation CON payload.plan.
  | {
      kind: "plan_confirm";
      id: string;
      confirmId: string;
      plan: Record<string, unknown>;
      status: "pending" | "confirmed" | "rejected";
      ts: number;
    }
  // HITL por clase de consecuencia (D-93): tool_confirmation SIN payload.plan.
  | {
      kind: "hitl";
      id: string;
      confirmId: string;
      tool: string;
      hint: string;
      status: "pending" | "approved" | "rejected";
      ts: number;
    }
  // Veredicto tipado del verification_agent (D-79).
  | { kind: "verdict"; id: string; verdict: AgentVerdict; ts: number }
  // Fallback defensivo para eventos sin card dedicada.
  | { kind: "placeholder"; id: string; label: string; ts: number };

interface AgentPageProps {
  active: boolean;
}

export function AgentPage({ active }: AgentPageProps) {
  // ── Lecturas atómicas del store del WS único (zustand v5: un selector por campo
  //    evita recrear objetos en cada render). Los veredictos por run_id alimentan
  //    el gating visual de recommend_candidate (T-04-09-01, D-79). ──
  const entries = useAgentStream((s) => s.entries);
  const agentStates = useAgentStream((s) => s.agentStates);
  const sessionMode = useAgentStream((s) => s.sessionMode);
  const verdicts = useAgentStream((s) => s.verdicts);
  const isStreaming = useAgentStream((s) => s.isStreaming);
  const connect = useAgentStream((s) => s.connect);
  const sendMessage = useAgentStream((s) => s.sendMessage);
  const sendConfirmation = useAgentStream((s) => s.sendConfirmation);

  const [topology, setTopology] = useState<AgentTopology | null>(null);
  const [inputValue, setInputValue] = useState("");

  // Abre el socket ÚNICO (idempotente: si el drawer ya lo abrió, es no-op). NO se
  // desconecta en el cleanup — el stream debe sobrevivir a la navegación (D-128).
  useEffect(() => {
    connect();
  }, [connect]);

  // ── Topología (dependencia blanda 04-04): fetch al activar la vista, con reintento ──
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void fetchAgentTopology().then((t) => {
      if (!cancelled && t) setTopology(t);
    });
    return () => {
      cancelled = true;
    };
  }, [active]);

  // ── Respuesta HITL / plan-confirm: el store reenvía la decisión por el WS único
  //    y marca la card resuelta en el historial (payload editado sólo en
  //    plan-confirm, D-89). ──
  const respondConfirmation = useCallback(
    (confirmId: string, approved: boolean, payload?: Record<string, unknown>) => {
      sendConfirmation(confirmId, approved, payload);
    },
    [sendConfirmation],
  );

  const sendIntent = useCallback(() => {
    const text = inputValue.trim();
    if (!text || isStreaming) return;
    setInputValue("");
    sendMessage(text); // el store añade la entrada del usuario al stream compartido
  }, [inputValue, isStreaming, sendMessage]);

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendIntent();
    }
  };

  const isResearch = sessionMode === "research";

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        width: "100%",
        background: "var(--surface-1)",
        padding: "24px",
        gap: "24px",
        overflow: "hidden",
      }}
    >
      {/* ── Header ── */}
      <div style={{ display: "flex", alignItems: "center", gap: "12px", flexShrink: 0 }}>
        <h1
          style={{
            fontFamily: "var(--quasar-font-display)",
            fontSize: "20px",
            fontWeight: 600,
            lineHeight: 1.15,
            color: "var(--ink-primary)",
            margin: 0,
          }}
        >
          Agente
        </h1>
        {/* Selector de chats entre el título y el badge de modo (UI-SPEC §7). El mismo
            componente vive en el header del drawer: los dos leen el store del WS único. */}
        <SessionPicker />
        <span
          title={isResearch ? "Modo research — tiñe la procedencia de las corridas" : "Modo producción"}
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "11px",
            fontWeight: 600,
            textTransform: "uppercase",
            letterSpacing: "0.12em",
            padding: "2px 8px",
            borderRadius: "var(--radius-sm)",
            color: isResearch ? "var(--warning)" : "var(--ink-muted)",
            border: `1px solid ${isResearch ? "var(--warning)" : "rgba(255,255,255,0.06)"}`,
            background: isResearch
              ? "color-mix(in oklch, var(--warning) 12%, transparent)"
              : "var(--surface-2)",
          }}
        >
          {isResearch ? "research" : "prod"}
        </span>
        {/* Zona derecha del header (UI-SPEC §8): qué proveedor/modelo está activo, si
            hay conexión, y el acceso al SettingsPanel — sin salir de la vista. */}
        <span style={{ flex: 1 }} />
        <ProviderIndicator />
      </div>

      {/* ── Cuerpo: dos columnas ── */}
      <div style={{ display: "flex", gap: "32px", flex: 1, minHeight: 0 }}>
        {/* Columna izquierda: topología + cards */}
        <div
          style={{
            width: "340px",
            flexShrink: 0,
            display: "flex",
            flexDirection: "column",
            gap: "16px",
            minHeight: 0,
            overflowY: "auto",
          }}
        >
          <TopologyGraph agentStates={agentStates} topology={topology} />
          <AgentCards agentStates={agentStates} topology={topology} />
        </div>

        {/* Columna derecha: stream + input de intención */}
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            minHeight: 0,
            minWidth: 0,
          }}
        >
          <div style={{ flex: 1, minHeight: 0 }}>
            <OperationsStream
              entries={entries}
              verdicts={verdicts}
              onRespond={respondConfirmation}
            />
          </div>

          {/* Input de intención fijo al fondo */}
          <div
            style={{
              flexShrink: 0,
              marginTop: "16px",
              display: "flex",
              alignItems: "flex-end",
              gap: "8px",
              padding: "12px",
              borderRadius: "var(--radius-lg)",
              background: "var(--surface-2)",
              border: "1px solid rgba(255,255,255,0.06)",
            }}
          >
            <textarea
              className="flex-1 bg-transparent resize-none focus:outline-none"
              style={{
                flex: 1,
                minHeight: 36,
                maxHeight: 140,
                background: "transparent",
                border: "none",
                outline: "none",
                resize: "none",
                fontFamily: "var(--quasar-font-sans)",
                fontSize: "14px",
                lineHeight: 1.5,
                color: "var(--ink-primary)",
              }}
              placeholder="Describe tu objetivo de diseño…"
              value={inputValue}
              rows={1}
              onChange={(e) => {
                setInputValue(e.target.value);
                e.target.style.height = "auto";
                e.target.style.height = Math.min(e.target.scrollHeight, 140) + "px";
              }}
              onKeyDown={handleKeyDown}
            />
            <button
              onClick={sendIntent}
              disabled={!inputValue.trim() || isStreaming}
              aria-label="Enviar objetivo"
              className="flex-shrink-0 flex items-center justify-center transition-all disabled:opacity-40 disabled:cursor-not-allowed"
              style={{
                width: 34,
                height: 34,
                borderRadius: "var(--radius-md)",
                background: "linear-gradient(135deg, var(--electric), var(--electric-dim))",
              }}
            >
              {isStreaming ? (
                <Loader2 size={15} className="animate-spin" style={{ color: "#fff" }} />
              ) : (
                <Send size={15} style={{ color: "#fff" }} />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default AgentPage;
