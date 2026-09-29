"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, Loader2, CheckCircle, XCircle, ArrowRight, X } from "lucide-react";
import type { StreamEntry } from "../AgentPage";
import type { AttachmentRef, AgentVerdict } from "@/lib/agent-api";
// La MISMA lista de estados terminales que usa el reductor del store: con la
// condición copiada a mano aquí, un estado nuevo del backend dejaría la entrada
// "en curso" para siempre en el stream y terminada en el mini-panel.
import { TERMINAL_RUN_STATUSES, useAgentStream } from "@/stores/agentStream";
import { AgentMarkdown } from "../AgentMarkdown";
import { VisualizationArtifact, parseVisualizationSpec } from "../VisualizationArtifact";
import { PipelineArtifact, parseAgentPipelineGraph } from "../PipelineArtifact";
import { DashboardArtifact, parseDashboardArtifact } from "../DashboardArtifact";
import { AttachmentTypeIcon } from "../AttachmentBar";
import { PlanConfirmCard } from "./PlanConfirmCard";
import { VerdictCard } from "./VerdictCard";
import { HitlCard } from "./HitlCard";
import { PendingConfirmCard } from "./PendingConfirmCard";
import { TaskCard } from "./TaskCard";
import { TaskNotice } from "./TaskNotice";
import { RequestDocsCard } from "./RequestDocsCard";
import { useStickToBottom } from "@/lib/useStickToBottom";
import { Badge } from "@/components/phy/ui";
import { useT } from "@/lib/i18n";

// Copy humano para transfers (sin jerga ADK en texto visible — UI-SPEC).
function transferCopy(from: string, to: string): string {
  if (to === "design_copilot") return "QUO delegó al copiloto de diseño";
  return `${from} delegó a ${to}`;
}

function ts(t: number): string {
  const d = new Date(t);
  return d.toLocaleTimeString("es", { hour12: false });
}

