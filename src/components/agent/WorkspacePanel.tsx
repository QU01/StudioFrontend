"use client";

import { useState, type ReactNode } from "react";
import {
  Folder, Minimize2, Check, ArrowRight, Circle, X as XIcon, Clock,
  FileText, BarChart3, GitBranch, LayoutPanelTop, Cuboid, NotebookPen, Brain, Paperclip,
  ChevronDown, ChevronRight, Network,
} from "lucide-react";
import type { AgentTopology } from "@/lib/agent-api";
import type { TaskSnapshot } from "@/lib/agentTasks";
import type { CardTarget } from "@/lib/attention";
import type { StreamEntry, AgentStates } from "./AgentPage";
import { TERMINAL_RUN_STATUSES } from "@/stores/agentStream";
import { WorkspaceFiles } from "./cockpit/WorkspaceFiles";
import { TopologyGraph } from "./cockpit/TopologyGraph";
import { TasksPendingSection, TasksPendingSummary } from "./cockpit/TasksPendingSection";
import { agentColor, Diamond } from "./agentMeta";
import { useT, type Translate } from "@/lib/i18n";

// ── Panel de Workspace (rediseño 2026-09-29) ──────────────────────────────────────
// La tarjeta flotante de arriba a la derecha, al estilo del panel «Git tools» de ZCode:
// progreso del chat, artefactos, archivos del workspace, tareas y topología. Todo sale
// del stream y del store — el panel NO tiene datos propios que puedan contradecirlo.

const C = {
  card: "#121820",
  line: "#1A222C",
  border: "#1F2833",
  ink: "#E8EDF3",
  soft: "#C9D2DC",
  muted: "#9AA6B4",
  dim: "#7A8797",
  hi: "#161E28",
};

type Estado = "done" | "running" | "awaiting" | "error" | "idle";

interface Hito {
  id: string;
  label: string;
  estado: Estado;
  agent?: string;
}

/** Tools cuyo resultado es un artefacto: clave de su etiqueta (`shell.workspace.*`) e icono. */
const TOOL_ARTEFACTO: Record<string, { key: string; icon: ReactNode }> = {
  compile_spec: { key: "artifactSpec", icon: <FileText size={14} /> },
  propose_domain_model: { key: "artifactDomainModel", icon: <FileText size={14} /> },
  create_visualization: { key: "artifactChart", icon: <BarChart3 size={14} /> },
  run_pipeline_graph: { key: "artifactPipeline", icon: <GitBranch size={14} /> },
  propose_dashboard_widget: { key: "artifactWidget", icon: <LayoutPanelTop size={14} /> },
  propose_dashboard: { key: "artifactDashboard", icon: <LayoutPanelTop size={14} /> },
  generate_geometry: { key: "artifactGeometry", icon: <Cuboid size={14} /> },
  cad_generator_run: { key: "artifactCad", icon: <Cuboid size={14} /> },
  cad_from_run: { key: "artifactCad", icon: <Cuboid size={14} /> },
  cad_draft_publish: { key: "artifactCadPublished", icon: <Cuboid size={14} /> },
  mesh_cfd: { key: "artifactMesh", icon: <Cuboid size={14} /> },
  mesh_fem: { key: "artifactMesh", icon: <Cuboid size={14} /> },
  fem_solve: { key: "artifactFemRun", icon: <Cuboid size={14} /> },
  generate_report: { key: "artifactReport", icon: <FileText size={14} /> },
  make_report: { key: "artifactReport", icon: <FileText size={14} /> },
  train_ml_model: { key: "artifactModel", icon: <Brain size={14} /> },
  train_neural_network: { key: "artifactNeural", icon: <Brain size={14} /> },
  save_research_note: { key: "artifactNote", icon: <NotebookPen size={14} /> },
};

function estadoConfirmacion(s: string): Estado {
  if (s === "pending") return "awaiting";
  if (s === "approved" || s === "confirmed") return "done";
  if (s === "rejected") return "error";
  return "idle";
}

