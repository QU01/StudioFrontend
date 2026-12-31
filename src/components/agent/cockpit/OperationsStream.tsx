"use client";

import { memo, useState } from "react";
import { ChevronDown, ChevronRight, Loader2, CheckCircle, XCircle, ArrowRight, X, PlugZap } from "lucide-react";
import type { StreamEntry } from "../AgentPage";
import type { AttachmentRef, AgentVerdict } from "@/lib/agent-api";
// La MISMA lista de estados terminales que usa el reductor del store: con la
// condición copiada a mano aquí, un estado nuevo del backend dejaría la entrada
// "en curso" para siempre en el stream y terminada en el mini-panel.
import { TERMINAL_RUN_STATUSES, toolOutcome, useAgentStream } from "@/stores/agentStream";
import { AgentMarkdown } from "../AgentMarkdown";
import { VisualizationArtifact, parseVisualizationSpec } from "../VisualizationArtifact";
import { PipelineArtifact, parsePipelineArtifact } from "../PipelineArtifact";
import { AttachmentTypeIcon } from "../AttachmentBar";
import { PlanConfirmCard } from "./PlanConfirmCard";
import { VerdictCard } from "./VerdictCard";
import { HitlCard } from "./HitlCard";
import { PIPELINE_SAVE_TOOL, PipelineSaveConflictNotice } from "./PipelineSaveHitlContent";
import { PendingConfirmCard } from "./PendingConfirmCard";
import { TaskCard } from "./TaskCard";
import { TaskNotice } from "./TaskNotice";
import { RequestDocsCard } from "./RequestDocsCard";
import { useStickToBottom } from "@/lib/useStickToBottom";
import { Badge } from "@/components/phy/ui";
import { useT, type Translate } from "@/lib/i18n";
import { SpecArtifact, parsearSpecResult } from "./SpecArtifact";
import { DashboardArtifact, parseDashboardArtifact } from "../DashboardArtifact";
import { parsearResultado } from "./StructuredValue";
import { AgentTag, Diamond, agentMeta, isUserAgent } from "../agentMeta";
import { MeshRunChip, meshRunIdFrom } from "@/components/cad/mesh/MeshRunChip";
import { CfdNativeRunChip, nativeRunIdFrom } from "@/components/cad/cfd/CfdNativeRunChip";
import { humanizeToolName, isFlatInput, summarizeToolInput, toolVisual } from "./toolVisuals";
import { CadPreviewArtifact, StepRunArtifact, parseCadPreview, parseStepRun } from "./ToolArtifacts";
import { shortTaskId, type TaskSnapshot } from "@/lib/agentTasks";
import type { ConfirmationState } from "@/lib/pendingConfirmations";
import type { DocumentRequest } from "@/lib/documentRequests";

// Copy humano para transfers (sin jerga ADK en texto visible — UI-SPEC).
function transferCopy(from: string, to: string, t: Translate): string {
  return t("shell.stream.delegated", { from: agentMeta(from, t).label, to: agentMeta(to, t).label });
}

function ts(t: number): string {
  const d = new Date(t);
  return d.toLocaleTimeString("es", { hour12: false });
}

// Rediseño 2026-09-29: cada agente con su diamante y su color (agentMeta); el nombre
// siempre acompaña al color (E8). El id técnico queda en el title para auditoría.
function AgentLabel({ agent }: { agent: string }) {
  return (
    <span title={agent}>
      <AgentTag agent={agent} />
    </span>
  );
}

/**
 * JSON legible para los paneles de auditoría.
 *
 * Los args de una tool traen a menudo un JSON ya SERIALIZADO dentro de un string
 * (`plan_json`, `objectives_json`, `thetas_json`): volcarlos con un solo `JSON.stringify`
 * dejaba una línea de miles de caracteres con `\"` escapados —el plan de diseño entero
 * ilegible en el sitio donde se audita qué se le pasó a la tool—. Aquí ese string se
 * re-parsea para que se indente como lo que es. Lo que no sea JSON se deja intacto.
 */
function formatearJson(valor: unknown): string {
  const normalizar = (v: unknown): unknown => {
    if (typeof v === "string") {
      const t = v.trim();
      if (t.startsWith("{") || t.startsWith("[")) {
        try {
          return JSON.parse(t);
        } catch {
          return v;
        }
      }
      return v;
    }
    if (Array.isArray(v)) return v.map(normalizar);
    if (v && typeof v === "object") {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, normalizar(x)]));
    }
    return v;
  };
  try {
    return JSON.stringify(normalizar(valor), null, 2);
  } catch {
    return String(valor);
  }
}

