"use client";

import { memo, useCallback, useEffect, useRef, useState, KeyboardEvent, type ReactNode } from "react";
import { ArrowUp, Square, ShieldCheck, Folder, X, ChevronDown } from "lucide-react";
import {
  fetchAgentTopology,
  hasActiveChatService,
  type AgentTopology,
  type AgentVerdict,
  type AttachmentRef,
} from "@/lib/agent-api";
import { agentSwitchView } from "@/lib/agent-events";
import type { TaskNoticeEntry, TaskStreamEntry } from "@/lib/agentTasks";
import type { HitlStreamEntry, PlanConfirmStreamEntry } from "@/lib/pendingConfirmations";
import type { DocumentRequest } from "@/lib/documentRequests";
import { useAgentStream } from "@/stores/agentStream";
import { useAgentSessions } from "@/stores/agentSessions";
import { useT } from "@/lib/i18n";
import { goToCard, type CardTarget } from "@/lib/attention";
import { computeAgentTabs } from "@/lib/agentTabs";
import { agentesVisibles, type AgenteVisible } from "./cockpit/AgentCards";
import { OperationsStream } from "./cockpit/OperationsStream";
import { ProviderIndicator } from "./ProviderIndicator";
import { AttachmentBar } from "./AttachmentBar";
import { AgentHome } from "./AgentHome";
import { WorkspacePanel } from "./WorkspacePanel";
import { AutoModeSwitch } from "./cockpit/AutoModeControls";
import { agentMeta, Diamond } from "./agentMeta";