function estadoTarea(s: TaskSnapshot["status"] | undefined): Estado {
  if (!s) return "idle";
  if (s === "running") return "running";
  if (s === "waiting") return "awaiting";
  if (s === "completed") return "done";
  if (s === "failed" || s === "budget_exhausted" || s === "interrupted") return "error";
  return "idle";
}

/** Hitos del chat en orden de llegada: plan, confirmaciones, tareas, corridas, veredictos. */
export function hitosDelChat(entries: StreamEntry[], tasks: Record<string, TaskSnapshot>, t: Translate): Hito[] {
  const out: Hito[] = [];
  for (const e of entries) {
    switch (e.kind) {
      case "plan_confirm":
        out.push({ id: e.id, label: t("shell.workspace.designPlan"), estado: estadoConfirmacion(e.status), agent: "quo" });
        break;
      case "hitl":
        out.push({ id: e.id, label: t("shell.workspace.confirmTool", { tool: e.tool }), estado: estadoConfirmacion(e.status) });
        break;
      case "task": {
        const tarea = tasks[e.taskId];
        out.push({
          id: e.id,
          label: tarea?.brief ? tarea.brief : t("shell.workspace.delegatedTask"),
          estado: estadoTarea(tarea?.status),
          agent: tarea?.agent,
        });
        break;
      }
      case "run_progress":
        out.push({
          id: e.id,
          label: t("shell.workspace.run", { id: e.runId }),
          estado: TERMINAL_RUN_STATUSES.has(e.status)
            ? e.status === "done"
              ? "done"
              : e.status === "failed"
                ? "error"
                : "idle"
            : "running",
        });
        break;
      case "verdict":
        out.push({
          id: e.id,
          label: e.verdict.approved ? t("shell.workspace.verdictOk") : t("shell.workspace.verdictKo"),
          estado: e.verdict.approved ? "done" : "error",
          agent: "verification_agent",
        });
        break;
      case "documents_request":
        out.push({
          id: e.id,
          label: t("shell.workspace.documentsRequested"),
          estado: e.request.status === "complete" ? "done" : "awaiting",
          agent: e.request.agent,
        });
        break;
      default:
        break;
    }
  }
  return out;
}

function IconoEstado({ estado }: { estado: Estado }) {
  const s = { flexShrink: 0 } as const;
  if (estado === "done") return <Check size={13} strokeWidth={2.4} style={{ ...s, color: "var(--success)" }} />;
  if (estado === "running") return <ArrowRight size={13} strokeWidth={2.2} className="animate-quo-pulse" style={{ ...s, color: "var(--electric)" }} />;
  if (estado === "awaiting") return <Clock size={13} strokeWidth={2.2} style={{ ...s, color: "var(--warning)" }} />;
  if (estado === "error") return <XIcon size={13} strokeWidth={2.4} style={{ ...s, color: "var(--error)" }} />;
  return <Circle size={12} strokeWidth={2} style={{ ...s, color: "#5E6A78" }} />;
}

