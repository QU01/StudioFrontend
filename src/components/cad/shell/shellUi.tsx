"use client";

// Piezas compartidas de la carcasa CAD (CV-1): textos de un comando (con caída honesta si una
// clave del catálogo no está traducida), atajos legibles, estilos con tokens y un desplegable
// mínimo (cierra con Esc y con clic fuera). Sin hex: todo color es `var(--…)`.

import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { formatShortcut, type CadCommand } from "@/lib/cadCommands";
import type { Translate } from "@/lib/i18n";

/** `t(key)` o null si la clave no existe (el runtime devuelve la ruta tal cual). */
export function tOrNull(t: Translate, key: string | undefined, vars?: Record<string, string | number>): string | null {
  if (!key) return null;
  const s = t(key, vars);
  return s === key ? null : s;
}

/** Etiqueta visible del comando: su `label_key`; si falta, la del op (`cad.ops.<op>`); si no, el id. */
export function commandLabel(t: Translate, cmd: CadCommand): string {
  return tOrNull(t, cmd.label_key) ?? (cmd.op ? tOrNull(t, `cad.ops.${cmd.op}`) : null) ?? cmd.id;
}

export function isMacPlatform(): boolean {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
}

export function shortcutText(t: Translate, shortcut: string | null | undefined): string | null {
  if (!shortcut) return null;
  const mac = isMacPlatform();
  return formatShortcut(shortcut, {
    mod: t(mac ? "cad.shell.keys.modMac" : "cad.shell.keys.mod"),
    shift: t("cad.shell.keys.shift"),
    alt: t("cad.shell.keys.alt"),
    keys: {
      Enter: t("cad.shell.keys.Enter"),
      Escape: t("cad.shell.keys.Escape"),
      Delete: t("cad.shell.keys.Delete"),
      End: t("cad.shell.keys.End"),
      Home: t("cad.shell.keys.Home"),
    },
  });
}

export const MONO = "var(--quasar-font-mono)";
export const SANS = "var(--quasar-font-sans)";

export const iconButton: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: 30,
  height: 30,
  border: 0,
  borderRadius: "var(--radius-control)",
  background: "transparent",
  color: "var(--ink-muted)",
  cursor: "pointer",
};

export const kbdStyle: CSSProperties = {
  fontFamily: MONO,
  fontSize: "11px",
  padding: "0 5px",
  border: "1px solid var(--border-strong)",
  borderRadius: "var(--radius-xs)",
  color: "var(--ink-muted)",
  lineHeight: "16px",
};

export const floatBox: CSSProperties = {
  background: "var(--surface-2)",
  border: "1px solid var(--border-strong)",
  borderRadius: "var(--radius-md)",
  boxShadow: "var(--cad-shadow-float)",
};

export const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]";

export function primaryButton(disabled = false): CSSProperties {
  return {
    height: 30,
    padding: "0 16px",
    border: 0,
    borderRadius: "var(--radius-control)",
    background: "var(--electric)",
    color: "var(--surface-0)",
    fontWeight: 600,
    fontSize: "12px",
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.5 : 1,
  };
}

export function secondaryButton(disabled = false): CSSProperties {
  return {
    height: 30,
    padding: "0 14px",
    border: "1px solid var(--border-strong)",
    borderRadius: "var(--radius-control)",
    background: "transparent",
    color: "var(--ink-primary)",
    fontSize: "12px",
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.5 : 1,
  };
}

/** Separación entre el ancla y el desplegable, y margen mínimo respecto al borde de la ventana. */
const POPOVER_GAP = 4;
const POPOVER_MARGIN = 8;

/**
 * Desplegable anclado al contenedor que lo declara. Esc o clic fuera ⇒ `onClose`.
 *
 * Se pinta en un portal sobre `document.body` con `position: fixed`: la cinta desplaza en
 * horizontal (`overflow-x: auto`), y eso recorta también en vertical cualquier hijo absoluto, así
 * que un desplegable dentro de ella quedaba cortado por el borde inferior. La posición se calcula
 * del rectángulo del ancla y se escribe en el estilo del nodo (sin estado de React); si no cabe
 * hacia su lado, se abre hacia el otro, y nunca se sale de la ventana.
 */
