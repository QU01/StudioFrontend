"use client";

// ScriptPane (09-16, 09-UI-SPEC §S2.6; D-146, D-147, D-115, CAD-20) — panel inferior del
// editor CAD con el script CadQuery ÍNTEGRO.
//
//   · Modo árbol (derivado): Monaco `readOnly`, python, `vs-dark`, 13px, números de línea. El
//     script lo compila el backend (cabecera `# generado por Quasar Studio · optree/1.0 · {hash}`
//     + cabecera declarativa de parámetros) y es ejecutable en CadQuery puro (SC-4). El badge
//     `hash {sha[:12]}` se cruza con el árbol: mientras el árbol editado y el script guardado
//     difieren se muestra `desincronizado — regenerando` (T-09-13).
//   · `Editar como script libre` (sólo en modo árbol) ⇒ diálogo de confirmación IRREVERSIBLE
//     con CTA neutro (`--surface-3`, sin auto-foco). No existe ninguna vuelta al árbol (D-147).
//   · Modo libre: Monaco editable, `Ejecutar script` (`Play`) manda el texto al MISMO sandbox
//     del worker vía `previewCadDraft` (el navegador nunca evalúa Python, T-09-03); los errores
//     del sandbox (`Módulos permitidos: cadquery, math, numpy`) y el stderr se pintan íntegros
//     como texto React escapado (T-09-12).
//   · Copiar / Descargar .py en ambos modos; colapsable a una barra de 40px (UI-SPEC §Spacing).
//   · Copy por `t` bajo `cad.script.*` (D-162). Cero dependencias nuevas: Monaco
//     ya está instalado (patrón `CustomPythonEditorModal`).

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { ChevronDown, ChevronUp, Copy, Download, LockOpen, Play, Sparkles } from "lucide-react";
import { toast } from "sonner";
import type { CadDraft } from "@/lib/cadGenerators";
import { Badge, Notice, SectionTitle, labelStyle, monoStyle } from "@/components/phy/ui";
import { useT, type Translate } from "@/lib/i18n";

const MonacoEditor = dynamic(() => import("@/components/ui/MonacoEditor"), { ssr: false });

/** Estado de la ejecución del script libre que mantiene el editor. */
export interface ScriptRunState {
  running: boolean;
  /** Segundos transcurridos de la ejecución en curso. */
  elapsedS: number;
  /** Mensaje íntegro (código + mensaje del sandbox / del worker) o null. */
  error: string | null;
  /** `stderr_tail` del worker, íntegro, o null. */
  stderr: string | null;
}

export interface ScriptPaneProps {
  draft: CadDraft;
  /** `script_sha256` del último árbol compilado por el backend, o null si aún no se sabe. */
  treeHash: string | null;
  /** Hay ediciones del árbol pendientes de guardar (el script en disco va por detrás). */
  treeDirty?: boolean;
  /** Sólo lectura global (sin CadQuery): nada de convertir, editar ni ejecutar. */
  readOnly: boolean;
  /** Modo tarjeta (panel inferior colapsable). Ignorado con `fill`. */
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onConvertToFree(): Promise<void>;
  /** Texto en edición en modo libre (null ⇒ `draft.script`). */
  script?: string | null;
  onScriptChange: (script: string) => void;
  onRunScript: () => void;
  runState: ScriptRunState;
  /**
   * 09-28 (rediseño): pestaña «Código» del editor — el panel ocupa TODO el alto disponible
   * (cabecera 44px · Monaco flexible · barra de estado 28px), sin colapsar, y admite un panel
   * lateral (`aside`, las sugerencias de QUO) y su toggle en la cabecera (`quo`).
   */
  fill?: boolean;
  quo?: { open: boolean; pending: number; onToggle: () => void } | null;
  aside?: ReactNode;
}

const PANE_HEIGHT = 240;
const BAR_HEIGHT = 40;
const HEADER_PREFIX = "# generado por Quasar Studio";
/** Lenguaje del script (nombre propio, no copy traducible). */
const SCRIPT_LANG = "python";

const ghostButtonClass =
  "inline-flex h-8 items-center gap-2 rounded-lg px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50";
const ghostButtonStyle: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "13px",
  background: "transparent",
  color: "var(--ink-muted)",
  border: "1px solid var(--surface-3)",
  cursor: "pointer",
};
const iconButtonClass =
  "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]";
const neutralButtonStyle: CSSProperties = {
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "13px",
  background: "var(--surface-3)",
  color: "var(--ink-primary)",
  border: "1px solid rgba(255,255,255,0.10)",
  cursor: "pointer",
};