function AgentLabel({ agent }: { agent: string }) {
  const isUser = agent === "usuario";
  return (
    <span
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        textTransform: "uppercase",
        letterSpacing: "0.08em",
        color: isUser ? "var(--ink-muted)" : "var(--electric)",
      }}
    >
      {agent}
    </span>
  );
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
  // El pipeline que arma `run_pipeline_graph` sólo vivía en el JSON de los args, plegado
  // bajo "Args": se ejecutaba y no quedaba nada que mirar ni que guardar. Se pinta como
  // artefacto, con su cadena de nodos y la decisión de guardarlo.
  const pipelineGraph =
    entry.tool === "run_pipeline_graph" && entry.status === "done"
      ? parseAgentPipelineGraph(entry.input)
      : null;
  // 260913-dqw: `propose_dashboard_widget`/`propose_dashboard` devuelven un widget o un
  // dashboard INERTE — se pinta con vista previa viva y el botón que lo aplica (el humano
  // decide, como con el pipeline).
  const dashboardArtifact = entry.status === "done" ? parseDashboardArtifact(entry.tool, entry.output) : null;
  const dot =
    entry.status === "running" ? (
      <Loader2 size={13} className="animate-spin" style={{ color: "var(--electric)" }} />
    ) : entry.status === "error" ? (
      <XCircle size={13} style={{ color: "var(--error)" }} />
    ) : (
      <CheckCircle size={13} style={{ color: "var(--success)" }} />
    );

  const hasDetail = Object.keys(entry.input).length > 0 || Boolean(entry.output);

  return (
    <div
      style={{
        padding: "12px",
        borderRadius: "var(--radius-md)",
        background: "var(--surface-2)",
        border: "1px solid rgba(255,255,255,0.06)",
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
        {hasDetail ? (
          open ? <ChevronDown size={12} style={{ color: "var(--ink-dim)" }} /> : <ChevronRight size={12} style={{ color: "var(--ink-dim)" }} />
        ) : (
          <span style={{ width: 12 }} />
        )}
        {dot}
        {/* Nombre de tool: mono 12 electric. Estaba en 13px — fuera del contrato
            tipográfico (12/14/16/20 + la excepción de 11 en metadatos mono), y el
            UI-SPEC §Typography mapea los ids/tools a Label 12. E2. */}
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--electric)", fontWeight: 600 }}>
          {entry.tool}
        </span>
        {/* S9.3 (11-34 · D-203): el MODELO sólo vio el preview de esta salida; la de aquí es la
            íntegra. Nada más cambia en la fila, y el payload de una tarjeta de confirmación
            nunca se recorta (D-115). */}
        {entry.truncated && (
          <span title={t("agent.output.truncatedHelp", { handle: entry.resultHandle ?? "—" })}>
            <Badge tone="dim">{t("agent.output.truncated")}</Badge>
          </span>
        )}
        <span style={{ flex: 1 }} />
        <AgentLabel agent={entry.agent} />
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "11px", color: "var(--ink-dim)" }}>{ts(entry.ts)}</span>
      </button>

      {open && hasDetail && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
          {Object.keys(entry.input).length > 0 && (
            <div>
              <div style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--ink-dim)", marginBottom: 4 }}>
                Args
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
                  wordBreak: "break-all",
                }}
              >
                {JSON.stringify(entry.input, null, 2)}
              </pre>
            </div>
          )}
          {entry.output && (
            <div>
              <div style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--ink-dim)", marginBottom: 4 }}>
                Resultado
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
                  wordBreak: "break-all",
                }}
              >
                {vizSpec ? "(gráfico renderizado abajo)" : entry.output}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* Gráfico y pipeline van FUERA del colapsable: son el resultado que el ingeniero
          pidió ver, no un detalle de auditoría que haya que desplegar. */}
      {vizSpec && <VisualizationArtifact spec={vizSpec} />}
      {pipelineGraph && <PipelineArtifact graph={pipelineGraph} />}
      {dashboardArtifact && <DashboardArtifact data={dashboardArtifact} />}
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
  if (!modelId) return null;
  return (
    <span
      title={`Generado con ${modelId}`}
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
  return (
    <details style={{ opacity: 0.9 }}>
      <summary
        style={{
          cursor: "pointer",
          fontFamily: "var(--quasar-font-mono)",
          fontSize: "12px",
          color: "var(--ink-muted)",
        }}
      >
        razonamiento del modelo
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
  return (
    <span
      title={`Corrida ${runId}`}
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

// Copy VERBATIM de la tabla de Copywriting del UI-SPEC. En constantes de una línea y
// no incrustado en el JSX: los gates que lo comparan son greps literales y un salto de
// línea del JSX los parte (lección 05.1-07, deviación 7).
// Ojo: "Corrida detenida" NO lleva `run {id}` — la tabla es así y verbatim es verbatim.
const COPY_RUN_DONE = "Corrida completada · run";
const COPY_RUN_FAILED = "Corrida falló · run";
const COPY_RUN_STOPPED = "Corrida detenida";
const COPY_EVALUACIONES = "evaluaciones";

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
  const terminal = TERMINAL_RUN_STATUSES.has(entry.status);
  const fase = comoTexto(entry.progress.phase);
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
              ? COPY_RUN_DONE
              : entry.status === "failed"
                ? COPY_RUN_FAILED
                : COPY_RUN_STOPPED}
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
            Corrida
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
              {hechas}/{total} {COPY_EVALUACIONES}
            </span>
          )}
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
          aria-label={`Corrida ${entry.runId}`}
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
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: "var(--quasar-font-mono)", fontSize: "12px", color: "var(--ink-muted)" }}>
      <span>{entry.from}</span>
      <ArrowRight size={12} style={{ color: "var(--ink-dim)" }} />
      <span>{entry.to}</span>
      <span style={{ color: "var(--ink-dim)", letterSpacing: "0.02em" }}>· {transferCopy(entry.from, entry.to)}</span>
    </div>
  );
}

