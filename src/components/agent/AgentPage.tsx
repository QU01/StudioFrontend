"use client";

import { useCallback, useEffect, useRef, useState, KeyboardEvent } from "react";
import { Send, Square } from "lucide-react";
import {
  fetchAgentTopology,
  type AgentTopology,
  type AgentVerdict,
  type AttachmentRef,
} from "@/lib/agent-api";
import type { TaskNoticeEntry, TaskStreamEntry } from "@/lib/agentTasks";
import type { HitlStreamEntry, PlanConfirmStreamEntry } from "@/lib/pendingConfirmations";
import type { DocumentRequest } from "@/lib/documentRequests";
import { useAgentStream } from "@/stores/agentStream";
import { useT } from "@/lib/i18n";
import { goToCard, type CardTarget } from "@/lib/attention";
import { TopologyGraph } from "./cockpit/TopologyGraph";
import { AgentCards, agentesVisibles } from "./cockpit/AgentCards";
import { CollapsibleSection } from "./cockpit/CollapsibleSection";
import { TasksPendingSection, TasksPendingSummary } from "./cockpit/TasksPendingSection";
import { WorkspaceFiles } from "./cockpit/WorkspaceFiles";
import { OperationsStream } from "./cockpit/OperationsStream";
import { SessionPicker } from "./SessionPicker";
import { ProviderIndicator } from "./ProviderIndicator";
import { AttachmentBar } from "./AttachmentBar";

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

// ── Preferencia de colapso de la columna izquierda (D-127) ──────────────────────
// Claves fijadas por el UI-SPEC §3. Permitido por D-124, que sólo prohíbe guardar
// SECRETOS en el cliente: esto es una preferencia de UI.
const LS_TOPOLOGY_EXPANDED = "cockpit.topology.expanded";
const LS_CARDS_EXPANDED = "cockpit.cards.expanded";
const LS_WORKSPACE_EXPANDED = "cockpit.workspace.expanded";
// «Tareas y pendientes» (11-25 · §S6.4, D-187): tercera sección, colapsada por defecto como las otras.
const LS_TASKS_EXPANDED = "cockpit.tasks.expanded";

// Copy VERBATIM del UI-SPEC (tabla de Copywriting). En constantes y no incrustado en
// el JSX: los gates que lo comprueban son greps literales y el formateo del JSX los
// parte (lección de 05.1-07, deviación 7).
const COPY_VERIFICADOR_AISLADO = "verificador aislado";
const COPY_AGENTES = "agentes";
const COPY_IDLE = "idle";

/**
 * Resumen de la sección Topología — lo que se lee SIN expandir.
 *
 * No es un adorno: con la sección colapsada por defecto, esta línea es el ÚNICO sitio
 * donde sobrevive el mensaje de D-78 (el verificador es un servicio independiente, no
 * un agente al que se le habla). El grafo lo dice con una caja punteada; colapsado, lo
 * dice esta frase. T-05.1-43.
 */
function resumenTopologia(nAgentes: number): string {
  return `${nAgentes} ${COPY_AGENTES} · ${COPY_VERIFICADOR_AISLADO}`;
}

/**
 * Resumen de la sección Agentes — estado agregado, y el aviso que no puede faltar.
 *
 * `tono: "warning"` cuando hay una confirmación pendiente: un HITL colapsado NO puede
 * quedar invisible (T-05.1-42). Los labels salen de AGENT_STATE_LABEL, la misma fuente
 * que pinta cada card: dos copias del mapa acabarían diciendo cosas distintas del mismo
 * estado en la misma pantalla.
 */