// ── Fila de tool-call: dot de estado, tool mono electric, agente, timestamp;
// args/resultado colapsados por defecto (auditoría visible sin ruido — D-87). ──
export function ToolEntry({ entry }: { entry: Extract<StreamEntry, { kind: "tool" }> }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // `create_visualization` devuelve el spec Plotly como texto (VISUALIZATION_SPEC:{...}).
  // Volcarlo en el <pre> del resultado enseñaba kilobytes de base64 en vez del gráfico:
  // el artefacto de esa tool ES la figura, así que se pinta como figura.
  const vizSpec = parseVisualizationSpec(entry.output);
  // El pipeline que QUO crea o abre se pinta como artefacto a partir del RESULTADO de la tool con
  // éxito de dominio (su doc_id), nunca de sus argumentos ni del estado «done» del transporte.
  const pipelineArtifact =
    entry.status === "done"
      ? parsePipelineArtifact(
          entry.tool,
          entry.input,
          entry.output,
          entry.outcome ?? toolOutcome(entry.tool, entry.output, false),
        )
      : null;
  // `compile_spec`/`propose_domain_model` devuelven el spec candidato INERTE que el humano
  // tiene que leer antes de confirmar nada. Volcado en el <pre> era una línea de miles de
  // caracteres: se pinta como artefacto, igual que el gráfico y el pipeline.
  const specResult = entry.status === "done" ? parsearSpecResult(entry.tool, entry.output) : null;
  // 260913-dqw: `propose_dashboard_widget`/`propose_dashboard` devuelven un widget o un
  // dashboard INERTE — se pinta con vista previa viva y el botón que lo aplica (el humano
  // decide, como con el pipeline).
  const dashboardArtifact = entry.status === "done" ? parseDashboardArtifact(entry.tool, entry.output) : null;
  // Mallado CFD: la corrida que lanzó o consultó QUO, con su estado real y «Abrir en CAD».
  const nativeRunId = entry.status === "done" ? nativeRunIdFrom(entry.tool, entry.output) : null;
  const meshRunId = entry.status === "done" ? meshRunIdFrom(entry.tool, entry.output) : null;
  // CAD: la miniatura del preview (con visor 3D a demanda) y el STEP de una corrida en un visor
  // Three.js dentro del chat — el resultado se VE, no se lee en JSON.
  const cadPreview = entry.status === "done" ? parseCadPreview(entry.tool, entry.output) : null;
  const stepRun = entry.status === "done" ? parseStepRun(entry.tool, entry.output) : null;
  const visual = toolVisual(entry.tool);
  const etiqueta = humanizeToolName(entry.tool);
  const resumen = summarizeToolInput(entry.tool, entry.input);
  const fallida = entry.status === "error" || entry.outcome === "failed" || entry.outcome === "rejected";
  const IconoFamilia = visual.Icon;
  // El resto de resultados estructurados (JSON) se indentan en el panel de auditoría en
  // vez de salir en una sola línea.
  const resultadoJson = entry.output ? parsearResultado(entry.output) : null;
  // Una tool "en curso" con el socket caído NO está en curso: nadie sabe si sigue viva al
  // otro lado. El spinner decía lo contrario y era el modo de fallo que más confundía —
  // una `confirm_design_plan` esperando una decisión que ya no puede llegar se veía
  // exactamente igual que una que está trabajando. Sin dato, no se finge progreso (RQ-G-3).
  const conectado = useAgentStream((s) => s.connected);
  const interrumpida = entry.status === "running" && !conectado;
  const dot = interrumpida ? (
    <PlugZap size={13} style={{ color: "var(--warning)" }} />
  ) : entry.status === "running" ? (
    <Loader2 size={13} className="animate-spin" style={{ color: "var(--electric)" }} />
  ) : fallida ? (
    <XCircle size={13} style={{ color: entry.outcome === "rejected" ? "var(--warning)" : "var(--error)" }} />
  ) : (
    <CheckCircle size={13} style={{ color: "var(--success)" }} />
  );

  const hasDetail = Object.keys(entry.input).length > 0 || Boolean(entry.output);
  const enCurso = entry.status === "running" && !interrumpida;

  return (
    <div
      style={{
        // Rediseño 2026-09-29: la tool call es una LÍNEA (estilo ZCode); sólo al
        // desplegarla, o mientras corre, gana la tarjeta de auditoría.
        padding: open || enCurso ? "8px 12px 10px" : "2px 0",
        margin: open || enCurso ? "0 0 0 -12px" : 0,
        borderRadius: 10,
        background: open || enCurso ? "#11171F" : "transparent",
        border: `1px solid ${open || enCurso ? "#1A222C" : "transparent"}`,
      }}
    >
      {/* E8 — foco visible: este colapsable de auditoría (args/resultado de la tool)
          se navega con teclado como cualquier otro y no tenía el anillo de la casa. */}
      <button
        onClick={() => hasDetail && setOpen((v) => !v)}
        aria-expanded={open}
        className="hitl-focusable"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          width: "100%",
          textAlign: "left",
          background: "transparent",
          border: "none",
          cursor: hasDetail ? "pointer" : "default",
          padding: 0,
        }}
      >
        {dot}
        {/* Familia de la tool: icono en pastilla teñida con su color (CAD, CFD, FEM, red…). */}
        <span
          aria-hidden="true"
          style={{
            width: 22,
            height: 22,
            flexShrink: 0,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 6,
            background: `color-mix(in oklch, ${visual.color} 16%, transparent)`,
            border: `1px solid color-mix(in oklch, ${visual.color} 30%, transparent)`,
          }}
        >
          <IconoFamilia size={13} strokeWidth={2} style={{ color: visual.color }} />
        </span>
        {/* Nombre legible + id técnico (mono, atenuado: es lo que se audita). */}
        <span
          title={entry.tool}
          style={{
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "13px",
            fontWeight: 500,
            color: fallida ? "var(--ink-muted)" : "var(--ink-primary)",
            whiteSpace: "nowrap",
          }}
        >
          {etiqueta}
        </span>
        {resumen && (
          <span
            title={resumen}
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "11.5px",
              color: "var(--ink-dim)",
              minWidth: 0,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {resumen}
          </span>
        )}
        <AgentLabel agent={entry.agent} />
        {entry.taskId && (
          <span
            title={entry.taskId}
            style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "10.5px", color: "var(--ink-dim)", whiteSpace: "nowrap" }}
          >
            ↳ {shortTaskId(entry.taskId)}
          </span>
        )}
        {/* S9.3 (11-34 · D-203): el MODELO sólo vio el preview de esta salida; la de aquí es la
            íntegra. Nada más cambia en la fila, y el payload de una tarjeta de confirmación
            nunca se recorta (D-115). */}
        {entry.truncated && (
          <span title={t("agent.output.truncatedHelp", { handle: entry.resultHandle ?? "—" })}>
            <Badge tone="dim">{t("agent.output.truncated")}</Badge>
          </span>
        )}
        {interrumpida && (
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "11px",
              lineHeight: 1.5,
              color: "var(--warning)",
            }}
          >
            {t("cards.stream.connectionLost")}
          </span>
        )}
        <span style={{ flex: 1 }} />
        {enCurso && (
          <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "12px", color: "var(--electric-bright)" }}>{t("shell.stream.running")}</span>
        )}
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "11px", color: "var(--ink-dim)" }}>{ts(entry.ts)}</span>
        {hasDetail &&
          (open ? <ChevronDown size={12} style={{ color: "var(--ink-dim)" }} /> : <ChevronRight size={12} style={{ color: "var(--ink-dim)" }} />)}
      </button>
      {enCurso && (
        <div style={{ height: 2, borderRadius: 2, background: "#1E2631", overflow: "hidden", margin: "8px 0 0 21px" }}>
          <div className="animate-quo-bar" style={{ width: "30%", height: 2, background: "var(--electric)" }} />
        </div>
      )}

      {open && hasDetail && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
          {Object.keys(entry.input).length > 0 && (
            <div>
              <div style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--ink-dim)", marginBottom: 4 }}>
                {t("cards.stream.argsLabel")}
              </div>
              {isFlatInput(entry.input) ? (
                // Argumentos planos: tabla clave/valor, más fácil de auditar que un JSON.
                <dl
                  style={{
                    margin: 0,
                    padding: "8px 12px",
                    borderRadius: "var(--radius-sm)",
                    background: "var(--surface-3)",
                    display: "grid",
                    gridTemplateColumns: "max-content 1fr",
                    columnGap: 14,
                    rowGap: 4,
                    fontFamily: "var(--quasar-font-mono)",
                    fontSize: "12px",
                  }}
                >
                  {Object.entries(entry.input).map(([k, v]) => (
                    <div key={k} style={{ display: "contents" }}>
                      <dt style={{ color: "var(--ink-dim)" }}>{k}</dt>
                      <dd style={{ margin: 0, color: "var(--ink-muted)", wordBreak: "break-word" }}>
                        {v === null ? "null" : String(v)}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <pre
                  style={{
                    margin: 0,
                    padding: "8px 12px",
                    borderRadius: "var(--radius-sm)",
                    background: "var(--surface-3)",
                    fontFamily: "var(--quasar-font-mono)",
                    fontSize: "12px",
                    color: "var(--ink-muted)",
                    whiteSpace: "pre-wrap",
                    wordBreak: "break-word",
                    overflowX: "auto",
                    maxHeight: 360,
                  }}
                >
                  {formatearJson(entry.input)}
                </pre>
              )}
            </div>
          )}
          {entry.output && (
            <div>
              <div style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--ink-dim)", marginBottom: 4 }}>
                {t("cards.stream.resultLabel")}
              </div>
              <pre
                style={{
                  margin: 0,
                  padding: "8px 12px",
                  borderRadius: "var(--radius-sm)",
                  background: "var(--surface-3)",
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "12px",
                  color: "var(--ink-muted)",
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                  overflowX: "auto",
                }}
              >
                {vizSpec
                  ? t("cards.stream.chartRenderedBelow")
                  : resultadoJson
                    ? formatearJson(resultadoJson)
                    : entry.output}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* Gráfico, pipeline y spec van FUERA del colapsable: son el resultado que el
          ingeniero pidió ver, no un detalle de auditoría que haya que desplegar. */}
      {vizSpec && <VisualizationArtifact spec={vizSpec} />}
      {pipelineArtifact && <PipelineArtifact {...pipelineArtifact} />}
      {/* Guardado de QUO aprobado pero ganado por otra versión: se dice, no se guardó nada (D-221). */}
      {entry.tool === PIPELINE_SAVE_TOOL && entry.status === "done" ? (
        <PipelineSaveConflictNotice output={entry.output} />
      ) : null}
      {specResult && <SpecArtifact result={specResult} />}
      {dashboardArtifact && <DashboardArtifact data={dashboardArtifact} />}
      {meshRunId && <MeshRunChip runId={meshRunId} />}
      {nativeRunId && <CfdNativeRunChip runId={nativeRunId} />}
      {cadPreview && <CadPreviewArtifact data={cadPreview} />}
      {stepRun && <StepRunArtifact refRun={stepRun} />}
    </div>
  );
}

// ── Adjuntos ENVIADOS: sólo lectura, con su id citable (D-118) ──────────────────
// El adjunto que viajó con el turno NO es un fichero anónimo: es un artefacto con id
// propio. Mostrarlo aquí con `attachment:{id}` es lo que permite al ingeniero seguir
// la cita cuando el agente la reproduzca más abajo en el mismo stream.
//
// Seguridad: `filename` viene del usuario y el `id` lo reproduce el agente — los dos
// son dato NO confiable. Se pintan como texto React escapado, jamás como markdown ni
// HTML (T-05.1-11).
function SentAttachments({ attachments }: { attachments: AttachmentRef[] }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
      {attachments.map((a) => (
        <span
          key={a.id}
          title={`${a.filename} · attachment:${a.id}`}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            padding: "4px 8px",
            borderRadius: "var(--radius-md)",
            background: "var(--surface-3)",
            border: "1px solid rgba(255,255,255,0.06)",
          }}
        >
          <AttachmentTypeIcon mime={a.mime} color="var(--ink-muted)" />
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              lineHeight: 1.5,
              color: "var(--ink-primary)",
              maxWidth: "20ch",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {a.filename}
          </span>
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "11px",
              lineHeight: 1.5,
              color: "var(--ink-dim)",
              flexShrink: 0,
            }}
          >
            attachment:{a.id}
          </span>
        </span>
      ))}
    </div>
  );
}

