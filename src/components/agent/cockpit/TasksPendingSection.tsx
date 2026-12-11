"use client";

// TasksPendingSection (11-25 · 11-UI-SPEC §S6.4, D-187, D-210; ARN-41 y la bandera de ARN-37) —
// «Tareas y pendientes»: lo que está abierto en el chat activo, siempre a la vista.
//
// - `TasksPendingSummary`: línea de resumen de la `CollapsibleSection` del cockpit (colapsada por
//   defecto): «running: {m} · pending: {n}», con los pendientes en `--warning` (una confirmación
//   pendiente NUNCA es invisible, regla del 05.1 §3); sin nada abierto, «nothing open» en
//   `--ink-dim`.
// - `TasksPendingSection`: el contenido expandido — confirmaciones pendientes ordenadas por
//   caducidad, tareas abiertas y, al pie, la bandera `auto_resume_on_task_done` del chat
//   (`SmallSwitch`, DESACTIVADA por defecto: sin respuesta del REST cuenta como apagada, D-210).
//   Cada fila lleva `Ir a la tarjeta` (sólo icono, 32×32).
// - `TasksPendingStrip`: franja de 32 px del drawer «pending: {n} · running: {m}» + `Go`. La
//   bandera NO vive en el drawer.
//
// Presentacionales: reciben los mapas del store (`tasks`, `confirmations`) y el chat activo; no
// leen el store. El ajuste del chat se carga por promesa (nunca `setState` síncrono en un efecto).

import { useEffect, useState, type CSSProperties } from "react";
import { LocateFixed } from "lucide-react";
import { useT } from "@/lib/i18n";
import { Notice, labelStyle } from "@/components/phy/ui";
import { SmallSwitch } from "@/components/design-workflows/builder/bits/controls";
import { AutoModeToggle } from "@/components/agent/cockpit/AutoModeControls";
import {
  TERMINAL_TASK_STATUSES,
  getSessionSettings,
  putSessionSettings,
  shortTaskId,
  type TaskSnapshot,
} from "@/lib/agentTasks";
import {
  formatRemaining,
  refreshIntervalMs,
  remainingTone,
  type ConfirmationState,
  type RemainingTone,
} from "@/lib/pendingConfirmations";
import type { CardTarget } from "@/lib/attention";
import { taskStatusColor, taskStatusLabel } from "./TaskCard";

// ── Datos ────────────────────────────────────────────────────────────────────────────────

export interface OpenItems {
  /** Confirmaciones `pending`, de la que caduca antes a la que caduca después (sin fecha al final). */
  pending: ConfirmationState[];
  /** Tareas del chat activo que no están en un estado terminal (`running`, `waiting`). */
  running: TaskSnapshot[];
}

function epoch(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const v = Date.parse(iso);
  return Number.isFinite(v) ? v : null;
}

/** Lo abierto en el chat `sessionId`. Puro. */
export function openItems(
  tasks: Readonly<Record<string, TaskSnapshot>>,
  confirmations: Readonly<Record<string, ConfirmationState>>,
  sessionId: string | null,
): OpenItems {
  const pending = Object.values(confirmations)
    .filter((c) => c.status === "pending")
    .sort((a, b) => {
      const ea = epoch(a.expiresAt) ?? Number.POSITIVE_INFINITY;
      const eb = epoch(b.expiresAt) ?? Number.POSITIVE_INFINITY;
      return ea - eb;
    });
  const running = Object.values(tasks)
    .filter((t) => t.session_id === sessionId && !TERMINAL_TASK_STATUSES.has(t.status))
    .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
  return { pending, running };
}

/** Destino del `Ir` de la franja: la primera pendiente; si no hay, la primera tarea abierta. */
export function firstOpenTarget(items: OpenItems): CardTarget | null {
  if (items.pending[0]) return { confirmId: items.pending[0].id };
  if (items.running[0]) return { taskId: items.running[0].task_id };
  return null;
}

// ── Estilos ──────────────────────────────────────────────────────────────────────────────

const MONO_12: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  lineHeight: 1.5,
};

const TONE_COLOR: Record<RemainingTone, string> = {
  dim: "var(--ink-dim)",
  warn: "var(--warning)",
  err: "var(--error)",
};

const ICON_BUTTON: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: 32,
  height: 32,
  flexShrink: 0,
  borderRadius: "var(--radius-md)",
  background: "transparent",
  border: "1px solid rgba(255,255,255,0.10)",
  color: "var(--ink-muted)",
  cursor: "pointer",
};

const ROW: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  minWidth: 0,
};