function resumenAgentes(
  nombres: string[],
  agentStates: AgentStates,
): { texto: string; tono: "warning" | "muted" } {
  const estados = nombres.map((n) => agentStates[n] ?? "idle");

  // Prioridad absoluta: una confirmación pendiente se anuncia aunque haya agentes
  // corriendo. Es el estado que el ingeniero tiene que atender, no el que ilustra.
  if (estados.includes("awaiting")) {
    return { texto: AGENT_STATE_LABEL.awaiting, tono: "warning" };
  }
  if (estados.includes("blocked")) {
    return { texto: AGENT_STATE_LABEL.blocked, tono: "warning" };
  }

  const ejecutando = nombres.filter((n) => (agentStates[n] ?? "idle") === "running");
  const idle = estados.filter((e) => e === "idle").length;
  const partes: string[] = [];
  if (ejecutando.length === 1) {
    partes.push(`${ejecutando[0]} ${AGENT_STATE_LABEL.running}`);
  } else if (ejecutando.length > 1) {
    // Con varios corriendo se dice cuántos: nombrar sólo al primero convertiría a los
    // demás en trabajo invisible.
    partes.push(`${ejecutando.length} ${AGENT_STATE_LABEL.running}`);
  }
  if (idle > 0) partes.push(`${idle} ${COPY_IDLE}`);
  return { texto: partes.join(" · "), tono: "muted" };
}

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
    }
  // Razonamiento del modelo (thought parts de ADK, 05.1). Es una entrada SEPARADA del
  // `text`: 04-10 probó que mezclarlo con la respuesta rompe el markdown. Se acumula por
  // turno y se pinta en una sección plegable, colapsada por defecto.
  | { kind: "thinking"; id: string; agent: string; content: string; ts: number }
  | { kind: "transfer"; id: string; from: string; to: string; ts: number }
  | { kind: "error"; id: string; tool?: string; message: string; ts: number }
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
  const cancelTurn = useAgentStream((s) => s.cancelTurn);
  const queuedMessages = useAgentStream((s) => s.queuedMessages);
  const removeQueuedMessage = useAgentStream((s) => s.removeQueuedMessage);
  const sendConfirmation = useAgentStream((s) => s.sendConfirmation);
  // Enviar con un adjunto a medio subir mandaría el turno SIN él: su id todavía no
  // existe. El fichero se perdería en silencio y el agente contestaría sobre algo que
  // nunca vio. El botón espera; el chip ya muestra su spinner.
  const subiendoAdjuntos = useAgentStream((s) =>
    s.pendingAttachments.some((a) => a.status === "uploading"),
  );
  // E7 — un solo CTA electric visible por contexto. Con una confirmación PENDIENTE, el
  // botón de enviar cede: el UI-SPEC lo dice literal ("si hay plan-confirm pendiente, es
  // el único botón electric EN PANTALLA").
  //
  // No es cosmético, y el caso que importa no es el plan-confirm sino el de comando:
  // su CTA es NEUTRO a propósito (D-117, §Color — un botón brillante en el único control
  // de la fase entrena la aprobación refleja), así que hoy, mientras el diálogo espera,
  // el único botón electric de la pantalla es el de enviar. La cosa más luminosa
  // durante una decisión de seguridad es un botón que no tiene nada que ver con ella.
  //
  // Ojo con la dirección del arreglo: E7 NO se cumple promoviendo el botón del HITL a
  // electric "por consistencia" — eso es exactamente lo que E10 prohíbe y lo que el
  // threat model de este plan registra como T-05.1-37. Se cumple al revés: cediendo
  // los DEMÁS. `pendingConfirmation` cubre las dos cards (plan-confirm y comando):
  // las dos nacen del mismo `tool_confirmation`.
  const confirmacionPendiente = useAgentStream(
    (s) => s.pendingConfirmation?.status === "pending",
  );

  // «Tareas y pendientes» (11-25 · D-187, D-210): lo abierto en el chat activo.
  const sessionId = useAgentStream((s) => s.sessionId);
  const tasks = useAgentStream((s) => s.tasks);
  const confirmations = useAgentStream((s) => s.confirmations);
  const t = useT();
  // Contenedor del stream: `Ir a la tarjeta` busca la entrada DENTRO de él (las tarjetas llevan
  // `data-confirm-id` / `data-task-card`, ids DOM estables por confirmación y por tarea).
  const streamRef = useRef<HTMLDivElement>(null);
  const irATarjeta = useCallback((target: CardTarget) => {
    goToCard(streamRef.current, target);
  }, []);

  const [topology, setTopology] = useState<AgentTopology | null>(null);
  const [inputValue, setInputValue] = useState("");
  // Filtro por agente (D-126): una LENTE DE LECTURA sobre el stream, no un canal.
  // Vive aquí y NO en el store, ni en localStorage: es una mirada momentánea, no una
  // preferencia. Reabrir el cockpit filtrado por un agente que hoy no dice nada dejaría
  // al ingeniero mirando un stream que parece vacío sin haber pedido nada.
  const [agenteFiltro, setAgenteFiltro] = useState<string | null>(null);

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
    if (!text || subiendoAdjuntos) return;
    setInputValue("");
    // El store añade la entrada del usuario al stream compartido y le engancha los
    // adjuntos listos (D-118) — por eso el call site no cambia en ninguna superficie.
    // Con un turno en curso el store lo ENCOLA (D-170) y saldrá solo al terminar.
    void sendMessage(text);
  }, [inputValue, subiendoAdjuntos, sendMessage]);

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendIntent();
    }
  };

  const limpiarFiltro = useCallback(() => setAgenteFiltro(null), []);

  const isResearch = sessionMode === "research";

  // La MISMA lista que pintan las cards (`agentesVisibles`), para que el resumen de la
  // sección colapsada no pueda contar unos agentes distintos de los que se ven al
  // expandir.
  const listaAgentes = agentesVisibles(topology);
  const resumen = resumenAgentes(
    listaAgentes.map((a) => a.name),
    agentStates,
  );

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
            // E3: 4px es el escalón que la §Spacing asigna al "padding inline de
            // badges y chips". Estaba en 2px, fuera de la escala.
            padding: "4px 8px",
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
        {/* Columna izquierda: DOS colapsables independientes (D-127, UI-SPEC §3).
            Antes eran el grafo y las cards apilados a pelo, y entre los dos se
            llevaban todo el alto de la columna con scroll propio mientras el stream
            —el protagonista— competía con ellos. Ahora arrancan COLAPSADOS: por
            defecto la columna ocupa dos cabeceras de 36px y el mensaje de cada
            sección sigue leyéndose en su línea de resumen. */}
        <div
          style={{
            width: "340px",
            flexShrink: 0,
            display: "flex",
            flexDirection: "column",
            gap: "12px",
            minHeight: 0,
            overflowY: "auto",
          }}
        >
          <CollapsibleSection
            label="Topología"
            summary={resumenTopologia(listaAgentes.length)}
            storageKey={LS_TOPOLOGY_EXPANDED}
          >
            <TopologyGraph agentStates={agentStates} topology={topology} />
          </CollapsibleSection>

          <CollapsibleSection
            label="Agentes"
            summary={
              <span style={{ color: resumen.tono === "warning" ? "var(--warning)" : undefined }}>
                {resumen.texto}
              </span>
            }
            storageKey={LS_CARDS_EXPANDED}
          >
            <AgentCards
              agentStates={agentStates}
              topology={topology}
              agenteSeleccionado={agenteFiltro}
              onSeleccionarAgente={setAgenteFiltro}
            />
          </CollapsibleSection>

          {/* Tareas y confirmaciones abiertas del chat (11-25 · §S6.4, D-187): una pendiente
              nunca es invisible — el resumen colapsado la cuenta en --warning. Al pie, la
              bandera auto_resume_on_task_done del chat (D-210). */}
          <CollapsibleSection
            label={t("agent.tasks.section")}
            summary={<TasksPendingSummary tasks={tasks} confirmations={confirmations} sessionId={sessionId} />}
            storageKey={LS_TASKS_EXPANDED}
          >
            <TasksPendingSection
              tasks={tasks}
              confirmations={confirmations}
              sessionId={sessionId}
              onGoTo={irATarjeta}
            />
          </CollapsibleSection>

          {/* Ficheros del workspace del chat (ADR 0005, D-163): lo que QUO ve con
              `list_workspace_files` es lo que el ingeniero ve y descarga aquí. */}
          <CollapsibleSection label="Workspace" summary={null} storageKey={LS_WORKSPACE_EXPANDED}>
            <WorkspaceFiles />
          </CollapsibleSection>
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
          <div ref={streamRef} style={{ flex: 1, minHeight: 0 }}>
            <OperationsStream
              entries={entries}
              verdicts={verdicts}
              onRespond={respondConfirmation}
              filtroAgente={agenteFiltro}
              onLimpiarFiltro={limpiarFiltro}
            />
          </div>

          {/* Input de intención fijo al fondo. `AttachmentBar` envuelve el contenedor
              (no lo sustituye): así el drag & drop cubre toda la caja y los chips van
              encima del textarea. Es el MISMO componente que monta el drawer (AG-10). */}
          <AttachmentBar
            style={{
              flexShrink: 0,
              marginTop: "16px",
              padding: "12px",
              borderRadius: "var(--radius-lg)",
              background: "var(--surface-2)",
              border: "1px solid rgba(255,255,255,0.06)",
            }}
          >
            {/* D-170: mensajes en espera mientras corre el turno. Chips con quitar; salen
                solos al cerrar el turno (o se quedan si el usuario pulsó Detener). */}
            {queuedMessages.length > 0 && (
              <div style={{ width: "100%", display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
                {queuedMessages.map((m) => (
                  <span
                    key={m.id}
                    title={m.content}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      maxWidth: "100%",
                      padding: "3px 8px",
                      borderRadius: "var(--radius-sm)",
                      border: "1px dashed rgba(255,255,255,0.18)",
                      fontFamily: "var(--quasar-font-mono)",
                      fontSize: "11px",
                      color: "var(--ink-muted)",
                    }}
                  >
                    <span style={{ color: "var(--ink-dim)" }}>en cola ·</span>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {m.content}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeQueuedMessage(m.id)}
                      aria-label="Quitar de la cola"
                      style={{ background: "transparent", border: "none", cursor: "pointer", color: "var(--ink-dim)", padding: 0 }}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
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
              placeholder={isStreaming ? "Escribe; se enviará cuando termine el turno…" : "Describe tu objetivo de diseño…"}
              value={inputValue}
              rows={1}
              onChange={(e) => {
                setInputValue(e.target.value);
                e.target.style.height = "auto";
                e.target.style.height = Math.min(e.target.scrollHeight, 140) + "px";
              }}
              onKeyDown={handleKeyDown}
            />
            {/* D-167: mientras el turno corre, el mismo hueco es el botón DETENER (neutro,
                no electric: interrumpir no es la acción que se quiere entrenar como refleja).
                Antes el botón sólo giraba y el ingeniero no tenía forma de cortar un turno. */}
            {isStreaming ? (
              <button
                onClick={cancelTurn}
                aria-label="Detener el turno"
                title="Detener el turno en curso"
                className="hitl-focusable flex-shrink-0 flex items-center justify-center transition-all"
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: "var(--radius-md)",
                  background: "var(--surface-3)",
                  border: "1px solid rgba(255,255,255,0.10)",
                }}
              >
                <Square size={13} style={{ color: "var(--ink-primary)" }} fill="currentColor" />
              </button>
            ) : (
            <button
              onClick={sendIntent}
              disabled={!inputValue.trim() || isStreaming || subiendoAdjuntos}
              aria-label="Enviar objetivo"
              title={subiendoAdjuntos ? "Esperando a que terminen de subir los adjuntos" : undefined}
              className="hitl-focusable flex-shrink-0 flex items-center justify-center transition-all disabled:opacity-40 disabled:cursor-not-allowed"
              style={{
                // 36×36 como el botón de adjuntar con el que comparte fila.
                width: 36,
                height: 36,
                borderRadius: "var(--radius-md)",
                // E7: cede mientras hay una confirmación pendiente (ver arriba). El
                // botón sigue funcionando igual — sólo deja de ser lo más llamativo
                // de la pantalla mientras el ingeniero decide.
                background: confirmacionPendiente
                  ? "var(--surface-3)"
                  : "linear-gradient(135deg, var(--electric), var(--electric-dim))",
                border: confirmacionPendiente ? "1px solid rgba(255,255,255,0.10)" : "none",
              }}
            >
              {/* E1: el icono estaba en un hex de 3 dígitos, que el gate `{6}` de esta
                  fase NO alcanza pero el `{3,8}` que el propio UI-SPEC pide en E1 sí.
                  05.1-12 lo dejó dicho: «#fff no lo alcanza el gate {6} … es del bloque
                  E». No hay ningún token blanco puro en el repo (verificado contra las
                  185 declaraciones reales), y --ink-primary (#F5F7FA) es el token de
                  tinta primaria: la diferencia es imperceptible y el color deja de ser
                  un literal suelto. */}
              <Send size={15} style={{ color: "var(--ink-primary)" }} />
            </button>
            )}
          </AttachmentBar>
        </div>
      </div>
    </div>
  );
}

export default AgentPage;