// ── Badge de modelo por turno (D-125, UI-SPEC §8) ───────────────────────────────
// Un hilo con turnos de modelos distintos se distingue de un vistazo: cada turno dice
// con qué se generó, desde la MISMA fuente que audita cada tool call (05.1-10).
//
// Mono 11 --ink-dim: es la excepción de 11px que el contrato tipográfico admite para
// badges de METADATOS (E2), no un tamaño nuevo.
//
// Sin `model_id` NO se renderiza NADA — ni placeholder ni "desconocido". Y no es un
// caso de borde: el historial no lleva el campo a propósito (colgarle el modelo activo
// AHORA a un turno de la semana pasada sería atribución falsa, justo donde el ingeniero
// va a averiguar de dónde salió un número), así que TODO chat reabierto cae por aquí.
// RQ-G-3: sin dato, sin badge.
function ModelBadge({ modelId }: { modelId?: string }) {
  const t = useT();
  if (!modelId) return null;
  return (
    <span
      title={t("cards.stream.generatedWith", { model: modelId })}
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "11px",
        lineHeight: 1.5,
        color: "var(--ink-dim)",
        maxWidth: "24ch",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
      }}
    >
      {modelId}
    </span>
  );
}

function TextEntry({ entry }: { entry: Extract<StreamEntry, { kind: "text" }> }) {
  // Rediseño 2026-09-29: el turno del usuario va en burbuja a la derecha (ZCode/Codex).
  // Texto React escapado, nunca markdown: es lo que el usuario escribió, tal cual.
  if (isUserAgent(entry.agent)) {
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 8, marginLeft: "auto", maxWidth: "78%" }}>
        {entry.attachments && entry.attachments.length > 0 && <SentAttachments attachments={entry.attachments} />}
        <div
          style={{
            padding: "10px 14px",
            borderRadius: 12,
            background: "#1A212B",
            color: "var(--ink-primary)",
            wordBreak: "break-word",
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
            lineHeight: 1.6,
            whiteSpace: "pre-wrap",
          }}
        >
          {entry.content}
        </div>
      </div>
    );
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {/* El badge acompaña al AgentLabel: quién habló y con qué se generó, juntos. */}
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, minWidth: 0 }}>
        <AgentLabel agent={entry.agent} />
        <ModelBadge modelId={entry.modelId} />
      </div>
      {entry.attachments && entry.attachments.length > 0 && (
        <SentAttachments attachments={entry.attachments} />
      )}
      {/* Markdown renderizado (tablas, listas, código) en vez del texto plano con
          asteriscos de 04-06. Sin scroll interno: el texto fluye en el timeline, y
          el fondo lo pone el stream (--surface-1) — AgentMarkdown no fija el suyo.
          Contenido no confiado: react-markdown escapa por defecto y el componente
          no habilita HTML crudo — nunca dangerouslySetInnerHTML (T-04-06-01). */}
      <div style={{ wordBreak: "break-word" }}>
        <AgentMarkdown>{entry.content}</AgentMarkdown>
      </div>
    </div>
  );
}

