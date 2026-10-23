"use client";

// Piezas de interfaz comunes a las pantallas 3–5 del caso CFD: bloques del inspector, píldoras,
// campos numéricos con unidad, avisos (siempre con icono y texto, nunca sólo color), formato de
// cifras y colores por condición de contorno (la convención del lienzo de diseño).

import { useState, type CSSProperties, type ReactNode } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, Info, XCircle } from "lucide-react";
import { inputStyle, labelStyle, monoStyle } from "@/components/phy/ui";
import type { BoundaryType } from "@/lib/cfdNative";

export const box: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 10,
  padding: "12px 14px",
  borderRadius: 10,
  background: "var(--surface-1)",
  border: "1px solid rgba(255,255,255,0.06)",
};
export const small: CSSProperties = { ...inputStyle, padding: "6px 8px", fontSize: "12px" };
export const hint: CSSProperties = { ...monoStyle, fontSize: "11px", color: "var(--ink-dim)", lineHeight: 1.5 };
export const mono = (size = 12, color = "var(--ink-primary)"): CSSProperties => ({ ...monoStyle, fontSize: `${size}px`, color });

export function Block({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section style={box}>
      <div className="flex items-center gap-2">
        <span className="flex-1" style={{ ...labelStyle, color: "var(--ink-muted)" }}>
          {title}
        </span>
        {right}
      </div>
      {children}
    </section>
  );
}

/** Bloque plegable (p. ej. «Numérica (avanzado)», plegada por defecto). */
export function Fold({ title, children, open: initial = false }: { title: string; children: ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(initial);
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <section style={box}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 text-left">
        <Icon size={14} color="var(--ink-dim)" aria-hidden="true" />
        <span style={{ ...labelStyle, color: "var(--ink-muted)" }}>{title}</span>
      </button>
      {open ? children : null}
    </section>
  );
}

export function Pill({ on, onClick, disabled, children, title }: { on: boolean; onClick: () => void; disabled?: boolean; children: ReactNode; title?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={title}
      disabled={disabled}
      onClick={onClick}
      className="rounded-full px-3 py-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:opacity-50"
      style={{
        fontFamily: "var(--quasar-font-mono)",
        fontSize: "12px",
        color: on ? "var(--ink-primary)" : "var(--ink-muted)",
        background: on ? "rgba(58,160,255,0.10)" : "var(--surface-2)",
        border: `1px solid ${on ? "var(--electric)" : "rgba(255,255,255,0.10)"}`,
        cursor: disabled ? "not-allowed" : "pointer",
      }}
    >
      {children}
    </button>
  );
}

/** Campo numérico con etiqueta y unidad; vacío ⇒ `null` si `nullable`. */
export function NumberField({
  id,
  label,
  unit,
  value,
  onChange,
  nullable,
  placeholder,
  disabled,
  step,
}: {
  id: string;
  label: string;
  unit?: string;
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  nullable?: boolean;
  placeholder?: string;
  disabled?: boolean;
  step?: number;
}) {
  return (
    <label htmlFor={id} className="flex flex-col gap-1">
      <span style={{ ...monoStyle, fontSize: "11px", color: "var(--ink-dim)" }}>
        {label}
        {unit ? <span style={{ color: "var(--ink-muted)" }}> [{unit}]</span> : null}
      </span>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        step={step ?? "any"}
        value={value === null || value === undefined || !Number.isFinite(value) ? "" : value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => {
          const raw = e.target.value.trim();
          if (raw === "") onChange(nullable ? null : NaN);
          else onChange(Number(raw));
        }}
        style={small}
      />
    </label>
  );
}

export type Tone = "info" | "warn" | "error";
const TONE = {
  info: { Icon: Info, color: "var(--electric)", bg: "rgba(58,160,255,0.06)" },
  warn: { Icon: AlertTriangle, color: "#F59E0B", bg: "rgba(245,158,11,0.07)" },
  error: { Icon: XCircle, color: "#EF4444", bg: "rgba(239,68,68,0.07)" },
} as const;

export function Note({ tone, children, testId }: { tone: Tone; children: ReactNode; testId?: string }) {
  const { Icon, color, bg } = TONE[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} data-testid={testId} data-tone={tone} className="flex items-start gap-2 rounded-lg px-3 py-2" style={{ background: bg, border: `1px solid ${color}33` }}>
      <Icon size={14} color={color} aria-hidden="true" style={{ marginTop: 1, flexShrink: 0 }} />
      <span style={{ ...monoStyle, fontSize: "11.5px", color: "var(--ink-primary)", lineHeight: 1.5 }}>{children}</span>
    </div>
  );
}

export const button = (primary: boolean): CSSProperties => ({
  fontFamily: "var(--quasar-font-mono)",
  fontSize: "12px",
  padding: "7px 12px",
  borderRadius: 8,
  color: primary ? "#0A0E14" : "var(--ink-primary)",
  background: primary ? "var(--electric)" : "var(--surface-2)",
  border: `1px solid ${primary ? "var(--electric)" : "rgba(255,255,255,0.12)"}`,
});

/** Cifra con 3–4 cifras significativas (exponencial fuera de [1e-3, 1e5)). */
export function fmt(x: number | null | undefined, digits = 4): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return "—";
  const a = Math.abs(x);
  if (a !== 0 && (a < 1e-3 || a >= 1e5)) return x.toExponential(digits - 2).replace("e", "·10^").replace("+", "");
  return Number(x.toPrecision(digits)).toString();
}

export const pct = (x: number | null | undefined, digits = 2) => (x === null || x === undefined || !Number.isFinite(x) ? "—" : `${(100 * x).toFixed(digits)} %`);

/** Colores por condición (entrada azul, salida naranja, far-field gris, pared gris claro, simetría cian). */
export function conditionColor(type: BoundaryType): string {
  if (type === "velocity_inlet" || type === "total_pressure_inlet" || type === "supersonic_inlet") return "#3AA0FF";
  if (type === "pressure_outlet") return "#F59E0B";
  if (type === "farfield") return "#6B7785";
  if (type === "symmetry") return "#5CC8E8";
  return "#B0BEC5";
}

/** Muestra de color con patrón (el far-field va discontinuo, como en el lienzo). */
export function Swatch({ type }: { type: BoundaryType }) {
  const c = conditionColor(type);
  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-block",
        width: 12,
        height: 12,
        borderRadius: 3,
        background: type === "farfield" ? "transparent" : c,
        border: type === "farfield" ? `1.5px dashed ${c}` : `1px solid ${c}`,
        flexShrink: 0,
      }}
    />
  );
}
