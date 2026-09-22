"use client";

// HooksCodeLauncher — columna derecha del editor de Modelos de Dominio.
//
// El HooksCodePanel embebido en la columna quedaba en miniatura (Monaco de media
// columna, features_src a 160 px): inutilizable para escribir un forward real. Aquí
// la columna sólo muestra un resumen + vista previa del forward_src, y el editor
// completo se abre en un modal a casi toda la pantalla (patrón
// CustomPythonEditorModal: overlay z-[200], 96vw × 93vh, Escape cierra).
//
// La edición es EN VIVO: cada cambio del modal parchea el spec igual que antes
// (onForwardChange/onFeaturesChange/onResidualChange marcan dirty en el editor), así
// que cerrar el modal nunca descarta nada; publicar sigue siendo el botón de guardar.
// SEGURIDAD (T-02-28): igual que el panel, esto es sólo texto; nada se ejecuta aquí.

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Code2, Maximize2, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { HooksCodePanel, type ResidualSpecEditable } from "./HooksCodePanel";

interface HooksCodeLauncherProps {
  forwardSrc: string;
  onForwardChange: (src: string) => void;
  featuresSrc: string;
  onFeaturesChange: (src: string) => void;
  residual: ResidualSpecEditable;
  onResidualChange: (next: ResidualSpecEditable) => void;
}

const PREVIEW_LINES = 16;

function countLines(src: string): number {
  return src.trim() === "" ? 0 : src.replace(/\s+$/, "").split("\n").length;
}

export function HooksCodeLauncher(props: HooksCodeLauncherProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { forwardSrc, featuresSrc, residual } = props;

  const forwardLines = countLines(forwardSrc);
  const preview = forwardSrc.split("\n").slice(0, PREVIEW_LINES).join("\n");
  const truncated = forwardLines > PREVIEW_LINES;

  const chipStyle: React.CSSProperties = {
    fontFamily: "var(--quasar-font-mono)",
    background: "var(--surface-2)",
    border: "1px solid var(--border)",
    color: "var(--ink-muted)",
  };

  return (
    <>
      <div
        className="flex flex-col gap-3 rounded-xl p-4"
        style={{ background: "var(--surface-1)", border: "1px solid var(--border)" }}
        data-tour="dm-hooks"
      >
        <div className="flex items-center gap-2">
          <Code2 size={16} style={{ color: "var(--electric)", flexShrink: 0 }} />
          <span
            className="text-[length:var(--text-xs)] uppercase"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              letterSpacing: "0.20em",
              color: "var(--ink-dim)",
            }}
          >
            {t("domainModels.hooks.cardTitle")}
          </span>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="ml-auto inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[length:var(--text-sm)] font-medium transition-colors"
            style={{
              fontFamily: "var(--quasar-font-sans)",
              color: "var(--ink-primary)",
              background: "color-mix(in srgb, var(--electric) 18%, var(--surface-2))",
              border: "1px solid color-mix(in srgb, var(--electric) 45%, transparent)",
            }}
          >
            <Maximize2 size={14} /> {t("domainModels.hooks.openEditor")}
          </button>
        </div>

        <div className="flex flex-wrap gap-2 text-[length:var(--text-xs)]">
          <span className="rounded px-2 py-0.5" style={chipStyle}>
            {t("domainModels.hooks.summaryForward", { lines: forwardLines })}
          </span>
          <span className="rounded px-2 py-0.5" style={chipStyle}>
            {featuresSrc.trim()
              ? t("domainModels.hooks.summaryFeaturesSet")
              : t("domainModels.hooks.summaryFeaturesEmpty")}
          </span>
          <span className="rounded px-2 py-0.5" style={chipStyle}>
            {t("domainModels.hooks.summaryResiduals", { count: residual.terms.length })}
          </span>
        </div>

        {/* Vista previa: clic en cualquier parte abre el editor completo. */}
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t("domainModels.hooks.openEditor")}
          className="relative block w-full overflow-hidden rounded-md text-left"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
        >
          <pre
            className="m-0 overflow-hidden px-3 py-2 text-[12px]"
            style={{
              fontFamily: "var(--quasar-font-mono)",
              color: forwardLines ? "var(--ink-muted)" : "var(--ink-dim)",
              lineHeight: 1.5,
              maxHeight: `${PREVIEW_LINES * 1.5 + 1}em`,
              whiteSpace: "pre",
            }}
          >
            {forwardLines ? preview : t("domainModels.hooks.emptyForward")}
          </pre>
          {truncated ? (
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-10"
              style={{ background: "linear-gradient(transparent, var(--surface-2))" }}
            />
          ) : null}
        </button>

        <p
          className="text-[length:var(--text-xs)]"
          style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-dim)" }}
        >
          {t("domainModels.hooks.liveEditNote")}
        </p>
      </div>

      {open ? <HooksCodeModal {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function HooksCodeModal({
  onClose,
  ...panelProps
}: HooksCodeLauncherProps & { onClose: () => void }) {
  const t = useT();

  useEffect(() => {
    // Escape cierra, salvo que Monaco lo haya consumido (cerrar sugerencias/búsqueda).
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    }
    window.addEventListener("keydown", onKey);
    // Sin scroll del formulario detrás del modal.
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  // Portal: la columna es `sticky` y un ancestro con transform/filter rompería el
  // `position: fixed` del overlay.
  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/75 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("domainModels.hooks.modalTitle")}
        className="flex flex-col w-[96vw] h-[93vh] rounded-xl shadow-2xl overflow-hidden"
        style={{ background: "var(--surface-0)", border: "1px solid var(--border)" }}
      >
        <div
          className="flex items-center gap-3 px-5 py-3 shrink-0"
          style={{ background: "var(--surface-1)", borderBottom: "1px solid var(--border)" }}
        >
          <Code2 size={16} style={{ color: "var(--electric)" }} />
          <span
            className="text-[length:var(--text-sm)] font-semibold"
            style={{ fontFamily: "var(--quasar-font-sans)", color: "var(--ink-primary)" }}
          >
            {t("domainModels.hooks.modalTitle")}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md px-3 py-1.5 text-[length:var(--text-sm)] font-semibold transition-colors"
              style={{
                fontFamily: "var(--quasar-font-sans)",
                color: "var(--ink-primary)",
                border: "1px solid color-mix(in srgb, var(--electric) 50%, transparent)",
              }}
            >
              {t("domainModels.hooks.done")}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t("domainModels.hooks.closeLabel")}
              className="rounded p-1 transition-colors"
              style={{ color: "var(--ink-dim)" }}
            >
              <X size={16} />
            </button>
          </div>
        </div>
        <div className="flex-1 min-h-0 p-3">
          <HooksCodePanel {...panelProps} expanded />
        </div>
      </div>
    </div>,
    document.body,
  );
}
