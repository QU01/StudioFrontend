"use client";

// RequestDocsCard (11-39; 11-UI-SPEC §S8; D-192, D-162, D-117; ARN-44).
//
// Tarjeta de `request_documents_from_user`: los artículos que el researcher no consiguió en acceso
// abierto, una fila por documento ordenada por prioridad (alta, media, baja) y luego por llegada.
// Cada fila se completa subiendo el PDF por el camino normal de adjuntos con `request_id` e
// `item_index` (11-30), desde el selector de archivos o arrastrando el PDF sobre la fila.
//
// D-192: el estado recibido/pendiente de cada fila viene del BACKEND (la respuesta de la subida,
// el evento `documents_update` o la reconstrucción al reabrir el chat); lo único local es
// «subiendo…» y el error de la última subida. `Subir PDF` es NEUTRO (D-117: aprobar o completar
// trabajo de un agente nunca es electric). No hay acción para saltar un documento: D-192 no la
// define y el researcher sigue trabajando sin esperar. Con la tarea de origen terminada la tarjeta lo dice y la subida sigue.
//
// SEGURIDAD (T-11-39-01/02): títulos, autores, motivos y nombres de archivo son texto React
// escapado; el DOI abre `https://doi.org/{doi}` con `target="_blank"`, que en Electron va al
// navegador del sistema (`setWindowOpenHandler`), nunca dentro de la ventana de Studio.

import { useRef, useState, type CSSProperties, type DragEvent } from "react";
import { ExternalLink, FileUp, Loader2, Upload } from "lucide-react";
import { useT, type Translate } from "@/lib/i18n";
import { Badge, labelStyle } from "@/components/phy/ui";
import { shortTaskId } from "@/lib/agentTasks";
import {
  receivedCount,
  sortDocItems,
  uploadRequestedDocument,
  type DocItem,
  type DocumentRequest,
} from "@/lib/documentRequests";

// ── Estado local de una fila (lo único que no manda el backend) ─────────────────────────

export type DocRowState =
  | { phase: "uploading"; file: string }
  | { phase: "error"; file: string; message: string; notPdf: boolean; retry: File | null };

/**
 * Motor de una subida, sin React: marca la fila `uploading`, sube el PDF enlazado y, con éxito,
 * limpia la fila y entrega la solicitud actualizada DEL BACKEND (`onRequest`); si falla, deja el
 * error en la fila. Un no-PDF se rechaza sin llamar al backend.
 */
export async function runDocUpload(
  sessionId: string,
  request: DocumentRequest,
  itemIndex: number,
  file: File,
  setRow: (itemIndex: number, state: DocRowState | null) => void,
  onRequest: (request: DocumentRequest) => void,
): Promise<void> {
  setRow(itemIndex, { phase: "uploading", file: file.name });
  const r = await uploadRequestedDocument(sessionId, request, itemIndex, file);
  if (r.ok) {
    setRow(itemIndex, null);
    if (r.request) onRequest(r.request);
    return;
  }
  if (r.notPdf) {
    setRow(itemIndex, { phase: "error", file: file.name, message: "", notPdf: true, retry: null });
    return;
  }
  setRow(itemIndex, { phase: "error", file: file.name, message: r.error, notPdf: false, retry: file });
}

// ── Estilos ──────────────────────────────────────────────────────────────────────────────

const MONO_12: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  lineHeight: 1.5,
};

const BODY_14: CSSProperties = {
  fontFamily: "var(--quasar-font-sans)",
  fontSize: "14px",
  lineHeight: 1.5,
};

const CITATION: CSSProperties = {
  ...MONO_12,
  color: "var(--electric)",
  borderBottom: "1px dashed color-mix(in oklch, var(--electric) 45%, transparent)",
};

function ghost(): CSSProperties {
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
    color: "var(--ink-muted)",
    border: "1px solid rgba(255,255,255,0.10)",
  };
}

/** Botón NEUTRO (D-117): `Subir PDF` completa trabajo de un agente, nunca es electric. */
const NEUTRAL: CSSProperties = {
  ...ghost(),
  background: "var(--surface-3)",
  color: "var(--ink-primary)",
};

const ICON_BUTTON: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: 32,
  height: 32,
  flexShrink: 0,
  borderRadius: "var(--radius-md)",
  color: "var(--ink-muted)",
};

/** DOI con forma de DOI (`10.xxxx/…`): sólo entonces hay enlace a doi.org. */
function doiHref(doi: string): string | null {
  return /^10\.\d{4,9}\/\S+$/.test(doi) ? `https://doi.org/${encodeURI(doi)}` : null;
}

function priorityBadge(t: Translate, p: DocItem["prioridad"]) {
  if (p === "alta") return <Badge tone="warn">{t("agent.docs.priorityHigh")}</Badge>;
  if (p === "baja") return <Badge tone="dim">{t("agent.docs.priorityLow")}</Badge>;
  return <Badge tone="dim">{t("agent.docs.priorityMedium")}</Badge>;
}