function Seccion({
  titulo,
  meta,
  children,
  plegable = false,
  abiertaInicial = true,
  resumen,
  borde = true,
}: {
  titulo: string;
  meta?: ReactNode;
  children: ReactNode;
  plegable?: boolean;
  abiertaInicial?: boolean;
  resumen?: ReactNode;
  borde?: boolean;
}) {
  const [abierta, setAbierta] = useState(abiertaInicial);
  const cabecera = (
    <>
      {plegable && (abierta ? <ChevronDown size={12} /> : <ChevronRight size={12} />)}
      <span>{titulo}</span>
      {!abierta && resumen ? (
        <span style={{ marginLeft: "auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{resumen}</span>
      ) : (
        meta != null && (
          <span style={{ marginLeft: "auto", fontFamily: "var(--quasar-font-mono)", fontSize: 11, color: C.soft }}>{meta}</span>
        )
      )}
    </>
  );
  const estiloCabecera: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: 6,
    width: "100%",
    padding: "0 6px 6px",
    fontSize: 12,
    color: C.dim,
    fontFamily: "var(--quasar-font-sans)",
    background: "transparent",
    border: "none",
    textAlign: "left",
  };
  return (
    <section style={{ display: "flex", flexDirection: "column", padding: "10px 8px 8px", borderBottom: borde ? `1px solid ${C.line}` : "none" }}>
      {plegable ? (
        <button
          type="button"
          onClick={() => setAbierta((v) => !v)}
          aria-expanded={abierta}
          className="hitl-focusable"
          style={{ ...estiloCabecera, cursor: "pointer" }}
        >
          {cabecera}
        </button>
      ) : (
        <div style={estiloCabecera}>{cabecera}</div>
      )}
      {(!plegable || abierta) && children}
    </section>
  );
}

function Fila({
  icon,
  label,
  meta,
  onClick,
  resaltada = false,
  apagada = false,
}: {
  icon: ReactNode;
  label: string;
  meta?: ReactNode;
  onClick?: () => void;
  resaltada?: boolean;
  apagada?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      className="quo-chip-btn hitl-focusable"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 9,
        minHeight: 28,
        padding: "0 6px",
        borderRadius: 6,
        background: resaltada ? C.hi : "transparent",
        border: "none",
        color: apagada ? C.muted : C.ink,
        fontFamily: "var(--quasar-font-sans)",
        fontSize: 12.5,
        cursor: onClick ? "pointer" : "default",
        textAlign: "left",
        width: "100%",
      }}
    >
      {icon}
      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
      {meta}
    </button>
  );
}

export interface WorkspacePanelProps {
  entries: StreamEntry[];
  tasks: Record<string, TaskSnapshot>;
  confirmations: Parameters<typeof TasksPendingSection>[0]["confirmations"];
  sessionId: string | null;
  topology: AgentTopology | null;
  agentStates: AgentStates;
  isResearch: boolean;
  onGoToEntry: (entryId: string) => void;
  onGoToCard: (target: CardTarget) => void;
  onClose: () => void;
}

