"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Download, FileDown, Loader2, X } from "lucide-react";
import {
  downloadSessionFile,
  downloadSessionFileAsPdf,
  readSessionFileText,
  type SessionFile,
} from "@/lib/agent-api";
import { useT } from "@/lib/i18n";
import { AgentMarkdown } from "../AgentMarkdown";

// ── Visor de ficheros del workspace (D-171) ─────────────────────────────────────
//
// Los informes del researcher (`research/*.md`), las notas que QUO escribe y cualquier
// fichero de texto del workspace se LEEN aquí sin descargarlos: markdown renderizado con
// el MISMO componente que pinta las respuestas del agente (`AgentMarkdown`, que ya escapa
// HTML y linkifica citas) y texto plano en mono para el resto. Sólo texto: los binarios
// (PDF, imágenes, DOCX) siguen yendo a descarga.
//
// Es un overlay modal: Escape o el botón cierran; el contenido tiene su propio scroll.
// Se monta con un PORTAL en `document.body`: el panel de Workspace que lo abre lleva la
// animación de entrada (`animate-fade-in-up`, que deja un `transform` aplicado) y un
// `transform` en un ancestro convierte `position: fixed` en relativo a ese ancestro — el
// visor quedaba encerrado en el panel estrecho en vez de cubrir la pantalla.

/** Extensiones que se abren en el visor; el resto se descarga. */
export const VIEWABLE_EXTENSIONS = new Set([
  "md", "markdown", "txt", "csv", "json", "yaml", "yml", "toml", "log",
  "py", "js", "ts", "tsx", "jsx", "sh", "ini", "cfg", "xml", "html", "css",
]);

const MARKDOWN_EXTENSIONS = new Set(["md", "markdown"]);

export function extensionOf(path: string): string {
  return path.split(".").pop()?.toLowerCase() ?? "";
}

export function isViewable(path: string): boolean {
  return VIEWABLE_EXTENSIONS.has(extensionOf(path));
}

function tamano(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function FileViewer({
  sessionId,
  file,
  onClose,
}: {
  sessionId: string;
  file: SessionFile;
  onClose: () => void;
}) {
  const t = useT();
  /** `null` = cargando. */
  const [contenido, setContenido] = useState<{ text: string } | { error: string } | null>(null);
  const [bajando, setBajando] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [falloPdf, setFalloPdf] = useState(false);
  const esMarkdown = MARKDOWN_EXTENSIONS.has(extensionOf(file.path));

  useEffect(() => {
    let cancelado = false;
    void readSessionFileText(sessionId, file.path).then((res) => {
      if (!cancelado) setContenido(res);
    });
    return () => {
      cancelado = true;
    };
  }, [sessionId, file.path]);

  useEffect(() => {
    const escape = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [onClose]);

  const descargar = async () => {
    setBajando(true);
    await downloadSessionFile(sessionId, file.path);
    setBajando(false);
  };

  /** Markdown → PDF generado por el backend (mismo motor que `export_document` de QUO). */
  const exportarPdf = async () => {
    setExportando(true);
    setFalloPdf(false);
    const ok = await downloadSessionFileAsPdf(sessionId, file.path);
    setExportando(false);
    if (!ok) setFalloPdf(true);
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("cards.cockpit.fileViewer.ariaLabel", { path: file.path })}
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 60,
        background: "rgba(0,0,0,0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(960px, 100%)",
          height: "min(85vh, 100%)",
          display: "flex",
          flexDirection: "column",
          borderRadius: "var(--radius-lg)",
          background: "var(--surface-1)",
          border: "1px solid rgba(255,255,255,0.10)",
          boxShadow: "0 24px 64px rgba(0,0,0,0.45)",
          overflow: "hidden",
        }}
      >
        {/* Cabecera */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "10px 14px",
            borderBottom: "1px solid rgba(255,255,255,0.06)",
            background: "var(--surface-2)",
          }}
        >
          <span
            title={file.path}
            style={{
              flex: 1,
              minWidth: 0,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "12px",
              color: "var(--ink-primary)",
            }}
          >
            {file.path}
          </span>
          <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "10px", color: "var(--ink-dim)" }}>
            {tamano(file.size)}
          </span>
          {falloPdf && (
            <span role="alert" style={{ fontSize: "11px", color: "var(--error)" }}>
              {t("cards.cockpit.fileViewer.pdfFailed")}
            </span>
          )}
          {esMarkdown && (
            <button
              type="button"
              onClick={() => void exportarPdf()}
              disabled={exportando}
              aria-label={t("cards.cockpit.fileViewer.exportPdf")}
              title={t("cards.cockpit.fileViewer.exportPdf")}
              className="hitl-focusable disabled:opacity-40"
              style={{ background: "transparent", border: "none", cursor: "pointer", color: "var(--ink-muted)", padding: 4 }}
            >
              {exportando ? <Loader2 size={14} className="animate-spin" /> : <FileDown size={14} />}
            </button>
          )}
          <button
            type="button"
            onClick={() => void descargar()}
            disabled={bajando}
            aria-label={t("cards.cockpit.fileViewer.download")}
            title={t("cards.cockpit.fileViewer.download")}
            className="hitl-focusable disabled:opacity-40"
            style={{ background: "transparent", border: "none", cursor: "pointer", color: "var(--ink-muted)", padding: 4 }}
          >
            {bajando ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("cards.cockpit.fileViewer.closeAria")}
            title={t("cards.cockpit.fileViewer.closeTitle")}
            className="hitl-focusable"
            style={{ background: "transparent", border: "none", cursor: "pointer", color: "var(--ink-muted)", padding: 4 }}
          >
            <X size={15} />
          </button>
        </div>

        {/* Cuerpo */}
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: esMarkdown ? "18px 22px" : "12px 14px" }}>
          {contenido === null ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--ink-muted)", fontSize: "12px" }}>
              <Loader2 size={13} className="animate-spin" /> {t("cards.cockpit.fileViewer.loading")}
            </div>
          ) : "error" in contenido ? (
            <div role="alert" style={{ color: "var(--error)", fontSize: "13px" }}>
              {contenido.error}
            </div>
          ) : esMarkdown ? (
            <div style={{ maxWidth: 820, margin: "0 auto" }}>
              <AgentMarkdown>{contenido.text}</AgentMarkdown>
            </div>
          ) : (
            <pre
              style={{
                margin: 0,
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "12px",
                lineHeight: 1.55,
                color: "var(--ink-primary)",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
              }}
            >
              {contenido.text}
            </pre>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