// ── Vista pura (el harness SSR la pinta en cada estado) ──────────────────────────────────

export interface RequestDocsViewProps {
  request: DocumentRequest;
  rows: Readonly<Record<number, DocRowState | undefined>>;
  /** Fila sobre la que se arrastra un archivo (borde electric al 35 %). */
  dragOver: number | null;
  taskEnded: boolean;
  /** Sin chat activo no hay a dónde subir. */
  canUpload: boolean;
  t: Translate;
  onFile: (itemIndex: number, file: File) => void;
  onRetry: (itemIndex: number) => void;
  onDragState: (itemIndex: number | null) => void;
}

export function RequestDocsView({
  request,
  rows,
  dragOver,
  taskEnded,
  canUpload,
  t,
  onFile,
  onRetry,
  onDragState,
}: RequestDocsViewProps) {
  const inputs = useRef<Record<number, HTMLInputElement | null>>({});
  const items = sortDocItems(request.items);
  const total = items.length;
  const received = receivedCount(request);
  const allReceived = total > 0 && received === total;

  const drop = (index: number) => (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    onDragState(null);
    const file = e.dataTransfer?.files?.[0];
    if (file && canUpload) onFile(index, file);
  };

  return (
    <div
      data-docs-card={request.request_id}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 12,
        padding: 16,
        borderRadius: "var(--radius-lg)",
        background: "var(--surface-2)",
        border: allReceived
          ? "1px solid rgba(255,255,255,0.06)"
          : "1px solid color-mix(in oklch, var(--warning) 45%, transparent)",
      }}
    >
      {/* 1 · Cabecera + cita */}
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <FileUp size={16} aria-hidden style={{ color: "var(--warning)", flexShrink: 0 }} />
          <span
            style={{
              fontFamily: "var(--quasar-font-display)",
              fontSize: "16px",
              fontWeight: 600,
              lineHeight: 1.4,
              color: "var(--ink-primary)",
            }}
          >
            {t("agent.docs.title")}
          </span>
          <span style={{ flex: 1 }} />
          <span style={{ ...MONO_12, color: "var(--ink-muted)" }}>
            {t("agent.docs.counter", { r: received, n: total })}
          </span>
        </div>
        {request.task_id ? (
          <span style={{ ...MONO_12, color: "var(--ink-dim)" }}>
            {t("agent.docs.fromTask", { agent: request.agent, id: shortTaskId(request.task_id) })}
          </span>
        ) : null}
      </div>

      {/* 2 · Intro */}
      <p style={{ ...BODY_14, margin: 0, color: "var(--ink-muted)" }}>{t("agent.docs.intro")}</p>

      {/* 3 · Filas */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {items.map((it) => {
          const st = rows[it.index];
          const uploading = st?.phase === "uploading";
          const isReceived = it.status === "recibido";
          const href = it.doi ? doiHref(it.doi) : null;
          const byline = [it.autores, it.año !== null ? String(it.año) : null].filter((x): x is string => !!x).join(" · ");
          const pick = () => {
            if (!uploading && canUpload) inputs.current[it.index]?.click();
          };
          return (
            <div
              key={it.index}
              data-doc-row={it.index}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragOver !== it.index) onDragState(it.index);
              }}
              onDragLeave={() => onDragState(null)}
              onDrop={drop(it.index)}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 4,
                padding: 12,
                borderRadius: "var(--radius-md)",
                background: "var(--surface-3)",
                border:
                  dragOver === it.index
                    ? "1px solid color-mix(in oklch, var(--electric) 35%, transparent)"
                    : "1px solid transparent",
              }}
            >
              {/* L1 · prioridad + título */}
              <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                <span style={{ flexShrink: 0 }}>{priorityBadge(t, it.prioridad)}</span>
                <span style={{ ...BODY_14, color: "var(--ink-primary)", overflowWrap: "anywhere" }}>{it.titulo}</span>
              </div>

              {/* L2 · autores · año + DOI */}
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                {byline ? <span style={{ ...MONO_12, color: "var(--ink-dim)" }}>{byline}</span> : null}
                {it.doi ? (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <span style={{ ...MONO_12, color: "var(--ink-muted)", overflowWrap: "anywhere" }}>{it.doi}</span>
                    {href ? (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={t("agent.docs.openDoi", { doi: it.doi })}
                        title={t("agent.docs.openDoi", { doi: it.doi })}
                        className="hitl-focusable"
                        style={ICON_BUTTON}
                      >
                        <ExternalLink size={14} aria-hidden />
                      </a>
                    ) : null}
                  </span>
                ) : (
                  <span style={{ ...MONO_12, color: "var(--ink-dim)" }}>{t("agent.docs.noDoi")}</span>
                )}
              </div>

              {/* L3 · motivo */}
              {it.motivo ? (
                <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                  <span style={labelStyle}>{t("agent.docs.reasonLabel")}</span>
                  <span style={{ ...BODY_14, color: "var(--ink-muted)", overflowWrap: "anywhere" }}>{it.motivo}</span>
                </div>
              ) : null}

              {/* Estado + acción */}
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", paddingTop: 4 }}>
                <input
                  ref={(el) => {
                    inputs.current[it.index] = el;
                  }}
                  type="file"
                  accept=".pdf,application/pdf"
                  hidden
                  tabIndex={-1}
                  aria-hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) onFile(it.index, file);
                  }}
                />
                {uploading ? (
                  <span style={{ ...MONO_12, display: "inline-flex", alignItems: "center", gap: 4, color: "var(--ink-muted)" }}>
                    <Loader2 size={12} className="animate-spin" aria-hidden />
                    {t("agent.docs.uploading")}
                  </span>
                ) : isReceived ? (
                  <>
                    <Badge tone="ok">{t("agent.docs.received")}</Badge>
                    {it.attachment_id ? <span style={CITATION}>{`attachment:${it.attachment_id}`}</span> : null}
                    {it.filename ? (
                      <span style={{ ...MONO_12, color: "var(--ink-muted)", overflowWrap: "anywhere" }}>{it.filename}</span>
                    ) : null}
                  </>
                ) : (
                  <span style={{ ...MONO_12, color: "var(--ink-dim)" }}>{t("agent.docs.pending")}</span>
                )}
                <span style={{ flex: 1 }} />
                {isReceived ? (
                  <button
                    type="button"
                    className="hitl-focusable"
                    onClick={pick}
                    disabled={uploading || !canUpload}
                    aria-label={t("agent.docs.replaceAria", { title: it.titulo })}
                    style={{ ...ghost(), opacity: uploading || !canUpload ? 0.4 : 1 }}
                  >
                    {t("agent.docs.replace")}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="hitl-focusable"
                    onClick={pick}
                    disabled={uploading || !canUpload}
                    aria-label={t("agent.docs.uploadAria", { title: it.titulo })}
                    style={{ ...NEUTRAL, opacity: uploading || !canUpload ? 0.4 : 1 }}
                  >
                    <Upload size={12} aria-hidden />
                    {t("agent.docs.upload")}
                  </button>
                )}
              </div>

              {/* Error de la última subida */}
              {st?.phase === "error" ? (
                <div role="alert" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ ...MONO_12, color: "var(--error)", overflowWrap: "anywhere" }}>
                    {st.notPdf
                      ? t("agent.docs.notPdf", { file: st.file })
                      : t("agent.docs.uploadError", { file: st.file, message: st.message })}
                  </span>
                  {!st.notPdf && st.retry ? (
                    <button
                      type="button"
                      className="hitl-focusable"
                      onClick={() => onRetry(it.index)}
                      disabled={!canUpload}
                      style={ghost()}
                    >
                      {t("agent.docs.retry")}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {/* 4 · Pie */}
      <div data-docs-footer>
        {taskEnded ? (
          <span style={{ ...BODY_14, color: "var(--ink-dim)" }}>{t("agent.docs.taskGone")}</span>
        ) : allReceived ? (
          <Badge tone="ok">{t("agent.docs.allReceived")}</Badge>
        ) : null}
      </div>
    </div>
  );
}

