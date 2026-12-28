"use client";

import { memo, useEffect, useRef, useState, useCallback, KeyboardEvent } from "react";
import { Send, Bot, User, Loader2, ChevronDown, ChevronRight, Wrench, CheckCircle, XCircle, X, Settings, Square, NotebookPen } from "lucide-react";
import {
  restoreProviderFromBridge,
  type ChatMessage,
  type ToolCallDisplay,
} from "@/lib/agent-api";
import { comprobarEnvio, useAgentStream } from "@/stores/agentStream";
import { useChatContext } from "@/stores/chatContext";
import { AgentMarkdown } from "@/components/agent/AgentMarkdown";
import {
  VisualizationArtifact,
  parseVisualizationSpec,
} from "@/components/agent/VisualizationArtifact";
import { PipelineArtifact, parseAgentPipelineGraph } from "@/components/agent/PipelineArtifact";
import { DashboardArtifact, parseDashboardArtifact } from "@/components/agent/DashboardArtifact";
import { VerdictCard } from "@/components/agent/cockpit/VerdictCard";
import { HitlCard } from "@/components/agent/cockpit/HitlCard";
import { PlanConfirmCard } from "@/components/agent/cockpit/PlanConfirmCard";
import { PendingConfirmCard } from "@/components/agent/cockpit/PendingConfirmCard";
import { TaskCard } from "@/components/agent/cockpit/TaskCard";
import { TaskNotice } from "@/components/agent/cockpit/TaskNotice";
import { RequestDocsCard } from "@/components/agent/cockpit/RequestDocsCard";
import { TasksPendingStrip } from "@/components/agent/cockpit/TasksPendingSection";
import { AutoModeBanner } from "@/components/agent/cockpit/AutoModeControls";
import { goToCard, type CardTarget } from "@/lib/attention";
import { placeTasksAfterMessages, type TaskSnapshot } from "@/lib/agentTasks";
import { SettingsPanel } from "@/components/settings/SettingsPanel";
import { SessionPicker } from "@/components/agent/SessionPicker";
import { AttachmentBar } from "@/components/agent/AttachmentBar";
import { agentSwitchView } from "@/lib/agent-events";
import { useStickToBottom } from "@/lib/useStickToBottom";
import { MeshRunChip, meshRunIdFrom } from "@/components/cad/mesh/MeshRunChip";

// El puente tool_end → canvases se movió VERBATIM a `lib/agent-canvas-bridge.ts`:
// con el WS único (05.1-03) el store es el único consumidor de eventos y lo emite
// él, una sola vez — antes sólo se disparaba si el drawer estaba montado.
//
// `VisualizationArtifact`/`parseVisualizationSpec` viven ahora en su propio módulo:
// el cockpit (OperationsStream) pinta las MISMAS tool-calls y necesitaba el mismo
// render — duplicar el componente garantizaba que una de las dos vistas se quedara
// atrás.

// ── Sub-components ────────────────────────────────────────────────────────────

