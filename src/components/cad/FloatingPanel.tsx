"use client";

// FloatingPanel (09-28, rediseño del editor CAD) — el contenedor de los paneles que FLOTAN
// sobre el visor a pantalla completa (árbol a la izquierda, parámetros a la derecha).
// Superficie translúcida con blur, cabecera de 46px (título Inter 13 semibold + insignias +
// chevron de plegado) y cuerpo con scroll propio; plegado ⇒ una pastilla con el título y el
// resumen, en la misma esquina. Sin copy propio salvo el `aria-label` del chevron (`t`).

import type { CSSProperties, ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useT } from "@/lib/i18n";

export interface FloatingPanelProps {
  title: ReactNode;
  /** Insignias/metadatos a la derecha del título. */
  badges?: ReactNode;
  side: "left" | "right";
  width: number;
  open: boolean;
  onToggle: () => void;
  /** Resumen mono de la pastilla plegada (p. ej. «9 pasos» o el paso seleccionado). */
  collapsedSummary?: ReactNode;
  /** Icono de la pastilla plegada. */
  collapsedIcon?: ReactNode;
  children: ReactNode;
  /** Etiqueta accesible del panel (`aria-label` del `<aside>`). */
  label: string;
  /** Píxeles que el panel deja libres por abajo (HUD del visor a la izquierda, cubo a la derecha). */
  bottomReserve?: number;
}

const surface: CSSProperties = {
  background: "rgba(24,29,35,0.94)",
  border: "1px solid rgba(255,255,255,0.12)",
  boxShadow: "0 12px 32px rgba(0,0,0,0.45)",
  backdropFilter: "blur(10px)",
};

export function FloatingPanel({ title, badges, side, width, open, onToggle, collapsedSummary, collapsedIcon, children, label, bottomReserve = 0 }: FloatingPanelProps) {
  const t = useT();
  const anchor: CSSProperties = side === "left" ? { left: "16px" } : { right: "16px" };
  if (!open) {
    return (
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={false}
        aria-label={t("cad.editor.expandPanel", { panel: label })}
        title={t("cad.editor.expandPanel", { panel: label })}
        className="absolute flex items-center gap-3 rounded-xl px-3 transition-colors hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
        style={{ ...surface, ...anchor, top: "16px", height: "44px", color: "var(--ink-primary)", cursor: "pointer" }}
      >
        {collapsedIcon}
        <span className="flex flex-col items-start gap-0.5">
          <span style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "12px", fontWeight: 600 }}>{title}</span>
          {collapsedSummary ? (
            <span style={{ fontFamily: "var(--quasar-font-mono)", fontSize: "10px", color: "var(--ink-dim)" }}>{collapsedSummary}</span>
          ) : null}
        </span>
        <ChevronDown size={16} aria-hidden="true" style={{ color: "var(--ink-dim)" }} />
      </button>
    );
  }
  return (
    <aside
      aria-label={label}
      className="absolute flex flex-col overflow-hidden rounded-xl"
      style={{ ...surface, ...anchor, top: "16px", width: `${width}px`, maxHeight: `calc(100% - ${16 + bottomReserve}px)` }}
    >
      <div className="flex shrink-0 items-center gap-2" style={{ height: "46px", padding: "0 10px 0 16px", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
        <span className="truncate" style={{ fontFamily: "var(--quasar-font-sans)", fontSize: "13px", fontWeight: 600, color: "var(--ink-primary)" }}>
          {title}
        </span>
        {badges}
        <span className="flex-1" />
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={true}
          aria-label={t("cad.editor.collapsePanel", { panel: label })}
          title={t("cad.editor.collapsePanel", { panel: label })}
          className="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
          style={{ background: "transparent", border: "none", color: "var(--ink-dim)", padding: 0 }}
        >
          <ChevronUp size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">{children}</div>
    </aside>
  );
}

export default FloatingPanel;
