// Piezas comunes de los paneles de la vista MDAO.

import type { CSSProperties, ReactNode } from "react";
import { SANS, body, input, strong } from "./study/ui";

// Texto de los paneles con formulario propio, con la misma letra que el resto de la interfaz del MDAO.
export const labelStyle: CSSProperties = { ...strong, fontWeight: 500 };
export const monoStyle: CSSProperties = { ...body, fontVariantNumeric: "tabular-nums" };
export const inputStyle: CSSProperties = input;

export const BUTTON = "inline-flex min-h-9 items-center gap-2 rounded-lg px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50";
const text: CSSProperties = { fontFamily: SANS, fontSize: "14px" };
export const mainStyle: CSSProperties = { ...text, fontWeight: 600, background: "var(--electric)", color: "var(--surface-0)", border: "1px solid var(--electric)" };
export const ghostStyle: CSSProperties = { ...text, background: "var(--surface-2)", color: "var(--ink-primary)", border: "1px solid rgba(255,255,255,0.10)" };

export function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} style={labelStyle}>{label}</label>
      {children}
      {hint ? <span style={{ ...monoStyle, fontSize: "13px", color: "#94A6B1" }}>{hint}</span> : null}
    </div>
  );
}
