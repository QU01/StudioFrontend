"use client";

// Cascarón común de los selectores del editor de artículos (10-10): mismo cromo
// oscuro que PublishDialog (overlay + panel con la línea cian arriba), cabecera con
// icono, cuerpo con scroll y pie con acciones. Sin `backdrop-blur` en el overlay
// ni transforms en el panel: el editor de código de CustomJS (`fixed`, z-200) se
// abre DENTRO de este selector y no debe quedar atrapado en un containing block.

import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";

export interface PickerShellProps {
  isOpen: boolean;
  onClose: () => void;
  icon: ReactNode;
  heading: string;
  /** Texto pequeño bajo el título. */
  hint?: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Clase de anchura del panel (por defecto `max-w-2xl`). */
  widthClass?: string;
  /** Si es true el cuerpo no hace scroll (el hijo gestiona su propio layout). */
  fixedBody?: boolean;
}

export function PickerShell({ isOpen, onClose, icon, heading, hint, children, footer, widthClass = "max-w-2xl", fixedBody = false }: PickerShellProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 p-4" onMouseDown={onClose} role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={heading}
        className={`w-full ${widthClass} max-h-[92vh] flex flex-col bg-[#161b22] border border-white/10 rounded-xl shadow-2xl overflow-hidden relative`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-[#00f0ff] to-transparent opacity-70" />
        <div className="flex items-start justify-between gap-3 p-4 border-b border-white/5">
          <div className="min-w-0">
            <h3 className="text-lg font-semibold text-white/90 flex items-center gap-2">
              <span className="text-[#00f0ff]">{icon}</span>
              {heading}
            </h3>
            {hint && <p className="text-[12px] text-white/40 mt-0.5">{hint}</p>}
          </div>
          <button type="button" onClick={onClose} className="text-white/40 hover:text-white transition-colors shrink-0" aria-label="Cerrar">
            <X size={18} />
          </button>
        </div>
        <div className={`flex-1 min-h-0 ${fixedBody ? "flex flex-col overflow-hidden" : "overflow-y-auto"}`}>{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 p-4 border-t border-white/5">{footer}</div>}
      </div>
    </div>
  );
}

export const pickerBtnGhost = "px-4 py-2 rounded-lg text-sm text-white/60 hover:text-white hover:bg-white/5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed";
export const pickerBtnPrimary =
  "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-gradient-to-r from-[#00f0ff] to-[#0a58ca] text-white disabled:opacity-40 disabled:cursor-not-allowed hover:brightness-110 transition-all";
