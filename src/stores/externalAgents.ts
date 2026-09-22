import { create } from "zustand";
import { dispatchCanvasEvent } from "@/lib/agent-canvas-bridge";
import type { ExternalApproval, ExternalSessionView, StudioEvent } from "@/lib/mcp-server-api";

// ── Agentes externos vía el servidor MCP local (ADR 0006) ────────────────────────
//
// Estado alimentado por el canal global `/api/events/ws`: aprobaciones HITL pendientes,
// sesiones de clientes MCP y un registro de actividad. Los `tool_end` externos pasan por
// el MISMO `dispatchCanvasEvent` que usa el stream de QUO, así los lienzos (datos,
// pipeline, redes) se actualizan igual actúe quien actúe.

export interface ExternalActivity {
  ts: number;
  type: "tool_start" | "tool_end";
  tool: string;
  client: string;
  session_id: string;
  ok: boolean;
  output?: string;
}

export interface ExternalAgentsState {
  approvals: ExternalApproval[];
  sessions: ExternalSessionView[];
  activity: ExternalActivity[];
}

const MAX_ACTIVITY = 200;

export const EMPTY_EXTERNAL_STATE: ExternalAgentsState = { approvals: [], sessions: [], activity: [] };

function toActivity(ev: StudioEvent): ExternalActivity | null {
  if ((ev.type !== "tool_start" && ev.type !== "tool_end") || ev.source !== "external") return null;
  const output = typeof ev.output === "string" ? ev.output : undefined;
  return {
    ts: typeof ev.ts === "number" ? ev.ts : Date.now() / 1000,
    type: ev.type,
    tool: String(ev.tool ?? ""),
    client: String(ev.client ?? "externo"),
    session_id: String(ev.session_id ?? ""),
    ok: !(output ?? "").startsWith("error:"),
    output,
  };
}

/**
 * Reductor puro del canal (testeable sin DOM). Devuelve el estado nuevo y si el evento
 * debe reflejarse en los lienzos (sólo `tool_end` externos EN VIVO, nunca los del
 * `hello`: repintar historia sería repetir acciones ya vistas).
 */
export function reduceStudioEvent(
  state: ExternalAgentsState,
  ev: StudioEvent,
): { state: ExternalAgentsState; canvas: boolean } {
  switch (ev.type) {
    case "hello": {
      const recent = Array.isArray(ev.recent) ? (ev.recent as StudioEvent[]) : [];
      return {
        state: {
          approvals: Array.isArray(ev.approvals) ? (ev.approvals as ExternalApproval[]) : [],
          sessions: Array.isArray(ev.sessions) ? (ev.sessions as ExternalSessionView[]) : [],
          activity: recent.map(toActivity).filter((a): a is ExternalActivity => a !== null).slice(-MAX_ACTIVITY),
        },
        canvas: false,
      };
    }
    case "external_approval": {
      const approval = ev as unknown as ExternalApproval;
      if (state.approvals.some((a) => a.id === approval.id)) return { state, canvas: false };
      return { state: { ...state, approvals: [...state.approvals, approval] }, canvas: false };
    }
    case "external_approval_resolved":
      return {
        state: { ...state, approvals: state.approvals.filter((a) => a.id !== ev.id) },
        canvas: false,
      };
    case "external_session": {
      const ses = ev as unknown as ExternalSessionView & { state?: string };
      const rest = state.sessions.filter((s) => s.session_id !== ses.session_id);
      const sessions = ev.state === "closed" ? rest : [...rest, ses];
      return { state: { ...state, sessions }, canvas: false };
    }
    case "tool_start":
    case "tool_end": {
      const act = toActivity(ev);
      if (!act) return { state, canvas: false };
      const activity = [...state.activity, act].slice(-MAX_ACTIVITY);
      return { state: { ...state, activity }, canvas: ev.type === "tool_end" && act.ok };
    }
    default:
      return { state, canvas: false };
  }
}

interface ExternalAgentsStore extends ExternalAgentsState {
  apply: (ev: StudioEvent) => void;
  dropApproval: (id: string) => void;
}

export const useExternalAgents = create<ExternalAgentsStore>((set, get) => ({
  ...EMPTY_EXTERNAL_STATE,
  apply: (ev) => {
    const { approvals, sessions, activity } = get();
    const { state, canvas } = reduceStudioEvent({ approvals, sessions, activity }, ev);
    set(state);
    if (canvas) {
      const input = ev.input && typeof ev.input === "object" ? (ev.input as Record<string, unknown>) : {};
      dispatchCanvasEvent(String(ev.tool ?? ""), input, typeof ev.output === "string" ? ev.output : "");
    }
  },
  dropApproval: (id) => set({ approvals: get().approvals.filter((a) => a.id !== id) }),
}));