// ── Razonamiento del modelo (thought parts, 05.1) ───────────────────────────────
// Sección PLEGABLE (colapsada por defecto) y atenuada — subordinada a la respuesta.
// Va como entrada SEPARADA, nunca concatenada al texto (04-10: mezclarlo rompía el
// markdown). Se pinta como texto crudo (pre-wrap, mono, --ink-muted): el razonamiento
// no es markdown limpio, y mostrarlo tal cual es honesto ("esto es lo que pensó").
function ThinkingEntry({ entry }: { entry: Extract<StreamEntry, { kind: "thinking" }> }) {
  const t = useT();
  const meta = agentMeta(entry.agent, t);
  return (
    <details style={{ opacity: 0.9 }}>
      <summary
        style={{
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          gap: 8,
          fontFamily: "var(--quasar-font-sans)",
          fontSize: "12.5px",
          color: "#7A8797",
          listStyle: "none",
        }}
      >
        <Diamond color="#7A8797" size={8} outline />
        <span style={{ color: meta.ink, fontWeight: 500 }}>{meta.label}</span>
        {t("shell.stream.thought")}
      </summary>
      <div
        style={{
          marginTop: 6,
          paddingLeft: 10,
          borderLeft: "2px solid color-mix(in oklch, var(--ink-muted) 30%, transparent)",
          whiteSpace: "pre-wrap",
          wordBreak: "break-word",
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "12px",
          lineHeight: 1.55,
          color: "var(--ink-muted)",
        }}
      >
        {entry.content}
      </div>
    </details>
  );
}

// ── Citación de corrida: `run {id}` como enlace mono electric ───────────────────
// MISMOS valores que el tratamiento de cita que ya usa el cockpit (VerdictCard:128,
// RejectionBlock:81, HitlCard:254) y que `ArtifactCitation` (AgentMarkdown, D-118):
// mono 12 + --electric + borde inferior punteado. Mismo look, ninguno nuevo.
//
// El plan manda «reusar el renderizador de citación existente». Para `attachment:{id}`
// existe (`ArtifactCitation`); para `run {id}` NO — D-05.1-11-c dejó registrado que ese
// tratamiento vive TRIPLICADO inline y que ninguno de los 3 lo exporta. `ArtifactCitation`
// no sirve aquí: fija el prefijo `attachment:` y el title «Adjunto {id}». Se EXPORTA ésta
// para que el bloque E tenga un ancla sobre la que consolidar las 3 copias, en vez de
// dejar una cuarta suelta y anónima.
export function RunCitation({ runId }: { runId: string }) {
  const t = useT();
  return (
    <span
      title={t("cards.stream.runTitle", { id: runId })}
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        color: "var(--electric)",
        borderBottom: "1px dashed color-mix(in oklch, var(--electric) 45%, transparent)",
      }}
    >
      {runId}
    </span>
  );
}