function ErrorEntry({ entry }: { entry: Extract<StreamEntry, { kind: "error" }> }) {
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
          La tool{" "}
          <span style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--error)" }}>
            {entry.tool}
          </span>{" "}
          falló: {entry.message}. El agente propondrá cómo continuar.
        </>
      ) : (
        // Sin tool no es un fallo de tool: es un error de agente/modelo (p.ej. auth o
        // proveedor). No se inventa una "tool desconocida" ni se promete que el agente
        // "propondrá cómo continuar" — ante un error duro de proveedor el agente está mudo.
        <>El agente encontró un error: {entry.message}</>
      )}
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

// Copy VERBATIM del UI-SPEC (tabla de Copywriting: "Viendo: {agente}"). En constante
// y compuesto en UNA sola cadena: partido en dos nodos de texto, el render inserta
// separadores entre ellos y la cadena deja de existir tal cual en el DOM.
const COPY_VIENDO = "Viendo:";

/** Chip del filtro activo — dice qué se está viendo y es la vía para dejar de verlo. */
function ChipDeFiltro({ agente, onLimpiar }: { agente: string; onLimpiar: () => void }) {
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
        {`${COPY_VIENDO} ${agente}`}
      </span>
      <span style={{ color: "var(--ink-dim)" }}>·</span>
      <button
        type="button"
        onClick={onLimpiar}
        aria-label="Quitar filtro"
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

  // Las no coincidentes se OCULTAN, no se atenúan: la lente es limpia (UI-SPEC §2).
  const visibles = filtroAgente
    ? entries.filter((e) => !tieneAgente(e) || e.agent === filtroAgente)
    : entries;

  // El switch de siempre, extraído tal cual para que el `key` pueda vivir en el
  // envoltorio de la animación (E6). Mismos componentes y MISMAS props — en
  // particular `payload`, que es el fichero íntegro y el diff que la card de comando
  // tiene que enseñar (D-115): sin él, el único control del camino de comandos se
  // queda sin material y el diálogo pasa a ser decorativo (05.1-12, deviación 1).
  const renderEntry = (entry: StreamEntry) => {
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
            confirmation={confirmations[entry.confirmId]}
            live={entry.status === "pending"}
            offline={!online}
          >
            {entry.status === "expired" || entry.status === "legacy" ? (
              // Caducada o de una sesión anterior: la misma fila colapsada que la HitlCard
              // (C-12); `PlanConfirmCard` sólo conoce confirmado/rechazado.
              <HitlCard
                confirmId={entry.confirmId}
                tool={confirmations[entry.confirmId]?.tool ?? "confirm_design_plan"}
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
            confirmation={confirmations[entry.confirmId]}
            live={entry.status === "pending"}
            offline={!online}
          >
            <HitlCard
              confirmId={entry.confirmId}
              tool={entry.tool}
              hint={entry.hint}
              status={entry.status}
              mode={confirmations[entry.confirmId]?.mode}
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
        return <TaskCard task={tasks[entry.taskId]} sessionId={sessionId} onSnapshot={upsertTask} />;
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
            onUpdate={applyDocumentRequest}
          />
        );
      case "placeholder":
        return <PlaceholderEntry entry={entry} />;
      default:
        return null;
    }
  };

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
          Ningún agente activo
        </div>
        <div style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "14px", maxWidth: 380, lineHeight: 1.5, color: "var(--ink-muted)" }}>
          Describe tu objetivo y QUO armará un plan con el copiloto de diseño. Verás aquí cada tool call, el plan a confirmar y el veredicto del verificador.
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
          {`Este chat no tiene actividad de ${filtroAgente} todavía. Quita el filtro para ver el stream completo.`}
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
          {visibles.map((entry) => (
            <div key={entry.id} className="animate-fade-in-up">
              {renderEntry(entry)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default OperationsStream;