// ── Vista Agente (rediseño 2026-09-29, estilo ZCode/Codex) ─────────────────────────
// Es la ENTRADA de la app. Cabecera con el título del chat y una pestaña por agente que
// EXISTE en el chat («Todos» + QUO + los sub-agentes con actividad; el resto de registrados
// en «Más», `lib/agentTabs`; el verificador aparte, porque es un servicio al que no se le
// habla — D-78). Chat vacío → la mascota de QUO con el resumen del workspace en
// órbita. Chat con actividad → stream + panel de Workspace arriba a la derecha.
//
// El WS y su reductor viven en `stores/agentStream` — UNA sola conexión para toda la
// app (AG-10). Esta vista sólo LEE ese estado. La topología es un fetch propio.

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
  // `attachments` es ADITIVO y opcional (Pitfall 9): sólo lo trae el turno del
  // usuario que llevaba ficheros. El stream los pinta en sólo lectura con su id
  // citable — el adjunto es un artefacto (D-118).
  // `modelId` es ADITIVO y opcional (D-125): el modelo que generó ESTE turno, tal
  // como lo emite `_adapt_event(model_id=...)` en el text_chunk (05.1-10). Ausente en
  // TODO chat reabierto —el historial no lo lleva a propósito, porque el único modelo
  // que el backend conoce es el activo AHORA y colgárselo a un turno viejo sería
  // atribución falsa— así que la rama "sin modelo" no es un borde raro: es la norma al
  // releer. Sin él, NO se pinta badge (RQ-G-3: sin dato no se inventa uno).
  | {
      kind: "text";
      id: string;
      agent: string;
      content: string;
      attachments?: AttachmentRef[];
      modelId?: string;
      /** Tarea de sub-agente de la que sale el texto (`task_event`, ADR 0008). */
      taskId?: string;
    }
  | {
      kind: "tool";
      id: string;
      agent: string;
      tool: string;
      input: Record<string, unknown>;
      output: string;
      status: "running" | "done" | "error";
      ts: number;
      // Salida recortada PARA EL MODELO (11-09 · D-203): sólo presentes si el `tool_end` las trae;
      // el `output` de la entrada sigue siendo el íntegro.
      truncated?: boolean;
      resultHandle?: string;
      // Resultado de dominio de la tool (D-219), calculado de su salida estructurada al cerrarla;
      // el `status` sigue siendo sólo el estado del transporte.
      outcome?: "success" | "failed" | "rejected" | "unknown";
      /** Tarea de sub-agente que hizo la llamada (`task_event`, ADR 0008). */
      taskId?: string;
    }
  // Razonamiento del modelo (thought parts de ADK, 05.1). Es una entrada SEPARADA del
  // `text`: 04-10 probó que mezclarlo con la respuesta rompe el markdown. Se acumula por
  // turno y se pinta en una sección plegable, colapsada por defecto.
  | { kind: "thinking"; id: string; agent: string; content: string; ts: number; taskId?: string }
  | { kind: "transfer"; id: string; from: string; to: string; ts: number }
  | { kind: "error"; id: string; tool?: string; message: string; ts: number; taskId?: string }
  // Plan parseado editable (D-89): tool_confirmation CON payload.plan. Y HITL por clase de
  // consecuencia (D-93): tool_confirmation SIN payload.plan. Sus tipos viven en
  // `pendingConfirmations.ts` (11-22 · D-187) con los estados `expired` (caducó sin respuesta) y
  // `legacy` (del historial, ausente del registro: no se puede responder), que es lo que la
  // reconciliación al reabrir un chat escribe en ellas.
  | PlanConfirmStreamEntry
  | HitlStreamEntry
  // Veredicto tipado del verification_agent (D-79).
  | { kind: "verdict"; id: string; verdict: AgentVerdict; ts: number }
  // Progreso de una corrida de diseño (SC-3, bloque C). UNA entrada por `runId`:
  // el poller del backend (05.1-10) emite cada ~2 s, así que el reductor la
  // ACTUALIZA EN SITIO en vez de apilar una fila por tick — media hora de corrida
  // serían ~900 filas y el timeline dejaría de ser legible (T-05.1-39).
  // `status`/`progress` son los del último tick; la entrada terminal PERSISTE en el
  // timeline (auditoría visual) aunque el run salga de `activeRuns`.
  | {
      kind: "run_progress";
      id: string;
      runId: string;
      status: string;
      progress: Record<string, unknown>;
      ts: number;
    }
  // Tarea asíncrona de agente (ADR 0008, 11-15 · D-184): UNA entrada por `taskId`, que sólo
  // apunta al mapa `tasks` del store — es el snapshot el que cambia con cada `task_update`,
  // igual que `run_progress` se actualiza en sitio por `runId`.
  | TaskStreamEntry
  // Aviso de sistema de fin de tarea (S6.3). Lleva el agente en `taskAgent`, NO en `agent`:
  // el filtro por agente del cockpit oculta lo que trae `agent` y este aviso no se esconde.
  | TaskNoticeEntry
  // Documentos pedidos al usuario (11-39 · D-192): UNA entrada por solicitud, actualizada en sitio
  // por `request_id`; el estado de cada fila lo manda el backend (`documents_update` o el REST al
  // reabrir). Sin campo `agent` a propósito: el filtro por agente nunca esconde una petición al
  // usuario. `taskEnded` se deriva del estado de la tarea de origen (11-15).
  | {
      kind: "documents_request";
      id: string;
      request: DocumentRequest;
      taskEnded?: boolean;
      ts: number;
    }
  // Fallback defensivo para eventos sin card dedicada.
  | { kind: "placeholder"; id: string; label: string; ts: number };


const C = {
  bg: "#0E1319",
  line: "#161D26",
  ink: "#E8EDF3",
  soft: "#C9D2DC",
  muted: "#9AA6B4",
  dim: "#7A8797",
  tab: "#1A212B",
  composer: "#131922",
  composerLine: "#242D39",
};

interface AgentPageProps {
  active: boolean;
  /** Navega a otra vista de la app (acciones rápidas y satélites del inicio). */
  onNavigate?: (view: string) => void;
}