// `progress` viaja como Record<string, unknown> (el poller lo copia del snapshot del
// registro tal cual). Se lee defensivamente: lo que no sea del tipo esperado NO se
// pinta, en vez de renderizar "undefined" o un NaN en una métrica de ingeniería.
function comoNumero(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function comoTexto(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

const FASES: Record<string, string> = {
  init: "designWorkflows.run.phases.init",
  lhs: "designWorkflows.run.phases.lhs",
  gate: "designWorkflows.run.phases.gate",
  remediation: "designWorkflows.run.phases.remediation",
  round: "designWorkflows.run.phases.round",
  verification: "designWorkflows.run.phases.verification",
  staircase_verify: "designWorkflows.run.phases.staircaseVerify",
  sim_verification: "designWorkflows.sim.phaseSimVerification",
  residual_ladder: "designWorkflows.sim.phaseResidual",
};

/** Texto de la fase de una corrida (los mismos del monitor de campañas); el id si no se conoce. */
function faseLegible(t: ReturnType<typeof useT>, progress: Record<string, unknown>): string | null {
  const fase = comoTexto(progress.phase);
  if (!fase) return null;
  const clave = FASES[fase];
  return clave ? t(clave, { round: comoNumero(progress.round) ?? 0 }) : fase;
}

// Copy en el diccionario (`cards.stream.*`).
// Ojo: "Corrida detenida" NO lleva `run {id}` — la tabla del UI-SPEC es así.

// done → --success · failed → --error · stopped → --ink-dim · en curso → --electric
// (el fill de la barra en curso está en la lista reservada del accent, UI-SPEC §Color).
function colorDeCorrida(status: string): string {
  if (status === "done") return "var(--success)";
  if (status === "failed") return "var(--error)";
  if (status === "stopped") return "var(--ink-dim)";
  return "var(--electric)";
}

/**
 * Progreso de una corrida de diseño (SC-3, UI-SPEC §9).
 *
 * UNA entrada por `runId` que se actualiza EN SITIO: el reductor la localiza por
 * `runId` y la reescribe, así que este componente re-renderiza con datos nuevos en
 * vez de aparecer otra vez más abajo. Los estados terminales PERSISTEN aquí aunque
 * el run salga de `activeRuns` — el timeline es la auditoría visual de la corrida.
 *
 * No lleva `agent`: `run_progress` es un evento de SISTEMA, así que el filtro por
 * agente del plan 14 (que filtra por `event.agent`) no puede ocultarlo — no por
 * cortesía, sino porque no hay campo por el que casarlo.
 */
function RunProgressEntry({ entry }: { entry: Extract<StreamEntry, { kind: "run_progress" }> }) {
  const t = useT();
  const terminal = TERMINAL_RUN_STATUSES.has(entry.status);
  // El ``message`` de la fase (p. ej. «FEM: punto 2/4 (done)») dice más que su id interno; sin él,
  // el texto de la fase del monitor de campañas, y sólo si no se conoce, el id tal cual.
  const fase = comoTexto(entry.progress.message) ?? faseLegible(t, entry.progress);
  // Fase 30 del CFD: lote CFD/FEM del nivel caro, punto a punto.
  const sim =
    typeof entry.progress.sim === "object" && entry.progress.sim !== null
      ? (entry.progress.sim as Record<string, unknown>)
      : null;
  const hechas = comoNumero(entry.progress.evals_done);
  const total = comoNumero(entry.progress.n_evals);
  const color = colorDeCorrida(entry.status);

  // Sin `n_evals > 0` no hay porcentaje que calcular: el registro puede mandar
  // `progress: null` (el poller hace `snap.get("progress")`) o la corrida aún no ha
  // publicado su presupuesto. Entonces NO se pinta contador ni barra, en vez de
  // enseñar un "0/0 evaluaciones" o una barra al 0% que se leen como progreso real
  // (RQ-G-3: sin dato no se inventa uno).
  const hayContador = hechas !== null && total !== null && total > 0;
  const pct = hayContador ? Math.min(100, Math.max(0, (hechas / total) * 100)) : 0;
  // `done` completa la barra por spec; `failed`/`stopped` conservan su avance REAL —
  // pintar al 100% una corrida que murió al 40% sería mentir sobre lo que se hizo.
  const anchoBarra = entry.status === "done" ? 100 : pct;

  return (
    <div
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
      {/* Línea de estado: en curso → label + cita; terminal → el copy del desenlace. */}
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {terminal ? (
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              lineHeight: 1.5,
              color,
            }}
          >
            {entry.status === "done"
              ? t("cards.stream.runDone")
              : entry.status === "failed"
                ? t("cards.stream.runFailed")
                : t("cards.stream.runStopped")}
          </span>
        ) : (
          <span
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              lineHeight: 1.5,
              textTransform: "uppercase",
              letterSpacing: "0.12em",
              color: "var(--ink-dim)",
            }}
          >
            {t("cards.stream.runLabel")}
          </span>
        )}
        {/* "Corrida detenida" es el único terminal sin `run {id}` en la tabla. */}
        {entry.status !== "stopped" && <RunCitation runId={entry.runId} />}
      </div>

      {/* Detalle: "{fase} · {evals_done}/{n_evals} evaluaciones" — toda cantidad de
          ingeniería en mono y CON unidad (D-85): nunca `184/500` a secas. */}
      {(fase || hayContador) && (
        <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
          {!terminal && fase && (
            <span
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "12px",
                lineHeight: 1.5,
                color: "var(--ink-muted)",
              }}
            >
              {fase}
            </span>
          )}
          {!terminal && fase && hayContador && (
            <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-dim)" }}>
              ·
            </span>
          )}
          {hayContador && (
            <span
              style={{
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "12px",
                lineHeight: 1.5,
                color: "var(--ink-primary)",
              }}
            >
              {hechas}/{total} {t("cards.stream.evaluations")}
            </span>
          )}
        </div>
      )}

      {!terminal && sim && (
        <div
          data-testid="run-progress-sim"
          style={{ display: "flex", flexDirection: "column", gap: 2, fontFamily: "var(--quasar-font-mono)", fontSize: "12px" }}
        >
          {comoNumero(sim.point_total) ? (
            <span style={{ color: "var(--ink-primary)" }}>
              {t("cards.stream.simPoint", {
                level: comoTexto(sim.level) ?? "—",
                done: comoNumero(sim.point_done) ?? 0,
                total: comoNumero(sim.point_total) ?? 0,
              })}
            </span>
          ) : null}
          <span style={{ color: "var(--ink-dim)" }}>
            {comoNumero(sim.cap_h) !== null
              ? t("cards.stream.simTotalsCap", {
                  data: comoNumero(sim.with_data) ?? 0,
                  nodata: comoNumero(sim.no_data) ?? 0,
                  hours: (comoNumero(sim.spent_h) ?? 0).toFixed(3),
                  cap: comoNumero(sim.cap_h) ?? 0,
                })
              : t("cards.stream.simTotals", {
                  data: comoNumero(sim.with_data) ?? 0,
                  nodata: comoNumero(sim.no_data) ?? 0,
                  hours: (comoNumero(sim.spent_h) ?? 0).toFixed(3),
                })}
          </span>
        </div>
      )}

      {/* Barra de progreso: track --surface-3, alto 4px (excepción declarada en la
          §Spacing) y radius completamente redondeado.
          OJO: el token de radius "full" que el UI-SPEC §9 pide por su nombre NO EXISTE
          en este repo — sólo están definidos sm/md/lg/xl (verificado por grep sobre
          globals.css y tokens.css). Usarlo dejaría la barra CUADRADA en silencio: el
          mismo fallo mudo de --shadow-elevated (D-05.1-07-a). Se usa el valor literal,
          que es lo que hace `rounded-full` de Tailwind, el patrón real de la casa.
          Registrado como D-05.1-13-a. (El nombre del token no se escribe ni en este
          comentario: los gates de esta fase son greps a cero y una mención en prosa los
          rompe — lecciones 05.1-07 y 05.1-12.) */}
      {hayContador && (
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={hechas}
          aria-label={t("cards.stream.runTitle", { id: entry.runId })}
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
              width: `${anchoBarra}%`,
              borderRadius: "9999px",
              background: color,
              transition: "width 0.3s ease-out",
            }}
          />
        </div>
      )}
    </div>
  );
}