const ELLIPSIS: CSSProperties = {
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

// ── Resumen colapsado ────────────────────────────────────────────────────────────────────

interface OpenProps {
  tasks: Readonly<Record<string, TaskSnapshot>>;
  confirmations: Readonly<Record<string, ConfirmationState>>;
  sessionId: string | null;
}

export function TasksPendingSummary({ tasks, confirmations, sessionId }: OpenProps) {
  const t = useT();
  const { pending, running } = openItems(tasks, confirmations, sessionId);
  const m = running.length;
  const n = pending.length;
  if (m === 0 && n === 0) {
    return <span style={{ color: "var(--ink-dim)" }}>{t("agent.tasks.summaryNone")}</span>;
  }
  return (
    <span title={t("agent.tasks.summary", { m, n })}>
      <span>{t("agent.tasks.summaryRunning", { m })}</span>
      {" · "}
      <span style={{ color: n > 0 ? "var(--warning)" : undefined }}>{t("agent.tasks.summaryPending", { n })}</span>
    </span>
  );
}

// ── Franja del drawer ────────────────────────────────────────────────────────────────────

export function TasksPendingStrip({
  tasks,
  confirmations,
  sessionId,
  onGo,
}: OpenProps & { onGo: (target: CardTarget) => void }) {
  const t = useT();
  const items = openItems(tasks, confirmations, sessionId);
  const target = firstOpenTarget(items);
  if (!target) return null;
  const m = items.running.length;
  const n = items.pending.length;
  return (
    <div
      aria-label={t("agent.tasks.drawerStrip", { n, m })}
      style={{
        ...MONO_12,
        display: "flex",
        alignItems: "center",
        gap: 8,
        height: 32,
        flexShrink: 0,
        padding: "0 16px",
        background: "var(--surface-2)",
        borderBottom: "1px solid rgba(255,255,255,0.06)",
        color: "var(--ink-muted)",
      }}
    >
      <span style={ELLIPSIS}>
        <span style={{ color: n > 0 ? "var(--warning)" : undefined }}>{t("agent.tasks.summaryPending", { n })}</span>
        {" · "}
        <span>{t("agent.tasks.summaryRunning", { m })}</span>
      </span>
      <span style={{ flex: 1 }} />
      <button
        type="button"
        className="hitl-focusable"
        onClick={() => onGo(target)}
        style={{
          ...MONO_12,
          padding: "0 8px",
          height: 24,
          borderRadius: "var(--radius-md)",
          background: "transparent",
          border: "1px solid rgba(255,255,255,0.10)",
          color: "var(--ink-muted)",
          cursor: "pointer",
        }}
      >{t("agent.tasks.drawerGo")}</button>
    </div>
  );
}

// ── Contenido expandido ──────────────────────────────────────────────────────────────────

/** Reloj local encadenado según la caducidad más próxima. Sin setState síncrono en el efecto. */
function useSectionClock(active: boolean, nextExpiryMs: number | null): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = () => {
      const n = Date.now();
      setNow(n);
      const left = nextExpiryMs === null ? Number.POSITIVE_INFINITY : nextExpiryMs - n;
      timer = setTimeout(tick, left > 0 && Number.isFinite(left) ? refreshIntervalMs(left) : 60_000);
    };
    timer = setTimeout(tick, 0);
    return () => {
      if (timer !== null) clearTimeout(timer);
    };
  }, [active, nextExpiryMs]);
  return now;
}

interface SettingsState {
  sid: string;
  value: boolean;
  error: boolean;
}

/** Bandera `auto_resume_on_task_done` del chat: GET al montar/cambiar de chat, PUT al alternar. */
function AutoResumeToggle({ sessionId }: { sessionId: string }) {
  const t = useT();
  const [loaded, setLoaded] = useState<SettingsState | null>(null);
  const [reload, setReload] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void getSessionSettings(sessionId).then((r) => {
      if (!alive) return;
      setLoaded({ sid: sessionId, value: r?.auto_resume_on_task_done === true, error: r === null });
    });
    return () => {
      alive = false;
    };
  }, [sessionId, reload]);

  // Sin respuesta (todavía, o por error) la bandera cuenta como DESACTIVADA (D-210).
  const current = loaded && loaded.sid === sessionId ? loaded : null;
  const checked = current?.value === true;

  const toggle = (next: boolean) => {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    void putSessionSettings(sessionId, { auto_resume_on_task_done: next }).then((r) => {
      setSaving(false);
      if ("error" in r) {
        setSaveError(r.error);
        return;
      }
      setLoaded({ sid: sessionId, value: r.auto_resume_on_task_done, error: false });
    });
  };

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        paddingTop: 12,
        borderTop: "1px solid rgba(255,255,255,0.06)",
      }}
    >
      <label style={{ display: "flex", alignItems: "flex-start", gap: 8, cursor: "pointer" }}>
        <span style={{ paddingTop: 2 }}>
          <SmallSwitch checked={checked} onChange={toggle} />
        </span>
        <span style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
          <span
            style={{
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "14px",
              lineHeight: 1.5,
              color: "var(--ink-primary)",
            }}
          >{t("agent.tasks.autoResume")}</span>
          <span
            style={{
              fontFamily: "var(--quasar-font-sans)",
              fontSize: "12px",
              lineHeight: 1.5,
              color: "var(--ink-dim)",
            }}
          >{t("agent.tasks.autoResumeHelp")}</span>
        </span>
      </label>
      {current?.error && (
        <Notice tone="err">
          <span style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span>{t("agent.tasks.settingsError")}</span>
            <button
              type="button"
              className="hitl-focusable"
              onClick={() => setReload((k) => k + 1)}
              style={{
                ...MONO_12,
                padding: "0 8px",
                borderRadius: "var(--radius-md)",
                background: "transparent",
                border: "1px solid rgba(255,255,255,0.10)",
                color: "var(--ink-muted)",
                cursor: "pointer",
              }}
            >{t("common.retry")}</button>
          </span>
        </Notice>
      )}
      {saveError && <Notice tone="err">{t("agent.tasks.actionFailed", { message: saveError })}</Notice>}
    </div>
  );
}

