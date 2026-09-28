"use client";

// TaskCard (11-15; 11-UI-SPEC §S6.1/§S6.2; D-184, D-185, D-186, D-188, D-210; ARN-37..40).
//
// Tarjeta de una tarea asíncrona de agente: UNA por `task_id`, actualizada en sitio (el store la
// apunta al mapa `tasks`, que es lo que cambia con cada `task_update`). Se pinta en el cockpit
// (`OperationsStream`) y en el drawer (`AgentView`); al reabrir el chat se reconstruye desde el
// registro de tareas del backend, no desde el replay del WS.
//
// SEGURIDAD (T-11-15-01): el informe del sub-agente va por `AgentMarkdown` (sin HTML crudo); el
// encargo, el diario, los motivos y los artefactos son texto React escapado.
// `Reanudar tarea` es NEUTRO (D-117: aprobar/relanzar trabajo de un agente nunca es electric) y
// `Cancelar tarea`/`Detener iteración` piden confirmación en línea con el foco inicial en
// «Seguir» (T-11-15-02). En `waiting` NO hay botón «continuar»: continuar es cosa de QUO y la
// plataforma no escribe mensajes por el usuario (D-210, C-9).

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Repeat, Workflow } from "lucide-react";
import { useT, type Translate } from "@/lib/i18n";
import { Badge, Notice, labelStyle } from "@/components/phy/ui";
import { AgentMarkdown } from "../AgentMarkdown";
import {
  PARTIAL_TASK_STATUSES,
  RESUMABLE_TASK_STATUSES,
  TERMINAL_TASK_STATUSES,
  cancelTask,
  getTaskLog,
  resumeTask,
  shortTaskId,
  type TaskLogEvent,
  type TaskSnapshot,
  type TaskStatus,
} from "@/lib/agentTasks";

/** Página del diario (D-185: de 50 en 50). */
const LOG_PAGE = 50;
/** A partir de aquí la barra avisa: el sub-agente ya está entregando el informe parcial (D-186). */
const WARN_RATIO = 0.8;

// ── Copy de estado (literal por rama: el gate i18n de la fase lee `t("…")` literales) ────

export function taskStatusLabel(t: Translate, status: string): string {
  switch (status) {
    case "running":
      return t("agent.tasks.statusRunning");
    case "completed":
      return t("agent.tasks.statusCompleted");
    case "failed":
      return t("agent.tasks.statusFailed");
    case "cancelled":
      return t("agent.tasks.statusCancelled");
    case "interrupted":
      return t("agent.tasks.statusInterrupted");
    case "budget_exhausted":
      return t("agent.tasks.statusBudget");
    case "waiting":
      return t("agent.tasks.statusWaiting");
    default:
      // Estado que esta UI aún no conoce: se dice tal cual, no se disfraza de otro.
      return status;
  }
}

/** Color del dot de estado (tabla «Estados de tarea» del UI-SPEC). */
export function taskStatusColor(status: string): string {
  switch (status) {
    case "running":
      return "var(--electric)";
    case "completed":
      return "var(--success)";
    case "failed":
      return "var(--error)";
    case "interrupted":
    case "budget_exhausted":
    case "waiting":
      return "var(--warning)";
    default:
      return "var(--ink-dim)";
  }
}

function partialReason(t: Translate, status: TaskStatus): string {
  if (status === "budget_exhausted") return t("agent.tasks.reasonBudget");
  if (status === "cancelled") return t("agent.tasks.reasonCancelled");
  return t("agent.tasks.reasonInterrupted");
}

// ── Formato de cantidades (D-85: siempre mono y con unidad) ─────────────────────────────

function seconds(v: number): string {
  return `${Math.max(0, Math.round(Number.isFinite(v) ? v : 0))} s`;
}