function TransferEntry({ entry }: { entry: Extract<StreamEntry, { kind: "transfer" }> }) {
  const t = useT();
  return (
    <div
      title={transferCopy(entry.from, entry.to, t)}
      style={{
        display: "inline-flex",
        alignSelf: "flex-start",
        alignItems: "center",
        gap: 8,
        padding: "6px 12px",
        borderRadius: 10,
        border: "1px dashed #243040",
        background: "#0F151C",
        fontFamily: "var(--quasar-font-sans)",
        fontSize: "12.5px",
        color: "var(--ink-muted)",
      }}
    >
      <AgentTag agent={entry.from} />
      <ArrowRight size={12} style={{ color: "var(--ink-dim)" }} />
      <AgentTag agent={entry.to} />
    </div>
  );
}

function ErrorEntry({ entry }: { entry: Extract<StreamEntry, { kind: "error" }> }) {
  const t = useT();
  return (
    <div
      style={{
        padding: "12px",
        borderRadius: "var(--radius-md)",
        background: "color-mix(in oklch, var(--error) 8%, var(--surface-2))",
        border: "1px solid color-mix(in oklch, var(--error) 35%, transparent)",
        fontFamily: "var(--quasar-font-sans)",
        fontSize: "14px",
        color: "var(--ink-primary)",
        lineHeight: 1.5,
      }}
    >
      {entry.tool ? (
        <>
          {t("cards.stream.toolErrorPrefix")}{" "}
          <span style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--error)" }}>
            {entry.tool}
          </span>{" "}
          {t("cards.stream.toolErrorSuffix", { message: entry.message })}
        </>
      ) : (
        // Sin tool no es un fallo de tool: es un error de agente/modelo (p.ej. auth o
        // proveedor). No se inventa una "tool desconocida" ni se promete que el agente
        // "propondrá cómo continuar" — ante un error duro de proveedor el agente está mudo.
        <>{t("cards.stream.agentError", { message: entry.message })}</>
      )}
    </div>
  );
}

// ── «Pensando…» al pie del stream ───────────────────────────────────────────────
// Entre una tool y la siguiente el modelo puede tardar decenas de segundos sin emitir
// nada, y el stream parecía parado. Mientras dure el turno se pinta el agente activo
// con su diamante latiendo y tres puntos. No es una entrada: no entra en `entries`.
function ThinkingIndicator({ agent }: { agent: string }) {
  const t = useT();
  const meta = agentMeta(agent, t);
  return (
    <div
      role="status"
      className="animate-fade-in-up"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        fontFamily: "var(--quasar-font-sans)",
        fontSize: "12.5px",
        color: "#7A8797",
        padding: "2px 0 4px",
      }}
    >
      <Diamond color={meta.color} size={8} pulse />
      <span style={{ color: meta.ink, fontWeight: 500 }}>{meta.label}</span>
      {t("cards.stream.thinking")}
      <span aria-hidden="true" style={{ display: "inline-flex", gap: 3, marginLeft: 1 }}>
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="animate-quo-dot"
            style={{
              width: 4,
              height: 4,
              borderRadius: "50%",
              background: meta.ink,
              animationDelay: `${i * 0.15}s`,
            }}
          />
        ))}
      </span>
    </div>
  );
}

function PlaceholderEntry({ entry }: { entry: Extract<StreamEntry, { kind: "placeholder" }> }) {
  // TODO(04-09): reemplazar por cards ricas de plan-confirm / veredicto.
  return (
    <div
      style={{
        padding: "12px",
        borderRadius: "var(--radius-md)",
        background: "var(--surface-2)",
        border: "1px dashed rgba(255,255,255,0.14)",
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        color: "var(--ink-muted)",
      }}
    >
      {entry.label}
    </div>
  );
}

// ── Filtro por agente: la LENTE de lectura de D-126 ─────────────────────────────
//
// SÓLO son filtrables las entradas que TRAEN atribución de agente. Hoy son dos —
// `text` y `tool`— y las otras SIETE variantes de la union no tienen campo `agent`:
// son eventos de SISTEMA o del turno entero, no de un agente concreto.
//
// La regla se escribe así, por presencia del campo, y NO enumerando a mano las
// excepciones ("los transfers y las corridas se ven siempre"). La diferencia no es
// estilística — es la que decide si esto es un control o un agujero:
//
//   const visibles = entries.filter(e =>
//     e.kind === "transfer" || e.kind === "run_progress" || e.agent === filtro);
//
// Esa versión —la lista literal de excepciones— OCULTA la card `hitl` en cuanto hay
// un filtro puesto, porque `hitl` tampoco lleva `agent`. Es decir: esconde el ÚNICO
// control del camino de comandos (D-115/D-117, el diálogo que 05.1-12 construyó), la
// card de plan-confirm, el veredicto del verificador y los errores. Una confirmación
// pendiente quedaría invisible mientras el filtro está puesto — exactamente el modo
// de fallo que T-05.1-42 prohíbe para el colapso, entrando por la otra puerta.
//
// Con la regla por presencia de campo, una variante NUEVA de la union sin `agent`
// se ve por defecto. La dirección segura del fallo es la que MUESTRA de más.
function tieneAgente(entry: StreamEntry): entry is Extract<StreamEntry, { agent: string }> {
  return "agent" in entry;
}