export interface TasksPendingSectionProps extends OpenProps {
  /** Reloj inyectado (epoch ms) para el harness; sin él, reloj local. */
  now?: number;
  /** `Ir a la tarjeta`: el llamador sabe en qué contenedor vive el stream. */
  onGoTo?: (target: CardTarget) => void;
}

export function TasksPendingSection({
  tasks,
  confirmations,
  sessionId,
  now,
  onGoTo,
}: TasksPendingSectionProps) {
  const t = useT();
  const { pending, running } = openItems(tasks, confirmations, sessionId);
  const nextExpiry = pending.length > 0 ? epoch(pending[0].expiresAt) : null;
  const localNow = useSectionClock(now === undefined && pending.length > 0, nextExpiry);
  const current = now ?? localNow;
  const goTo = t("agent.tasks.goTo");

  const goButton = (target: CardTarget) => (
    <button
      type="button"
      className="hitl-focusable"
      aria-label={goTo}
      title={goTo}
      onClick={() => onGoTo?.(target)}
      style={ICON_BUTTON}
    >
      <LocateFixed size={14} aria-hidden="true" />
    </button>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {pending.length === 0 && running.length === 0 ? (
        <p
          style={{
            margin: 0,
            padding: "48px 0",
            textAlign: "center",
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
            lineHeight: 1.5,
            color: "var(--ink-dim)",
          }}
        >
          {t("agent.tasks.empty")}
        </p>
      ) : (
        <>
          {pending.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={labelStyle}>{t("agent.tasks.pendingList")}</span>
              {pending.map((c) => {
                const exp = epoch(c.expiresAt);
                const left = current !== null && exp !== null ? exp - current : null;
                const tone: RemainingTone = left !== null ? remainingTone(left) : "dim";
                return (
                  <div key={c.id} style={ROW}>
                    <span style={{ ...MONO_12, ...ELLIPSIS, display: "flex", flexDirection: "column", flex: 1 }}>
                      <span style={{ ...ELLIPSIS, color: "var(--electric)" }} title={c.tool}>
                        {c.tool}
                      </span>
                      <span style={{ ...ELLIPSIS, color: "var(--ink-dim)" }}>
                        {t("agent.pending.from", { agent: c.agent })}
                        {left !== null && (
                          <>
                            {" · "}
                            <span style={{ color: TONE_COLOR[tone] }}>
                              {t("agent.pending.expiresIn", { time: formatRemaining(left) })}
                            </span>
                          </>
                        )}
                      </span>
                    </span>
                    {goButton({ confirmId: c.id })}
                  </div>
                );
              })}
            </div>
          )}
          {running.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={labelStyle}>{t("agent.tasks.openTasksList")}</span>
              {running.map((task) => (
                <div key={task.task_id} style={ROW}>
                  <span style={{ ...MONO_12, ...ELLIPSIS, display: "flex", alignItems: "center", gap: 8, flex: 1 }}>
                    <span
                      title={task.task_id}
                      style={{
                        color: "var(--electric)",
                        borderBottom: "1px dashed color-mix(in oklch, var(--electric) 45%, transparent)",
                        flexShrink: 0,
                      }}
                    >
                      {t("cards.cockpit.tasksPending.taskRow", { id: shortTaskId(task.task_id) })}
                    </span>
                    <span style={{ ...ELLIPSIS, color: "var(--ink-muted)" }}>{task.agent}</span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
                      <span
                        aria-hidden="true"
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: "9999px",
                          background: taskStatusColor(task.status),
                        }}
                      />
                      <span style={{ color: "var(--ink-dim)" }}>{taskStatusLabel(t, task.status)}</span>
                    </span>
                  </span>
                  {goButton({ taskId: task.task_id })}
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {sessionId && <AutoResumeToggle sessionId={sessionId} />}
      {sessionId && <AutoModeToggle sessionId={sessionId} />}
    </div>
  );
}

export default TasksPendingSection;