function duration(v: number): string {
  const s = Math.max(0, Math.round(v));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${s % 60} s`;
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
}

function clock(ts: string | undefined): string {
  if (!ts) return "--:--:--";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "--:--:--";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function oneLine(v: unknown): string {
  if (v === undefined || v === null) return "";
  if (typeof v === "string") return v;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

/** `{hh:mm:ss} · {tipo} · {tool} · {duración} · {resumen}` (UI-SPEC §S6.1.7). */
function logRow(e: TaskLogEvent): string {
  const resumen =
    e.type === "tool_call"
      ? oneLine(e.result)
      : e.type === "text"
        ? oneLine(e.text)
        : e.type === "artifact"
          ? [oneLine(e.kind), oneLine(e.ref)].filter(Boolean).join(" ")
          : e.type === "end"
            ? [oneLine(e.status), oneLine(e.reason)].filter(Boolean).join(" ")
            : e.type === "resumed"
              ? oneLine(e.resumed_as)
              : "";
  return [
    clock(e.ts),
    e.type,
    e.tool ?? "",
    typeof e.duration_s === "number" ? `${e.duration_s} s` : "",
    resumen,
  ]
    .filter((x) => x !== "")
    .join(" · ");
}

// ── Estilos compartidos ─────────────────────────────────────────────────────────────────

const MONO_12: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  lineHeight: 1.5,
};

const CITATION: CSSProperties = {
  ...MONO_12,
  color: "var(--electric)",
  borderBottom: "1px dashed color-mix(in oklch, var(--electric) 45%, transparent)",
};

function ghost(tone: "neutral" | "error" = "neutral"): CSSProperties {
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    padding: "4px 8px",
    borderRadius: "var(--radius-md)",
    cursor: "pointer",
    fontFamily: "var(--quasar-font-sans)",
    fontSize: "12px",
    fontWeight: 600,
    lineHeight: 1.5,
    background: "transparent",
    color: tone === "error" ? "var(--error)" : "var(--ink-muted)",
    border:
      tone === "error"
        ? "1px solid color-mix(in oklch, var(--error) 40%, transparent)"
        : "1px solid rgba(255,255,255,0.10)",
  };
}

/** Botón NEUTRO (D-117): relanzar trabajo de un agente no lleva electric ni glow. */
const NEUTRAL: CSSProperties = {
  ...ghost(),
  background: "var(--surface-3)",
  color: "var(--ink-primary)",
};

// ── Piezas ──────────────────────────────────────────────────────────────────────────────

function Meter({
  text,
  valuetext,
  used,
  max,
  fill,
}: {
  text: string;
  valuetext: string;
  used: number;
  max: number;
  fill: string;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (used / max) * 100)) : 0;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <span style={{ ...MONO_12, color: "var(--ink-muted)" }}>{text}</span>
      {max > 0 && (
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={max}
          aria-valuenow={Math.min(used, max)}
          aria-valuetext={valuetext}
          style={{
            height: "4px",
            borderRadius: "9999px",
            background: "var(--surface-3)",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              height: "100%",
              width: `${pct}%`,
              borderRadius: "9999px",
              background: fill,
              transition: "width 0.3s ease-out",
            }}
          />
        </div>
      )}
    </div>
  );
}

/** Reloj local para lo que corre (tiempo consumido, «hace t»). Sin setState síncrono en efecto. */
function useNow(active: boolean): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [active]);
  return now;
}

// ── TaskCard ────────────────────────────────────────────────────────────────────────────

export interface TaskCardProps {
  /** Snapshot vivo del mapa `tasks` del store; `undefined` ⇒ no se pinta nada. */
  task: TaskSnapshot | undefined;
  /** Chat al que pertenece (las rutas REST lo llevan: una tarea de otro chat es 404). */
  sessionId: string | null;
  /** Snapshot devuelto por cancelar/reanudar: el store lo aplica sin esperar al WS. */
  onSnapshot?: (snapshot: TaskSnapshot) => void;
  /** Informe desplegado de inicio (harness y reconstrucción de vistas). */
  defaultReportOpen?: boolean;
}

interface LogState {
  events: TaskLogEvent[];
  next: number | null;
}

export function TaskCard({ task, sessionId, onSnapshot, defaultReportOpen = false }: TaskCardProps) {
  const t = useT();
  const [briefOpen, setBriefOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(defaultReportOpen);
  const [logOpen, setLogOpen] = useState(false);
  const [log, setLog] = useState<LogState | null>(null);
  const [logBusy, setLogBusy] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const keepRef = useRef<HTMLButtonElement>(null);

  const running = task?.status === "running";
  const now = useNow(running);

  // Foco inicial en «Seguir» al pedir confirmación (T-11-15-02): cancelar por reflejo no.
  useEffect(() => {
    if (confirming) keepRef.current?.focus();
  }, [confirming]);

  if (!task) return null;

  const status = task.status;
  const terminal = TERMINAL_TASK_STATUSES.has(status);
  const waiting = status === "waiting";
  const iterate = task.kind === "iterate";
  const partial = PARTIAL_TASK_STATUSES.has(status);
  const resumable = RESUMABLE_TASK_STATUSES.has(status) && !task.resumed_as;
  const shortId = shortTaskId(task.task_id);

  // Tiempo consumido: el backend lo fija al cerrar; mientras corre se deriva de `created_at`.
  const created = Date.parse(task.created_at);
  const usedSeconds =
    running && now !== null && Number.isFinite(created)
      ? Math.max(task.used_seconds, (now - created) / 1000)
      : task.used_seconds;

  const fillFor = (used: number, max: number) =>
    !running
      ? "var(--ink-dim)"
      : max > 0 && used / max >= WARN_RATIO
        ? "var(--warning)"
        : "var(--electric)";

  const briefLong = task.brief.split("\n").length > 3 || task.brief.length > 240;
  const briefClamped = briefLong && !briefOpen;

  const loadLog = (offset: number) => {
    if (!sessionId) return;
    setLogBusy(true);
    setLogError(null);
    void getTaskLog(sessionId, task.task_id, offset, LOG_PAGE).then((r) => {
      setLogBusy(false);
      if ("error" in r) {
        setLogError(r.error);
        return;
      }
      setLog((prev) => ({
        events: offset === 0 || !prev ? r.events : [...prev.events, ...r.events],
        next: r.next_offset,
      }));
    });
  };

  const toggleLog = () => {
    const abrir = !logOpen;
    setLogOpen(abrir);
    if (abrir && log === null) loadLog(0);
  };

  const act = (fn: typeof cancelTask) => {
    if (!sessionId || busy) return;
    setBusy(true);
    setActionError(null);
    void fn(sessionId, task.task_id).then((r) => {
      setBusy(false);
      setConfirming(false);
      if ("error" in r) {
        setActionError(r.error);
        return;
      }
      onSnapshot?.(r);
    });
  };

  const stopLabel = iterate ? t("agent.tasks.stopIteration") : t("agent.tasks.cancel");
  const cycle = iterate ? task.cycle : null;

  return (
    <div
      data-task-card={task.task_id}
      style={{
        padding: "12px",
        borderRadius: "var(--radius-md)",
        background: "var(--surface-2)",
        border: "1px solid rgba(255,255,255,0.06)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      {/* 1 · Cabecera */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        {iterate ? (
          <Repeat size={14} strokeWidth={1.5} style={{ color: "var(--ink-dim)" }} />
        ) : (
          <Workflow size={14} strokeWidth={1.5} style={{ color: "var(--ink-dim)" }} />
        )}
        <span style={labelStyle}>{iterate ? t("agent.tasks.iterationLabel") : t("agent.tasks.label")}</span>
        <span title={task.task_id} style={CITATION}>
          {`task ${shortId}`}
        </span>
        <span style={{ ...MONO_12, color: "var(--ink-muted)" }}>{task.agent}</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          <span
            aria-hidden
            className={running ? "animate-status-pulse" : undefined}
            style={{
              width: 8,
              height: 8,
              borderRadius: "9999px",
              background: taskStatusColor(status),
              flexShrink: 0,
            }}
          />
          <span style={{ ...MONO_12, color: taskStatusColor(status) }}>{taskStatusLabel(t, status)}</span>
        </span>
        {typeof task.moved_async_after_s === "number" && (
          <Badge tone="dim">{t("agent.tasks.movedAsync", { s: Math.round(task.moved_async_after_s) })}</Badge>
        )}
      </div>

      {/* 8 · Reanudación (citable en los dos sentidos) */}
      {(task.resume_from || task.resumed_as) && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {task.resume_from && (
            <span title={task.resume_from}>
              <Badge tone="dim">{t("agent.tasks.resumesFrom", { id: shortTaskId(task.resume_from) })}</Badge>
            </span>
          )}
          {task.resumed_as && (
            <span title={task.resumed_as}>
              <Badge tone="dim">{t("agent.tasks.resumedAs", { id: shortTaskId(task.resumed_as) })}</Badge>
            </span>
          )}
        </div>
      )}

      {/* 2 · Encargo (recortar la VISTA está permitido: no es un control de aprobación) */}
      {task.brief && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={labelStyle}>{t("agent.tasks.brief")}</span>
          <div
            style={{
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "14px",
              lineHeight: 1.5,
              color: "var(--ink-primary)",
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              ...(briefClamped
                ? {
                    display: "-webkit-box",
                    WebkitLineClamp: 3,
                    WebkitBoxOrient: "vertical" as const,
                    overflow: "hidden",
                  }
                : {}),
            }}
          >
            {task.brief}
          </div>
          {briefLong && (
            <div>
              <button
                type="button"
                className="hitl-focusable"
                onClick={() => setBriefOpen((v) => !v)}
                aria-expanded={briefOpen}
                style={ghost()}
              >
                {briefOpen ? t("agent.tasks.briefLess") : t("agent.tasks.briefMore")}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Variante iterate (D-188): ciclo, condición de parada y lista de ciclos */}
      {cycle && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span style={{ ...MONO_12, color: "var(--ink-primary)" }}>
              {t("agent.tasks.cycle", { k: cycle.k, max: cycle.max })}
            </span>
            <span style={labelStyle}>{t("agent.tasks.stopCondition")}</span>
            <code style={{ ...MONO_12, color: "var(--ink-muted)", wordBreak: "break-word" }}>
              {cycle.stop_condition}
            </code>
            {cycle.stop_met === true && <Badge tone="ok">{t("agent.tasks.stopMet")}</Badge>}
            {cycle.stop_met === false && <Badge tone="dim">{t("agent.tasks.stopNotMet")}</Badge>}
          </div>
          {cycle.cycles.length > 0 && (
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
              {cycle.cycles.map((c) => (
                <li
                  key={c.n}
                  style={{ ...MONO_12, color: "var(--ink-muted)", wordBreak: "break-word", display: "flex", gap: 4, flexWrap: "wrap" }}
                >
                  <span>
                    {[t("agent.tasks.cycleRow", { n: c.n }), taskStatusLabel(t, c.status), c.summary]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {c.task_id && (
                    <>
                      <span style={{ color: "var(--ink-dim)" }}>·</span>
                      <span title={c.task_id} style={CITATION}>
                        {`task ${shortTaskId(c.task_id)}`}
                      </span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          {waiting && <Notice tone="warn">{t("agent.tasks.waitingNotice", { k: cycle.k })}</Notice>}
        </div>
      )}

      {/* 3 · Presupuesto (D-186) */}
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <Meter
          text={t("agent.tasks.budgetTime", {
            used: seconds(usedSeconds),
            max: task.max_seconds > 0 ? seconds(task.max_seconds) : "—",
          })}
          valuetext={t("agent.tasks.budgetTimeAria", {
            used: seconds(usedSeconds),
            max: seconds(task.max_seconds),
          })}
          used={usedSeconds}
          max={task.max_seconds}
          fill={fillFor(usedSeconds, task.max_seconds)}
        />
        <Meter
          text={t("agent.tasks.budgetCalls", {
            used: task.used_tool_calls,
            max: task.max_tool_calls > 0 ? task.max_tool_calls : "—",
          })}
          valuetext={t("agent.tasks.budgetAria", { used: task.used_tool_calls, max: task.max_tool_calls })}
          used={task.used_tool_calls}
          max={task.max_tool_calls}
          fill={fillFor(task.used_tool_calls, task.max_tool_calls)}
        />
      </div>

      {/* 4 · Última actividad (en curso) */}
      {running && task.last_activity && (
        <span style={{ ...MONO_12, color: "var(--ink-dim)" }}>
          {t("agent.tasks.lastActivity", {
            tool: task.last_activity.tool,
            ago:
              now !== null && Number.isFinite(Date.parse(task.last_activity.ts))
                ? t("agent.tasks.ago", { t: duration((now - Date.parse(task.last_activity.ts)) / 1000) })
                : clock(task.last_activity.ts),
          })}
        </span>
      )}

      {/* Informe parcial: se anuncia siempre que la tarea se cerró sin terminar (D-185) */}
      {partial && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
          <Badge tone="warn">{t("agent.tasks.partial")}</Badge>
          <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "12px", lineHeight: 1.5, color: "var(--ink-dim)" }}>
            {t("agent.tasks.partialReason", { reason: partialReason(t, status) })}
          </span>
        </div>
      )}

      {/* 5 · Acciones */}
      {confirming ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "14px", lineHeight: 1.5, color: "var(--ink-primary)" }}>
            {t("agent.tasks.cancelConfirm")}
          </span>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="hitl-focusable"
              disabled={busy}
              onClick={() => act(cancelTask)}
              style={{ ...ghost("error"), opacity: busy ? 0.4 : 1 }}
            >
              {stopLabel}
            </button>
            <button
              ref={keepRef}
              type="button"
              className="hitl-focusable"
              onClick={() => setConfirming(false)}
              style={ghost()}
            >
              {t("agent.tasks.keepRunning")}
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {terminal && (
            <button
              type="button"
              className="hitl-focusable"
              aria-expanded={reportOpen}
              onClick={() => setReportOpen((v) => !v)}
              style={ghost()}
            >
              {reportOpen ? t("agent.tasks.hideReport") : t("agent.tasks.viewReport")}
            </button>
          )}
          <button type="button" className="hitl-focusable" aria-expanded={logOpen} onClick={toggleLog} style={ghost()}>
            {logOpen ? t("agent.tasks.hideLog") : t("agent.tasks.viewLog")}
          </button>
          {(running || waiting) && (
            <button type="button" className="hitl-focusable" onClick={() => setConfirming(true)} style={ghost("error")}>
              {stopLabel}
            </button>
          )}
          {terminal && resumable && (
            <button
              type="button"
              className="hitl-focusable"
              disabled={busy}
              onClick={() => act(resumeTask)}
              style={{ ...NEUTRAL, opacity: busy ? 0.4 : 1 }}
            >
              {t("agent.tasks.resume")}
            </button>
          )}
        </div>
      )}

      {actionError && <Notice tone="err">{t("agent.tasks.actionFailed", { message: actionError })}</Notice>}

      {/* 6 · Informe */}
      {terminal && reportOpen && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {task.report ? (
            <div className="agent-md">
              <AgentMarkdown>{task.report}</AgentMarkdown>
            </div>
          ) : (
            <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "14px", lineHeight: 1.5, color: "var(--ink-dim)" }}>
              {t("agent.tasks.reportEmpty")}
            </span>
          )}
        </div>
      )}

      {/* Artefactos: chips citables */}
      {task.artifacts.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={labelStyle}>{t("agent.tasks.artifacts")}</span>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {task.artifacts.map((a, i) => (
              <span key={`${a.kind}-${a.ref}-${i}`} title={a.kind} style={CITATION}>
                {a.kind === "run" ? `run ${a.ref}` : a.ref}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* 7 · Diario paginado (D-185) */}
      {logOpen && (
        <div
          style={{
            background: "var(--surface-3)",
            borderRadius: "var(--radius-sm)",
            padding: "8px 12px",
            maxHeight: "40vh",
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          {log && log.events.length === 0 && (
            <span style={{ ...MONO_12, color: "var(--ink-dim)" }}>{t("agent.tasks.logEmpty")}</span>
          )}
          {log?.events.map((e, i) => (
            <div
              key={`${e.seq ?? i}-${i}`}
              style={{ ...MONO_12, color: "var(--ink-muted)", whiteSpace: "pre-wrap", wordBreak: "break-word" }}
            >
              {logRow(e)}
            </div>
          ))}
          {logBusy && <span style={{ ...MONO_12, color: "var(--ink-dim)" }}>{t("agent.tasks.logLoading")}</span>}
          {logError && <Notice tone="err">{t("agent.tasks.actionFailed", { message: logError })}</Notice>}
          {log && log.next !== null && !logBusy && (
            <div>
              <button type="button" className="hitl-focusable" onClick={() => loadLog(log.next ?? 0)} style={ghost()}>
                {t("agent.tasks.loadMore")}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default TaskCard;