/** Chip del filtro activo — dice qué se está viendo y es la vía para dejar de verlo. */
function ChipDeFiltro({ agente, onLimpiar }: { agente: string; onLimpiar: () => void }) {
  const t = useT();
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        padding: "4px 8px",
        borderRadius: "var(--radius-md)",
        background: "var(--surface-2)",
        border: "1px solid color-mix(in oklch, var(--electric) 45%, transparent)",
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        lineHeight: 1.5,
        color: "var(--electric)",
        maxWidth: "100%",
      }}
    >
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {t("cards.stream.filterViewing", { agent: agente })}
      </span>
      <span style={{ color: "var(--ink-dim)" }}>·</span>
      <button
        type="button"
        onClick={onLimpiar}
        aria-label={t("cards.stream.filterClear")}
        className="hitl-focusable"
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          background: "transparent",
          border: "none",
          cursor: "pointer",
          padding: 0,
          color: "var(--electric)",
          flexShrink: 0,
        }}
      >
        <X size={12} />
      </button>
    </span>
  );
}

/**
 * Timeline vertical en vivo del cockpit (D-87): texto atribuido por event.agent
 * (NUNCA el copiloto pintado como QUO — Pitfall 5), tool-calls con args/resultado
 * colapsados por defecto, transfers discretos y errores. aria-live="polite".
 *
 * `filtroAgente` es una LENTE DE LECTURA (D-126): cambia lo que se ve y nada más. No
 * habla con ningún agente, no enruta y no toca el WS.
 */
interface OperationsStreamProps {
  entries: StreamEntry[];
  verdicts: Record<string, AgentVerdict>;
  onRespond: (confirmId: string, approved: boolean, payload?: Record<string, unknown>) => void;
  /** Agente por el que se está mirando el stream. `null` = sin filtro (default). */
  filtroAgente?: string | null;
  onLimpiarFiltro?: () => void;
}

interface FilaProps {
  entry: StreamEntry;
  onRespond: OperationsStreamProps["onRespond"];
  sessionId: string | null;
  onSnapshot: (snapshot: TaskSnapshot) => void;
  onDocuments: (request: DocumentRequest) => void;
  /** Sólo en las tarjetas de confirmación: el resto no se repinta cuando cambian. */
  confirmation?: ConfirmationState;
  verdicts?: Record<string, AgentVerdict>;
  online?: boolean;
  /** Sólo en las tarjetas de tarea: el snapshot vivo de SU tarea. */
  task?: TaskSnapshot;
}

const SIN_VEREDICTOS: Record<string, AgentVerdict> = {};

/**
 * Una entrada del timeline con su envoltorio animado, MEMOIZADA. El reductor conserva la identidad
 * de las entradas que no cambian, así que un evento repinta sólo la suya: sin esto cada fragmento
 * de texto volvía a pasar por Markdown el chat entero (79 ms por evento con 200 entradas). Por eso
 * recibe la confirmación y la tarea de SU entrada y no los mapas completos.
 *
 * El `payload` de `hitl` es el fichero íntegro y el diff que la card de comando tiene que enseñar
 * (D-115): sin él, el único control del camino de comandos se queda sin material (05.1-12).
 */
const FilaDelStream = memo(function FilaDelStream(props: FilaProps) {
  return (
    <div data-entry-id={props.entry.id} className="animate-fade-in-up">
      <ContenidoDeEntrada {...props} />
    </div>
  );
});

function ContenidoDeEntrada({
  entry,
  onRespond,
  sessionId,
  onSnapshot,
  onDocuments,
  confirmation,
  verdicts = SIN_VEREDICTOS,
  online = true,
  task,
}: FilaProps) {
  switch (entry.kind) {
    case "text":
      return <TextEntry entry={entry} />;
    case "thinking":
      return <ThinkingEntry entry={entry} />;
    case "tool":
      return <ToolEntry entry={entry} />;
    case "transfer":
      return <TransferEntry entry={entry} />;
    case "error":
      return <ErrorEntry entry={entry} />;
    case "plan_confirm":
      return (
        <PendingConfirmCard
          confirmation={confirmation}
          live={entry.status === "pending"}
          offline={!online}
        >
          {entry.status === "expired" || entry.status === "legacy" ? (
            // Caducada o de una sesión anterior: la misma fila colapsada que la HitlCard
            // (C-12); `PlanConfirmCard` sólo conoce confirmado/rechazado.
            <HitlCard
              confirmId={entry.confirmId}
              tool={confirmation?.tool ?? "confirm_design_plan"}
              hint=""
              status={entry.status}
              verdicts={verdicts}
              onRespond={() => {}}
            />
          ) : (
            <PlanConfirmCard
              confirmId={entry.confirmId}
              plan={entry.plan}
              status={entry.status}
              onRespond={(approved, payload) => onRespond(entry.confirmId, approved, payload)}
            />
          )}
        </PendingConfirmCard>
      );
    case "verdict":
      return <VerdictCard verdict={entry.verdict} />;
    case "run_progress":
      return <RunProgressEntry entry={entry} />;
    case "hitl":
      return (
        <PendingConfirmCard
          confirmation={confirmation}
          live={entry.status === "pending"}
          offline={!online}
        >
          <HitlCard
            confirmId={entry.confirmId}
            tool={entry.tool}
            hint={entry.hint}
            status={entry.status}
            mode={confirmation?.mode}
            disabled={!online}
            verdicts={verdicts}
            // El fichero íntegro y el diff de `run_workspace_command` viajan aquí
            // dentro (D-115): sin este prop la card no tiene material que enseñar.
            payload={entry.payload}
            // `install_python_package` devuelve el plan con `allow_build` (11-28, C-5).
            onRespond={(approved, payload) => onRespond(entry.confirmId, approved, payload)}
          />
        </PendingConfirmCard>
      );
    case "task":
      return <TaskCard task={task} sessionId={sessionId} onSnapshot={onSnapshot} />;
    case "task_notice":
      return (
        <TaskNotice
          taskId={entry.taskId}
          agent={entry.taskAgent}
          status={entry.status}
          autoResume={entry.autoResume}
        />
      );
    case "documents_request":
      return (
        <RequestDocsCard
          request={entry.request}
          sessionId={sessionId}
          taskEnded={entry.taskEnded}
          onUpdate={onDocuments}
        />
      );
    case "placeholder":
      return <PlaceholderEntry entry={entry} />;
    default:
      return null;
  }
}

