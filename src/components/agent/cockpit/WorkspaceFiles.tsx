"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, ExternalLink, Eye, FileDown, FolderOpen, Loader2, RefreshCw } from "lucide-react";
import {
  WORKSPACE_OPENERS,
  downloadSessionFile,
  downloadSessionFileAsPdf,
  getWorkspaceOpeners,
  isMarkdownPath,
  listSessionFiles,
  openSessionWorkspace,
  type SessionFile,
  type SessionFileKind,
  type WorkspaceOpener,
} from "@/lib/agent-api";
import { useT } from "@/lib/i18n";
import { useAgentProjects } from "@/stores/agentProjects";
import { useAgentSessions } from "@/stores/agentSessions";
import { useAgentStream } from "@/stores/agentStream";
import { AttachmentTypeIcon } from "../AttachmentBar";
import { FileViewer, isViewable } from "./FileViewer";

// ── Explorador de ficheros del workspace del chat (ADR 0005, D-163) ─────────────
//
// Muestra lo MISMO que la tool `list_workspace_files` le enseña a QUO (el backend usa
// una sola implementación para los dos) y permite descargar cualquier fichero. Hasta
// ahora el agente podía escribir en su workspace y el ingeniero no tenía forma de ver
// ni bajar el resultado: sólo lo leía de refilón en el output de una tool.
//
// Se refresca al montar, al cambiar de chat y cuando un turno TERMINA (un turno pudo
// escribir ficheros). No se sondea: el workspace sólo cambia por turnos o por adjuntos,
// y los dos pasan por este mismo store.

const ORDEN: SessionFileKind[] = ["attachment", "output", "research", "skill", "other"];

const MIME_POR_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  md: "text/markdown",
  markdown: "text/markdown",
  pdf: "application/pdf",
  csv: "text/csv",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

function mimeDe(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return MIME_POR_EXT[ext] ?? "application/octet-stream";
}

