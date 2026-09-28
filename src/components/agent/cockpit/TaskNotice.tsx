"use client";

// TaskNotice (11-15; 11-UI-SPEC §S6.3; D-184, D-210) — aviso de SISTEMA de fin de tarea (o de
// ciclo) en el chat: fila compacta sin cascarón, icono 14 + mono 12 `--ink-muted`.
//
// Dice qué pasa con el resultado: sin `auto_resume_on_task_done`, QUO lo recibe con el próximo
// mensaje del usuario (nunca se abre un turno solo, Pitfall 5); con la bandera, QUO lo retoma.
// La animación de entrada la pone el contenedor del stream (una sola capa de `fade-in-up`).

import { CheckCircle, CirclePause, CircleStop, TriangleAlert, XCircle } from "lucide-react";
import { useT } from "@/lib/i18n";
import { shortTaskId } from "@/lib/agentTasks";
import { taskStatusColor, taskStatusLabel } from "./TaskCard";

export interface TaskNoticeProps {
  taskId: string;
  agent: string;
  status: string;
  autoResume: boolean;
}

function StatusIcon({ status }: { status: string }) {
  const style = { color: taskStatusColor(status), flexShrink: 0 };
  switch (status) {
    case "completed":
      return <CheckCircle size={14} strokeWidth={1.5} style={style} />;
    case "failed":
      return <XCircle size={14} strokeWidth={1.5} style={style} />;
    case "cancelled":
      return <CircleStop size={14} strokeWidth={1.5} style={style} />;
    case "waiting":
      return <CirclePause size={14} strokeWidth={1.5} style={style} />;
    default:
      return <TriangleAlert size={14} strokeWidth={1.5} style={style} />;
  }
}

export function TaskNotice({ taskId, agent, status, autoResume }: TaskNoticeProps) {
  const t = useT();
  const vars = { id: shortTaskId(taskId), agent, status: taskStatusLabel(t, status) };
  return (
    <div
      role="status"
      title={taskId}
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 8,
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        lineHeight: 1.5,
        color: "var(--ink-muted)",
      }}
    >
      <span style={{ display: "inline-flex", paddingTop: 2 }}>
        <StatusIcon status={status} />
      </span>
      <span style={{ wordBreak: "break-word" }}>
        {autoResume ? t("agent.tasks.doneNoticeAuto", vars) : t("agent.tasks.doneNotice", vars)}
      </span>
    </div>
  );
}

export default TaskNotice;