export function OperationsStream({
  entries,
  verdicts,
  onRespond,
  filtroAgente = null,
  onLimpiarFiltro,
}: OperationsStreamProps) {
  // Sigue el final sólo si el usuario ya estaba abajo: con QUO trabajando, cada
  // actualización del stream devolvía abajo a quien subía a releer. Enviar un mensaje
  // o cambiar la lente vuelve a anclar (intención explícita de ver lo último).
  const t = useT();
  const userTurns = useAgentStream((s) => s.messages.filter((m) => m.role === "user").length);
  const { ref: scrollRef, onScroll: onStreamScroll } = useStickToBottom<HTMLDivElement>(
    entries,
    `${filtroAgente ?? ""}|${userTurns}`,
  );

  // Tareas asíncronas (11-15 · D-184): la entrada `task` sólo apunta al mapa `tasks`; el
  // snapshot vivo sale de aquí y la tarjeta se repinta en sitio con cada `task_update`.
  const tasks = useAgentStream((s) => s.tasks);
  const sessionId = useAgentStream((s) => s.sessionId);
  const upsertTask = useAgentStream((s) => s.upsertTask);
  // Documentos pedidos (11-39 · D-192): la respuesta de una subida enlazada trae la solicitud
  // actualizada del backend y se aplica en sitio sin esperar al `documents_update` del WS.
  const applyDocumentRequest = useAgentStream((s) => s.applyDocumentRequest);
  // Confirmaciones persistentes (11-22 · D-187): metadatos del marco por id y el estado del WS —
  // sin conexión los botones se deshabilitan y la tarjeta sigue abierta (C-15).
  const confirmations = useAgentStream((s) => s.confirmations);
  const online = useAgentStream((s) => s.connected);
  const isStreaming = useAgentStream((s) => s.isStreaming);
  const activeAgent = useAgentStream((s) => s.activeAgent);
  const agentePensando = activeAgent && !isUserAgent(activeAgent) ? activeAgent : "quo";

  // Las no coincidentes se OCULTAN, no se atenúan: la lente es limpia (UI-SPEC §2).
  const visibles = filtroAgente
    ? entries.filter((e) => !tieneAgente(e) || e.agent === filtroAgente)
    : entries;

  const chip =
    filtroAgente && onLimpiarFiltro ? (
      <div style={{ flexShrink: 0, marginBottom: 12 }}>
        <ChipDeFiltro agente={filtroAgente} onLimpiar={onLimpiarFiltro} />
      </div>
    ) : null;

  if (entries.length === 0) {
    return (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          height: "100%",
          textAlign: "center",
          gap: "8px",
        }}
      >
        <div style={{ fontFamily: "var(--quasar-font-display)", fontSize: "16px", fontWeight: 600, color: "var(--ink-primary)" }}>
          {t("cards.stream.emptyTitle")}
        </div>
        <div style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "14px", maxWidth: 380, lineHeight: 1.5, color: "var(--ink-muted)" }}>
          {t("cards.stream.emptyBody")}
        </div>
      </div>
    );
  }

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", minHeight: 0 }}>
      {/* El chip vive FUERA del área con scroll: es la única salida del filtro y no
          puede irse scrolleando hacia arriba (UI-SPEC §2 lo pide en la cabecera). */}
      {chip}

      {/* Filtro puesto y nada que enseñar: el vacío se DICE. Reusar aquí "Ningún agente
          activo" sería mentir —el stream tiene entradas, sólo que de otro agente— y
          dejaría al ingeniero creyendo que el cockpit se vació (RQ-G-3, E4). */}
      {visibles.length === 0 ? (
        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            textAlign: "center",
            fontFamily: "var(--quasar-font-sans)",
            fontSize: "14px",
            lineHeight: 1.5,
            color: "var(--ink-muted)",
            padding: "0 24px",
          }}
        >
          {t("shell.stream.noActivityFor", { agent: agentMeta(filtroAgente ?? "", t).label })}
        </div>
      ) : (
        <div
          ref={scrollRef}
          onScroll={onStreamScroll}
          aria-live="polite"
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 12,
            paddingRight: 4,
          }}
        >
          {/* E6 — microinteracciones: cada entrada entra con `animate-fade-in-up`
              (0.35s, la utilidad que ya existe en globals.css: ≤ 400ms, sin loop).
              La clase va en un ENVOLTORIO y no dentro de cada componente porque las
              cards de confirmación (HitlCard, PlanConfirmCard, VerdictCard) son de
              otros dueños y este pase no las abre — la de comando, menos que ninguna.
              El `key` se mantiene en `entry.id`, que es el MISMO id estable de antes:
              `run_progress` se actualiza en sitio por `runId` (05.1-13) y si el id
              cambiara, React remontaría la card en cada tick y la animación se
              redispararía cada 2 s. Verificado que ninguna entrada del stream lleva
              un descendiente `position: fixed`: el transform que `fade-in-up` deja
              aplicado (fill-mode `both`) crea containing block, y habría desanclado
              un overlay fijo en silencio. */}
          {visibles.map((entry) => {
            const confirma = entry.kind === "hitl" || entry.kind === "plan_confirm";
            return (
              <FilaDelStream
                key={entry.id}
                entry={entry}
                onRespond={onRespond}
                sessionId={sessionId}
                onSnapshot={upsertTask}
                onDocuments={applyDocumentRequest}
                confirmation={confirma ? confirmations[entry.confirmId] : undefined}
                verdicts={confirma ? verdicts : undefined}
                online={confirma ? online : undefined}
                task={entry.kind === "task" ? tasks[entry.taskId] : undefined}
              />
            );
          })}
          {isStreaming && <ThinkingIndicator agent={agentePensando} />}
        </div>
      )}
    </div>
  );
}

export default OperationsStream;