function downloadText(name: string, text: string) {
  const blob = new Blob([text], { type: "text/x-python" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function safeFileName(name: string): string {
  const base = name.trim().replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  return `${base || "script"}.py`;
}

/** Diálogo de confirmación irreversible (UI-SPEC "S2 — pasar a script libre"). */
function ConvertDialog({ t, busy, onConfirm, onCancel }: { t: Translate; busy: boolean; onConfirm: () => void; onCancel: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.55)" }} onClick={onCancel} role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("cad.script.convertTitle")}
        className="flex w-full max-w-lg flex-col gap-4 rounded-xl p-6"
        style={{ background: "var(--surface-2)", border: "1px solid rgba(255,255,255,0.06)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <SectionTitle>{t("cad.script.convertTitle")}</SectionTitle>
        <p style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "14px", lineHeight: 1.5, color: "var(--ink-muted)" }}>
          {t("cad.script.convertBody")}
        </p>
        {/* CTA NEUTRO y sin auto-foco: un click reflejo no debe perder el árbol (UI-SPEC §Color). */}
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={onCancel} className={ghostButtonClass} style={ghostButtonStyle}>
            {t("cad.common.cancel")}
          </button>
          <button type="button" onClick={onConfirm} disabled={busy} className={`${ghostButtonClass} px-4`} style={neutralButtonStyle}>
            {t("cad.script.convertCta")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ScriptPane({
  draft,
  treeHash,
  treeDirty = false,
  readOnly,
  collapsed = false,
  onToggleCollapse,
  onConvertToFree,
  script = null,
  onScriptChange,
  onRunScript,
  runState,
  fill = false,
  quo,
  aside,
}: ScriptPaneProps) {
  const t = useT();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [converting, setConverting] = useState(false);

  const derived = draft.mode === "optree";
  const value = script ?? draft.script ?? "";
  const sha = draft.script_sha256 ?? "";
  const outOfSync = derived && (treeDirty || (treeHash !== null && treeHash !== sha));
  const editable = !derived && !readOnly;
  const showHeaderInfo = !derived && value.startsWith(HEADER_PREFIX);
  const lineCount = value ? value.split("\n").length : 0;

  const copy = () => {
    const clip = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
    if (!clip || typeof clip.writeText !== "function") {
      toast.error(t("cad.script.copyFailed"));
      return;
    }
    void clip.writeText(value).then(
      () => toast.success(t("cad.script.copied")),
      () => toast.error(t("cad.script.copyFailed")),
    );
  };

  const confirmConvert = () => {
    setConverting(true);
    void onConvertToFree().finally(() => {
      setConverting(false);
      setConfirmOpen(false);
    });
  };

  const showEditor = fill || !collapsed;

  const header = (
    <div
      className="flex shrink-0 items-center gap-2 px-4 flex-wrap"
      style={{ minHeight: `${fill ? 44 : BAR_HEIGHT}px`, borderBottom: fill ? "1px solid rgba(255,255,255,0.08)" : undefined }}
    >
      <span style={{ ...labelStyle, color: "var(--electric)" }}>{derived ? t("cad.script.eyebrowDerived") : t("cad.script.eyebrowFree")}</span>
      {!value ? (
        <span style={{ ...labelStyle, textTransform: "none", letterSpacing: 0 }} aria-busy="true">
          {t("cad.script.generating")}
        </span>
      ) : outOfSync ? (
        <Badge tone="warn">{t("cad.script.outOfSync")}</Badge>
      ) : sha ? (
        <>
          <Badge tone="dim">
            <span title={sha}>{t("cad.script.hash", { sha: sha.slice(0, 12) })}</span>
          </Badge>
          {derived && fill ? <Badge tone="ok">{t("cad.script.inSync")}</Badge> : null}
        </>
      ) : null}
      <span className="flex-1" />
      {!derived ? (
        <button
          type="button"
          onClick={onRunScript}
          disabled={!editable || runState.running || !value.trim()}
          title={readOnly ? t("cad.script.editFreeReadOnly") : undefined}
          className={ghostButtonClass}
          style={ghostButtonStyle}
        >
          <Play size={14} aria-hidden="true" />
          {runState.running ? t("cad.script.running", { t: runState.elapsedS }) : t("cad.script.run")}
        </button>
      ) : null}
      <button type="button" onClick={copy} disabled={!value} className={ghostButtonClass} style={ghostButtonStyle}>
        <Copy size={14} aria-hidden="true" />
        {t("cad.common.copy")}
      </button>
      <button type="button" onClick={() => downloadText(safeFileName(draft.name), value)} disabled={!value} className={ghostButtonClass} style={ghostButtonStyle}>
        <Download size={14} aria-hidden="true" />
        {t("cad.common.downloadPy")}
      </button>
      {derived ? (
        <button
          type="button"
          onClick={() => setConfirmOpen(true)}
          disabled={readOnly}
          title={readOnly ? t("cad.script.editFreeReadOnly") : undefined}
          className={ghostButtonClass}
          style={{ ...ghostButtonStyle, color: "var(--warning)", borderColor: "rgba(245,158,11,0.45)" }}
        >
          <LockOpen size={14} aria-hidden="true" />
          {t("cad.script.editFree")}
        </button>
      ) : null}
      {quo ? (
        <>
          <span aria-hidden="true" style={{ width: "1px", height: "22px", background: "rgba(255,255,255,0.12)", margin: "0 2px" }} />
          <button
            type="button"
            onClick={quo.onToggle}
            aria-pressed={quo.open}
            aria-label={t("cad.quo.toggle")}
            title={t("cad.quo.toggle")}
            className={ghostButtonClass}
            style={{
              ...ghostButtonStyle,
              fontFamily: "var(--quasar-font-sans)",
              fontWeight: 600,
              background: quo.open ? "rgba(58,160,255,0.12)" : "transparent",
              color: quo.open ? "var(--electric-bright)" : "var(--ink-muted)",
              borderColor: quo.open ? "rgba(58,160,255,0.5)" : "var(--surface-3)",
            }}
          >
            <Sparkles size={14} aria-hidden="true" />
            {t("cad.quo.short")}
            {quo.pending > 0 ? <Badge tone="warn">{quo.pending}</Badge> : null}
          </button>
        </>
      ) : null}
      {!fill && onToggleCollapse ? (
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? t("cad.script.expand") : t("cad.script.collapse")}
          aria-expanded={!collapsed}
          className={iconButtonClass}
          style={{ color: "var(--ink-muted)", background: "transparent", border: "1px solid var(--surface-3)" }}
        >
          {collapsed ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
        </button>
      ) : null}
    </div>
  );

  const editor = showEditor ? (
    <div className={fill ? "flex min-h-0 flex-1 flex-col gap-3 p-3" : "flex flex-col gap-3 px-4 pb-4"}>
      {showHeaderInfo ? <span style={{ ...labelStyle, textTransform: "none", letterSpacing: 0 }}>{t("cad.script.headerInfo")}</span> : null}
      {/* Monaco recibe SIEMPRE `value` como string: el script jamás se interpreta como HTML. */}
      <div
        className={fill ? "min-h-0 flex-1" : undefined}
        style={{ height: fill ? undefined : `${PANE_HEIGHT}px`, borderRadius: "8px", overflow: "hidden", background: "var(--surface-0)" }}
      >
        <MonacoEditor
          height="100%"
          language="python"
          theme="vs-dark"
          value={value}
          onChange={editable ? (v) => onScriptChange(v ?? "") : undefined}
          loading={<span style={{ ...monoStyle, fontSize: "12px" }}>{t("cad.script.loadingEditor")}</span>}
          options={{
            readOnly: !editable,
            fontSize: 13,
            lineNumbers: "on",
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            tabSize: 4,
            wordWrap: "off",
            automaticLayout: true,
            renderLineHighlight: editable ? "line" : "none",
            domReadOnly: !editable,
            padding: { top: 8, bottom: 8 },
            scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
          }}
        />
      </div>
      {/* Errores del sandbox / del worker ÍNTEGROS (UI-SPEC "S2 — sandbox", T-09-12). */}
      {runState.error ? (
        <Notice tone="err">
          {runState.error}
          {runState.stderr ? (
            <>
              {"\n"}
              <span style={labelStyle}>{t("cad.script.stderr")}</span>
              <pre
                style={{
                  margin: "4px 0 0",
                  maxHeight: "30vh",
                  overflow: "auto",
                  fontFamily: "var(--quasar-font-mono)",
                  fontSize: "12px",
                  lineHeight: 1.5,
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                }}
              >
                {runState.stderr}
              </pre>
            </>
          ) : null}
        </Notice>
      ) : null}
    </div>
  ) : null;

  const statusBar = fill ? (
    <div
      className="flex shrink-0 items-center gap-3.5 px-4"
      style={{ height: "28px", borderTop: "1px solid rgba(255,255,255,0.08)", fontFamily: "var(--quasar-font-mono)", fontSize: "10.5px", color: "var(--ink-dim)" }}
    >
      <span>{SCRIPT_LANG}</span>
      <span>{draft.optree?.optree_schema_version ?? "optree/1.0"}</span>
      <span>{t("cad.script.lines", { n: lineCount })}</span>
      <span className="flex-1" />
      <span>{derived ? t("cad.script.readOnlyDerived") : t("cad.script.freeEditable")}</span>
    </div>
  ) : null;

  const dialog = confirmOpen ? (
    <ConvertDialog t={t} busy={converting} onConfirm={confirmConvert} onCancel={() => (converting ? undefined : setConfirmOpen(false))} />
  ) : null;

  if (fill) {
    return (
      <section aria-label={t("cad.script.editorLabel")} className="flex h-full min-h-0 w-full" style={{ background: "var(--surface-1)" }}>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {header}
          {editor}
          {statusBar}
        </div>
        {aside}
        {dialog}
      </section>
    );
  }

  return (
    <section
      aria-label={t("cad.script.editorLabel")}
      className="flex flex-col rounded-lg"
      style={{ background: "var(--surface-1)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      {header}
      {editor}
      {dialog}
    </section>
  );
}

export default ScriptPane;