export function WorkspacePanel({
  entries,
  tasks,
  confirmations,
  sessionId,
  topology,
  agentStates,
  isResearch,
  onGoToEntry,
  onGoToCard,
  onClose,
}: WorkspacePanelProps) {
  const t = useT();
  const hitos = hitosDelChat(entries, tasks, t);
  const hechos = hitos.filter((h) => h.estado === "done").length;
  const visibles = hitos.slice(-6);

  const artefactos: Array<{ id: string; label: string; icon: ReactNode; meta: string; agent?: string }> = [];
  for (const e of entries) {
    if (e.kind === "tool" && e.status === "done" && TOOL_ARTEFACTO[e.tool]) {
      const a = TOOL_ARTEFACTO[e.tool];
      artefactos.push({ id: e.id, label: t(`shell.workspace.${a.key}`), icon: a.icon, meta: e.tool, agent: e.agent });
    } else if (e.kind === "text" && e.attachments?.length) {
      for (const at of e.attachments) {
        artefactos.push({ id: e.id, label: at.filename, icon: <Paperclip size={14} />, meta: t("shell.workspace.attachment") });
      }
    }
  }

  return (
    <div
      className="animate-fade-in-up"
      style={{
        display: "flex",
        flexDirection: "column",
        maxHeight: "100%",
        minHeight: 0,
        background: C.card,
        border: `1px solid ${C.border}`,
        borderRadius: 14,
        boxShadow: "0 12px 34px rgba(0,0,0,0.28)",
        overflow: "hidden",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, height: 44, padding: "0 8px 0 14px", borderBottom: `1px solid ${C.line}`, flexShrink: 0 }}>
        <Folder size={15} style={{ color: C.muted }} />
        <span style={{ fontSize: 13, fontWeight: 600, color: C.ink }}>{t("shell.workspace.title")}</span>
        <span
          title={isResearch ? t("shell.agentView.modeResearchTitle") : t("shell.agentView.modeProdTitle")}
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: 10.5,
            color: isResearch ? "var(--warning)" : C.muted,
            border: `1px solid ${isResearch ? "color-mix(in oklch, var(--warning) 50%, transparent)" : "#2A3441"}`,
            borderRadius: 5,
            padding: "1px 6px",
          }}
        >
          {isResearch ? "research" : "prod"}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("shell.workspace.hide")}
          title={t("shell.workspace.hideTitle")}
          className="quo-chip-btn hitl-focusable"
          style={{ marginLeft: "auto", width: 28, height: 28, display: "flex", alignItems: "center", justifyContent: "center", background: "transparent", border: "none", borderRadius: 6, color: C.dim, cursor: "pointer", padding: 0 }}
        >
          <Minimize2 size={14} />
        </button>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
        <Seccion titulo={t("shell.workspace.progress")} meta={hitos.length ? `${hechos}/${hitos.length}` : undefined}>
          {hitos.length > 0 && (
            <div style={{ height: 3, borderRadius: 2, background: "#1E2631", margin: "0 6px 8px", display: "flex" }}>
              <span style={{ width: `${(hechos / hitos.length) * 100}%`, height: 3, borderRadius: 2, background: "var(--electric)", transition: "width 0.3s ease" }} />
            </div>
          )}
          {visibles.length === 0 ? (
            <p style={{ margin: 0, padding: "0 6px 2px", fontSize: 12, lineHeight: 1.5, color: C.dim }}>
              {t("shell.workspace.progressEmpty")}
            </p>
          ) : (
            visibles.map((h) => (
              <Fila
                key={h.id}
                icon={<IconoEstado estado={h.estado} />}
                label={h.label}
                resaltada={h.estado === "running" || h.estado === "awaiting"}
                apagada={h.estado === "done" || h.estado === "idle"}
                meta={h.agent ? <Diamond color={agentColor(h.agent)} size={6} /> : undefined}
                onClick={() => onGoToEntry(h.id)}
              />
            ))
          )}
        </Seccion>

        <Seccion titulo={t("shell.workspace.artifacts")} meta={artefactos.length || undefined}>
          {artefactos.length === 0 ? (
            <p style={{ margin: 0, padding: "0 6px 2px", fontSize: 12, lineHeight: 1.5, color: C.dim }}>
              {t("shell.workspace.artifactsEmpty")}
            </p>
          ) : (
            artefactos.slice(-8).map((a, i) => (
              <Fila
                key={`${a.id}-${i}`}
                icon={<span style={{ display: "flex", color: a.agent ? agentColor(a.agent) : C.muted }}>{a.icon}</span>}
                label={a.label}
                meta={<span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: 10.5, color: C.dim, flexShrink: 0 }}>{a.meta}</span>}
                onClick={() => onGoToEntry(a.id)}
              />
            ))
          )}
        </Seccion>

        <Seccion titulo={t("shell.workspace.files")} plegable>
          <div style={{ padding: "0 6px" }}>
            <WorkspaceFiles />
          </div>
        </Seccion>

        <Seccion
          titulo={t("shell.workspace.tasks")}
          plegable
          abiertaInicial={false}
          resumen={<TasksPendingSummary tasks={tasks} confirmations={confirmations} sessionId={sessionId} />}
        >
          <div style={{ padding: "0 6px" }}>
            <TasksPendingSection tasks={tasks} confirmations={confirmations} sessionId={sessionId} onGoTo={onGoToCard} />
          </div>
        </Seccion>

        <Seccion
          titulo={t("shell.workspace.topology")}
          plegable
          abiertaInicial={false}
          borde={false}
          resumen={
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Network size={12} />
              {t("shell.workspace.topologySummary", { n: topology?.agents.length ?? 4 })}
            </span>
          }
        >
          <div style={{ padding: "0 2px" }}>
            <TopologyGraph agentStates={agentStates} topology={topology} />
          </div>
        </Seccion>
      </div>
    </div>
  );
}