export function AgentPage({ active, onNavigate }: AgentPageProps) {
  const entries = useAgentStream((s) => s.entries);
  const agentStates = useAgentStream((s) => s.agentStates);
  const sessionMode = useAgentStream((s) => s.sessionMode);
  const verdicts = useAgentStream((s) => s.verdicts);
  const isStreaming = useAgentStream((s) => s.isStreaming);
  const loadingSession = useAgentStream((s) => s.loadingSession);
  const connect = useAgentStream((s) => s.connect);
  const sendMessage = useAgentStream((s) => s.sendMessage);
  const cancelTurn = useAgentStream((s) => s.cancelTurn);
  const queuedMessages = useAgentStream((s) => s.queuedMessages);
  const removeQueuedMessage = useAgentStream((s) => s.removeQueuedMessage);
  const sendConfirmation = useAgentStream((s) => s.sendConfirmation);
  const subiendoAdjuntos = useAgentStream((s) =>
    s.pendingAttachments.some((a) => a.status === "uploading"),
  );
  // E7 — con una confirmación PENDIENTE el botón de enviar cede su color: el único CTA
  // brillante en pantalla tiene que ser el de la decisión (y el de comando es neutro a
  // propósito, D-117 — por eso cede el de enviar y no se promociona el otro).
  const confirmacionPendiente = useAgentStream(
    (s) => s.pendingConfirmation?.status === "pending",
  );
  const sessionId = useAgentStream((s) => s.sessionId);
  const tasks = useAgentStream((s) => s.tasks);
  const confirmations = useAgentStream((s) => s.confirmations);
  const sessions = useAgentSessions((s) => s.sessions);
  const t = useT();

  const streamRef = useRef<HTMLDivElement>(null);
  const [topology, setTopology] = useState<AgentTopology | null>(null);
  // El texto a medio escribir es estado del Composer: aquí, cada tecla repintaba el chat entero.
  // Se guarda una copia porque el Composer se monta en dos sitios (inicio y chat) y al pasar de
  // uno a otro no puede perder el borrador.
  const borrador = useRef("");
  const leerBorrador = useCallback(() => borrador.current, []);
  const guardarBorrador = useCallback((texto: string) => {
    borrador.current = texto;
  }, []);
  // Pestaña activa = filtro por agente (D-126): una LENTE DE LECTURA sobre el stream, no
  // un canal. No se persiste: reabrir filtrado por un agente mudo parecería un chat vacío.
  const [agenteFiltro, setAgenteFiltro] = useState<string | null>(null);
  const [panelAbierto, setPanelAbierto] = useState(true);

  // Abre el socket ÚNICO (idempotente). NO se desconecta: sobrevive a la navegación (D-128).
  useEffect(() => {
    connect();
  }, [connect]);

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

  // Al cambiar de chat se vuelve a «Todos»: la lente es de un chat, no una preferencia.
  const chatPrevio = useRef(sessionId);
  useEffect(() => {
    if (chatPrevio.current === sessionId) return;
    chatPrevio.current = sessionId;
    queueMicrotask(() => setAgenteFiltro(null));
  }, [sessionId]);

  const respondConfirmation = useCallback(
    (confirmId: string, approved: boolean, payload?: Record<string, unknown>) => {
      sendConfirmation(confirmId, approved, payload);
    },
    [sendConfirmation],
  );

  /** `true` si el mensaje salió (o quedó en cola): el Composer se vacía sólo entonces. */
  const enviarTexto = useCallback(
    async (texto: string): Promise<boolean> => {
      // Sin conexión no hay a quién preguntarle: el store deja el mensaje en la cola visible.
      if (useAgentStream.getState().connected && !(await hasActiveChatService())) {
        if (onNavigate) onNavigate("ai-setup");
        else agentSwitchView("ai-setup");
        return false;
      }
      // Antes de enviar: el primer mensaje pasa del inicio al chat y monta otro Composer.
      guardarBorrador("");
      // Con un turno en curso el store lo ENCOLA (D-170) y saldrá solo al terminar.
      void sendMessage(texto);
      return true;
    },
    [sendMessage, onNavigate, guardarBorrador],
  );

  // «Ir a la tarjeta» de tareas y confirmaciones (ids DOM estables por tarjeta).
  const irATarjeta = useCallback((target: CardTarget) => {
    setAgenteFiltro(null);
    requestAnimationFrame(() => goToCard(streamRef.current, target));
  }, []);

  // Salto a una entrada del stream desde el panel (progreso, artefactos).
  const irAEntrada = useCallback((entryId: string) => {
    setAgenteFiltro(null);
    requestAnimationFrame(() => {
      const raiz = streamRef.current;
      if (!raiz) return;
      const el = raiz.querySelector(`[data-entry-id="${CSS.escape(entryId)}"]`) as HTMLElement | null;
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      const previa = el.style.boxShadow;
      el.style.transition = "box-shadow 240ms ease";
      el.style.boxShadow = "0 0 0 1px color-mix(in oklch, var(--electric) 45%, transparent)";
      el.style.borderRadius = "10px";
      setTimeout(() => {
        el.style.boxShadow = previa;
      }, 1200);
    });
  }, []);

  const isResearch = sessionMode === "research";
  const lista = agentesVisibles(topology);
  const taskAgents = Object.values(tasks ?? {}).map((tk) => tk.agent);
  const { tabs: pestañas, overflow: otrosAgentes, counts } = computeAgentTabs({
    registered: lista,
    entries: entries as ReadonlyArray<{ kind: string; agent?: string }>,
    taskAgents,
    agentStates,
    selected: agenteFiltro,
  });
  const verificador = lista.find((a) => a.kind === "service");
  const estadoVerificador = verificador ? agentStates[verificador.name] ?? "idle" : "idle";
  const titulo = sessions?.find((s) => s.id === sessionId)?.title || t("shell.sidebar.defaultTitle");
  const vacio = entries.length === 0 && !loadingSession;
  const conteo = (nombre: string) => counts[nombre] ?? 0;
  // Un agente descubierto en el stream y ausente de la topología también tiene ficha (sin tools).
  const agenteActivo: AgenteVisible | null = agenteFiltro
    ? lista.find((a) => a.name === agenteFiltro) ?? {
        name: agenteFiltro, role: "", tools: null, kind: "sub_agent", enabled: true, dynamicTools: [],
      }
    : null;

  const composer = (
    <Composer
      leerBorrador={leerBorrador}
      guardarBorrador={guardarBorrador}
      isStreaming={isStreaming}
      isResearch={isResearch}
      sessionId={sessionId}
      subiendo={subiendoAdjuntos}
      cede={confirmacionPendiente}
      onSend={enviarTexto}
      onStop={cancelTurn}
      queued={queuedMessages}
      onRemoveQueued={removeQueuedMessage}
    />
  );

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        width: "100%",
        background: C.bg,
        color: C.ink,
        fontFamily: "var(--quasar-font-sans)",
        overflow: "hidden",
      }}
    >
      {/* ── Cabecera: título · pestañas por agente · verificador · workspace ── */}
      <header
        style={{
          height: 52,
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          gap: 14,
          padding: "0 16px 0 20px",
          borderBottom: `1px solid ${C.line}`,
          minWidth: 0,
        }}
      >
        <h1
          title={titulo}
          style={{
            margin: 0,
            fontSize: 13.5,
            fontWeight: 500,
            color: C.ink,
            maxWidth: 260,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {titulo}
        </h1>
        <span aria-hidden="true" style={{ width: 1, height: 18, background: "#222A35", flexShrink: 0 }} />
        <div role="tablist" aria-label={t("shell.agentView.tabsAria")} style={{ display: "flex", alignItems: "center", gap: 2, minWidth: 0, overflowX: "auto" }}>
          <Tab activa={agenteFiltro === null} onClick={() => setAgenteFiltro(null)}>
            {t("shell.agentView.all")}
          </Tab>
          {pestañas.map((nombre) => {
            const a = lista.find((x) => x.name === nombre);
            const m = agentMeta(nombre, t);
            const estado = agentStates[nombre] ?? "idle";
            return (
              <Tab
                key={nombre}
                activa={agenteFiltro === nombre}
                onClick={() => setAgenteFiltro(nombre)}
                apagada={a ? !a.enabled : false}
                title={`${m.label} · ${t(`shell.states.${estado}`)}`}
                contador={conteo(nombre) || undefined}
              >
                <Diamond color={m.color} size={8} pulse={estado === "running"} />
                {m.label}
                {(estado === "awaiting" || estado === "blocked") && (
                  <span
                    aria-label={t(`shell.states.${estado}`)}
                    style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--warning)" }}
                  />
                )}
              </Tab>
            );
          })}
          {otrosAgentes.length > 0 && (
            <MasAgentes nombres={otrosAgentes} lista={lista} onElegir={(n) => setAgenteFiltro(n)} />
          )}
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
          <span
            title={t("shell.agentView.verifierTitle")}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              height: 26,
              padding: "0 10px",
              borderRadius: 13,
              border: "1px dashed #2A3441",
              color: estadoVerificador === "running" ? "var(--electric-bright)" : C.muted,
              fontSize: 12,
              whiteSpace: "nowrap",
            }}
          >
            <ShieldCheck size={13} />
            {estadoVerificador === "running" ? t("shell.agentView.verifierReviewing") : t("shell.agentView.verifierIsolated")}
          </span>
          {!vacio && !panelAbierto && (
            <button
              type="button"
              onClick={() => setPanelAbierto(true)}
              className="quo-chip-btn hitl-focusable"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 7,
                height: 28,
                padding: "0 10px",
                borderRadius: 7,
                background: "transparent",
                border: "1px solid #222A35",
                color: C.soft,
                fontFamily: "inherit",
                fontSize: 12.5,
                cursor: "pointer",
              }}
            >
              <Folder size={14} />
              {t("shell.agentView.workspace")}
            </button>
          )}
        </div>
      </header>

      {vacio ? (
        // ── Inicio: mascota + resumen del workspace en órbita ──
        <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
          <div style={{ flex: 1, minHeight: 0 }}>
            <AgentHome onNavigate={onNavigate} busy={isStreaming} />
          </div>
          <div style={{ flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 10, padding: "0 24px 22px" }}>
            <div style={{ width: "100%", maxWidth: 760 }}>{composer}</div>
            <span style={{ fontSize: 11, color: "#6E7B8A" }}>{t("shell.agentView.attachHint")}</span>
          </div>
        </div>
      ) : (
        // ── Chat: stream + panel de workspace ──
        <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
          {/* La columna del chat se CENTRA en el hueco entre la barra lateral y el panel de
              Workspace: pegada a la izquierda dejaba un vacío enorme en pantallas anchas. */}
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", padding: "20px 32px 0" }}>
            <div style={{ width: "100%", maxWidth: 960, flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: 16 }}>
              {agenteActivo && <FichaAgente agente={agenteActivo} estado={agentStates[agenteActivo.name] ?? "idle"} onCerrar={() => setAgenteFiltro(null)} />}
              <div ref={streamRef} style={{ flex: 1, minHeight: 0 }}>
                <OperationsStream
                  entries={entries}
                  verdicts={verdicts}
                  onRespond={respondConfirmation}
                  filtroAgente={agenteFiltro}
                />
              </div>
            </div>
            <div style={{ width: "100%", maxWidth: 960, flexShrink: 0, padding: "10px 0 22px", display: "flex", flexDirection: "column", gap: 8 }}>
              {agenteFiltro && (
                <span style={{ fontSize: 11.5, color: C.dim }}>{t("shell.agentView.messagesGoToQuo")}</span>
              )}
              {composer}
            </div>
          </div>

          {panelAbierto && (
            <aside aria-label="Workspace" style={{ width: 316, flexShrink: 0, padding: "14px 16px 16px 0", boxSizing: "border-box", display: "flex", flexDirection: "column", minHeight: 0 }}>
              <WorkspacePanel
                entries={entries}
                tasks={tasks}
                confirmations={confirmations}
                sessionId={sessionId}
                topology={topology}
                agentStates={agentStates}
                isResearch={isResearch}
                onGoToEntry={irAEntrada}
                onGoToCard={irATarjeta}
                onClose={() => setPanelAbierto(false)}
              />
            </aside>
          )}
        </div>
      )}
    </div>
  );
}