// ── Tarjeta con comportamiento ───────────────────────────────────────────────────────────

export function RequestDocsCard({
  request,
  sessionId,
  taskEnded = false,
  onUpdate,
}: {
  request: DocumentRequest;
  sessionId: string | null;
  taskEnded?: boolean;
  /** Solicitud actualizada por el backend tras una subida (el store la aplica en sitio). */
  onUpdate: (request: DocumentRequest) => void;
}) {
  const t = useT();
  const [rows, setRows] = useState<Record<number, DocRowState | undefined>>({});
  const [dragOver, setDragOver] = useState<number | null>(null);

  const setRow = (index: number, state: DocRowState | null) =>
    setRows((prev) => {
      const next = { ...prev };
      if (state) next[index] = state;
      else delete next[index];
      return next;
    });

  const upload = (index: number, file: File) => {
    if (!sessionId) return;
    void runDocUpload(sessionId, request, index, file, setRow, onUpdate);
  };

  return (
    <RequestDocsView
      request={request}
      rows={rows}
      dragOver={dragOver}
      taskEnded={taskEnded}
      canUpload={!!sessionId}
      t={t}
      onFile={upload}
      onRetry={(index) => {
        const st = rows[index];
        if (st?.phase === "error" && st.retry) upload(index, st.retry);
      }}
      onDragState={setDragOver}
    />
  );
}
