"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Loader2, CheckCircle, XCircle, ArrowRight } from "lucide-react";
import type { StreamEntry } from "../AgentPage";
import type { AttachmentRef, AgentVerdict } from "@/lib/agent-api";
import { AgentMarkdown } from "../AgentMarkdown";
import { AttachmentTypeIcon } from "../AttachmentBar";
import { PlanConfirmCard } from "./PlanConfirmCard";
import { VerdictCard } from "./VerdictCard";
import { HitlCard } from "./HitlCard";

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
function ToolEntry({ entry }: { entry: Extract<StreamEntry, { kind: "tool" }> }) {
  const [open, setOpen] = useState(false);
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
      <button
        onClick={() => hasDetail && setOpen((v) => !v)}
        aria-expanded={open}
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
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "13px", color: "var(--electric)", fontWeight: 600 }}>
          {entry.tool}
        </span>
        <span style={{ flex: 1 }} />
        <AgentLabel agent={entry.agent} />
        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "11px", color: "var(--ink-dim)" }}>{ts(entry.ts)}</span>
      </button>

      {open && hasDetail && (
        <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
          {Object.keys(entry.input).length > 0 && (
            <div>
              <div style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--ink-dim)", marginBottom: 4 }}>
                Args
              </div>
              <pre
                style={{
                  margin: 0,
                  padding: "8px 10px",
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
                  padding: "8px 10px",
                  borderRadius: "var(--radius-sm)",
                  background: "var(--surface-3)",
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "12px",
                  color: "var(--ink-muted)",
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-all",
                }}
              >
                {entry.output}
              </pre>
            </div>
          )}
        </div>
      )}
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

function TextEntry({ entry }: { entry: Extract<StreamEntry, { kind: "text" }> }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <AgentLabel agent={entry.agent} />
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
      La tool <span style={{ fontFamily: "var(--quasar-font-mono)", color: "var(--error)" }}>{entry.tool ?? "desconocida"}</span> falló: {entry.message}. El agente propondrá cómo continuar.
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

/**
 * Timeline vertical en vivo del cockpit (D-87): texto atribuido por event.agent
 * (NUNCA el copiloto pintado como QUO — Pitfall 5), tool-calls con args/resultado
 * colapsados por defecto, transfers discretos y errores. aria-live="polite".
 */
interface OperationsStreamProps {
  entries: StreamEntry[];
  verdicts: Record<string, AgentVerdict>;
  onRespond: (confirmId: string, approved: boolean, payload?: Record<string, unknown>) => void;
}

export function OperationsStream({ entries, verdicts, onRespond }: OperationsStreamProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries]);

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
    <div
      ref={scrollRef}
      aria-live="polite"
      style={{
        height: "100%",
        overflowY: "auto",
        display: "flex",
        flexDirection: "column",
        gap: 12,
        paddingRight: 4,
      }}
    >
      {entries.map((entry) => {
        switch (entry.kind) {
          case "text":
            return <TextEntry key={entry.id} entry={entry} />;
          case "tool":
            return <ToolEntry key={entry.id} entry={entry} />;
          case "transfer":
            return <TransferEntry key={entry.id} entry={entry} />;
          case "error":
            return <ErrorEntry key={entry.id} entry={entry} />;
          case "plan_confirm":
            return (
              <PlanConfirmCard
                key={entry.id}
                confirmId={entry.confirmId}
                plan={entry.plan}
                status={entry.status}
                onRespond={(approved, payload) => onRespond(entry.confirmId, approved, payload)}
              />
            );
          case "verdict":
            return <VerdictCard key={entry.id} verdict={entry.verdict} />;
          case "hitl":
            return (
              <HitlCard
                key={entry.id}
                confirmId={entry.confirmId}
                tool={entry.tool}
                hint={entry.hint}
                status={entry.status}
                verdicts={verdicts}
                // El fichero íntegro y el diff de `run_workspace_command` viajan aquí
                // dentro (D-115): sin este prop la card no tiene material que enseñar.
                payload={entry.payload}
                onRespond={(approved) => onRespond(entry.confirmId, approved)}
              />
            );
          case "placeholder":
            return <PlaceholderEntry key={entry.id} entry={entry} />;
          default:
            return null;
        }
      })}
    </div>
  );
}

export default OperationsStream;
