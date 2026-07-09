"use client";

import { useCallback, useEffect, useRef, useState, KeyboardEvent } from "react";
import { Send, Loader2 } from "lucide-react";
import {
  createAgentWebSocket,
  fetchAgentTopology,
  type AgentWebSocket,
  type AgentEvent,
  type AgentTopology,
  type AgentVerdict,
} from "@/lib/agent-api";
import { TopologyGraph } from "./cockpit/TopologyGraph";
import { AgentCards } from "./cockpit/AgentCards";
import { OperationsStream } from "./cockpit/OperationsStream";

// ── Estado compartido del cockpit ───────────────────────────────────────────────
// AgentPage monta UN cliente WS (el MISMO del chat — AG-10) y deriva el estado
// que las subcomponentes (TopologyGraph, AgentCards, OperationsStream) consumen
// vía props: entradas del stream, estado por agente, modo de sesión y topología.

function nanoid(): string {
  return Math.random().toString(36).slice(2, 10);
}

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

const AGENT_FALLBACK = "quo";

interface AgentPageProps {
  active: boolean;
}

export function AgentPage({ active }: AgentPageProps) {
  const [entries, setEntries] = useState<StreamEntry[]>([]);
  const [agentStates, setAgentStates] = useState<AgentStates>({});
  const [sessionMode, setSessionMode] = useState<"production" | "research">("production");
  const [topology, setTopology] = useState<AgentTopology | null>(null);
  const [inputValue, setInputValue] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  // Veredictos por run_id — gating visual de recommend_candidate (T-04-09-01, D-79).
  const [verdicts, setVerdicts] = useState<Record<string, AgentVerdict>>({});
  const wsRef = useRef<AgentWebSocket | null>(null);

  // ── WS: mismo cliente del chat (AG-10), montado una vez ───────────────────────
  const handleEvent = useCallback((event: AgentEvent) => {
    const agent = event.agent ?? AGENT_FALLBACK;
    switch (event.type) {
      case "text_chunk": {
        setEntries((prev) => {
          const last = prev[prev.length - 1];
          // Acumular por streaming SOLO si la última entrada es texto del mismo agente
          if (last && last.kind === "text" && last.agent === agent) {
            return [
              ...prev.slice(0, -1),
              { ...last, content: last.content + (event.content ?? "") },
            ];
          }
          return [
            ...prev,
            { kind: "text", id: nanoid(), agent, content: event.content ?? "" },
          ];
        });
        break;
      }

      case "tool_start": {
        setAgentStates((prev) => ({ ...prev, [agent]: "running" }));
        setEntries((prev) => [
          ...prev,
          {
            kind: "tool",
            id: nanoid(),
            agent,
            tool: event.tool ?? "unknown",
            input: event.input ?? {},
            output: "",
            status: "running",
            ts: Date.now(),
          },
        ]);
        break;
      }

      case "tool_end": {
        setEntries((prev) => {
          // Cerrar la última tool-call running que coincida por nombre
          for (let i = prev.length - 1; i >= 0; i--) {
            const e = prev[i];
            if (e.kind === "tool" && e.tool === event.tool && e.status === "running") {
              const next = [...prev];
              next[i] = { ...e, output: event.output ?? "", status: "done" };
              return next;
            }
          }
          return prev;
        });
        break;
      }

      case "tool_confirmation": {
        // El agente emisor queda esperando decisión HITL.
        setAgentStates((prev) => ({ ...prev, [agent]: "awaiting" }));
        const confirmId = event.id ?? nanoid();
        const planPayload =
          event.payload && typeof event.payload.plan === "object" && event.payload.plan !== null
            ? (event.payload.plan as Record<string, unknown>)
            : null;
        setEntries((prev) => [
          ...prev,
          planPayload
            ? {
                // tool_confirmation CON payload.plan → artefacto tipado editable (D-89).
                kind: "plan_confirm",
                id: nanoid(),
                confirmId,
                plan: planPayload,
                status: "pending",
                ts: Date.now(),
              }
            : {
                // sin payload.plan → HITL por clase de consecuencia (D-93).
                kind: "hitl",
                id: nanoid(),
                confirmId,
                tool: event.tool ?? "acción",
                hint: event.hint ?? "Esta acción requiere tu confirmación.",
                status: "pending",
                ts: Date.now(),
              },
        ]);
        setIsStreaming(false);
        break;
      }

      case "agent_transfer": {
        setEntries((prev) => [
          ...prev,
          {
            kind: "transfer",
            id: nanoid(),
            from: event.from ?? AGENT_FALLBACK,
            to: event.to ?? "design_copilot",
            ts: Date.now(),
          },
        ]);
        break;
      }

      case "agent_state": {
        if (event.agent && event.state) {
          const mapped: AgentDisplayState = event.state === "blocked" ? "blocked" : event.state;
          setAgentStates((prev) => ({ ...prev, [event.agent as string]: mapped }));
        }
        break;
      }

      case "verdict": {
        if (event.verdict) {
          const v = event.verdict;
          // Registrar por run_id para el gating de recommend_candidate (D-79).
          setVerdicts((prev) => ({ ...prev, [v.run_id]: v }));
          setEntries((prev) => [
            ...prev,
            { kind: "verdict", id: nanoid(), verdict: v, ts: Date.now() },
          ]);
        }
        break;
      }

      case "session_mode": {
        if (event.mode) setSessionMode(event.mode);
        break;
      }

      case "done": {
        // Todos los agentes en running vuelven a idle al cerrar el turno.
        setAgentStates((prev) => {
          const next: AgentStates = {};
          for (const [name, st] of Object.entries(prev)) {
            next[name] = st === "running" ? "idle" : st;
          }
          return next;
        });
        setIsStreaming(false);
        break;
      }

      case "error": {
        setEntries((prev) => [
          ...prev,
          {
            kind: "error",
            id: nanoid(),
            tool: event.tool,
            message: event.content ?? "error desconocido",
            ts: Date.now(),
          },
        ]);
        setIsStreaming(false);
        break;
      }

      default:
        // Tipo desconocido → no-op (extensión aditiva, Pitfall 9).
        break;
    }
  }, []);

  useEffect(() => {
    const ws = createAgentWebSocket(handleEvent);
    wsRef.current = ws;
    return () => ws.close();
  }, [handleEvent]);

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

  // ── Respuesta HITL / plan-confirm: reenvía la decisión por el WS y marca la
  //    card resuelta en el historial (payload editado sólo en plan-confirm, D-89). ──
  const respondConfirmation = useCallback(
    (confirmId: string, approved: boolean, payload?: Record<string, unknown>) => {
      wsRef.current?.sendConfirmation(confirmId, approved, payload);
      if (approved) setIsStreaming(true); // aprobado → la tool reanuda, el stream sigue
      setEntries((prev) =>
        prev.map((e) => {
          if (e.kind === "plan_confirm" && e.confirmId === confirmId) {
            return { ...e, status: approved ? "confirmed" : "rejected" };
          }
          if (e.kind === "hitl" && e.confirmId === confirmId) {
            return { ...e, status: approved ? "approved" : "rejected" };
          }
          return e;
        }),
      );
    },
    [],
  );

  const sendIntent = useCallback(() => {
    const text = inputValue.trim();
    if (!text || isStreaming) return;
    setEntries((prev) => [
      ...prev,
      { kind: "text", id: nanoid(), agent: "usuario", content: text },
    ]);
    setInputValue("");
    setIsStreaming(true);
    wsRef.current?.send(text, []);
  }, [inputValue, isStreaming]);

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