function Tab({
  activa,
  onClick,
  children,
  contador,
  apagada = false,
  title,
}: {
  activa: boolean;
  onClick: () => void;
  children: ReactNode;
  contador?: number;
  apagada?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={activa}
      onClick={onClick}
      title={title}
      className={activa ? "hitl-focusable" : "quo-chip-btn hitl-focusable"}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 7,
        height: 28,
        padding: "0 11px",
        borderRadius: 7,
        background: activa ? C.tab : "transparent",
        border: "none",
        color: activa ? C.ink : C.muted,
        opacity: apagada ? 0.55 : 1,
        fontFamily: "inherit",
        fontSize: 12.5,
        whiteSpace: "nowrap",
        cursor: "pointer",
        flexShrink: 0,
      }}
    >
      {children}
      {contador != null && (
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: 10.5, color: C.dim }}>{contador}</span>
      )}
    </button>
  );
}

/**
 * Desplegable «Más (n)»: agentes REGISTRADOS sin actividad en este chat (fase 16: hasta 22
 * tipos de sub-agente). Elegir uno abre su ficha y lo filtra; mientras esté elegido tiene pestaña.
 */
function MasAgentes({
  nombres,
  lista,
  onElegir,
}: {
  nombres: string[];
  lista: AgenteVisible[];
  onElegir: (nombre: string) => void;
}) {
  const t = useT();
  const [abierto, setAbierto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => {
      if (raiz.current && !raiz.current.contains(e.target as Node)) setAbierto(false);
    };
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setAbierto(false);
    };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("keydown", esc);
    };
  }, [abierto]);

  const alternar = () => {
    // El menú va en `position: fixed`: la tira de pestañas tiene `overflow-x: auto` y
    // recortaría un menú absoluto.
    const r = boton.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - 300)) });
    setAbierto((v) => !v);
  };

  return (
    <div ref={raiz} style={{ flexShrink: 0 }}>
      <button
        ref={boton}
        type="button"
        onClick={alternar}
        aria-haspopup="menu"
        aria-expanded={abierto}
        title={t("shell.agentView.moreAgentsAria")}
        className="quo-chip-btn hitl-focusable"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 5,
          height: 28,
          padding: "0 9px",
          borderRadius: 7,
          background: abierto ? C.tab : "transparent",
          border: "none",
          color: C.muted,
          fontFamily: "inherit",
          fontSize: 12.5,
          whiteSpace: "nowrap",
          cursor: "pointer",
        }}
      >
        {t("shell.agentView.moreAgents", { n: nombres.length })}
        <ChevronDown size={12} />
      </button>
      {abierto && pos && (
        <div
          role="menu"
          aria-label={t("shell.agentView.moreAgentsAria")}
          className="animate-fade-in-up"
          style={{
            position: "fixed",
            top: pos.top,
            left: pos.left,
            zIndex: 50,
            width: 290,
            maxHeight: "min(420px, 60vh)",
            overflowY: "auto",
            padding: 6,
            borderRadius: 12,
            background: "#121820",
            border: "1px solid #1F2833",
            boxShadow: "0 16px 40px rgba(0,0,0,0.45)",
          }}
        >
          <div style={{ padding: "4px 8px 6px", fontSize: 11, color: C.dim }}>{t("shell.agentView.noActivity")}</div>
          {nombres.map((n) => {
            const m = agentMeta(n, t);
            const a = lista.find((x) => x.name === n);
            return (
              <button
                key={n}
                type="button"
                role="menuitem"
                onClick={() => {
                  setAbierto(false);
                  onElegir(n);
                }}
                className="quo-chip-btn hitl-focusable"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 9,
                  width: "100%",
                  padding: "7px 8px",
                  borderRadius: 7,
                  background: "transparent",
                  border: "none",
                  color: C.soft,
                  opacity: a && !a.enabled ? 0.55 : 1,
                  fontFamily: "inherit",
                  fontSize: 12.5,
                  textAlign: "left",
                  cursor: "pointer",
                }}
              >
                <Diamond color={m.color} size={8} />
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {m.label}
                </span>
                {a?.tools && (
                  <span style={{ fontSize: 10.5, color: C.dim, fontFamily: "var(--quasar-font-mono)" }}>
                    {t("shell.agentView.toolsAllowed", { n: a.tools.length })}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Ficha del agente de la pestaña: qué hace, en qué estado está y con qué tools cuenta. */
function FichaAgente({
  agente,
  estado,
  onCerrar,
}: {
  agente: AgenteVisible;
  estado: AgentDisplayState;
  onCerrar: () => void;
}) {
  const [todas, setTodas] = useState(false);
  const t = useT();
  const m = agentMeta(agente.name, t);
  const tools = agente.tools ?? [];
  const visibles = todas ? tools : tools.slice(0, 6);
  return (
    <section
      aria-label={t("shell.agentView.profileAria", { name: m.label })}
      className="animate-fade-in-up"
      style={{
        flexShrink: 0,
        display: "flex",
        flexDirection: "column",
        gap: 10,
        padding: "14px 16px",
        borderRadius: 14,
        background: "#121820",
        border: "1px solid #1F2833",
        maxHeight: 240,
        overflowY: "auto",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <span
          aria-hidden="true"
          style={{
            width: 34,
            height: 34,
            borderRadius: 10,
            background: `color-mix(in oklch, ${m.color} 14%, #0E1319)`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}
        >
          <Diamond color={m.color} size={12} facet />
        </span>
        <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
          <span style={{ fontSize: 15, fontWeight: 600, lineHeight: 1.3 }}>{m.label}</span>
          <span style={{ fontSize: 12, color: C.dim, lineHeight: 1.3 }}>{m.role || agente.role}</span>
        </div>
        <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 7, fontSize: 12, color: AGENT_STATE_COLOR[estado] }}>
          <span
            className={estado === "running" ? "animate-status-pulse" : undefined}
            style={{ width: 7, height: 7, borderRadius: "50%", background: AGENT_STATE_COLOR[estado] }}
          />
          {agente.enabled ? t(`shell.states.${estado}`) : t("shell.agentView.disabledByConfig")}
        </span>
        <button
          type="button"
          onClick={onCerrar}
          aria-label={t("shell.agentView.backToAll")}
          title={t("shell.agentView.backToAll")}
          className="quo-chip-btn hitl-focusable"
          style={{ width: 26, height: 26, display: "flex", alignItems: "center", justifyContent: "center", background: "transparent", border: "none", borderRadius: 6, color: C.dim, cursor: "pointer", padding: 0 }}
        >
          <X size={14} />
        </button>
      </div>
      {m.description && <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: C.muted }}>{m.description}</p>}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        <span style={{ fontSize: 12, color: C.dim, marginRight: 4 }}>
          {agente.tools === null ? t("shell.agentView.toolsUnavailable") : t("shell.agentView.toolsAllowed", { n: tools.length })}
        </span>
        {visibles.map((t) => (
          <span
            key={t}
            style={{ fontFamily: "var(--quasar-font-mono)", fontSize: 11, color: C.soft, background: "#19202A", padding: "2px 7px", borderRadius: 5 }}
          >
            {t}
          </span>
        ))}
        {agente.dynamicTools.map((t) => (
          <span
            key={`mcp-${t}`}
            style={{ fontFamily: "var(--quasar-font-mono)", fontSize: 11, color: "var(--cyan)", background: "#19202A", padding: "2px 7px", borderRadius: 5 }}
          >
            MCP · {t}
          </span>
        ))}
        {tools.length > 6 && (
          <button
            type="button"
            onClick={() => setTodas((v) => !v)}
            className="quo-chip-btn hitl-focusable"
            style={{ height: 22, padding: "0 8px", borderRadius: 5, background: "transparent", border: "1px solid #2A3441", color: C.muted, fontFamily: "var(--quasar-font-mono)", fontSize: 11, cursor: "pointer" }}
          >
            {todas ? t("shell.agentView.less") : `+${tools.length - 6}`}
          </button>
        )}
      </div>
    </section>
  );
}

interface ComposerProps {
  leerBorrador: () => string;
  guardarBorrador: (texto: string) => void;
  isStreaming: boolean;
  isResearch: boolean;
  /** Chat activo (null en uno nuevo): el interruptor «Auto» guarda ahí el modo auto. */
  sessionId: string | null;
  subiendo: boolean;
  cede: boolean;
  onSend: (texto: string) => Promise<boolean>;
  onStop: () => void;
  queued: Array<{ id: string; content: string }>;
  onRemoveQueued: (id: string) => void;
}

/**
 * Caja de texto: cola + textarea arriba; adjuntar · modo · modelo · enviar abajo.
 * Es dueña del texto y está memoizada: ni teclear repinta el chat ni un evento la repinta a ella.
 */
const Composer = memo(function Composer({
  leerBorrador,
  guardarBorrador,
  isStreaming,
  isResearch,
  sessionId,
  subiendo,
  cede,
  onSend,
  onStop,
  queued,
  onRemoveQueued,
}: ComposerProps) {
  const t = useT();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(leerBorrador);
  const cambiar = (texto: string) => {
    guardarBorrador(texto);
    setValue(texto);
  };
  const enviar = () => {
    const texto = value.trim();
    // Enviar con un adjunto a medio subir mandaría el turno SIN él.
    if (!texto || subiendo) return;
    void onSend(texto).then((enviado) => {
      if (!enviado) return;
      cambiar("");
      if (textareaRef.current) textareaRef.current.style.height = "auto";
    });
  };
  const above = (
    <>
      {/* D-170: mensajes en espera mientras corre el turno. */}
      {queued.length > 0 && (
        <div style={{ width: "100%", display: "flex", flexWrap: "wrap", gap: 6 }}>
          {queued.map((m) => (
            <span
              key={m.id}
              title={m.content}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                maxWidth: "100%",
                height: 24,
                padding: "0 8px",
                borderRadius: 6,
                background: "#1A212B",
                fontSize: 12,
                color: C.soft,
              }}
            >
              <span style={{ color: C.dim }}>{t("shell.agentView.queued")}</span>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.content}</span>
              <button
                type="button"
                onClick={() => onRemoveQueued(m.id)}
                aria-label={t("shell.agentView.removeQueued")}
                className="hitl-focusable"
                style={{ background: "transparent", border: "none", cursor: "pointer", color: C.dim, padding: 0, display: "flex" }}
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      <textarea
        ref={textareaRef}
        aria-label={t("shell.agentView.messageAria")}
        style={{
          width: "100%",
          minHeight: 44,
          maxHeight: 180,
          background: "transparent",
          border: "none",
          outline: "none",
          resize: "none",
          padding: 0,
          fontFamily: "var(--quasar-font-sans)",
          fontSize: 14,
          lineHeight: 1.5,
          color: C.ink,
        }}
        placeholder={isStreaming ? t("shell.agentView.placeholderStreaming") : t("shell.agentView.placeholderIdle")}
        value={value}
        rows={2}
        onChange={(e) => {
          cambiar(e.target.value);
          e.target.style.height = "auto";
          e.target.style.height = Math.min(e.target.scrollHeight, 180) + "px";
        }}
        onKeyDown={(e: KeyboardEvent<HTMLTextAreaElement>) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            enviar();
          }
        }}
      />
    </>
  );

  return (
    <AttachmentBar
      above={above}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 10,
        padding: "12px 12px 10px 14px",
        borderRadius: 14,
        background: C.composer,
        border: `1px solid ${C.composerLine}`,
        boxShadow: "0 10px 30px rgba(0,0,0,0.25)",
      }}
    >
      <span
        title={isResearch ? t("shell.agentView.modeResearchTitle") : t("shell.agentView.modeProdTitle")}
        style={{ display: "flex", alignItems: "center", gap: 6, height: 28, padding: "0 6px", fontSize: 12.5, color: C.muted, whiteSpace: "nowrap" }}
      >
        {t("shell.agentView.mode")}
        <span style={{ color: isResearch ? "var(--warning)" : C.ink }}>{isResearch ? "research" : "prod"}</span>
      </span>
      {/* Modo auto experimental: QUO encadena turnos sin pedir aprobaciones. */}
      <AutoModeSwitch sessionId={sessionId} />
      <span style={{ flex: 1 }} />
      <ProviderIndicator variant="composer" />
      {/* D-167: con el turno en curso, el mismo hueco es DETENER (neutro). */}
      {isStreaming ? (
        <button
          type="button"
          onClick={onStop}
          aria-label={t("shell.agentView.stop")}
          title={t("shell.agentView.stopTitle")}
          className="hitl-focusable"
          style={{
            width: 32,
            height: 32,
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: "50%",
            background: "#1F2733",
            border: "1px solid #2E3947",
            color: C.ink,
            cursor: "pointer",
          }}
        >
          <Square size={11} fill="currentColor" />
        </button>
      ) : (
        <button
          type="button"
          onClick={enviar}
          disabled={!value.trim() || subiendo}
          aria-label={t("shell.agentView.send")}
          title={subiendo ? t("shell.agentView.waitingUploads") : undefined}
          className="hitl-focusable disabled:opacity-40 disabled:cursor-not-allowed"
          style={{
            width: 32,
            height: 32,
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: "50%",
            // E7: cede mientras hay una confirmación pendiente.
            background: cede ? "var(--surface-3)" : "var(--electric)",
            border: cede ? "1px solid rgba(255,255,255,0.10)" : "none",
            color: cede ? C.ink : "#06101C",
            cursor: "pointer",
          }}
        >
          <ArrowUp size={16} strokeWidth={2.4} />
        </button>
      )}
    </AttachmentBar>
  );
});

export default AgentPage;