/** Toda cantidad con su unidad (D-85). */
function tamano(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function WorkspaceFiles() {
  const t = useT();
  const sessionId = useAgentStream((s) => s.sessionId);
  const isStreaming = useAgentStream((s) => s.isStreaming);
  // ADR 0018: en un chat de proyecto el listado es el del proyecto (mismo contrato); sólo
  // se nombra el proyecto para que el ingeniero sepa que lo comparten otros chats.
  const sesiones = useAgentSessions((s) => s.sessions);
  const proyectos = useAgentProjects((s) => s.projects);
  const pid = sesiones?.find((x) => x.id === sessionId)?.project_id;
  const proyecto = pid ? (proyectos?.find((p) => p.id === pid) ?? null) : null;
  /** `null` = cargando; `[]` = el backend dice que no hay ficheros. */
  const [ficheros, setFicheros] = useState<SessionFile[] | null>(null);
  const [bajando, setBajando] = useState<string | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  /** Fichero abierto en el visor (D-171): informes markdown, notas, CSV, logs… */
  const [abierto, setAbierto] = useState<SessionFile | null>(null);
  const streamingPrevio = useRef(isStreaming);

  // Siempre vía promesa: así también sirve desde un efecto sin setState síncrono.
  const recargar = useCallback(() => {
    const carga = sessionId ? listSessionFiles(sessionId) : Promise.resolve<SessionFile[]>([]);
    return carga.then((lista) => setFicheros(lista)); // degrada a [] por contrato
  }, [sessionId]);

  // Al montar y al cambiar de chat. Sin setState SÍNCRONO dentro del efecto (React 19,
  // `react-hooks/set-state-in-effect` — el mismo muro que CollapsibleSection documenta):
  // todo el estado se fija tras una promesa, como hace SessionPicker con su lista.
  useEffect(() => {
    let cancelado = false;
    const carga = sessionId ? listSessionFiles(sessionId) : Promise.resolve<SessionFile[]>([]);
    void carga.then((lista) => {
      if (!cancelado) setFicheros(lista);
    });
    return () => {
      cancelado = true;
    };
  }, [sessionId]);

  // Cuando un turno TERMINA (true → false): pudo escribir ficheros.
  useEffect(() => {
    const antes = streamingPrevio.current;
    streamingPrevio.current = isStreaming;
    if (!(antes && !isStreaming) || !sessionId) return;
    let cancelado = false;
    void listSessionFiles(sessionId).then((lista) => {
      if (!cancelado) setFicheros(lista);
    });
    return () => {
      cancelado = true;
    };
  }, [isStreaming, sessionId]);

  // «Abrir en…»: explorador, VS Code, Devin o terminal sobre la carpeta del workspace. Qué
  // programas hay se pide al abrir el menú (no en un efecto) y se recuerda en el componente.
  const [menuAbrir, setMenuAbrir] = useState(false);
  const [abridores, setAbridores] = useState<Record<WorkspaceOpener, boolean> | null>(null);
  const abrirRef = useRef<HTMLDivElement>(null);

  const alternarMenuAbrir = useCallback(() => {
    setMenuAbrir((v) => !v);
    if (abridores === null) void getWorkspaceOpeners().then(setAbridores);
  }, [abridores]);

  useEffect(() => {
    if (!menuAbrir) return;
    const fuera = (e: MouseEvent) => {
      if (abrirRef.current && !abrirRef.current.contains(e.target as Node)) setMenuAbrir(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuAbrir(false);
    };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("keydown", esc);
    };
  }, [menuAbrir]);

  const abrirEn = useCallback(
    async (destino: WorkspaceOpener) => {
      setMenuAbrir(false);
      if (!sessionId) return;
      setFallo(null);
      const error = await openSessionWorkspace(sessionId, destino);
      if (error) setFallo(t("cards.cockpit.workspaceFiles.openFailed", { error }));
    },
    [sessionId, t],
  );

  const descargar = useCallback(
    async (path: string) => {
      if (!sessionId) return;
      setBajando(path);
      setFallo(null);
      const ok = await downloadSessionFile(sessionId, path);
      setBajando(null);
      if (!ok) setFallo(t("cards.cockpit.workspaceFiles.downloadFailed", { path }));
    },
    [sessionId, t],
  );

  /** Ruta del `.md` que se está exportando a PDF (`null` = ninguna). */
  const [exportando, setExportando] = useState<string | null>(null);
  const exportarPdf = useCallback(
    async (path: string) => {
      if (!sessionId) return;
      setExportando(path);
      setFallo(null);
      const ok = await downloadSessionFileAsPdf(sessionId, path);
      setExportando(null);
      if (!ok) setFallo(t("cards.cockpit.workspaceFiles.pdfFailed", { path }));
    },
    [sessionId, t],
  );

  const grupos = ORDEN.map((kind) => ({
    kind,
    items: (ficheros ?? []).filter((f) => f.kind === kind),
  })).filter((g) => g.items.length > 0);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {proyecto && (
        <div
          title={proyecto.name}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "11px",
            color: "var(--ink-dim)",
            overflow: "hidden",
            whiteSpace: "nowrap",
            textOverflow: "ellipsis",
          }}
        >
          <FolderOpen size={12} style={{ flexShrink: 0 }} />
          <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
            {t("cards.cockpit.workspaceFiles.projectLabel", { name: proyecto.name })}
          </span>
        </div>
      )}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <span
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "11px",
            color: "var(--ink-muted)",
            letterSpacing: "0.04em",
          }}
        >
          {ficheros === null
            ? t("cards.cockpit.workspaceFiles.loading")
            : ficheros.length === 0
              ? t("cards.cockpit.workspaceFiles.empty")
              : t(
                  ficheros.length === 1
                    ? "cards.cockpit.workspaceFiles.countOne"
                    : "cards.cockpit.workspaceFiles.countMany",
                  { n: ficheros.length },
                )}
        </span>
        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <div ref={abrirRef} style={{ position: "relative" }}>
            <button
              type="button"
              onClick={alternarMenuAbrir}
              disabled={!sessionId}
              aria-label={t("cards.cockpit.workspaceFiles.openInAria")}
              aria-haspopup="menu"
              aria-expanded={menuAbrir}
              title={t("cards.cockpit.workspaceFiles.openInAria")}
              className="hitl-focusable"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 4,
                background: menuAbrir ? "var(--surface-3)" : "transparent",
                border: "none",
                borderRadius: "var(--radius-sm)",
                cursor: sessionId ? "pointer" : "not-allowed",
                padding: "4px 6px",
                color: "var(--ink-muted)",
                fontFamily: "var(--quasar-font-mono)",
                fontSize: "11px",
              }}
            >
              <ExternalLink size={13} />
              {t("cards.cockpit.workspaceFiles.openIn")}
            </button>
            {menuAbrir && (
              <div
                role="menu"
                style={{
                  position: "absolute",
                  right: 0,
                  top: "calc(100% + 4px)",
                  zIndex: 60,
                  minWidth: 210,
                  padding: "4px 0",
                  borderRadius: "var(--radius-md)",
                  background: "var(--surface-2)",
                  border: "1px solid var(--border)",
                  boxShadow: "0 10px 30px rgba(0,0,0,0.5)",
                }}
              >
                {WORKSPACE_OPENERS.map((destino) => {
                  const noInstalado = abridores !== null && !abridores[destino];
                  return (
                    <button
                      key={destino}
                      type="button"
                      role="menuitem"
                      disabled={noInstalado}
                      onClick={() => void abrirEn(destino)}
                      className="hitl-focusable"
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        width: "100%",
                        padding: "8px 12px",
                        background: "transparent",
                        border: "none",
                        cursor: noInstalado ? "not-allowed" : "pointer",
                        opacity: noInstalado ? 0.45 : 1,
                        textAlign: "left",
                        fontFamily: "var(--quasar-font-sans)",
                        fontSize: "13px",
                        color: "var(--ink-primary)",
                      }}
                    >
                      <span>{t(`cards.cockpit.workspaceFiles.openers.${destino}`)}</span>
                      {noInstalado && (
                        <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "10.5px", color: "var(--ink-dim)" }}>
                          {t("cards.cockpit.workspaceFiles.notInstalled")}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => void recargar()}
            aria-label={t("cards.cockpit.workspaceFiles.refreshAria")}
            title={t("cards.cockpit.workspaceFiles.refresh")}
            className="hitl-focusable"
            style={{ background: "transparent", border: "none", cursor: "pointer", padding: 4, color: "var(--ink-muted)" }}
          >
            <RefreshCw size={13} />
          </button>
        </div>
      </div>

      {fallo && (
        <div style={{ fontSize: "12px", color: "var(--error)" }} role="alert">
          {fallo}
        </div>
      )}

      {ficheros !== null && ficheros.length === 0 && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontSize: "12px",
            color: "var(--ink-dim)",
            padding: "8px 0",
          }}
        >
          <FolderOpen size={14} />
          <span>{t("cards.cockpit.workspaceFiles.emptyHint")}</span>
        </div>
      )}

      {grupos.map((g) => (
        <div key={g.kind} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div
            style={{
              fontFamily: "var(--quasar-font-mono)",
              fontSize: "10px",
              textTransform: "uppercase",
              letterSpacing: "0.12em",
              color: "var(--ink-dim)",
            }}
          >
            {t(`cards.cockpit.workspaceFiles.groups.${g.kind}`)}
          </div>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 2 }}>
            {g.items.map((f) => (
              <li
                key={f.path}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "6px 8px",
                  borderRadius: "var(--radius-sm)",
                  background: "var(--surface-2)",
                  border: "1px solid rgba(255,255,255,0.06)",
                  minWidth: 0,
                }}
              >
                <AttachmentTypeIcon mime={mimeDe(f.path)} color="var(--ink-muted)" />
                {/* Los ficheros de texto se ABREN en el visor al pulsar el nombre (D-171);
                    los binarios sólo se descargan. */}
                {isViewable(f.path) ? (
                  <button
                    type="button"
                    onClick={() => setAbierto(f)}
                    title={t("cards.cockpit.workspaceFiles.openTitle", { path: f.path })}
                    className="hitl-focusable"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      textAlign: "left",
                      background: "transparent",
                      border: "none",
                      padding: 0,
                      cursor: "pointer",
                      fontSize: "12px",
                      color: "var(--electric)",
                    }}
                  >
                    {f.path}
                  </button>
                ) : (
                  <span
                    title={f.path}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      fontSize: "12px",
                      color: "var(--ink-primary)",
                    }}
                  >
                    {f.path}
                  </span>
                )}
                <span
                  style={{
                    fontFamily: "var(--quasar-font-mono)",
                    fontSize: "10px",
                    color: "var(--ink-dim)",
                    flexShrink: 0,
                  }}
                >
                  {tamano(f.size)}
                </span>
                {isViewable(f.path) && (
                  <button
                    type="button"
                    onClick={() => setAbierto(f)}
                    aria-label={t("cards.cockpit.workspaceFiles.viewAria", { path: f.path })}
                    title={t("cards.cockpit.workspaceFiles.view")}
                    className="hitl-focusable"
                    style={{ background: "transparent", border: "none", cursor: "pointer", padding: 2, color: "var(--ink-muted)", flexShrink: 0 }}
                  >
                    <Eye size={13} />
                  </button>
                )}
                {isMarkdownPath(f.path) && (
                  <button
                    type="button"
                    onClick={() => void exportarPdf(f.path)}
                    disabled={exportando === f.path}
                    aria-label={t("cards.cockpit.workspaceFiles.exportPdfAria", { path: f.path })}
                    title={t("cards.cockpit.workspaceFiles.exportPdf")}
                    className="hitl-focusable disabled:opacity-40"
                    style={{ background: "transparent", border: "none", cursor: "pointer", padding: 2, color: "var(--ink-muted)", flexShrink: 0 }}
                  >
                    {exportando === f.path ? <Loader2 size={13} className="animate-spin" /> : <FileDown size={13} />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void descargar(f.path)}
                  disabled={bajando === f.path}
                  aria-label={t("cards.cockpit.workspaceFiles.downloadAria", { path: f.path })}
                  title={t("cards.cockpit.workspaceFiles.download")}
                  className="hitl-focusable disabled:opacity-40"
                  style={{
                    background: "transparent",
                    border: "none",
                    cursor: "pointer",
                    padding: 2,
                    color: "var(--ink-muted)",
                    flexShrink: 0,
                  }}
                >
                  <Download size={13} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}

      {abierto && sessionId && (
        <FileViewer sessionId={sessionId} file={abierto} onClose={() => setAbierto(null)} />
      )}
    </div>
  );
}