function ToolCallCard({ tc }: { tc: ToolCallDisplay }) {
  const [expanded, setExpanded] = useState(false);
  const vizSpec = parseVisualizationSpec(tc.output);
  const pipelineGraph =
    tc.tool === "run_pipeline_graph" && tc.status === "done"
      ? parseAgentPipelineGraph(tc.input)
      : null;
  // 260913-dqw: widget/dashboard propuesto (inerte) — se pinta con preview y botón.
  const dashboardArtifact = tc.status === "done" ? parseDashboardArtifact(tc.tool, tc.output) : null;
  // Mallado CFD: la corrida que lanzó o consultó QUO, con su estado real y «Abrir en CAD».
  const meshRunId = tc.status === "done" ? meshRunIdFrom(tc.tool, tc.output) : null;

  const statusIcon =
    tc.status === "running" ? (
      <Loader2 size={13} className="animate-spin" style={{ color: "var(--electric)" }} />
    ) : tc.status === "done" ? (
      <CheckCircle size={13} style={{ color: "#4ade80" }} />
    ) : (
      <XCircle size={13} style={{ color: "#f87171" }} />
    );

  const displayOutput = vizSpec
    ? "(chart rendered below)"
    : dashboardArtifact
    ? "(artifact rendered below)"
    : tc.output?.length > 250
    ? tc.output.slice(0, 250) + "…"
    : tc.output;

  return (
    <div
      className="mt-1.5 rounded-lg text-xs border"
      style={{
        backgroundColor: "color-mix(in oklch, var(--electric) 4%, #1e242d)",
        borderColor: "color-mix(in oklch, var(--electric) 15%, transparent)",
      }}
    >
      <button
        className="w-full flex items-center gap-2 px-3 py-1.5 text-left"
        onClick={() => setExpanded((v) => !v)}
      >
        {expanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
        <Wrench size={11} style={{ color: "var(--electric)" }} />
        <span style={{ color: "var(--electric)" }} className="font-mono font-semibold">
          {tc.tool}
        </span>
        <span className="flex-1" />
        {statusIcon}
      </button>

      {expanded && (
        <div className="px-3 pb-2.5 space-y-1.5 border-t border-white/5">
          {Object.keys(tc.input).length > 0 && (
            <div>
              <div className="text-white/40 uppercase tracking-widest text-[10px] mt-1.5 mb-0.5">Input</div>
              <pre className="text-white/55 whitespace-pre-wrap break-all font-mono text-[10px]">
                {JSON.stringify(tc.input, null, 2)}
              </pre>
            </div>
          )}
          {tc.output && (
            <div>
              <div className="text-white/40 uppercase tracking-widest text-[10px] mt-1.5 mb-0.5">Output</div>
              <pre className="text-white/55 whitespace-pre-wrap break-all font-mono text-[10px]">
                {displayOutput}
              </pre>
            </div>
          )}
        </div>
      )}

      {vizSpec && <VisualizationArtifact spec={vizSpec} />}
      {pipelineGraph && <PipelineArtifact graph={pipelineGraph} />}
      {dashboardArtifact && <DashboardArtifact data={dashboardArtifact} />}
      {meshRunId && <MeshRunChip runId={meshRunId} />}
    </div>
  );
}

// Memoizadas: el reductor conserva el objeto de cada mensaje y sólo cambia el último, así que un
// fragmento de texto repinta una burbuja y no la conversación entera.
const UserBubble = memo(function UserBubble({ msg }: { msg: ChatMessage }) {
  return (
    <div className="flex justify-end gap-2 items-start">
      <div
        className="max-w-[85%] rounded-2xl rounded-tr-sm px-3 py-2.5 text-sm"
        style={{
          background: "linear-gradient(135deg, var(--electric) 0%, #683cff 100%)",
          color: "#fff",
          boxShadow: "0 0 12px color-mix(in oklch, var(--electric) 20%, transparent)",
        }}
      >
        {msg.content}
      </div>
      <div
        className="flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center"
        style={{ background: "linear-gradient(135deg, #683cff, #7214ca)" }}
      >
        <User size={13} className="text-white" />
      </div>
    </div>
  );
});

const AssistantBubble = memo(function AssistantBubble({ msg, isStreaming }: { msg: ChatMessage; isStreaming?: boolean }) {
  return (
    <div className="flex gap-2 items-start">
      <div
        className="flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center"
        style={{
          background: "color-mix(in oklch, var(--electric) 10%, #1e242d)",
          border: "1px solid color-mix(in oklch, var(--electric) 30%, transparent)",
        }}
      >
        {isStreaming ? (
          <Loader2 size={12} className="animate-spin" style={{ color: "var(--electric)" }} />
        ) : (
          <Bot size={12} style={{ color: "var(--electric)" }} />
        )}
      </div>

      <div className="flex-1 min-w-0">
        {msg.toolCalls && msg.toolCalls.length > 0 && (
          <div className="space-y-0.5 mb-1.5">
            {msg.toolCalls.map((tc) => (
              <ToolCallCard key={tc.id} tc={tc} />
            ))}
          </div>
        )}
        {msg.content && (
          // La burbuja pone el fondo (--surface-2); AgentMarkdown NO fija el suyo.
          <div
            className="rounded-2xl rounded-tl-sm px-3 py-2.5 agent-md"
            style={{
              backgroundColor: "var(--surface-2)",
              border: "1px solid rgba(255,255,255,0.06)",
            }}
          >
            <AgentMarkdown>{msg.content}</AgentMarkdown>
            {isStreaming && (
              <span
                className="inline-block w-1.5 h-3.5 ml-0.5 align-middle animate-pulse"
                style={{ backgroundColor: "var(--electric)" }}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
});

function WelcomeCard() {
  return (
    <div className="flex h-full items-center justify-center p-6 pt-12">
      <div className="flex flex-col items-center gap-4 text-center max-w-xs">
        <div
          className="flex h-16 w-16 items-center justify-center rounded-2xl"
          style={{
            backgroundColor: "color-mix(in oklch, var(--electric) 8%, #1e242d)",
            border: "1px solid color-mix(in oklch, var(--electric) 20%, transparent)",
            boxShadow: "0 0 20px color-mix(in oklch, var(--electric) 15%, transparent)",
          }}
        >
          <Bot size={28} style={{ color: "var(--electric)" }} />
        </div>
        <div className="space-y-1.5">
          <h3 className="text-base font-bold tracking-tight">QUO</h3>
          <p className="text-xs text-white/45 leading-relaxed">
            Describe what you want — I'll load data, build pipelines, train models, and operate the entire studio for you.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5 justify-center">
          {["Analyze the dataset", "Train a model", "Show correlations", "Suggest next step"].map((s) => (
            <span
              key={s}
              className="rounded-full px-2.5 py-1 text-[11px]"
              style={{
                backgroundColor: "color-mix(in oklch, var(--electric) 8%, transparent)",
                color: "var(--electric)",
                border: "1px solid color-mix(in oklch, var(--electric) 20%, transparent)",
              }}
            >
              {s}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

interface AgentChatDrawerProps {
  onClose?: () => void;
}

export function AgentChatDrawer({ onClose }: AgentChatDrawerProps) {
  // ── Lecturas atómicas del store del WS único (AG-10 real, 05.1-03): el drawer y
  //    el cockpit leen EL MISMO stream. `confirmation` (HITL pendiente) y los
  //    veredictos del verification_agent (D-79) también viven ahí — el chat ya no
  //    mantiene copia propia ni abre su propia conexión. ──
  const messages = useAgentStream((s) => s.messages);
  const isStreaming = useAgentStream((s) => s.isStreaming);
  const confirmation = useAgentStream((s) => s.pendingConfirmation);
  /** E7: hay una decisión esperando al ingeniero → ningún otro CTA electric compite. */
  const confirmacionPendiente = confirmation?.status === "pending";
  const verdictsMap = useAgentStream((s) => s.verdicts);
  const connect = useAgentStream((s) => s.connect);
  const sendMessageToAgent = useAgentStream((s) => s.sendMessage);
  const cancelTurn = useAgentStream((s) => s.cancelTurn);
  const sendConfirmation = useAgentStream((s) => s.sendConfirmation);
  // Enviar con un adjunto a medio subir mandaría el turno SIN él (su id aún no existe):
  // el fichero se perdería en silencio. Mismo guard que el cockpit, mismo store.
  const subiendoAdjuntos = useAgentStream((s) =>
    s.pendingAttachments.some((a) => a.status === "uploading"),
  );
  // Tareas asíncronas del chat activo (11-15 · D-184): las MISMAS tarjetas que el cockpit,
  // del mismo mapa del store, y los avisos de fin de tarea (S6.3).
  const sessionId = useAgentStream((s) => s.sessionId);
  const tasksMap = useAgentStream((s) => s.tasks);
  const upsertTask = useAgentStream((s) => s.upsertTask);
  const applyDocumentRequest = useAgentStream((s) => s.applyDocumentRequest);
  const entries = useAgentStream((s) => s.entries);
  // Confirmaciones persistentes (11-22 · D-187): metadatos del marco y estado del WS (C-15).
  const confirmationsMap = useAgentStream((s) => s.confirmations);
  const online = useAgentStream((s) => s.connected);

  const [inputValue, setInputValue] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const chatContext = useChatContext((s) => s.context);
  const hasDraft = inputValue.trim() !== "";
  useEffect(() => {
    useChatContext.setState({ hasDraft });
    return () => useChatContext.setState({ hasDraft: false });
  }, [hasDraft]);
  // Sigue el final sólo si el usuario ya estaba abajo; enviar un mensaje vuelve a anclar.
  const userTurns = messages.filter((m) => m.role === "user").length;
  const { ref: scrollRef, onScroll: onMessagesScroll } = useStickToBottom<HTMLDivElement>(
    messages,
    userTurns,
  );

  // On mount, re-apply the saved (encrypted) provider + key to the backend so QUO
  // works after a restart without the user re-pasting the key (D-24). No-op in web/dev.
  useEffect(() => {
    void restoreProviderFromBridge();
  }, []);

  // Abre el socket ÚNICO (idempotente: si el cockpit ya lo abrió, es no-op). NO se
  // desconecta al cerrar el drawer — el stream sobrevive (D-128).
  useEffect(() => {
    connect();
  }, [connect]);

  const sendMessage = useCallback(() => {
    const text = inputValue.trim();
    if (!text || subiendoAdjuntos) return;
    void comprobarEnvio().then((estado) => {
      if (estado === "sin-proveedor") {
        agentSwitchView("ai-setup");
        onClose?.();
      }
      if (estado !== "listo") return;
      setInputValue("");
      // El store añade la burbuja del usuario, engancha los adjuntos listos (D-118) y
      // envía por el WS único; con un turno en curso lo encola (D-170).
      const context = useChatContext.getState().context;
      if (!context) void sendMessageToAgent(text);
      else void context.prepare().then((opts) => sendMessageToAgent(text, opts));
    });
  }, [inputValue, subiendoAdjuntos, sendMessageToAgent, onClose]);

  const respondConfirmation = useCallback(
    (confirmId: string, approved: boolean, payload?: Record<string, unknown>) => {
      // D-89: el payload editado (p.ej. {plan}) viaja de vuelta a la tool pausada.
      sendConfirmation(confirmId, approved, payload);
    },
    [sendConfirmation]
  );

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const lastIsAssistant = messages[messages.length - 1]?.role === "assistant";
  // Los veredictos ya llegan indexados por run_id desde el store (gating de
  // recommend_candidate en la HitlCard, D-79); la lista es su proyección para render.
  const verdicts = Object.values(verdictsMap);
  // Tarjetas de la sesión activa, cada una tras el mensaje que la lanzó (por orden de creación).
  const tasks = Object.values(tasksMap).filter((t) => t.session_id === sessionId);
  const tasksByAnchor = placeTasksAfterMessages(messages, tasks);
  const taskCard = (task: TaskSnapshot) => (
    <TaskCard key={task.task_id} task={task} sessionId={sessionId} onSnapshot={upsertTask} />
  );
  const taskNotices = entries.filter(
    (e): e is Extract<typeof e, { kind: "task_notice" }> => e.kind === "task_notice",
  );
  // Documentos pedidos al usuario (11-39 · D-192): la MISMA tarjeta que el cockpit, con el estado
  // que manda el backend; la subida se completa también desde el drawer.
  const docsRequests = entries.filter(
    (e): e is Extract<typeof e, { kind: "documents_request" }> => e.kind === "documents_request",
  );
  // Confirmaciones del drawer (D-187): TODAS las abiertas —puede haber varias, de primer plano y
  // de modo `pending`— y, hasta que el turno cierre, la de primer plano ya resuelta (su badge,
  // como antes). El historial de confirmaciones cerradas vive en el cockpit.
  const openConfirmations = entries.filter(
    (e): e is Extract<typeof e, { kind: "hitl" | "plan_confirm" }> =>
      (e.kind === "hitl" || e.kind === "plan_confirm") &&
      (e.status === "pending" || e.confirmId === confirmation?.id),
  );

  // Franja «pending: {n} · running: {m}» (11-25 · §S6.4): `Go` busca la tarjeta en el área de
  // mensajes del drawer y la resalta (regla 6).
  const irATarjeta = useCallback(
    (target: CardTarget) => {
      goToCard(scrollRef.current, target);
    },
    [scrollRef],
  );

  // Una confirmación NUEVA lleva el drawer hasta su tarjeta. El autoscroll sigue sólo a
  // `messages`, y la tarjeta es una entrada que se pinta tras todos ellos: sin esto quedaba
  // fuera de la vista (con `cad_script_edit`, script + diff + miniaturas) y el ingeniero sólo
  // veía la tool girando, sin nada que aprobar.
  const confirmacionesVistas = useRef(new Set<string>());
  const pendientesVivas = openConfirmations
    .filter((c) => c.status === "pending")
    .map((c) => c.confirmId)
    .join("|");
  useEffect(() => {
    const nuevas = pendientesVivas ? pendientesVivas.split("|").filter((id) => !confirmacionesVistas.current.has(id)) : [];
    if (nuevas.length === 0) return;
    for (const id of nuevas) confirmacionesVistas.current.add(id);
    const frame = requestAnimationFrame(() => goToCard(scrollRef.current, { confirmId: nuevas[nuevas.length - 1] }));
    return () => cancelAnimationFrame(frame);
  }, [pendientesVivas, scrollRef]);

  const openCockpit = useCallback(() => {
    agentSwitchView("agente"); // la vista Agente existe desde 04-06
    onClose?.();
  }, [onClose]);

  return (
    <div className="relative flex flex-col h-full" style={{ backgroundColor: "#181d23" }}>
      {/* Header */}
      <div
        className="flex-shrink-0 flex items-center justify-between px-4 py-3 border-b"
        style={{
          backgroundColor: "#1e242d",
          borderColor: "rgba(255,255,255,0.06)",
          boxShadow: "0 1px 0 rgba(0,240,255,0.05)",
        }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
            style={{
              background: "color-mix(in oklch, var(--electric) 12%, #1e242d)",
              border: "1px solid color-mix(in oklch, var(--electric) 25%, transparent)",
            }}
          >
            <Bot size={14} style={{ color: "var(--electric)" }} />
          </div>
          <div className="flex-shrink-0">
            <div className="text-[13px] font-bold text-white leading-none">QUO</div>
            <div className="text-[10px] text-white/35 leading-none mt-0.5">
              {isStreaming ? (
                <span style={{ color: "var(--electric)" }} className="animate-pulse">Thinking…</span>
              ) : "Ready"}
            </div>
          </div>
          {/* Mismo selector de chats que el cockpit, mismo store (AG-10): alternar de
              chat aquí se ve allí sin cablear nada. Anclado a la derecha — el drawer
              mide 420px y el panel no cabe abriéndose hacia la derecha. */}
          <SessionPicker align="right" />
        </div>
        <div className="flex flex-shrink-0 items-center gap-1">
          {/* Enlace al cockpit (D-88) — misma superficie coherente que el chat (AG-10) */}
          <button
            onClick={openCockpit}
            aria-label="Abrir cockpit del agente"
            title="Abrir cockpit →"
            className="hitl-focusable flex items-center gap-1 px-2 h-7 rounded-lg text-[11px] font-medium whitespace-nowrap text-white/50 hover:text-white hover:bg-white/8 transition-all"
          >
            Abrir cockpit →
          </button>
          <button
            onClick={() => setShowSettings((v) => !v)}
            aria-label="Ajustes del proveedor de IA"
            title="Proveedor / modelo / clave"
            className="w-7 h-7 flex items-center justify-center rounded-lg text-white/40 hover:text-white hover:bg-white/8 transition-all"
            style={showSettings ? { color: "var(--electric)" } : undefined}
          >
            <Settings size={15} />
          </button>
          {onClose && (
            <button
              onClick={onClose}
              className="w-7 h-7 flex items-center justify-center rounded-lg text-white/40 hover:text-white hover:bg-white/8 transition-all"
            >
              <X size={15} />
            </button>
          )}
        </div>
      </div>

      {/* Tareas y confirmaciones abiertas (D-187): franja fija de 32px bajo la cabecera, sólo
          cuando hay algo abierto. La bandera auto_resume vive en el cockpit, no aquí. */}
      <TasksPendingStrip
        tasks={tasksMap}
        confirmations={confirmationsMap}
        sessionId={sessionId}
        onGo={irATarjeta}
      />

      {/* Modo auto experimental: franja mientras QUO trabaja solo (con «Detener»). */}
      <AutoModeBanner sessionId={sessionId} />

      {/* Settings overlay — proveedor/modelo/clave (D-24) */}
      {showSettings && (
        <div className="absolute inset-0 z-20">
          <SettingsPanel onClose={() => setShowSettings(false)} />
        </div>
      )}

      {/* Message area */}
      <div
        ref={scrollRef}
        onScroll={onMessagesScroll}
        className="flex-1 overflow-y-auto px-4 py-4 space-y-4 custom-scrollbar"
      >
        {/* Mensajes y tareas asíncronas (D-184) en UNA lista plana con claves estables: cada
            tarjeta va tras el mensaje cuya tool la lanzó (al reabrir un chat no se apilan todas
            al final) y, al cambiar de sitio, React la mueve sin remontarla. Sin ancla —o con la
            tool aún corriendo— va al final. Mismo componente que el cockpit. */}
        {messages.length === 0 && <WelcomeCard />}
        {[
          ...messages.flatMap((msg) => [
            msg.role === "user" ? (
              <UserBubble key={msg.id} msg={msg} />
            ) : (
              <AssistantBubble key={msg.id} msg={msg} isStreaming={isStreaming && msg.id === "streaming"} />
            ),
            ...(tasksByAnchor.get(msg.id) ?? []).map(taskCard),
          ]),
          ...(tasksByAnchor.get(null) ?? []).map(taskCard),
        ]}
        {/* Aviso de sistema de fin de tarea (S6.3). */}
        {taskNotices.map((n) => (
          <div key={n.id} className="animate-fade-in-up">
            <TaskNotice taskId={n.taskId} agent={n.taskAgent} status={n.status} autoResume={n.autoResume} />
          </div>
        ))}
        {docsRequests.map((d) => (
          <div key={d.id} className="animate-fade-in-up">
            <RequestDocsCard
              request={d.request}
              sessionId={sessionId}
              taskEnded={d.taskEnded}
              onUpdate={applyDocumentRequest}
            />
          </div>
        ))}

        {/* Veredictos del verification_agent — dato tipado, nunca sólo prosa (D-79) */}
        {verdicts.map((v, i) => (
          <VerdictCard key={`${v.run_id}-${i}`} verdict={v} compact />
        ))}

        {/* HITL confirmation prompt — card por clase de consecuencia (D-93). Mismo
            componente que el cockpit: variantes destructivo/costoso/research/hf_eval/
            residual/recommend, con recommend_candidate gated por veredicto (D-79). */}
        {openConfirmations.map((c) => (
          <PendingConfirmCard
            key={c.id}
            confirmation={confirmationsMap[c.confirmId]}
            live={c.status === "pending"}
            offline={!online}
          >
            {c.kind === "plan_confirm" ? (
              c.status === "expired" || c.status === "legacy" ? (
                <HitlCard
                  confirmId={c.confirmId}
                  tool={confirmationsMap[c.confirmId]?.tool ?? "confirm_design_plan"}
                  hint=""
                  status={c.status}
                  verdicts={verdictsMap}
                  onRespond={() => {}}
                  compact
                />
              ) : (
                // D-89: plan tipado EDITABLE (misma card que el cockpit). El plan editado
                // hace round-trip vía onRespond(approved, {plan}) → sendConfirmation.
                <PlanConfirmCard
                  confirmId={c.confirmId}
                  plan={c.plan}
                  status={c.status}
                  onRespond={(approved, payload) => respondConfirmation(c.confirmId, approved, payload)}
                />
              )
            ) : (
              <HitlCard
                confirmId={c.confirmId}
                tool={c.tool}
                hint={c.hint}
                status={c.status}
                mode={confirmationsMap[c.confirmId]?.mode}
                disabled={!online}
                verdicts={verdictsMap}
                // Mismo control en el drawer que en el cockpit: el diálogo de comandos
                // no puede ser más pobre según por dónde entre el ingeniero (D-115).
                payload={c.payload}
                // `install_python_package` devuelve el plan con `allow_build` (11-28, C-5).
                onRespond={(approved, payload) => respondConfirmation(c.confirmId, approved, payload)}
                compact
              />
            )}
          </PendingConfirmCard>
        ))}

        {isStreaming && !lastIsAssistant && (
          <div className="flex gap-2 items-center">
            <div
              className="flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center"
              style={{
                background: "color-mix(in oklch, var(--electric) 10%, #1e242d)",
                border: "1px solid color-mix(in oklch, var(--electric) 30%, transparent)",
              }}
            >
              <Loader2 size={12} className="animate-spin" style={{ color: "var(--electric)" }} />
            </div>
            <span className="text-white/40 text-xs italic">Thinking…</span>
          </div>
        )}
      </div>

      {/* Input area */}
      <div
        className="flex-shrink-0 border-t px-3 py-3"
        style={{ borderColor: "rgba(255,255,255,0.06)", backgroundColor: "#1e242d" }}
      >
        {chatContext && (
          <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-xs" style={{ color: "var(--ink-muted)" }}>
            <NotebookPen size={13} aria-hidden="true" style={{ color: "var(--script)" }} />
            <span className="min-w-0 flex-1 truncate">{chatContext.label}</span>
            {chatContext.notice && (
              <span className="flex w-full items-center gap-2" style={{ color: "var(--warning-ink)" }}>
                <span className="min-w-0 flex-1">{chatContext.notice.text}</span>
                <button type="button" onClick={chatContext.notice.run} className="hitl-focusable shrink-0 rounded px-1.5 py-0.5 underline underline-offset-2">
                  {chatContext.notice.action}
                </button>
              </span>
            )}
          </div>
        )}
        {/* Mismo AttachmentBar que el cockpit, mismo store (AG-10): un fichero soltado
            aquí se ve allí. Envuelve la caja del input para que el drag & drop la cubra
            entera y los chips vayan encima del textarea. */}
        <AttachmentBar
          style={{
            backgroundColor: "#181d23",
            borderRadius: "var(--radius-lg)",
            padding: "10px 12px",
            border: "1px solid color-mix(in oklch, var(--electric) 20%, rgba(255,255,255,0.07))",
            boxShadow: "0 0 16px color-mix(in oklch, var(--electric) 6%, transparent)",
          }}
        >
          <textarea
            className="flex-1 bg-transparent text-sm text-white/90 placeholder:text-white/30 resize-none focus:outline-none leading-relaxed"
            style={{ minHeight: 36, maxHeight: 140 }}
            placeholder={isStreaming ? "Escribe; se enviará al terminar el turno…" : "Describe what you want to do…"}
            value={inputValue}
            rows={1}
            onChange={(e) => {
              setInputValue(e.target.value);
              e.target.style.height = "auto";
              e.target.style.height = Math.min(e.target.scrollHeight, 140) + "px";
            }}
            onKeyDown={handleKeyDown}
          />
          {/* D-167: durante el turno el hueco del botón es DETENER (neutro). */}
          {isStreaming ? (
            <button
              onClick={cancelTurn}
              aria-label="Detener el turno"
              title="Detener el turno en curso"
              className="flex-shrink-0 flex h-9 w-9 items-center justify-center rounded-lg transition-all duration-200"
              style={{ background: "var(--surface-3)", border: "1px solid rgba(255,255,255,0.10)" }}
            >
              <Square size={12} className="text-white" fill="currentColor" />
            </button>
          ) : (
          <button
            onClick={sendMessage}
            disabled={!inputValue.trim() || isStreaming || subiendoAdjuntos}
            aria-label="Enviar mensaje"
            title={subiendoAdjuntos ? "Esperando a que terminen de subir los adjuntos" : undefined}
            // 36×36 como el botón de adjuntar con el que comparte fila.
            className="flex-shrink-0 flex h-9 w-9 items-center justify-center rounded-lg transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed hover:scale-105"
            // E7 — mismo criterio que el cockpit: con una confirmación PENDIENTE el
            // botón de enviar cede. Aquí importaba MÁS que allí: este botón además
            // GLOWEA (`boxShadow`) cuando hay texto escrito y no se está streameando —
            // que es exactamente el estado mientras el diálogo de comando espera
            // (`tool_confirmation` pone isStreaming a false). Es decir: junto al único
            // control de la fase, cuyo CTA es neutro y SIN glow a propósito (D-117),
            // había un botón brillante Y con halo. El glow se apaga con el mismo flag.
            style={{
              background: confirmacionPendiente
                ? "var(--surface-3)"
                : "linear-gradient(135deg, var(--electric), #683cff)",
              border: confirmacionPendiente ? "1px solid rgba(255,255,255,0.10)" : "none",
              boxShadow:
                inputValue.trim() && !isStreaming && !confirmacionPendiente
                  ? "0 0 10px color-mix(in oklch, var(--electric) 35%, transparent)"
                  : "none",
            }}
          >
            <Send size={14} className="text-white" />
          </button>
          )}
        </AttachmentBar>
        <p className="text-center text-[9px] text-white/18 mt-1.5">
          Enter to send · Shift+Enter for new line
        </p>
      </div>
    </div>
  );
}

// Keep AgentView as alias for backwards compatibility (page.tsx)
export { AgentChatDrawer as AgentView };