export function Popover({ open, onClose, children, label, align = "left", width = 240, above = false }: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  label: string;
  align?: "left" | "right" | "center";
  width?: number;
  /** Se abre hacia arriba (barra de estado, barra de navegación). */
  above?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const host = anchorRef.current?.parentElement;
      const el = ref.current;
      if (!host || !el) return;
      const a = host.getBoundingClientRect();
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const wanted = align === "right" ? a.right - w : align === "center" ? a.left + a.width / 2 - w / 2 : a.left;
      const left = Math.max(POPOVER_MARGIN, Math.min(wanted, vw - w - POPOVER_MARGIN));
      const below = a.bottom + POPOVER_GAP;
      const over = a.top - h - POPOVER_GAP;
      const fitsBelow = below + h <= vh - POPOVER_MARGIN;
      const fitsOver = over >= POPOVER_MARGIN;
      const top = above ? (fitsOver || !fitsBelow ? over : below) : fitsBelow || !fitsOver ? below : over;
      el.style.left = `${Math.round(left)}px`;
      el.style.top = `${Math.round(Math.max(POPOVER_MARGIN, top))}px`;
      el.style.visibility = "visible";
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, align, above]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open, onClose]);
  if (!open || typeof document === "undefined") return null;
  return (
    <>
      <span ref={anchorRef} hidden aria-hidden="true" />
      {createPortal(
        <div
          ref={ref}
          role="menu"
          aria-label={label}
          className="fixed z-50 flex flex-col"
          style={{
            ...floatBox,
            left: 0,
            top: 0,
            visibility: "hidden",
            minWidth: width,
            maxWidth: `calc(100vw - ${2 * POPOVER_MARGIN}px)`,
            maxHeight: `calc(100vh - ${2 * POPOVER_MARGIN}px)`,
            overflowY: "auto",
            padding: 4,
          }}
        >
          {children}
        </div>,
        document.body,
      )}
    </>
  );
}

/** Fila de menú (desplegables, menú contextual): icono 14 + etiqueta + atajo; apagada con motivo. */
export function MenuRow({ icon, label, shortcut, disabled, reason, tone, onClick, autoFocus }: {
  icon: ReactNode;
  label: string;
  shortcut?: string | null;
  disabled?: boolean;
  reason?: string | null;
  tone?: "script" | "error";
  onClick: () => void;
  autoFocus?: boolean;
}) {
  const color = disabled ? "var(--ink-dim)" : tone === "script" ? "var(--script)" : tone === "error" ? "var(--error)" : "var(--ink-primary)";
  return (
    <button
      type="button"
      role="menuitem"
      aria-disabled={disabled || undefined}
      title={disabled && reason ? reason : undefined}
      autoFocus={autoFocus}
      onClick={() => {
        if (!disabled) onClick();
      }}
      className={`flex w-full items-center gap-2 text-left hover:bg-[var(--selection-bg)] focus:bg-[var(--selection-bg)] ${focusRing}`}
      style={{ minHeight: 28, padding: "0 10px", border: 0, borderRadius: "var(--radius-sm)", background: "transparent", color, fontSize: "12.5px", cursor: disabled ? "default" : "pointer" }}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {disabled && reason ? <span className="truncate" style={{ fontSize: "11px", color: "var(--ink-dim)", maxWidth: 160 }}>{reason}</span> : null}
      {shortcut ? <span style={{ fontFamily: MONO, fontSize: "11px", color: "var(--ink-dim)" }}>{shortcut}</span> : null}
    </button>
  );
}

export function MenuSeparator() {
  return <div role="separator" style={{ height: 1, margin: "4px 0", background: "var(--border-strong)" }} />;
}
